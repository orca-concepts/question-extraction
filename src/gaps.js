import { readConfig, readGraph, readFeedback, readNotes, readGapsDone, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, isGap, addGap, recordRejection, answeredInOrca } from './graph.js';
import { reviewProposals } from './review.js';
import { noteSummary } from './notes.js';
import { QxError } from './errors.js';

function feedbackBlock(text) {
  return text ? `## Owner guidance\n\n${text}\n` : '';
}

// The closed descendants of a goal, at any depth, and the distinct papers behind
// their answers (SPEC.md "Building a graph" step 8, "Generating"). A gap is
// generated only under a goal with at least three closed questions beneath it
// from at least two papers, so each gap rounds out a goal the field has already
// worked on; a goal with little answered beneath it is already open in its own
// right, and a gap generated there would mostly restate it.
function answeredBeneath(graph, goalId, seen = new Set(), closed = new Set(), papers = new Set()) {
  if (seen.has(goalId)) return { closed, papers };
  seen.add(goalId);
  for (const k of childrenOf(graph, goalId)) {
    if (k.kind === 'closed') {
      closed.add(k.id);
      for (const a of k.answers || []) papers.add(a.paper_id);
    } else if (k.kind === 'open') {
      answeredBeneath(graph, k.id, seen, closed, papers);
    }
  }
  return { closed, papers };
}

const ENOUGH_CLOSED = 3;
const ENOUGH_PAPERS = 2;

// The run's generated-gap cap (SPEC.md v0.12 "Building a graph" step 11). A run
// may cap gaps with `budgets.max_generated_gaps`; with no cap set, every gap that
// passes self-review is kept, so the cap is Infinity. Optional in the config, like
// the notes object, so older runs still work. 0 means none at all: every goal is
// then already at its cap, so no model is called.
export function maxGeneratedGaps(config) {
  const n = config && config.budgets && config.budgets.max_generated_gaps;
  return Number.isInteger(n) && n >= 0 ? n : Infinity;
}

// The stable key for a goal's current children: their active child ids, sorted,
// joined. gaps_done maps goal id -> this key at the time of its gaps pass, so a
// rerun revisits only goals whose children changed (Q1).
function childKey(graph, goalId) {
  return childrenOf(graph, goalId)
    .map((c) => c.id)
    .sort()
    .join(',');
}

// A generated gap must be one question in one sentence (SPEC.md "Writing rules >
// Open questions"; F5): no second question (more than one "?"), and no second
// sentence (a full stop, exclamation or question mark followed by a space and a
// capital letter before the end).
// Full stops that are not sentence ends: common abbreviations (whose trailing
// full stop is followed by a capital) and decimals (a full stop between digits).
// Masked before the second-sentence check so "e.g. GPT-2" or "vs. TopK" is not
// mistaken for two sentences.
const ABBREVIATIONS = /\b(?:e\.g|i\.e|vs|cf|etc|et al|approx|fig|eq|no)\./gi;

// The Orca app stores a question in at most 255 characters; a gap longer than
// this is rejected before review too (failed test `writing`).
const MAX_QUESTION_CHARS = 250;
const overLong = (q) => String(q || '').length > MAX_QUESTION_CHARS;

export function violatesWriting(text) {
  const s = String(text || '');
  if ((s.match(/\?/g) || []).length > 1) return true;
  const masked = s
    .replace(ABBREVIATIONS, (m) => m.replace(/\./g, '·'))
    .replace(/(\d)\.(\d)/g, '$1·$2');
  if (/[.!?]\s+[A-Z]/.test(masked)) return true;
  return false;
}

// A readable context block for one goal: the goal, its ideal, its parent, its
// children with answer types, any gaps already placed there, and — when one has
// been written — its goal note. Shared by gaps and sourcing.
export function buildGoalContext(graph, goal, note = null) {
  const lines = [`goal (${goal.id}): ${goal.question}${answeredInOrca(goal)}`];
  if (goal.ideal) lines.push(`ideal: ${goal.ideal}`);
  const parent = goal.parent_ids[0] ? getNode(graph, goal.parent_ids[0]) : null;
  if (parent) lines.push(`its parent (${parent.id}): ${parent.question}`);
  const kids = childrenOf(graph, goal.id);
  if (kids.length) {
    lines.push('children (use these ids in grounds):');
    for (const k of kids) {
      if (k.kind === 'closed') {
        const types = (k.answers || []).map((a) => a.answer_type).join(', ');
        const papers = [...new Set((k.answers || []).map((a) => a.paper_id))].join(', ');
        lines.push(`  - (${k.id}) [closed, answers: ${types}] ${k.question}${answeredInOrca(k)}${papers ? ` [papers: ${papers}]` : ''}`);
      } else if (isGap(graph, k)) {
        lines.push(`  - (${k.id}) [gap] ${k.question}${answeredInOrca(k)}${k.depends_on ? ` (depends on: ${k.depends_on})` : ''}`);
      } else {
        lines.push(`  - (${k.id}) [open goal] ${k.question}${answeredInOrca(k)}`);
      }
    }
  } else {
    lines.push('children: none yet.');
  }
  const summary = noteSummary(note);
  if (summary) lines.push(`\ngoal note:\n${summary}`);
  return lines.join('\n');
}

// qx gaps: for each active goal, generate candidate gap questions, self-review
// them, and keep at most `max_generated_gaps` accepted per goal. Rejected gaps are
// recorded (category: generated_gap); goals already at the cap are skipped.
export async function gapsRun({ dir, env = process.env, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, gapsDone: gapsDonePath, usage: usagePath } = runPaths(dir);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const feedback = readFeedback(dir);
  const notes = readNotes(dir);
  const gapsDone = readGapsDone(dir);
  const maxGaps = maxGeneratedGaps(config);
  // With no cap set, propose every gap that passes; with a cap, keep "at most N"
  // (SPEC.md v0.12 "Building a graph" step 11; Q1).
  const gapLimitText =
    maxGaps === Infinity
      ? 'Propose **every gap that passes the tests below**; most goals have between none and a few.'
      : `Propose at most **${maxGaps}**.`;
  const { text: template } = loadPromptByName('gaps');

  const goals = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n));

  let generated = 0;
  let rejected = 0;
  let skipped = 0;
  let skippedUnchanged = 0;
  let skippedTooLittle = 0;
  // Record a goal's current children as its gaps_done entry, so a later rerun
  // revisits it only if a child is added or removed (Q1). Called once the model
  // has run for the goal (after any gaps were added), persisting immediately.
  const markDone = (goalId) => {
    gapsDone[goalId] = childKey(graph, goalId);
    writeJsonAtomic(gapsDonePath, gapsDone);
  };
  try {
    for (const goal of goals) {
      // Skip goals with too little answered beneath them: a gap is generated only
      // under a goal with at least three closed questions beneath it (at any
      // depth) from at least two papers (SPEC.md "Building a graph" step 8,
      // "Generating"). A gap under a thinly answered goal would mostly restate it.
      const { closed, papers } = answeredBeneath(graph, goal.id);
      if (closed.size < ENOUGH_CLOSED || papers.size < ENOUGH_PAPERS) {
        skippedTooLittle += 1;
        continue;
      }
      const existing = childrenOf(graph, goal.id).filter(
        (c) => c.kind === 'open' && c.origin === 'generated' && isGap(graph, c)
      ).length;
      if (existing >= maxGaps) {
        skipped += 1;
        continue;
      }
      // Revisit a goal only when its children have changed since its last gaps
      // pass (Q1). An absent gaps_done entry means every eligible goal is visited.
      if (gapsDone[goal.id] !== undefined && gapsDone[goal.id] === childKey(graph, goal.id)) {
        skippedUnchanged += 1;
        continue;
      }
      const prompt = fillPlaceholders(template, {
        GAP_LIMIT: gapLimitText,
        CONTEXT: buildGoalContext(graph, goal, notes[goal.id]),
        FEEDBACK: feedbackBlock(feedback)
      });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'gaps',
        id: goal.id,
        maxCostUsd: config.budgets.max_cost_usd,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: judgeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'gaps'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Gap generation for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
        continue;
      }
      const rawCandidates = result.record.gaps || [];
      if (rawCandidates.length === 0) {
        markDone(goal.id);
        continue;
      }

      // Reject, before review, any gap whose grounds reference ids that are not in
      // the graph (SPEC.md Grounding test; D6). Known ids are node ids and paper ids.
      const knownIds = new Set([...graph.nodes.map((n) => n.id), ...graph.papers.map((p) => p.id)]);
      const candidates = [];
      for (const g of rawCandidates) {
        // Reject a gap longer than 250 characters before it reaches the reviewer
        // (the Orca storage limit), as `writing`.
        if (overLong(g.question)) {
          recordRejection(graph, {
            proposedQuestion: g.question,
            failedTest: 'writing',
            reason: `A gap question must be at most ${MAX_QUESTION_CHARS} characters.`,
            nodeIds: [goal.id],
            step: 'gaps',
            category: 'generated_gap'
          });
          rejected += 1;
          continue;
        }
        // Reject a gap that breaks the one-question, one-sentence writing rule
        // before it reaches the reviewer (SPEC.md "Writing rules"; F5).
        if (violatesWriting(g.question)) {
          recordRejection(graph, {
            proposedQuestion: g.question,
            failedTest: 'writing',
            reason: 'A gap must be one question in one sentence (no second question or follow-up sentence).',
            nodeIds: [goal.id],
            step: 'gaps',
            category: 'generated_gap'
          });
          rejected += 1;
          continue;
        }
        const missing = (g.grounds || []).filter((id) => !knownIds.has(id));
        if (missing.length) {
          recordRejection(graph, {
            proposedQuestion: g.question,
            failedTest: 'grounding',
            reason: `Grounds reference ids not in the graph: ${missing.join(', ')}.`,
            nodeIds: [goal.id],
            step: 'gaps',
            category: 'generated_gap'
          });
          rejected += 1;
        } else {
          candidates.push(g);
        }
      }
      if (candidates.length === 0) {
        writeJsonAtomic(graphPath, graph);
        markDone(goal.id);
        continue;
      }

      const proposals = candidates.map((g, i) => ({
        ref: `GG${i}`,
        kind: 'gap',
        question: g.question,
        parentId: goal.id,
        gapType: g.gap_type,
        grounds: g.grounds
      }));
      const verdicts = await reviewProposals({
        graph,
        config,
        providerConfig: judgeProvider,
        proposals,
        usagePath,
        fetchImpl,
        callModelImpl,
        now,
        feedbackText: feedback,
        notes
      });
      const verdictByRef = new Map(verdicts.map((v) => [v.ref, v]));

      let acceptedHere = existing;
      candidates.forEach((g, i) => {
        const v = verdictByRef.get(`GG${i}`);
        if (!v) return;
        if (v.verdict === 'accept') {
          // Passed review but over a set cap: recorded as a reject (failed_test
          // "cap"), never silently dropped (SPEC.md v0.12; Q1).
          if (acceptedHere >= maxGaps) {
            recordRejection(graph, {
              proposedQuestion: g.question,
              failedTest: 'cap',
              reason: `Passed self-review but over the max_generated_gaps cap of ${maxGaps}.`,
              nodeIds: [goal.id],
              step: 'gaps',
              category: 'generated_gap'
            });
            rejected += 1;
            return;
          }
          addGap(
            graph,
            {
              question: g.question,
              parentIds: [goal.id],
              origin: 'generated',
              rationale: g.rationale || g.question,
              gapType: g.gap_type,
              grounds: g.grounds,
              review: { verdict: 'machine_accepted', tests: v.tests || [], reason: v.reason }
            },
            { step: 'gaps', reason: 'Generated gap accepted in self-review.' }
          );
          acceptedHere += 1;
          generated += 1;
        } else {
          recordRejection(graph, {
            proposedQuestion: g.question,
            failedTest: v.failed_test,
            tests: v.tests,
            reason: v.reason,
            nodeIds: [goal.id],
            step: 'gaps',
            category: 'generated_gap'
          });
          rejected += 1;
        }
      });
      writeJsonAtomic(graphPath, graph);
      markDone(goal.id);
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(graphPath, graph);
      logger.error(err.message);
      return { stopped: true, generated, rejected, skipped, skipped_unchanged: skippedUnchanged, skipped_too_little: skippedTooLittle, graph };
    }
    throw err;
  }

  writeJsonAtomic(graphPath, graph);
  logger.log(
    `Gaps: generated ${generated}, rejected ${rejected}; ${skipped} goal(s) already at the cap, ` +
      `${skippedUnchanged} unchanged since the last pass, ${skippedTooLittle} skipped, too little answered beneath.`
  );
  return { stopped: false, generated, rejected, skipped, skipped_unchanged: skippedUnchanged, skipped_too_little: skippedTooLittle, graph };
}
