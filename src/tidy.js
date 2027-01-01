import { existsSync } from 'node:fs';
import { readConfig, readGraph, readNotes, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, isGap, depthOf, move, insertIntermediate, recordRejection, placedByPerson, answeredInOrca } from './graph.js';
import { isStructuredRoot } from './place.js';
import { reviewProposals } from './review.js';
import { readRunChoices } from './choices.js';
import { noteSummary } from './notes.js';
import { QxError } from './errors.js';

// Consolidation step 4 (SPEC.md v0.15 "Late papers > Consolidation"; Phase T4):
// examine one goal at a time and decide whether a few of its children would sit
// better elsewhere, or would be clearer grouped under a new narrower goal. The
// place model proposes; the judge model reviews with `reviewProposals`, as
// splitting does. Consolidation only moves and groups — it never merges, rewords,
// deletes or re-answers a question, so every node active at the start stays active
// with the same id, question text and answers.

const MAX_QUESTION_CHARS = 250;
const MIN_MEMBERS = 3;
const MIN_PAPERS = 2;
// A rough token estimate from a prompt's character count (about four chars/token).
const estimateTokens = (text) => Math.round(String(text).length / 4);

// The largest tidy prompt for one goal the model is asked to handle (T5); above it
// the goal is skipped and listed, never silently shortened. Shares the restructure
// setting so one number bounds both.
function maxPromptTokens(config) {
  const n = config && config.restructure && config.restructure.max_prompt_tokens;
  return Number.isInteger(n) && n >= 1 ? n : 150000;
}

// Split the tidy prompt into a fixed part (through the all-goals list, cached) and
// a per-goal part (the goals created since, and this goal), like placement does.
export function splitTidyTemplate(template) {
  const idx = template.indexOf('\n## Goals created since');
  if (idx === -1) throw new QxError('The tidy prompt is missing its "## Goals created since" split marker.');
  const cut = idx + 1;
  return { fixedTemplate: template.slice(0, cut), goalTemplate: template.slice(cut) };
}

// Every active, non-gap open goal.
function goalsOf(graph) {
  return graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n));
}

// An indented list of all goals: `id (child count) · question`. Goals only — closed
// questions and gaps are left out. This is the cached fixed part of the prompt.
export function allGoalsBlock(graph) {
  const lines = [];
  const render = (node, depth, seen) => {
    const count = childrenOf(graph, node.id).length;
    lines.push(`${'  '.repeat(depth)}- ${node.id} (${count}) · ${node.question}`);
    if (seen.has(node.id)) return;
    const next = new Set(seen).add(node.id);
    for (const c of childrenOf(graph, node.id)) {
      if (c.kind === 'open' && !isGap(graph, c)) render(c, depth + 1, next);
    }
  };
  const roots = goalsOf(graph).filter((n) => (n.parent_ids || []).length === 0);
  for (const r of roots) render(r, 0, new Set());
  return lines.length ? lines.join('\n') : '(the graph has no goals)';
}

// The goals created during this tidy step (its own new intermediates), listed at
// the start of the per-goal part so the model may target them.
export function newGoalsBlock(graph, newGoalIds) {
  if (!newGoalIds.length) return '(none)';
  return newGoalIds
    .map((id) => getNode(graph, id))
    .filter(Boolean)
    .map((n) => `- ${n.id} (${childrenOf(graph, n.id).length}) · ${n.question}`)
    .join('\n');
}

// The publication date (YYYY-MM-DD) of a paper, or "n/d".
function paperDate(graph, paperId) {
  const p = (graph.papers || []).find((x) => x.id === paperId);
  return p && p.published ? String(p.published).slice(0, 10) : 'n/d';
}

// The distinct paper ids beneath a node: a closed question's answer papers, a
// raised question's source paper, or the papers behind an open goal's descendants.
function papersUnder(graph, node, seen = new Set()) {
  if (!node || seen.has(node.id)) return [];
  seen.add(node.id);
  if (node.kind === 'closed') return [...new Set((node.answers || []).map((a) => a.paper_id))];
  const ids = new Set();
  if (node.origin === 'stated_in_paper') {
    const s = node.sources && node.sources[0] && node.sources[0].source_id;
    if (s) ids.add(s);
  }
  for (const k of childrenOf(graph, node.id)) for (const p of papersUnder(graph, k, seen)) ids.add(p);
  return [...ids];
}

// A child is "from late papers" when any paper beneath it is one of this
// consolidation's late papers.
function childIsLate(graph, node, lateSet) {
  return papersUnder(graph, node).some((pid) => lateSet.has(pid));
}

// The height of a node's subtree (0 for a leaf), for the max-depth check.
function subtreeHeight(graph, node) {
  const kids = childrenOf(graph, node.id);
  if (!kids.length) return 0;
  return 1 + Math.max(...kids.map((k) => subtreeHeight(graph, k)));
}

// The ids beneath a node (itself excluded), to forbid moving a node under its own
// descendant.
function descendantIds(graph, node, seen = new Set()) {
  for (const k of childrenOf(graph, node.id)) {
    if (seen.has(k.id)) continue;
    seen.add(k.id);
    descendantIds(graph, k, seen);
  }
  return seen;
}

// The structural checks for a `move`, run against the graph **as it is now** (Phase
// T, fix 1): the same function is used before review and again immediately before
// the move is applied, because an earlier accepted change can invalidate a later
// one (e.g. "move X under Y" then "move Y under X"). `relocated` is the set of nodes
// already relocated this consolidation (and, before review, those claimed by
// earlier proposals in the batch). Returns a plain-words reason, or null if the
// move is allowed.
function moveFailure(graph, goal, p, relocated, maxDepth) {
  const node = getNode(graph, p.node_id);
  const isChild = node && childrenOf(graph, goal.id).some((c) => c.id === p.node_id);
  if (!node || !isChild) return 'the node to move is not a child of this goal';
  if (placedByPerson(node)) return 'a person placed this question';
  if (!p.relation || !String(p.relation).trim()) return 'a move must give a new relation to its new goal';
  if (relocated.has(p.node_id)) return 'a second move of the same node in one consolidation';
  const dest = getNode(graph, p.new_parent_id);
  if (!dest || dest.status !== 'active' || dest.kind !== 'open') return 'the move target is not an active open question';
  if (isGap(graph, dest)) return 'the move target is a gap';
  if (p.new_parent_id === goal.id || (node.parent_ids || []).includes(p.new_parent_id)) return 'a move to the same parent';
  if (p.new_parent_id === p.node_id || descendantIds(graph, node).has(p.new_parent_id)) return 'a move under the node itself or something beneath it';
  if (node.kind === 'closed' && isStructuredRoot(graph, p.new_parent_id)) return 'a closed question moved directly under a structured root';
  if (childrenOf(graph, goal.id).length <= 1) return 'the move would leave this goal with no children';
  if (depthOf(graph, dest) + 1 + subtreeHeight(graph, node) > maxDepth) return 'the move would push a branch past the maximum depth';
  return null;
}

// The structural checks for an `intermediate`, run against the graph **as it is
// now** (Phase T, fix 1 and fix 6). The "takes all" / "leaves only the new
// intermediate" check counts the goal's current children, so changes already
// applied this consolidation are taken into account. Returns a reason or null.
function intermediateFailure(graph, goal, p, relocated, maxDepth) {
  const allMembers = p.member_ids || [];
  const childIdSet = new Set(childrenOf(graph, goal.id).map((c) => c.id));
  const members = allMembers.filter((id) => childIdSet.has(id));
  if (!members.length || members.length !== allMembers.length) return "an intermediate may only group this goal's own direct children";
  if (members.some((id) => relocated.has(id))) return 'a second move of the same node in one consolidation';
  if (String(p.question || '').length > MAX_QUESTION_CHARS) return 'an intermediate question over 250 characters';
  if (members.length < MIN_MEMBERS) return 'an intermediate with fewer than three children';
  // At least one other child must stay beside the new intermediate (fix 6); counted
  // against the goal's current children, so moves already applied are included.
  if (childIdSet.size - members.length < 1) return "an intermediate that takes all of the goal's children";
  const closedPapers = new Set();
  for (const id of members) {
    const n = getNode(graph, id);
    if (n && n.kind === 'closed') for (const a of n.answers || []) closedPapers.add(a.paper_id);
  }
  if (closedPapers.size < MIN_PAPERS) return 'an intermediate whose closed children come from fewer than two papers';
  const memberHeight = Math.max(0, ...members.map((id) => subtreeHeight(graph, getNode(graph, id))));
  if (depthOf(graph, goal) + 2 + memberHeight > maxDepth) return 'the intermediate would push a branch past the maximum depth';
  return null;
}

// The per-goal context block (T4): the goal, its ideal and note; its parent; the
// sibling goals' note aspects; and every child with id, kind, question, relation,
// answer types, date, and a [late] mark on children from late papers.
export function buildGoalContext(graph, goal, notes, lateSet) {
  const lines = [`goal (${goal.id}): ${goal.question}${answeredInOrca(goal)}`];
  if (goal.ideal) lines.push(`ideal: ${goal.ideal}`);
  const summary = noteSummary(notes[goal.id]);
  if (summary) lines.push('goal note:', summary);

  const parent = goal.parent_ids[0] ? getNode(graph, goal.parent_ids[0]) : null;
  if (parent) {
    lines.push(`its parent (${parent.id}): ${parent.question}`);
    const siblings = childrenOf(graph, parent.id).filter(
      (n) => n.id !== goal.id && n.kind === 'open' && !isGap(graph, n)
    );
    if (siblings.length) {
      lines.push('sibling goals (note aspects):');
      for (const s of siblings) {
        const aspects = ((notes[s.id] && notes[s.id].aspects) || []).map((a) => a.aspect).join('; ');
        lines.push(`  - (${s.id}) ${s.question}${aspects ? ` — aspects: ${aspects}` : ''}`);
      }
    }
  } else {
    lines.push('its parent: none (this goal is a root).');
  }

  lines.push('children:');
  const kids = childrenOf(graph, goal.id);
  if (!kids.length) {
    lines.push('  (none)');
  }
  for (const k of kids) {
    const kind = k.kind === 'closed' ? 'closed' : isGap(graph, k) ? 'gap' : 'open goal';
    let date = 'n/d';
    let types = '';
    if (k.kind === 'closed') {
      types = (k.answers || []).map((a) => a.answer_type).join(', ');
      date = (k.answers || []).map((a) => paperDate(graph, a.paper_id)).sort()[0] || 'n/d';
    } else if (k.origin === 'stated_in_paper') {
      const s = k.sources && k.sources[0] && k.sources[0].source_id;
      date = s ? paperDate(graph, s) : 'n/d';
    }
    const lateMark = childIsLate(graph, k, lateSet) ? ' [late]' : '';
    lines.push(
      `  - (${k.id}) [${kind}${types ? `, answers: ${types}` : ''}; date: ${date}]${lateMark} ${k.question}${answeredInOrca(k)}` +
        (k.relation ? ` — relation: ${k.relation}` : '')
    );
  }
  return lines.join('\n');
}

// The empty tidy result accumulator (also the resume record).
function emptyState() {
  return {
    done: [],
    relocated: [],
    moves: [],
    newGoals: [],
    possibleDuplicates: [],
    rejected: { count: 0, byReason: {} },
    skipped: [],
    failed: []
  };
}

function readState(path) {
  if (!path || !existsSync(path)) return emptyState();
  const d = readJson(path) || {};
  return { ...emptyState(), ...d, rejected: { count: 0, byReason: {}, ...(d.rejected || {}) } };
}

// qx consolidate's tidy step. Examines each goal in `goalIds` (deepest first),
// resumable via `statePath`; returns the accumulated result for the report.
export async function tidyRun({
  dir,
  env = process.env,
  budget,
  goalIds = [],
  latePaperIds = [],
  statePath = null,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, usage: usagePath } = runPaths(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const choices = readRunChoices(dir);
  const notes = readNotes(dir);
  const shape = graph.run.shape;
  const maxDepth = shape.max_depth;
  const lateSet = new Set(latePaperIds);
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);

  const state = readState(statePath);
  const doneSet = new Set(state.done);
  const relocated = new Set(state.relocated);
  const persist = () => {
    state.done = [...doneSet];
    state.relocated = [...relocated];
    if (statePath) writeJsonAtomic(statePath, state);
  };

  // The fixed part (through the all-goals list) is taken once and reused byte-for-
  // byte so the provider can cache it; goals this step creates are listed in the
  // per-goal part instead (T4).
  const { fixedTemplate, goalTemplate } = splitTidyTemplate(loadPromptByName('tidy', { choices }).text);
  const fixedPart = fillPlaceholders(fixedTemplate, {
    FIELD: config.field,
    SHAPE: `fan-out ${shape.fan_out_min}–${shape.fan_out_max}, max depth ${shape.max_depth}`,
    ALL_GOALS: allGoalsBlock(graph)
  });
  const newGoalIds = []; // intermediates created during this invocation

  // Goals to examine, deepest first, skipping ones already finished.
  const goals = (goalIds || [])
    .map((id) => getNode(graph, id))
    .filter((n) => n && n.status === 'active' && n.kind === 'open' && !isGap(graph, n) && !doneSet.has(n.id))
    .sort((a, b) => depthOf(graph, b) - depthOf(graph, a) || a.id.localeCompare(b.id));

  const bumpReject = (reason) => {
    state.rejected.count += 1;
    state.rejected.byReason[reason] = (state.rejected.byReason[reason] || 0) + 1;
  };
  const rejectInCode = (goal, question, reason) => {
    recordRejection(graph, {
      proposedQuestion: question || '(a tidy proposal)',
      failedTest: reason,
      reason,
      nodeIds: [goal.id],
      step: 'consolidate',
      category: 'goal'
    });
    bumpReject(reason);
  };

  try {
    for (const goal of goals) {
      const goalPart = fillPlaceholders(goalTemplate, {
        NEW_GOALS: newGoalsBlock(graph, newGoalIds),
        GOAL: buildGoalContext(graph, goal, notes, lateSet)
      });
      const prompt = fixedPart + goalPart;

      // T5: a goal whose prompt is too large for one call is skipped and listed,
      // never silently shortened.
      if (estimateTokens(prompt) > maxPromptTokens(config)) {
        state.skipped.push({ id: goal.id, question: goal.question });
        doneSet.add(goal.id);
        persist();
        logger.log(`Tidy skipped ${goal.id}: its prompt is too large for one call.`);
        continue;
      }

      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'tidy',
        id: goal.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: prompt,
        cachePrefix: fixedPart,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'tidy'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        // T4: a goal whose call fails after its retry is recorded and skipped; the
        // consolidation still finishes.
        state.failed.push({ id: goal.id, question: goal.question });
        doneSet.add(goal.id);
        persist();
        logger.error(`Tidy proposal for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
        continue;
      }

      const proposals = result.record.proposals || [];
      // Nodes already relocated this consolidation plus those claimed by earlier
      // proposals in this batch, so a second move of the same node is filtered
      // before review. The authoritative check runs again at apply time.
      const batchClaims = () => new Set([...relocated, ...claimed]);
      const claimed = new Set();
      const reviewProps = [];
      const propByRef = new Map();

      for (let i = 0; i < proposals.length; i += 1) {
        const p = proposals[i];
        if (p.kind === 'possible_duplicate') {
          const other = getNode(graph, p.other_goal_id);
          if (other && other.status === 'active' && other.kind === 'open' && !isGap(graph, other) && other.id !== goal.id) {
            const key = [goal.id, other.id].sort().join('|');
            if (!state.possibleDuplicates.some((d) => d.key === key)) {
              state.possibleDuplicates.push({ key, a: goal.id, aq: goal.question, b: other.id, bq: other.question, reason: p.rationale || p.reason || '' });
            }
          }
          continue;
        }

        if (p.kind === 'move') {
          const node = getNode(graph, p.node_id);
          const reason = moveFailure(graph, goal, p, batchClaims(), maxDepth);
          if (reason) {
            rejectInCode(goal, node && node.question, reason);
            continue;
          }
          const dest = getNode(graph, p.new_parent_id);
          claimed.add(p.node_id);
          const ref = `M${i}`;
          // The reviewer must see what the move is moving *from*, so it can judge
          // that the new goal is clearly better (fix 2).
          reviewProps.push({
            ref,
            kind: 'move',
            question: node.question,
            parentId: p.new_parent_id,
            relation: p.relation,
            context:
              `move ${node.id} out of its current goal (${goal.id}) "${goal.question}" to ${dest.id} "${dest.question}".\n` +
              `the node's current relation to its current goal: ${node.relation || '(none recorded)'}\n` +
              `proposed new relation to ${dest.id}: ${p.relation}\n` +
              'Accept only if the new goal is clearly the better place; readers have saved links to the current one.'
          });
          propByRef.set(ref, { ...p, _kind: 'move' });
          continue;
        }

        if (p.kind === 'intermediate') {
          // What a person placed stays where it is: taken out first, so that every check
          // counts only what would really be grouped (AA3).
          p.member_ids = (p.member_ids || []).filter((id) => !placedByPerson(getNode(graph, id)));
          const reason = intermediateFailure(graph, goal, p, batchClaims(), maxDepth);
          if (reason) {
            rejectInCode(goal, p.question, reason);
            continue;
          }
          const members = (p.member_ids || []).slice();
          for (const id of members) claimed.add(id);
          const ref = `I${i}`;
          reviewProps.push({
            ref,
            kind: 'intermediate',
            question: p.question,
            parentId: goal.id,
            relation: p.relation,
            members: members.map((id) => ({ question: (getNode(graph, id) || {}).question, relation: (getNode(graph, id) || {}).relation })),
            context: `proposed ideal: ${p.ideal || ''}\nmembers: ${members.join(', ')}`
          });
          propByRef.set(ref, { ...p, _kind: 'intermediate' });
          continue;
        }
      }

      // One self-review pass for this goal's proposals (reviewProposals batches by
      // parent, as splitting does).
      if (reviewProps.length) {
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
        const vByRef = new Map(verdicts.map((v) => [v.ref, v]));
        // Collect the accepted proposals; reject the rest. Apply moves first, then
        // intermediates, so an intermediate is judged against the children that
        // remain after the moves (fix 6).
        const acceptedMoves = [];
        const acceptedInts = [];
        for (const [ref, p] of propByRef) {
          const v = vByRef.get(ref);
          if (!v) continue;
          if (v.verdict !== 'accept') {
            recordRejection(graph, {
              proposedQuestion: p.question || (getNode(graph, p.node_id) || {}).question || '(a tidy proposal)',
              failedTest: v.failed_test,
              tests: v.tests,
              reason: v.reason,
              nodeIds: [goal.id],
              step: 'consolidate',
              category: 'goal'
            });
            bumpReject(v.failed_test || 'review');
            continue;
          }
          if (p._kind === 'move') acceptedMoves.push({ p, v });
          else acceptedInts.push({ p, v });
        }

        for (const { p, v } of acceptedMoves) {
          // Re-run the structural checks against the graph as it is now (fix 1): an
          // earlier accepted move can make this one point into itself or exceed the
          // depth limit. Record a rejection and carry on if so.
          const reason = moveFailure(graph, goal, p, relocated, maxDepth);
          if (reason) {
            rejectInCode(goal, (getNode(graph, p.node_id) || {}).question, reason);
            continue;
          }
          const node = getNode(graph, p.node_id);
          const dest = getNode(graph, p.new_parent_id);
          move(graph, p.node_id, [p.new_parent_id], { step: 'consolidate', reason: v.reason || p.reason || `Moved under ${p.new_parent_id}.`, relation: p.relation });
          relocated.add(p.node_id);
          state.moves.push({
            nodeId: p.node_id,
            question: node.question,
            fromGoalId: goal.id,
            fromGoalQuestion: goal.question,
            toGoalId: dest.id,
            toGoalQuestion: dest.question,
            reason: v.reason || p.reason || ''
          });
        }

        for (const { p, v } of acceptedInts) {
          const reason = intermediateFailure(graph, goal, p, relocated, maxDepth);
          if (reason) {
            rejectInCode(goal, p.question, reason);
            continue;
          }
          const members = (p.member_ids || []).slice();
          const review = { verdict: 'machine_accepted', tests: v.tests || [], reason: v.reason };
          const id = insertIntermediate(
            graph,
            { question: p.question, parentId: goal.id, childIds: members, rationale: p.rationale, ideal: p.ideal, relation: p.relation, review },
            { step: 'consolidate', reason: v.reason || p.rationale || p.reason }
          );
          for (const m of members) relocated.add(m);
          newGoalIds.push(id);
          state.newGoals.push({ id, question: p.question, members: members.map((m) => (getNode(graph, m) || {}).question) });
        }
      }

      writeJsonAtomic(graphPath, graph);
      doneSet.add(goal.id);
      persist();
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(graphPath, graph);
      persist();
      logger.error(err.message);
      return { stopped: true, state };
    }
    throw err;
  }

  writeJsonAtomic(graphPath, graph);
  persist();
  logger.log(
    `Tidy: ${state.moves.length} move(s), ${state.newGoals.length} new goal(s), ` +
      `${state.possibleDuplicates.length} possible duplicate(s), ${state.rejected.count} rejected.`
  );
  return { stopped: false, state };
}
