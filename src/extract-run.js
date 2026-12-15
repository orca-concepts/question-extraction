import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readPapers, readStage1, runPaths } from './runs.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPrompt, fillPlaceholders } from './prompts.js';
import { buildStage1Record, todayIso } from './extract.js';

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

// qx extract-run: run extraction on every fetched paper that is unprocessed, or
// whose stage 1 record predates the current prompt version (so older records are
// upgraded to the current schema), in chronological order. Writes
// stage1/<id>.stage1.json and marks the paper processed.
export async function extractRun({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath, stage1Dir, usage: usagePath } = runPaths(dir);
  const state = readPapers(dir);
  const providerConfig = getRunProviderConfig(env, config.models.extract);
  const { text: template, version: promptVersion } = loadPrompt(1);
  const runDate = todayIso(now());
  // The run's seed review, so the model can set cites_seed_review honestly (F2).
  const seedReview = `${config.seed_review.title} (${config.seed_review.id})`;

  const fetched = (p) => p.text_status === 'full_text' || p.text_status === 'abstract';
  // A processed paper is stale if its stage 1 record predates the current prompt
  // version (or is missing/unreadable); such records fail v0.4 validation and must
  // be re-extracted so verification can proceed (F3).
  const isStale = (p) => {
    if (!p.processed) return false;
    const s1 = readStage1(dir, p.id);
    return isOlderVersion(s1 && s1.provenance && s1.provenance.prompt_version, promptVersion);
  };
  const staleIds = new Set(state.papers.filter((p) => fetched(p) && isStale(p)).map((p) => p.id));
  const pending = state.papers
    .filter((p) => fetched(p) && (!p.processed || staleIds.has(p.id)))
    .sort((a, b) => String(a.published).localeCompare(String(b.published)));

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
        maxCostUsd: config.budgets.max_cost_usd,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: providerConfig,
        basePrompt: prompt,
        stage: 1,
        mergeFields: (parsed) =>
          buildStage1Record(parsed, {
            doi: `arXiv:${paper.arxiv_id}`,
            inputType: paper.input_type,
            model: providerConfig.model,
            promptVersion,
            runDate
          }),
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
