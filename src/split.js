import { existsSync } from 'node:fs';
import { readJson } from './paths.js';
import { readConfig, readGraph, readNotes, readSplitExamined, runPaths } from './runs.js';
import { updateConfig } from './update-runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, isGap, depthOf, insertIntermediate, recordRejection, placedByPerson, answeredInOrca } from './graph.js';
import { reviewProposals } from './review.js';
import { readRunChoices } from './choices.js';
import { violatesWriting } from './gaps.js';
import { QxError } from './errors.js';

// Whether placement runs the split step after each periodic notes refresh
// (SPEC.md "Splitting over-full goals"; J2). Lives in `config.notes`, defaults to
// true when absent, like the rest of the notes defaults (kept here rather than in
// notesConfig so notes.js stays unchanged).
export function splitDuringPlace(config) {
  const n = (config && config.notes) || {};
  return n.split_during_place === undefined ? true : Boolean(n.split_during_place);
}

// The Orca app stores a question in at most 255 characters; keep a small margin.
const MAX_QUESTION_CHARS = 250;
const overLong = (q) => String(q || '').length > MAX_QUESTION_CHARS;

const MAX_ROUNDS = 4;
const MIN_MEMBERS = 3;
const MIN_PAPERS = 2;

// An active open goal (not a gap) with more than `fanOutMax` direct active
// children is over-full (SPEC.md "Splitting over-full goals > When").
function overFullGoals(graph, fanOutMax) {
  return graph.nodes.filter(
    (n) =>
      n.status === 'active' &&
      n.kind === 'open' &&
      !isGap(graph, n) &&
      childrenOf(graph, n.id).length > fanOutMax
  );
}

// The direct-children count of every **already over-full** open goal, used to
// seed split_examined.json so a first update does not re-split those goals (R7).
// A goal that is not yet over-full is left unrecorded, so when it later crosses
// the band it counts from zero and is split (R12#8).
function examinedFromGraph(graph) {
  const fanOutMax = graph.run.shape.fan_out_max;
  const out = {};
  for (const n of graph.nodes) {
    if (n.status === 'active' && n.kind === 'open' && !isGap(graph, n)) {
      const count = childrenOf(graph, n.id).length;
      if (count > fanOutMax) out[n.id] = count;
    }
  }
  return out;
}

// Seed split_examined.json from the pre-update graph if it is absent, so growth is
// measured from before the update (Phase R7). Called once when an update opens.
export function seedSplitExamined(dir, graph) {
  const { splitExamined } = runPaths(dir);
  if (!existsSync(splitExamined)) writeJsonAtomic(splitExamined, examinedFromGraph(graph));
}

// The distinct paper ids beneath a node: a closed question's answer papers, or,
// for an open child, the papers behind its closed descendants. Used for the
// Breadth check (an intermediate must gather work from at least two papers).
function papersUnder(graph, node, seen = new Set()) {
  if (seen.has(node.id)) return [];
  seen.add(node.id);
  if (node.kind === 'closed') return [...new Set((node.answers || []).map((a) => a.paper_id))];
  const ids = new Set();
  for (const k of childrenOf(graph, node.id)) for (const p of papersUnder(graph, k, seen)) ids.add(p);
  return [...ids];
}

// The context block for one over-full goal: the goal (id, question, ideal), its
// parent, its goal note's aspects with their child ids and routes, and every
// direct child as `(id) [kind, papers: ...] question`.
function buildSplitContext(graph, goal, note) {
  const lines = [`goal (${goal.id}): ${goal.question}${answeredInOrca(goal)}`];
  if (goal.ideal) lines.push(`ideal: ${goal.ideal}`);
  const parent = goal.parent_ids[0] ? getNode(graph, goal.parent_ids[0]) : null;
  if (parent) lines.push(`its parent (${parent.id}): ${parent.question}`);
  const aspects = (note && note.aspects) || [];
  if (aspects.length) {
    lines.push('goal note aspects (provisional):');
    for (const a of aspects) {
      const kids = a.children && a.children.length ? ` [children: ${a.children.join(', ')}]` : '';
      const routes = a.routes && a.routes.length ? ` {routes: ${a.routes.join('; ')}}` : '';
      lines.push(`  - ${a.aspect}${kids}${routes}`);
    }
  } else {
    lines.push('goal note aspects: none recorded yet.');
  }
  lines.push('direct children:');
  for (const k of childrenOf(graph, goal.id)) {
    const kind = k.kind === 'closed' ? 'closed' : isGap(graph, k) ? 'gap' : 'open goal';
    const papers = (k.kind === 'closed' ? [...new Set((k.answers || []).map((a) => a.paper_id))] : papersUnder(graph, k)).join(', ');
    lines.push(`  - (${k.id}) [${kind}, papers: ${papers || 'none'}] ${k.question}${answeredInOrca(k)}`);
  }
  return lines.join('\n');
}

// Propose intermediates for one over-full goal, run the code checks, self-review
// the survivors, and apply the accepted ones. Mutates the graph. Returns the
// counts for this goal and whether it changed. Throws BudgetReachedError up.
async function splitGoal(graph, { goal, config, choices, placeProvider, judgeProvider, usagePath, notes, budget, fetchImpl, callModelImpl, now, logger }) {
  const shape = graph.run.shape;
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);
  const { text: template } = loadPromptByName('split', { choices });
  const prompt = fillPlaceholders(template, {
    FIELD: config.field,
    SHAPE: `fan-out ${shape.fan_out_min}–${shape.fan_out_max}, max depth ${shape.max_depth}`,
    CONTEXT: buildSplitContext(graph, goal, notes[goal.id])
  });
  const runModel = createRunModel({
    usagePath,
    prices: config.prices_usd_per_mtok,
    step: 'split',
    id: goal.id,
    maxCostUsd,
    updateNumber,
    now,
    callModelImpl
  });
  const result = await runWithRetry({
    config: placeProvider,
    basePrompt: prompt,
    mergeFields: (parsed) => parsed,
    validate: (record) => validateNamed(record, 'split'),
    fetchImpl,
    callModelImpl: runModel
  });

  const counts = { proposed: 0, accepted: 0, rejected: 0, byTest: {} };
  if (!result.ok) {
    logger.error(`Split proposal for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
    return { counts, changed: false };
  }
  const intermediates = result.record.intermediates || [];
  counts.proposed = intermediates.length;
  if (intermediates.length === 0) return { counts, changed: false };

  const childIdSet = new Set(childrenOf(graph, goal.id).map((n) => n.id));
  const used = new Set(); // a child may go under at most one intermediate
  const reject = (question, failedTest, reason) => {
    recordRejection(graph, {
      proposedQuestion: question || '(an intermediate)',
      failedTest,
      reason,
      nodeIds: [goal.id],
      step: 'split',
      category: 'goal'
    });
    counts.rejected += 1;
    counts.byTest[failedTest] = (counts.byTest[failedTest] || 0) + 1;
  };

  // Code checks before review (SPEC.md "Splitting over-full goals > Checks").
  const reviewProps = [];
  const propByRef = new Map();
  intermediates.forEach((it, i) => {
    // What a person placed stays where it is: taken out first, so that every check
    // below counts only what would really be grouped (AA3).
    it.member_ids = (it.member_ids || []).filter((id) => !placedByPerson(getNode(graph, id)));
    const members = it.member_ids;
    // Membership: every id must be a direct active child of this goal.
    if (members.length === 0 || members.some((id) => !childIdSet.has(id))) {
      reject(it.question, 'shape', 'An intermediate may only group this goal\'s own direct children.');
      return;
    }
    // Overlap: no child may appear in two intermediates (drop the later one).
    if (members.some((id) => used.has(id))) {
      reject(it.question, 'shape', 'A child was already taken by another intermediate.');
      return;
    }
    // Writing: one question in one sentence, at most 250 characters.
    if (overLong(it.question) || violatesWriting(it.question)) {
      reject(it.question, 'writing', `An intermediate must be one question in one sentence, at most ${MAX_QUESTION_CHARS} characters.`);
      return;
    }
    // Breadth: at least three members whose closed questions (including closed
    // descendants of member goals) come from at least two papers.
    const papers = new Set();
    for (const id of members) for (const p of papersUnder(graph, getNode(graph, id))) papers.add(p);
    if (members.length < MIN_MEMBERS || papers.size < MIN_PAPERS) {
      reject(it.question, 'breadth', `An intermediate must gather at least ${MIN_MEMBERS} children from at least ${MIN_PAPERS} papers.`);
      return;
    }
    for (const id of members) used.add(id);
    const ref = `I${i}`;
    reviewProps.push({
      ref,
      kind: 'intermediate',
      question: it.question,
      parentId: goal.id,
      relation: it.relation,
      members: members.map((id) => ({ question: (getNode(graph, id) || {}).question, relation: (getNode(graph, id) || {}).relation })),
      context: `proposed ideal: ${it.ideal}\naspect: ${it.aspect}\nmembers: ${members.join(', ')}`
    });
    propByRef.set(ref, it);
  });

  if (reviewProps.length === 0) return { counts, changed: false };

  const verdicts = await reviewProposals({
    graph,
    config,
    providerConfig: judgeProvider,
    proposals: reviewProps,
    usagePath,
    fetchImpl,
    callModelImpl,
    now,
    notes,
    choices,
    budget
  });
  const verdictByRef = new Map(verdicts.map((v) => [v.ref, v]));

  let changed = false;
  for (const [ref, it] of propByRef) {
    const v = verdictByRef.get(ref);
    if (!v) continue;
    if (v.verdict === 'accept') {
      const review = { verdict: 'machine_accepted', tests: v.tests || [], reason: v.reason };
      insertIntermediate(
        graph,
        { question: it.question, parentId: goal.id, childIds: it.member_ids, rationale: it.rationale, ideal: it.ideal, relation: it.relation, review },
        { step: 'split', reason: `Split along aspect "${it.aspect}": ${it.rationale}` }
      );
      counts.accepted += 1;
      changed = true;
    } else {
      recordRejection(graph, {
        proposedQuestion: it.question,
        failedTest: v.failed_test,
        tests: v.tests,
        reason: v.reason,
        nodeIds: [goal.id],
        step: 'split',
        category: 'goal'
      });
      counts.rejected += 1;
      counts.byTest[v.failed_test || 'unspecified'] = (counts.byTest[v.failed_test || 'unspecified'] || 0) + 1;
    }
  }
  return { counts, changed };
}

// qx split: turn over-full goals' aspects into intermediate questions, deepest
// (and fullest) first, in up to four rounds. Resumable — a re-run examines
// whatever is still over-full (SPEC.md "Building a graph" step 7).
export async function splitRun({ dir, env = process.env, budget, onlyGoals = null, inUpdate = false, consolidating = false, donePath = null, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, notes: notesPath, splitExamined: examinedPath } = runPaths(dir);
  const usagePath = runPaths(dir).usage;
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const choices = readRunChoices(dir);
  const notes = readNotes(dir);
  const fanOutMax = graph.run.shape.fan_out_max;
  const onlySet = onlyGoals ? new Set(onlyGoals) : null;

  // During an update, split only goals that grew by at least
  // `split_after_new_children` since they were last examined (Phase R7). The
  // baseline lives in split_examined.json; if it is absent, seed it from the
  // current graph (no model call) so existing over-full goals are not re-split. A
  // manual `qx split` ignores this file and examines every over-full goal.
  // Consolidation (Phase T3.2) splits over-full touched goals regardless of the
  // growth threshold, but still records examined counts afterwards; its resume is
  // tracked in a per-consolidation done file, not in split_examined.json.
  const recordExamined = inUpdate || consolidating;
  const splitAfter = updateConfig(config).split_after_new_children;
  let examined = readSplitExamined(dir);
  if (inUpdate && !consolidating && !existsSync(examinedPath)) {
    examined = examinedFromGraph(graph);
    writeJsonAtomic(examinedPath, examined);
  }
  const childCount = (id) => childrenOf(graph, id).length;
  const grewEnough = (g) => childCount(g.id) - (examined[g.id] ?? 0) >= splitAfter;

  // A per-consolidation done file (Phase T): a goal examined in a prior invocation
  // of this consolidation is skipped, so a rerun after a budget stop repeats no call.
  const done = new Set(donePath && existsSync(donePath) ? (Array.isArray(readJson(donePath)) ? readJson(donePath) : []) : []);
  const persistDone = () => { if (donePath) writeJsonAtomic(donePath, [...done]); };

  const splitGoalIds = new Set();
  let proposed = 0;
  let accepted = 0;
  let rejected = 0;
  const byTest = {};
  try {
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      let goals = overFullGoals(graph, fanOutMax);
      if (onlySet) goals = goals.filter((g) => onlySet.has(g.id));
      // Phase R7: within an update, skip over-full goals that have not gained
      // enough children since they were last examined. Consolidation (Phase T3.2)
      // ignores that growth threshold.
      if (inUpdate && !consolidating) goals = goals.filter(grewEnough);
      // Skip goals already examined in a prior invocation of this consolidation.
      if (donePath) goals = goals.filter((g) => !done.has(g.id));
      if (goals.length === 0) break;
      // Deepest first, then by how far over the band (children minus the max),
      // descending, with the id as a stable tiebreak.
      goals.sort(
        (a, b) =>
          depthOf(graph, b) - depthOf(graph, a) ||
          childrenOf(graph, b.id).length - childrenOf(graph, a.id).length ||
          a.id.localeCompare(b.id)
      );

      let acceptedThisRound = 0;
      let proposedThisRound = 0;
      let rejectedThisRound = 0;
      for (const goal of goals) {
        const { counts, changed } = await splitGoal(graph, {
          goal,
          config,
          choices,
          placeProvider,
          judgeProvider,
          usagePath,
          notes,
          budget,
          fetchImpl,
          callModelImpl,
          now,
          logger
        });
        proposed += counts.proposed;
        accepted += counts.accepted;
        rejected += counts.rejected;
        proposedThisRound += counts.proposed;
        acceptedThisRound += counts.accepted;
        rejectedThisRound += counts.rejected;
        for (const [t, n] of Object.entries(counts.byTest)) byTest[t] = (byTest[t] || 0) + n;
        if (changed) splitGoalIds.add(goal.id);
        // Record the direct-children count after examining (accepted or not), so
        // the next update measures growth from here (R7, T3.2).
        if (recordExamined) examined[goal.id] = childCount(goal.id);
        done.add(goal.id);
      }
      writeJsonAtomic(graphPath, graph);
      if (recordExamined) writeJsonAtomic(examinedPath, examined);
      persistDone();
      logger.log(
        `Split round ${round}: examined ${goals.length} over-full goal(s), proposed ${proposedThisRound}, ` +
          `accepted ${acceptedThisRound}, rejected ${rejectedThisRound}.`
      );
      // Stop when a round accepts nothing (no further progress is possible).
      if (acceptedThisRound === 0) break;
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(graphPath, graph);
      if (recordExamined) writeJsonAtomic(examinedPath, examined);
      persistDone();
      flagSplitGoals(notes, splitGoalIds, notesPath);
      logger.error(err.message);
      return { stopped: true, proposed, accepted, rejected, rejected_by_test: byTest, graph };
    }
    throw err;
  }

  writeJsonAtomic(graphPath, graph);
  // Afterwards: flag every split goal's note for refresh and reset its surprise
  // load (its new intermediates have no note, so they are stale anyway).
  flagSplitGoals(notes, splitGoalIds, notesPath);
  logger.log(`Split: accepted ${accepted} intermediate(s), rejected ${rejected}; ${splitGoalIds.size} goal(s) changed.`);
  return { stopped: false, proposed, accepted, rejected, rejected_by_test: byTest, graph };
}

// Set `needs_refresh` and reset `surprise_load` on every split goal's note, then
// persist notes.json. Goals without a note are stale anyway and need no mark.
function flagSplitGoals(notes, splitGoalIds, notesPath) {
  let touched = false;
  for (const id of splitGoalIds) {
    if (notes[id]) {
      notes[id].needs_refresh = true;
      notes[id].surprise_load = 0;
      touched = true;
    }
  }
  if (touched) writeJsonAtomic(notesPath, notes);
}
