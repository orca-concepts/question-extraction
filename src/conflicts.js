import { readConfig, readGraph, readPapers, readNotes, readConflictsDone, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, addGap, linkConflict, recordRejection } from './graph.js';
import { reviewProposals } from './review.js';
import { contentWords } from './match.js';
import { QxError } from './errors.js';

const BATCH = 8; // pairs per conflict-finding call
const TOP_PER_QUESTION = 5; // at most five candidates per closed question
const MIN_JACCARD = 0.25; // minimum question-text overlap for a candidate pair

const monthOf = (published) => {
  const m = /^(\d{4})-(\d{2})/.exec(String(published || ''));
  return m ? `${m[1]}-${m[2]}` : null;
};

// Jaccard overlap of two content-word sets.
function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

// The earliest-published answer's month for a closed node, or null if undated.
function earliestMonth(node, paperInfo) {
  let best = null;
  for (const ans of node.answers || []) {
    const m = monthOf((paperInfo.get(ans.paper_id) || {}).published);
    if (m && (!best || m < best)) best = m;
  }
  return best;
}

// The earliest-published answer on a closed node (text, paper id, month).
function earliestAnswer(node, paperInfo) {
  let best = null;
  for (const ans of node.answers || []) {
    const m = monthOf((paperInfo.get(ans.paper_id) || {}).published);
    const month = m || '9999-99';
    if (!best || month < best.month) best = { answer: ans.answer, paper: ans.paper_id, month: m };
  }
  if (!best) {
    const first = (node.answers || [])[0] || {};
    return { answer: first.answer || '', paper: first.paper_id || '?', month: null };
  }
  return best;
}

// The candidate conflict pairs (SPEC.md "Conflicts across branches > Candidates"):
// for each active closed question with an answer, the active closed questions under
// a different parent goal and from a different paper that share the most content
// words with it (Jaccard >= 0.25, top five per question). Pairs are unordered and
// deduped. Returns [{ key, aId, bId }].
export function computeConflictPairs(graph) {
  const closed = graph.nodes.filter(
    (n) => n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0
  );
  const info = new Map();
  for (const n of closed) {
    info.set(n.id, {
      words: contentWords(n.question),
      papers: new Set((n.answers || []).map((a) => a.paper_id)),
      parents: new Set(n.parent_ids)
    });
  }
  const pairKeys = new Set();
  const pairs = [];
  for (const a of closed) {
    const ai = info.get(a.id);
    const scored = [];
    for (const b of closed) {
      if (b.id === a.id) continue;
      const bi = info.get(b.id);
      // Different parent goal: the two share no parent.
      if ([...ai.parents].some((p) => bi.parents.has(p))) continue;
      // Different paper: their answer papers are disjoint.
      if ([...ai.papers].some((p) => bi.papers.has(p))) continue;
      const j = jaccard(ai.words, bi.words);
      if (j < MIN_JACCARD) continue;
      scored.push({ b, j });
    }
    scored.sort((x, y) => y.j - x.j || x.b.id.localeCompare(y.b.id));
    for (const { b } of scored.slice(0, TOP_PER_QUESTION)) {
      const key = [a.id, b.id].sort().join('|');
      if (pairKeys.has(key)) continue;
      pairKeys.add(key);
      pairs.push({ key, aId: a.id, bId: b.id });
    }
  }
  return pairs;
}

// The id chain from a node's first parent up to its root (goals only), excluding
// the node itself.
function ancestorChain(graph, id) {
  const out = [];
  const seen = new Set();
  const start = getNode(graph, id);
  let cur = start && start.parent_ids[0] ? getNode(graph, start.parent_ids[0]) : null;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur.id);
    cur = cur.parent_ids[0] ? getNode(graph, cur.parent_ids[0]) : null;
  }
  return out;
}

// The earlier of two closed questions, by earliest answer month (ties to the
// first id).
function earlierOf(graph, aId, bId, paperInfo) {
  const ma = earliestMonth(getNode(graph, aId), paperInfo);
  const mb = earliestMonth(getNode(graph, bId), paperInfo);
  if (ma && mb) return ma <= mb ? aId : bId;
  if (ma) return aId;
  if (mb) return bId;
  return aId;
}

// Where a conflict's gap is placed (SPEC.md "Conflicts across branches > Apply"):
// the lowest goal containing both questions, or — when that goal is the root —
// the earlier question's parent goal. Returns a goal id, or null when neither can
// be found.
export function conflictGoal(graph, aId, bId, paperInfo) {
  const chainA = ancestorChain(graph, aId);
  const setB = new Set(ancestorChain(graph, bId));
  let lca = null;
  for (const id of chainA) {
    if (setB.has(id)) {
      lca = id;
      break;
    }
  }
  const isRoot = (id) => {
    const n = getNode(graph, id);
    return n && (!n.parent_ids || n.parent_ids.length === 0);
  };
  if (lca && !isRoot(lca)) return lca;
  // The common goal is the root (or there is none): fall back to the earlier
  // question's parent goal.
  const earlier = earlierOf(graph, aId, bId, paperInfo);
  const en = getNode(graph, earlier);
  if (en && en.parent_ids[0]) return en.parent_ids[0];
  return lca || null;
}

// A rough cost estimate for the conflict-finding calls (the `--dry-run` figure);
// self-review adds more. Returns 0 when the place model has no price.
function estimateCost(pairCount, price) {
  if (!price || pairCount === 0) return 0;
  const batches = Math.ceil(pairCount / BATCH);
  const inputTokens = batches * 600 + pairCount * 200;
  const outputTokens = pairCount * 150;
  return (inputTokens / 1e6) * price.input + (outputTokens / 1e6) * price.output;
}

// One prompt block per pair.
function formatPair(ref, a, b, paperInfo) {
  const ea = earliestAnswer(a, paperInfo);
  const eb = earliestAnswer(b, paperInfo);
  return [
    `ref: ${ref}`,
    `A (${a.id}): ${a.question}`,
    `  answer: ${ea.answer} [${ea.paper}, ${ea.month || 'date unknown'}]`,
    `B (${b.id}): ${b.question}`,
    `  answer: ${eb.answer} [${eb.paper}, ${eb.month || 'date unknown'}]`
  ].join('\n');
}

// qx conflicts: find pairs of closed questions under different goals whose answers
// conflict on the same comparison, link them, and propose an unresolved-dispute
// gap for each (SPEC.md "Conflicts across branches"). Resumable via
// conflicts_done.json; respects the cost budget. `--dry-run` prints the pair count
// and an estimated cost and makes no model call.
export async function conflictsRun({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console,
  dryRun = false
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const papersState = readPapers(dir);

  const paperInfo = new Map();
  for (const p of papersState.papers) paperInfo.set(p.id, { title: p.title, published: p.published });
  for (const p of graph.papers) if (!paperInfo.has(p.id)) paperInfo.set(p.id, { title: p.title, published: p.published });

  const allPairs = computeConflictPairs(graph);

  // The dry run needs no provider (no API key): report the pair count and a rough
  // cost from the place model's price, and make no call.
  if (dryRun) {
    const price = (config.prices_usd_per_mtok || {})[config.models.place] || null;
    const est = estimateCost(allPairs.length, price);
    logger.log(`Conflicts (dry run): ${allPairs.length} candidate pair(s) across branches.`);
    logger.log(
      `Estimated conflict-finding cost (place model, ${Math.ceil(allPairs.length / BATCH)} batch(es)): $${est.toFixed(4)}` +
        (price ? '' : ' — no price for the place model, so the cost is unknown') + '.'
    );
    logger.log('Self-review adds further cost. No model call was made.');
    return { dryRun: true, pairs: allPairs.length, estimated_cost_usd: est };
  }

  const { graph: graphPath, notes: notesPath, conflictsDone: conflictsDonePath, usage: usagePath } = runPaths(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const notes = readNotes(dir);
  const done = new Set(readConflictsDone(dir));
  const pairs = allPairs.filter((p) => !done.has(p.key));
  const { text: template } = loadPromptByName('conflicts');

  let examined = 0;
  let proposed = 0; // conflict verdicts from the model (same_comparison, relation=conflict)
  let linked = 0; // accepted conflicts recorded on both nodes
  let gapsAdded = 0;
  let rejected = 0;
  const rejectedByTest = {};
  const changedGoals = new Set();

  const persist = () => {
    writeJsonAtomic(graphPath, graph);
    writeJsonAtomic(conflictsDonePath, [...done]);
  };
  const rejectCount = (test) => {
    rejectedByTest[test || 'unspecified'] = (rejectedByTest[test || 'unspecified'] || 0) + 1;
    rejected += 1;
  };

  try {
    for (let i = 0; i < pairs.length; i += BATCH) {
      const batch = pairs.slice(i, i + BATCH);
      const refOf = new Map();
      const pairsText = batch
        .map((p, idx) => {
          const ref = `P${idx}`;
          refOf.set(ref, p);
          return formatPair(ref, getNode(graph, p.aId), getNode(graph, p.bId), paperInfo);
        })
        .join('\n\n');
      const prompt = fillPlaceholders(template, { PAIRS: pairsText });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'conflicts',
        id: `batch-${i / BATCH}`,
        maxCostUsd: config.budgets.max_cost_usd,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'conflicts'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Conflicts batch at ${i} failed after retry: ${result.errors.join('; ')}`);
        continue; // leave this batch's pairs undone so a rerun retries them
      }
      const verdictByRef = new Map((result.record.verdicts || []).map((v) => [v.ref, v]));

      // Build self-review proposals (a conflict and its gap) for each conflict
      // verdict, and mark every pair in the batch done.
      const reviewProps = [];
      const ctxByRef = new Map();
      for (const [ref, pair] of refOf) {
        examined += 1;
        done.add(pair.key);
        const v = verdictByRef.get(ref);
        if (!v || !(v.same_comparison && v.relation === 'conflict' && v.gap)) continue;
        proposed += 1;
        const goalId = conflictGoal(graph, pair.aId, pair.bId, paperInfo);
        if (!goalId) {
          logger.error(`Conflicts: no goal found to place the gap for ${pair.aId} vs ${pair.bId}; skipping.`);
          continue;
        }
        const a = getNode(graph, pair.aId);
        const b = getNode(graph, pair.bId);
        const ea = earliestAnswer(a, paperInfo);
        const eb = earliestAnswer(b, paperInfo);
        reviewProps.push({
          ref: `CF_${ref}`,
          kind: 'conflict',
          parentId: goalId,
          question: v.statement || 'conflict',
          conflict: {
            statement: v.statement,
            a: { id: a.id, question: a.question, answer: ea.answer, paper: ea.paper, date: ea.month },
            b: { id: b.id, question: b.question, answer: eb.answer, paper: eb.paper, date: eb.month }
          }
        });
        reviewProps.push({
          ref: `GAP_${ref}`,
          kind: 'gap',
          parentId: goalId,
          question: v.gap.question,
          gapType: 'unresolved_dispute',
          grounds: [pair.aId, pair.bId],
          relation: v.gap.relation
        });
        ctxByRef.set(ref, { pair, verdict: v, goalId });
      }

      if (reviewProps.length) {
        const verdicts2 = await reviewProposals({
          graph,
          config,
          providerConfig: judgeProvider,
          proposals: reviewProps,
          usagePath,
          fetchImpl,
          callModelImpl,
          now,
          notes
        });
        const vByRef = new Map(verdicts2.map((v) => [v.ref, v]));
        for (const [ref, ctx] of ctxByRef) {
          const { pair, verdict, goalId } = ctx;
          const cfV = vByRef.get(`CF_${ref}`);
          const gapV = vByRef.get(`GAP_${ref}`);
          const conflictAccepted = cfV && cfV.verdict === 'accept';
          if (conflictAccepted) {
            linkConflict(graph, pair.aId, pair.bId, verdict.statement, { step: 'conflicts', reason: verdict.statement });
            linked += 1;
          } else if (cfV) {
            recordRejection(graph, {
              proposedQuestion: verdict.statement,
              failedTest: cfV.failed_test,
              tests: cfV.tests,
              reason: cfV.reason,
              nodeIds: [pair.aId, pair.bId],
              step: 'conflicts',
              category: 'generated_gap'
            });
            rejectCount(cfV.failed_test);
          }
          // The gap is placed only when both the conflict and the gap are accepted.
          const gapAccepted = gapV && gapV.verdict === 'accept';
          if (conflictAccepted && gapAccepted) {
            addGap(
              graph,
              {
                question: verdict.gap.question,
                parentIds: [goalId],
                origin: 'generated',
                rationale: verdict.gap.relation || verdict.gap.question,
                relation: verdict.gap.relation,
                gapType: 'unresolved_dispute',
                grounds: [pair.aId, pair.bId],
                review: { verdict: 'machine_accepted', tests: gapV.tests || [], reason: gapV.reason }
              },
              { step: 'conflicts', reason: 'Unresolved-dispute gap from a cross-branch conflict.' }
            );
            gapsAdded += 1;
            changedGoals.add(goalId);
          } else if (gapV && gapV.verdict !== 'accept') {
            recordRejection(graph, {
              proposedQuestion: verdict.gap.question,
              failedTest: gapV.failed_test,
              tests: gapV.tests,
              reason: gapV.reason,
              nodeIds: [goalId],
              step: 'conflicts',
              category: 'generated_gap'
            });
            rejectCount(gapV.failed_test);
          }
        }
      }
      persist();
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      persist();
      flagChangedGoals(notes, changedGoals, notesPath);
      logger.error(err.message);
      return { stopped: true, examined, proposed, linked, gaps: gapsAdded, rejected, rejected_by_test: rejectedByTest, graph };
    }
    throw err;
  }

  persist();
  flagChangedGoals(notes, changedGoals, notesPath);
  logger.log(
    `Conflicts: examined ${examined} pair(s), ${proposed} proposed conflict(s), linked ${linked}, ` +
      `gaps ${gapsAdded}, rejected ${rejected}.`
  );
  return { stopped: false, examined, proposed, linked, gaps: gapsAdded, rejected, rejected_by_test: rejectedByTest, graph };
}

// Flag the notes of every goal that gained a conflict gap for refresh, then
// persist. Goals without a note are stale anyway and need no mark.
function flagChangedGoals(notes, changedGoals, notesPath) {
  let touched = false;
  for (const id of changedGoals) {
    if (notes[id]) {
      notes[id].needs_refresh = true;
      touched = true;
    }
  }
  if (touched) writeJsonAtomic(notesPath, notes);
}
