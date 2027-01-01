import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readPapers, readStage1, runPaths } from './runs.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPrompt, fillPlaceholders } from './prompts.js';
import { readRunChoices, ownerChoiceStamp } from './choices.js';
import { buildStage1Record, todayIso } from './extract.js';
import { pointsAtPaper } from './wording.js';

// SPEC.md v0.14 S3: the correction appended when a valid first response contains
// questions that point back at the paper. It asks the model to rewrite only those,
// using the one retry; the paper is never failed over this, and no third call is
// made. The request includes the first response itself (S6.3), as the model
// returned it (without the fields the tool fills in), so the model edits it rather
// than extracting the paper again from nothing and dropping good questions.
function wordingRetry(flagged, record) {
  const asReturned = {
    goal_link: record.goal_link,
    stated_motivation: record.stated_motivation,
    questions: record.questions || [],
    stated_open_questions: record.stated_open_questions || []
  };
  return (
    '\n\n## Some questions point back at this paper\n\n' +
    'These questions only make sense next to this paper — they use words like ' +
    '"here", "this paper", "this method", "the authors" or "our". Rewrite **only** ' +
    'these so each stands alone for a reader who has never seen the paper: say what ' +
    'is being compared with or measured, not "here" or "this approach". Leave every ' +
    'other question and all other fields unchanged, and return the full corrected ' +
    'JSON object with no prose and no code fences.\n\n' +
    'Questions to rewrite:\n' +
    flagged.map((q) => `- ${q}`).join('\n') +
    '\n\nYour previous response (edit this and return the whole object):\n\n' +
    JSON.stringify(asReturned, null, 2) +
    '\n'
  );
}

// The questions in a stage 1 record that point back at the paper (closed questions
// and non-vague stated open questions); used to trigger the S3 rewrite retry.
function flaggedQuestions(record) {
  const out = [];
  for (const q of record.questions || []) if (pointsAtPaper(q.question)) out.push(q.question);
  for (const s of record.stated_open_questions || []) {
    if (s.kind !== 'vague' && pointsAtPaper(s.question)) out.push(s.question);
  }
  return out;
}

// Whether version `a` is older than `b` (dotted-number compare). A missing or
// unparseable version counts as older, so a stale record is always re-extracted.
export function isOlderVersion(a, b) {
  if (!a) return true;
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  if (pa.some((n) => Number.isNaN(n))) return true;
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x < y) return true;
    if (x > y) return false;
  }
  return false;
}

// qx extract-run: run extraction on every fetched, unprocessed paper, in
// chronological order. Writes stage1/<id>.stage1.json and marks the paper
// processed.
//
// By default an older-prompt record is left as it is and only reported (Phase R5):
// re-extracting it would rewrite an existing paper's questions, which an update
// must never do. `reExtract: true` (the `--re-extract` flag) restores the old
// behavior of upgrading older-prompt records in place.
export async function extractRun({
  dir,
  env = process.env,
  reExtract = false,
  onlyPaperIds = null,
  budget,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath, stage1Dir, usage: usagePath } = runPaths(dir);
  const state = readPapers(dir);
  const providerConfig = getRunProviderConfig(env, config.models.extract);
  // The run's choices resolve the stage 1 prompt's length/split marks, and stamp
  // owner_choices on the papers read under a changed worded choice (Phase X3, X5).
  const choices = readRunChoices(dir);
  const ownerChoices = ownerChoiceStamp(choices);
  const { text: template, version: promptVersion } = loadPrompt(1, { choices });
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);
  const only = onlyPaperIds ? new Set(onlyPaperIds) : null;
  const runDate = todayIso(now());
  // The run's seed review, so the model can set cites_seed_review honestly (F2).
  const seedReview = `${config.seed_review.title} (${config.seed_review.id})`;

  const fetched = (p) => p.text_status === 'full_text' || p.text_status === 'abstract';
  // A processed paper is stale if its stage 1 record predates the current prompt
  // version (or is missing/unreadable).
  const isStale = (p) => {
    if (!p.processed) return false;
    const s1 = readStage1(dir, p.id);
    return isOlderVersion(s1 && s1.provenance && s1.provenance.prompt_version, promptVersion);
  };
  const staleIds = new Set(state.papers.filter((p) => fetched(p) && isStale(p)).map((p) => p.id));
  // R5: by default extract only unprocessed papers; an older-prompt record is
  // reported but never re-extracted (that would rewrite existing questions).
  // `--re-extract` upgrades older-prompt records in place, as before.
  const pending = state.papers
    .filter((p) => fetched(p) && (!only || only.has(p.id)) && (!p.processed || (reExtract && staleIds.has(p.id))))
    .sort((a, b) => String(a.published).localeCompare(String(b.published)));
  if (staleIds.size && !reExtract) {
    logger.log(
      `${staleIds.size} record(s) were made with a prompt older than v${promptVersion}; ` +
        'left unchanged (use --re-extract to redo them).'
    );
  }

  let processed = 0;
  let failed = 0;
  let redone = 0;
  for (const paper of pending) {
    const wasProcessed = paper.processed;
    const textPath = join(dir, paper.text_path);
    if (!existsSync(textPath)) {
      logger.error(`Missing cached text for ${paper.id} at ${paper.text_path}; skipping.`);
      continue;
    }
    // One paper failing (building its prompt, the model call after its retry, or
    // validation) must not stop the run: record an extract_error, log it, and
    // move on. The paper stays unprocessed, so the next extract-run retries it.
    try {
      const paperText = readFileSync(textPath, 'utf8');
      const prompt = fillPlaceholders(template, {
        INPUT_TYPE: paper.input_type,
        SEED_REVIEW: seedReview,
        PAPER_TEXT: paperText
      });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'extract',
        id: paper.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: providerConfig,
        basePrompt: prompt,
        stage: 1,
        mergeFields: (parsed) =>
          buildStage1Record(parsed, {
            // A hand-listed non-arXiv paper records its URL as its identifier,
            // never "arXiv:null" (Phase R4).
            doi: paper.arxiv_id ? `arXiv:${paper.arxiv_id}` : paper.url || paper.id,
            inputType: paper.input_type,
            model: providerConfig.model,
            promptVersion,
            runDate,
            ownerChoices
          }),
        // S3: if the first valid response has questions that point back at the
        // paper, spend the one retry asking the model to rewrite only those.
        postCheck: (record) => {
          const flagged = flaggedQuestions(record);
          return flagged.length ? { retry: true, append: wordingRetry(flagged, record) } : null;
        },
        fetchImpl,
        callModelImpl: runModel
      });

      if (result.ok) {
        writeFileAtomic(join(stage1Dir, `${paper.id}.stage1.json`), JSON.stringify(result.record, null, 2) + '\n');
        paper.processed = true;
        delete paper.extract_error; // cleared on success
        processed += 1;
        if (wasProcessed) redone += 1;
        writeJsonAtomic(papersPath, state);
        logger.log(`${wasProcessed ? 'Re-extracted' : 'Extracted'} ${paper.id} (${result.record.questions.length} question(s)).`);
      } else {
        writeFileAtomic(join(stage1Dir, `${paper.id}.invalid.json`), JSON.stringify(result.record, null, 2) + '\n');
        paper.extract_error = `Validation failed after retry: ${result.errors.join('; ')}`;
        failed += 1;
        writeJsonAtomic(papersPath, state);
        logger.error(`Extraction failed for ${paper.id} after retry; wrote ${paper.id}.invalid.json`);
      }
    } catch (err) {
      // A reached cost budget still stops the whole run cleanly.
      if (err instanceof BudgetReachedError) {
        writeJsonAtomic(papersPath, state);
        logger.error(err.message);
        return { stopped: true, processed, failed, redone };
      }
      paper.extract_error = err.message;
      failed += 1;
      writeJsonAtomic(papersPath, state);
      logger.error(`Extraction failed for ${paper.id}; recorded extract_error and continuing: ${err.message}`);
    }
  }

  writeJsonAtomic(papersPath, state);
  if (redone) logger.log(`Re-extracted ${redone} paper(s) whose stage 1 record predated prompt v${promptVersion}.`);
  logger.log(`Extracted ${processed} paper(s) this run; ${failed} failed.`);
  return { stopped: false, processed, failed, redone };
}
