import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readPapers, runPaths } from './runs.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPrompt, fillPlaceholders } from './prompts.js';
import { buildStage1Record, todayIso } from './extract.js';

// qx extract-run: run extraction on every fetched, unprocessed paper in
// chronological order, writing stage1/<id>.stage1.json and marking it processed.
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

  const pending = state.papers
    .filter((p) => !p.processed && (p.text_status === 'full_text' || p.text_status === 'abstract'))
    .sort((a, b) => String(a.published).localeCompare(String(b.published)));

  let processed = 0;
  let failed = 0;
  for (const paper of pending) {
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
        writeJsonAtomic(papersPath, state);
        logger.log(`Extracted ${paper.id} (${result.record.questions.length} question(s)).`);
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
        return { stopped: true, processed, failed };
      }
      paper.extract_error = err.message;
      failed += 1;
      writeJsonAtomic(papersPath, state);
      logger.error(`Extraction failed for ${paper.id}; recorded extract_error and continuing: ${err.message}`);
    }
  }

  writeJsonAtomic(papersPath, state);
  logger.log(`Extracted ${processed} paper(s) this run; ${failed} failed.`);
  return { stopped: false, processed, failed };
}
