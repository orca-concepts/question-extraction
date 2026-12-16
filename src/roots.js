import { readConfig, readGraph, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { QxError } from './errors.js';

// The existing root goals (active open questions with no parent), for the prompt.
function buildRootsBlock(graph) {
  const roots = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && n.parent_ids.length === 0);
  if (!roots.length) return '(the graph has no roots yet)';
  return roots
    .map((r) => `${r.id}: ${r.question}${r.ideal ? `\n  ideal: ${String(r.ideal).replace(/\s+/g, ' ').trim()}` : ''}`)
    .join('\n');
}

// The unplaced closed questions (id, question, first answer), for the prompt.
function buildUnplacedBlock(unplaced) {
  return unplaced
    .map((n) => {
      const first = (n.answers || [])[0];
      return `${n.id}: ${n.question}${first ? `\n  answer: ${first.answer}` : ''}`;
    })
    .join('\n');
}

// qx roots: group the unplaced closed questions and propose a candidate root for
// each group of two or more, for a person to decide on (SPEC.md "Prediction and
// surprise > Surprise at the top"). Writes root_candidates.json and never touches
// graph.json. Uses the place model. Makes no model call when fewer than two
// questions are unplaced.
export async function rootsRun({ dir, env = process.env, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { rootCandidates: outPath, usage: usagePath } = runPaths(dir);
  const generated_on = now().toISOString().slice(0, 10);

  const unplaced = graph.nodes.filter((n) => n.status === 'unplaced' && n.kind === 'closed');
  const unplacedIds = new Set(unplaced.map((n) => n.id));

  // Fewer than two unplaced questions is not yet evidence of a missing goal: write
  // the file with no groups and make no model call.
  if (unplaced.length < 2) {
    writeJsonAtomic(outPath, { groups: [], ungrouped: [...unplacedIds].sort(), generated_on });
    logger.log(`Roots: ${unplaced.length} unplaced question(s); no groups proposed (need at least two).`);
    return { stopped: false, groups: 0, ungrouped: unplaced.length };
  }

  const placeProvider = getRunProviderConfig(env, config.models.place);
  const { text: template } = loadPromptByName('roots');
  const prompt = fillPlaceholders(template, {
    ROOTS: buildRootsBlock(graph),
    UNPLACED: buildUnplacedBlock(unplaced)
  });
  const runModel = createRunModel({
    usagePath,
    prices: config.prices_usd_per_mtok,
    step: 'roots',
    id: config.name,
    maxCostUsd: config.budgets.max_cost_usd,
    now,
    callModelImpl
  });

  let result;
  try {
    result = await runWithRetry({
      config: placeProvider,
      basePrompt: prompt,
      mergeFields: (parsed) => parsed,
      validate: (record) => validateNamed(record, 'roots'),
      fetchImpl,
      callModelImpl: runModel
    });
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      logger.error(err.message);
      return { stopped: true, groups: 0, ungrouped: unplaced.length };
    }
    throw err;
  }
  if (!result.ok) {
    logger.error(`Roots proposal call failed after retry: ${result.errors.join('; ')}`);
    // Still write a file so the report has something: everything ungrouped.
    writeJsonAtomic(outPath, { groups: [], ungrouped: [...unplacedIds].sort(), generated_on });
    return { stopped: false, groups: 0, ungrouped: unplaced.length };
  }

  // Validate groups: at least two members, every member an unplaced node, and no
  // id in two groups. Drop an invalid group with a log line; its members fall to
  // ungrouped. Recompute ungrouped from the used ids so every unplaced question
  // appears in exactly one place.
  const groups = result.record.groups || [];
  const counts = {};
  for (const g of groups) for (const id of g.member_ids || []) counts[id] = (counts[id] || 0) + 1;

  const validGroups = [];
  const used = new Set();
  for (const g of groups) {
    const ids = g.member_ids || [];
    if (ids.length < 2) {
      logger.error(`Roots: dropping group "${g.question}" (fewer than two members).`);
      continue;
    }
    const foreign = ids.filter((id) => !unplacedIds.has(id));
    if (foreign.length) {
      logger.error(`Roots: dropping group "${g.question}" (names non-unplaced ids: ${foreign.join(', ')}).`);
      continue;
    }
    const shared = ids.filter((id) => counts[id] > 1);
    if (shared.length) {
      logger.error(`Roots: dropping group "${g.question}" (ids shared with another group: ${shared.join(', ')}).`);
      continue;
    }
    validGroups.push({ question: g.question, ideal: g.ideal, member_ids: ids, rationale: g.rationale });
    for (const id of ids) used.add(id);
  }

  const ungrouped = [...unplacedIds].filter((id) => !used.has(id)).sort();
  writeJsonAtomic(outPath, { groups: validGroups, ungrouped, generated_on });
  logger.log(`Roots: proposed ${validGroups.length} candidate root(s); ${ungrouped.length} question(s) ungrouped.`);
  return { stopped: false, groups: validGroups.length, ungrouped: ungrouped.length };
}
