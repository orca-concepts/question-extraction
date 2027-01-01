import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readPapers, readStage1, runPaths } from './runs.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { readRunChoices } from './choices.js';
import { validateNamed, validateRecord } from './validate.js';
import { QxError } from './errors.js';

// Present a paper's closed questions with refs (C0..) for the verify prompt.
function buildQuestionList(stage1) {
  const lines = (stage1.questions || []).map(
    (q, i) =>
      `C${i} [${q.answer_type}${q.central ? ', central' : ''}] ${q.question}\n` +
      `    answer: ${q.answer}\n` +
      `    evidence: ${q.evidence_anchor}`
  );
  return lines.join('\n\n') || '(this paper yielded no closed questions)';
}

// Apply the model's verdicts to a stage 1 record: replace corrected answers
// (keeping the originals in `verification`), drop removed questions (kept in
// `verification`), reassign the central flag if the central question was removed,
// and keep the central question first. Never adds questions. Returns the rewritten
// record and the per-status counts.
export function applyVerification(stage1, result) {
  const questions = stage1.questions || [];
  const byRef = new Map((result.verifications || []).map((v) => [v.ref, v]));

  const verification = [];
  const kept = [];
  const counts = { faithful: 0, corrected: 0, removed: 0 };

  questions.forEach((q, i) => {
    const v = byRef.get(`C${i}`);
    const status = v ? v.status : 'faithful'; // no verdict returned → leave as extracted
    if (status === 'removed') {
      verification.push({ question: q.question, status: 'removed', reason: v.reason || 'Not supported by the paper.' });
      counts.removed += 1;
      return;
    }
    if (status === 'corrected') {
      verification.push({ question: q.question, status: 'corrected', original_answer: q.answer, reason: v.reason || 'Restored the paper\'s conditions.' });
      counts.corrected += 1;
      kept.push({ ...q, answer: v.corrected_answer != null ? v.corrected_answer : q.answer });
      return;
    }
    verification.push({ question: q.question, status: 'faithful' });
    counts.faithful += 1;
    kept.push({ ...q });
  });

  // Reassign and front the central question.
  if (kept.length) {
    let centralIdx = kept.findIndex((q) => q.central === true);
    if (centralIdx === -1) {
      // The central question was removed: use the model's named replacement if it
      // survived, else the first surviving question.
      let named = -1;
      if (result.new_central_ref) {
        const idx = Number(String(result.new_central_ref).replace(/^C/, ''));
        const originalQ = Number.isInteger(idx) ? questions[idx] : null;
        if (originalQ) named = kept.findIndex((q) => q.question === originalQ.question);
      }
      centralIdx = named !== -1 ? named : 0;
    }
    kept.forEach((q, i) => {
      q.central = i === centralIdx;
    });
    const [central] = kept.splice(centralIdx, 1);
    kept.unshift(central);
  }

  return { record: { ...stage1, questions: kept, verification }, counts };
}

// qx verify: for each extracted, not-yet-verified paper, check its answers against
// the paper text (SPEC.md "The paper's own framing > Answer verification"). Rewrites
// the stage 1 record in place. Papers are placed only after this pass.
export async function verifyRun({
  dir,
  env = process.env,
  onlyPaperIds = null,
  budget,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { stage1Dir, usage: usagePath } = runPaths(dir);
  const state = readPapers(dir);
  const providerConfig = getRunProviderConfig(env, config.models.verify);
  const { text: template } = loadPromptByName('verify', { choices: readRunChoices(dir) });
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);
  const only = onlyPaperIds ? new Set(onlyPaperIds) : null;

  // Extracted papers (stage1 present) whose record has not been verified yet.
  const pending = state.papers
    .filter((p) => p.processed && (!only || only.has(p.id)))
    .map((p) => ({ paper: p, stage1: readStage1(dir, p.id) }))
    .filter(({ stage1 }) => stage1 && !Array.isArray(stage1.verification))
    .sort((a, b) => String(a.paper.published).localeCompare(String(b.paper.published)));

  let verified = 0;
  let failed = 0;
  const totals = { faithful: 0, corrected: 0, removed: 0 };
  try {
    for (const { paper, stage1 } of pending) {
      // A stage 1 record that does not pass current (v0.4) validation — typically
      // one from an older prompt version — cannot be verified; name re-extraction
      // as the fix rather than failing silently (F3).
      const pre = validateRecord(stage1, 1);
      if (!pre.valid) {
        logger.error(
          `${paper.id} has a stage 1 record that fails current validation (${pre.errors.join('; ')}); ` +
            're-extract it with "qx extract-run" before verifying.'
        );
        failed += 1;
        continue;
      }
      const textPath = join(dir, paper.text_path || '');
      if (!paper.text_path || !existsSync(textPath)) {
        logger.error(`Missing cached text for ${paper.id}; skipping verification.`);
        continue;
      }
      const prompt = fillPlaceholders(template, {
        INPUT_TYPE: paper.input_type,
        PAPER_TEXT: readFileSync(textPath, 'utf8'),
        QUESTIONS: buildQuestionList(stage1)
      });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'verify',
        id: paper.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: providerConfig,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'verify'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Verification for ${paper.id} failed after retry: ${result.errors.join('; ')}`);
        failed += 1;
        continue;
      }

      const { record, counts } = applyVerification(stage1, result.record);
      const check = validateRecord(record, 1);
      if (!check.valid) {
        logger.error(`Verification rewrote ${paper.id} into an invalid stage 1 record; left unverified: ${check.errors.join('; ')}`);
        failed += 1;
        continue;
      }
      writeFileAtomic(join(stage1Dir, `${paper.id}.stage1.json`), JSON.stringify(record, null, 2) + '\n');
      verified += 1;
      totals.faithful += counts.faithful;
      totals.corrected += counts.corrected;
      totals.removed += counts.removed;
      logger.log(`Verified ${paper.id}: ${counts.faithful} faithful, ${counts.corrected} corrected, ${counts.removed} removed.`);
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      logger.error(err.message);
      return { stopped: true, verified, failed, ...totals };
    }
    throw err;
  }

  logger.log(`Verification: ${verified} paper(s) verified, ${failed} failed.`);
  return { stopped: false, verified, failed, ...totals };
}
