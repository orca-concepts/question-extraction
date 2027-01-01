import { existsSync } from 'node:fs';
import { readGraph, runPaths } from './runs.js';
import { BudgetReachedError, readUpdateTotal } from './usage.js';
import { codeRun } from './code-links.js';
import { ensureTags } from './conflicts.js';
import { approachesRun } from './approaches.js';

// Phase Y5: after an update or consolidation has given the graph its final form,
// keep the new export fields current for what it touched, each inside the update's
// own spending limit and before the reasons and the export. A failure or a limit in
// any step does not stop the update: the export is written with what there is, and
// the report says what is missing. Every step is resumable and repeats nothing
// already done (code_links.json by text hash, compare_tags.json by question hash,
// approaches.json by source hash). Returns a small record for the report.
//
// `budget` is the update's `{ updateNumber, maxCostUsd }`. `addedIds` are the
// papers added this update (for the code step; null/[] for a consolidation, which
// adds none but may still re-code touched papers — pass the touched paper ids).
export async function keepFieldsCurrent({
  dir,
  env = process.env,
  budget,
  number,
  usagePath,
  config,
  addedIds = [],
  fetchImpl,
  webFetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console,
  runName = ''
}) {
  const results = { code: null, measured: null, approaches: null };

  // 1. Code of the papers added this update (free — one existence request per link).
  try {
    const cr = await codeRun({ dir, onlyPaperIds: addedIds && addedIds.length ? addedIds : null, fetchImpl: webFetchImpl || fetchImpl, now, logger });
    results.code = { looked: cr.looked, taken: cr.taken, dead: cr.dead };
  } catch (err) {
    logger.error(`The code step failed: ${err.message}; run "qx code ${runName}" to finish.`);
    results.code = { error: err.message };
  }

  // 2. What was measured for every answered question without an entry, given the
  // update's budget (the trap: the run has passed its lifetime limit, so ensureTags
  // must use the update's budget or it would stop at once).
  try {
    await ensureTags({ graph: readGraph(dir), config, dir, env, fetchImpl, callModelImpl, now, logger, budget, step: 'measured' });
    results.measured = { done: true };
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      results.measured = { stopped: true };
      logger.log('The "what was measured" step stopped at the spending limit; the export is written without the rest. Re-run to finish, or run "qx measured".');
    } else {
      logger.error(`The "what was measured" step failed: ${err.message}; run "qx measured ${runName}" to finish.`);
      results.measured = { error: err.message };
    }
  }

  // 3. Approaches for pages new or changed — only when the run already has an
  // approaches.json; its own --max-cost is what is left of the update.
  if (existsSync(runPaths(dir).approaches)) {
    const spentSoFar = readUpdateTotal(usagePath, number);
    const remaining = budget && budget.maxCostUsd != null ? Math.max(0, budget.maxCostUsd - spentSoFar) : null;
    try {
      const ar = await approachesRun({ dir, env, maxCost: remaining, updateNumber: number, yes: true, interactive: false, fetchImpl, callModelImpl, now, logger });
      results.approaches = { examined: ar.examined || 0, failed: ar.failed || 0, stopped: Boolean(ar.stopped) };
    } catch (err) {
      logger.error(`The approaches step failed: ${err.message}; run "qx approaches ${runName}" to finish.`);
      results.approaches = { error: err.message };
    }
  } else {
    results.approaches = { noFile: true };
    logger.log('No approaches.json yet; skipping the approaches step. Run "qx approaches" once to create it.');
  }

  return results;
}

// A plain-words report section for the three Phase Y5 steps.
export function keepFieldsReportLines(results) {
  if (!results) return [];
  const lines = ['', '## Keeping the new fields current'];
  const c = results.code;
  if (!c) lines.push('- Code: not run.');
  else if (c.error) lines.push(`- Code: failed (${c.error}).`);
  else lines.push(`- Code: looked at ${c.looked} paper(s), ${c.taken} link(s) exported, ${c.dead} dead.`);
  const m = results.measured;
  if (!m) lines.push('- What was measured: not run.');
  else if (m.error) lines.push(`- What was measured: failed (${m.error}).`);
  else if (m.stopped) lines.push('- What was measured: stopped at the spending limit; some questions are untagged.');
  else lines.push('- What was measured: done.');
  const a = results.approaches;
  if (!a) lines.push('- Approaches: not run.');
  else if (a.noFile) lines.push('- Approaches: skipped — no approaches.json yet. Run "qx approaches" once to create it.');
  else if (a.error) lines.push(`- Approaches: failed (${a.error}).`);
  else lines.push(`- Approaches: examined ${a.examined}, failed ${a.failed}${a.stopped ? ' (stopped at the limit)' : ''}.`);
  return lines;
}
