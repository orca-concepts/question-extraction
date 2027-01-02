import { createHash } from 'node:crypto';
import { readConfig, readGraph, readPapers, readNotes, readConflictsDone, readCompareTags, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, addGap, linkRelation, recordRejection } from './graph.js';
import { reviewProposals } from './review.js';
import { readRunChoices } from './choices.js';
import { contentWords } from './match.js';
import { violatesWriting } from './gaps.js';
import { QxError } from './errors.js';

export const BATCH = 8; // pairs per relation-finding call
const TAG_BATCH = 20; // closed questions per comparison-tagging call
const TOP_PER_QUESTION = 8; // at most eight candidates per closed question
const MIN_JACCARD = 0.25; // minimum question+answer word overlap for the word route
const MAX_QUESTION_CHARS = 250; // the Orca storage limit, kept for gap questions

// The gap type each recordable relation proposes (SPEC.md "Relations across
// branches"; the gap-type table).
const GAP_TYPE = {
  conflict: 'unresolved_dispute',
  qualifies: 'qualified_result',
  scope_gap: 'untested_bridge'
};
const RECORDABLE = new Set(['conflict', 'qualifies', 'scope_gap']);

// A short, stable hash of a question's text, so cached comparison tags are reused
// only while the question is unchanged (SPEC.md "Conflicts across branches").
function hashQuestion(q) {
  return createHash('sha1').update(String(q || '')).digest('hex').slice(0, 16);
}

// Normalize a tagged object for matching: lowercase, trim, collapse whitespace,
// and strip a trailing plural "s" from each word longer than three letters (so
// "transcoders" and "transcoder" match, and "mlp" is left alone).
export function normalizeObject(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    .join(' ');
}

// The content words of a closed question's question and answer texts together
// (the word route; SPEC.md "Conflicts across branches > Candidates").
function contentTextWords(node) {
  const text = `${node.question} ${(node.answers || []).map((a) => a.answer).join(' ')}`;
  return contentWords(text);
}

// The number of shared members of two sets.
function sharedCount(a, b) {
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n;
}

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
// candidates come by two routes — a tag route (share >= 1 object and >= 1
// criterion, or >= 2 objects) and a word route (Jaccard >= 0.25 on the content
// words of question + answer text). Either way the two must sit under a different
// parent goal and come from a different paper; each pair is scored (2 x shared
// objects + shared criteria + word Jaccard) and each question keeps its top eight.
// Pairs are unordered and deduped. `tagsById` maps a node id to
// { objects: Set, criteria: Set } (empty when a question has no tags yet).
// Returns [{ key, aId, bId }].
export function computeConflictPairs(graph, tagsById = new Map()) {
  const closed = graph.nodes.filter(
    (n) => n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0
  );
  const asSet = (x) => (x instanceof Set ? x : new Set(x || []));
  const info = new Map();
  for (const n of closed) {
    const t = tagsById.get(n.id) || {};
    info.set(n.id, {
      words: contentTextWords(n),
      papers: new Set((n.answers || []).map((a) => a.paper_id)),
      parents: new Set(n.parent_ids),
      objects: asSet(t.objects),
      criteria: asSet(t.criteria)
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
      const sharedObjects = sharedCount(ai.objects, bi.objects);
      const sharedCriteria = sharedCount(ai.criteria, bi.criteria);
      const j = jaccard(ai.words, bi.words);
      const tagRoute = (sharedObjects >= 1 && sharedCriteria >= 1) || sharedObjects >= 2;
      const wordRoute = j >= MIN_JACCARD;
      if (!tagRoute && !wordRoute) continue;
      const score = 2 * sharedObjects + sharedCriteria + j;
      scored.push({ b, score });
    }
    scored.sort((x, y) => y.score - x.score || x.b.id.localeCompare(y.b.id));
    for (const { b } of scored.slice(0, TOP_PER_QUESTION)) {
      const key = [a.id, b.id].sort().join('|');
      if (pairKeys.has(key)) continue;
      pairKeys.add(key);
      pairs.push({ key, aId: a.id, bId: b.id });
    }
  }
  return pairs;
}

// Tag every active closed question that is not already tagged (or whose question
// text has changed) with what it compares, caching the result in compare_tags.json
// (SPEC.md "Conflicts across branches > Candidates"; Q2b). One `verify`-model call
// per batch of 20 questions. Returns the tagsById map for computeConflictPairs.
// Throws BudgetReachedError up to the caller.
//
// `budget` (Phase Y5): `undefined` uses the run's lifetime `budgets.max_cost_usd`
// (as `qx conflicts` always has); an update's `{ updateNumber, maxCostUsd }` makes
// the limit that update's own, counting only that update's usage lines (the trap:
// this run has passed its lifetime limit, so without the update's budget every
// call would stop at once); `null` imposes no internal limit (the caller — `qx
// measured` — limits itself). `step` labels the usage lines.
export async function ensureTags({ graph, config, dir, env, fetchImpl, callModelImpl, now, logger, budget, step = 'conflicts' }) {
  const { compareTags: tagsPath, usage: usagePath } = runPaths(dir);
  const resolved =
    budget === undefined
      ? { maxCostUsd: config.budgets ? config.budgets.max_cost_usd : null, updateNumber: null }
      : budget === null
        ? { maxCostUsd: null, updateNumber: null }
        : resolveBudget(config, budget);
  const cache = readCompareTags(dir);
  const closed = graph.nodes.filter(
    (n) => n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0
  );
  const need = closed.filter((n) => {
    const c = cache[n.id];
    return !c || c.hash !== hashQuestion(n.question);
  });

  if (need.length) {
    const tagProvider = getRunProviderConfig(env, config.models.verify || config.models.place);
    const { text: template } = loadPromptByName('compare-tags');
    for (let i = 0; i < need.length; i += TAG_BATCH) {
      const batch = need.slice(i, i + TAG_BATCH);
      const refOf = new Map();
      const questionsText = batch
        .map((n, idx) => {
          const ref = `Q${idx}`;
          refOf.set(ref, n);
          return `ref: ${ref}\nquestion: ${n.question}`;
        })
        .join('\n\n');
      const prompt = fillPlaceholders(template, { QUESTIONS: questionsText });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step,
        id: `tags-${i / TAG_BATCH}`,
        maxCostUsd: resolved.maxCostUsd,
        updateNumber: resolved.updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: tagProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'compare-tags'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Comparison tagging batch at ${i} failed after retry: ${result.errors.join('; ')}`);
        continue; // leave these untagged; the word route still applies, and a rerun retries
      }
      const byRef = new Map((result.record.tags || []).map((t) => [t.ref, t]));
      for (const [ref, n] of refOf) {
        const t = byRef.get(ref);
        if (!t) continue;
        cache[n.id] = {
          hash: hashQuestion(n.question),
          objects: [...new Set((t.objects || []).map(normalizeObject).filter(Boolean))],
          criteria: [...new Set(t.criteria || [])]
        };
      }
      writeJsonAtomic(tagsPath, cache);
    }
  }

  const tagsById = new Map();
  for (const n of closed) {
    const c = cache[n.id];
    if (c) tagsById.set(n.id, { objects: new Set(c.objects || []), criteria: new Set(c.criteria || []) });
  }
  return tagsById;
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

// The goals a relation's gap may be placed under (SPEC.md "Relations across
// branches > Proposal"): the parent goal of either question, or their lowest
// common goal when that is not the root. Returns a Set of goal ids.
export function allowedGoals(graph, aId, bId, paperInfo) {
  const goals = new Set();
  const a = getNode(graph, aId);
  const b = getNode(graph, bId);
  if (a && a.parent_ids[0]) goals.add(a.parent_ids[0]);
  if (b && b.parent_ids[0]) goals.add(b.parent_ids[0]);
  const chainA = ancestorChain(graph, aId);
  const setB = new Set(ancestorChain(graph, bId));
  for (const id of chainA) {
    if (setB.has(id)) {
      const n = getNode(graph, id);
      if (n && n.parent_ids && n.parent_ids.length) goals.add(id); // lca, when it is not a root
      break;
    }
  }
  return goals;
}

// A rough cost estimate for the conflict-checking calls (the `--dry-run` figure);
// self-review adds more. Returns 0 when the place model has no price.
function estimateCost(pairCount, price) {
  if (!price || pairCount === 0) return 0;
  const batches = Math.ceil(pairCount / BATCH);
  const inputTokens = batches * 600 + pairCount * 200;
  const outputTokens = pairCount * 150;
  return (inputTokens / 1e6) * price.input + (outputTokens / 1e6) * price.output;
}

// A rough cost estimate for the comparison-tagging calls (the `--dry-run` figure
// when some questions still need tags). Returns 0 when the verify model has no price.
function estimateTagCost(needCount, price) {
  if (!price || needCount === 0) return 0;
  const batches = Math.ceil(needCount / TAG_BATCH);
  const inputTokens = batches * 400 + needCount * 60;
  const outputTokens = needCount * 40;
  return (inputTokens / 1e6) * price.input + (outputTokens / 1e6) * price.output;
}

// One prompt block per pair: both questions with answers/papers/dates, and the
// allowed goal ids the gap may be placed under.
export function formatPair(graph, ref, a, b, paperInfo) {
  const ea = earliestAnswer(a, paperInfo);
  const eb = earliestAnswer(b, paperInfo);
  const goals = [...allowedGoals(graph, a.id, b.id, paperInfo)].map((id) => {
    const g = getNode(graph, id);
    return `    (${id}) ${g ? g.question : '(unknown goal)'}`;
  });
  return [
    `ref: ${ref}`,
    `A (${a.id}): ${a.question}`,
    `  answer: ${ea.answer} [${ea.paper}, ${ea.month || 'date unknown'}]`,
    `B (${b.id}): ${b.question}`,
    `  answer: ${eb.answer} [${eb.paper}, ${eb.month || 'date unknown'}]`,
    '  allowed goal ids for the gap:',
    ...goals
  ].join('\n');
}

// qx conflicts: tag what each closed question compares, find pairs of closed
// questions under different goals whose answers relate (conflict, qualification or
// scope gap), link them, and propose a gap for each (SPEC.md "Relations across
// branches"). Comparison tags are cached in compare_tags.json; resumable via
// conflicts_done.json (`recheck` ignores it, still reusing the tags); respects the
// cost budget. `--dry-run` prints the number of questions still needing tags (and
// the tagging cost), or — once all are tagged — the candidate pair count and the
// checking cost, and makes no model call.
export async function conflictsRun({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console,
  dryRun = false,
  recheck = false
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const papersState = readPapers(dir);
  const choices = readRunChoices(dir);

  const paperInfo = new Map();
  for (const p of papersState.papers) paperInfo.set(p.id, { title: p.title, published: p.published });
  for (const p of graph.papers) if (!paperInfo.has(p.id)) paperInfo.set(p.id, { title: p.title, published: p.published });

  // The dry run needs no provider (no API key). If any closed question still needs
  // comparison tags, report that count and an estimated tagging cost; once every
  // question is tagged, report the candidate pair count and an estimated checking
  // cost. No model call either way (SPEC.md "Conflicts across branches").
  if (dryRun) {
    const cache = readCompareTags(dir);
    const closed = graph.nodes.filter(
      (n) => n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0
    );
    const need = closed.filter((n) => {
      const c = cache[n.id];
      return !c || c.hash !== hashQuestion(n.question);
    });
    if (need.length) {
      const price = (config.prices_usd_per_mtok || {})[config.models.verify || config.models.place] || null;
      const est = estimateTagCost(need.length, price);
      logger.log(`Conflicts (dry run): ${need.length} of ${closed.length} closed question(s) still need comparison tags.`);
      logger.log(
        `Estimated tagging cost (verify model, ${Math.ceil(need.length / TAG_BATCH)} batch(es)): $${est.toFixed(4)}` +
          (price ? '' : ' — no price for the verify model, so the cost is unknown') + '.'
      );
      logger.log('Run "qx conflicts" to tag them, then rerun --dry-run for the pair count. No model call was made.');
      return { dryRun: true, need_tags: need.length, closed: closed.length, estimated_tag_cost_usd: est };
    }
    const tagsById = new Map();
    for (const n of closed) {
      const c = cache[n.id];
      if (c) tagsById.set(n.id, { objects: new Set(c.objects || []), criteria: new Set(c.criteria || []) });
    }
    const allPairs = computeConflictPairs(graph, tagsById);
    // Pairs still to examine: those not yet examined under the current prompt
    // version (Q2d). --recheck re-examines every pair regardless.
    const { version: promptVersion } = loadPromptByName('conflicts');
    const doneMap = readConflictsDone(dir);
    const remaining = recheck ? allPairs : allPairs.filter((p) => doneMap[p.key] !== promptVersion);
    const price = (config.prices_usd_per_mtok || {})[config.models.place] || null;
    const est = estimateCost(remaining.length, price);
    logger.log(
      `Conflicts (dry run): every closed question is tagged; ${remaining.length} of ${allPairs.length} ` +
        `candidate pair(s) still to examine under conflicts prompt ${promptVersion}${recheck ? ' (--recheck: all pairs)' : ''}.`
    );
    logger.log(
      `Estimated checking cost (place model, ${Math.ceil(remaining.length / BATCH)} batch(es)): $${est.toFixed(4)}` +
        (price ? '' : ' — no price for the place model, so the cost is unknown') + '.'
    );
    logger.log('Self-review adds further cost. No model call was made.');
    return { dryRun: true, need_tags: 0, pairs: remaining.length, total_pairs: allPairs.length, estimated_cost_usd: est };
  }

  const { graph: graphPath, notes: notesPath, conflictsDone: conflictsDonePath, usage: usagePath } = runPaths(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const notes = readNotes(dir);
  const { text: template, version: promptVersion } = loadPromptByName('conflicts', { choices });
  // conflicts_done maps pair key -> the prompt version it was examined under (Q2d).
  // A plain run skips a pair only if it was examined under the CURRENT version, so
  // it re-examines pairs seen under an older prompt; --recheck re-examines all.
  const doneMap = readConflictsDone(dir);
  const alreadyDone = (key) => !recheck && doneMap[key] === promptVersion;

  let examined = 0;
  let proposed = 0; // recordable relation verdicts from the model (conflict/qualifies/scope_gap)
  let linked = 0; // accepted relations recorded on both nodes
  let gapsAdded = 0;
  let rejected = 0;
  const rejectedByTest = {};
  const byRelation = { conflict: 0, qualifies: 0, scope_gap: 0 };
  const changedGoals = new Set();

  const persist = () => {
    writeJsonAtomic(graphPath, graph);
    writeJsonAtomic(conflictsDonePath, doneMap);
  };
  const rejectCount = (test) => {
    rejectedByTest[test || 'unspecified'] = (rejectedByTest[test || 'unspecified'] || 0) + 1;
    rejected += 1;
  };

  let pairs = [];
  try {
    // Tag every closed question (reusing the cache), then compute candidate pairs
    // by the tag and word routes, skipping pairs already processed.
    const tagsById = await ensureTags({ graph, config, dir, env, fetchImpl, callModelImpl, now, logger });
    pairs = computeConflictPairs(graph, tagsById).filter((p) => !alreadyDone(p.key));

    for (let i = 0; i < pairs.length; i += BATCH) {
      const batch = pairs.slice(i, i + BATCH);
      const refOf = new Map();
      const pairsText = batch
        .map((p, idx) => {
          const ref = `P${idx}`;
          refOf.set(ref, p);
          return formatPair(graph, ref, getNode(graph, p.aId), getNode(graph, p.bId), paperInfo);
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

      // Build self-review proposals (a relation and its gap) for each recordable
      // verdict that passes the code checks, and mark every pair in the batch done.
      const reviewProps = [];
      const ctxByRef = new Map();
      for (const [ref, pair] of refOf) {
        examined += 1;
        const v = verdictByRef.get(ref);
        if (!v || !RECORDABLE.has(v.relation)) continue; // agree / unrelated / missing: nothing to record
        proposed += 1;
        const relation = v.relation;
        const a = getNode(graph, pair.aId);
        const b = getNode(graph, pair.bId);
        const preReject = (failedTest, reason, nodeIds = [pair.aId, pair.bId]) => {
          recordRejection(graph, { proposedQuestion: (v.gap && v.gap.question) || v.statement || relation, failedTest, reason, nodeIds, step: 'conflicts', category: 'generated_gap' });
          rejectCount(failedTest);
        };
        // Code checks before review (SPEC.md "Relations across branches > Checks"; Q2c).
        if (!v.gap || !v.gap.question || !v.gap.goal_id) {
          preReject('grounding', 'A recordable relation must propose a gap with a question and a goal_id.');
          continue;
        }
        if (String(v.gap.question).length > MAX_QUESTION_CHARS || violatesWriting(v.gap.question)) {
          preReject('writing', `A gap must be one question in one sentence, at most ${MAX_QUESTION_CHARS} characters.`);
          continue;
        }
        const allowed = allowedGoals(graph, pair.aId, pair.bId, paperInfo);
        if (!allowed.has(v.gap.goal_id)) {
          preReject('fit', `goal_id "${v.gap.goal_id}" is not one of the allowed goals (${[...allowed].join(', ') || 'none'}).`);
          continue;
        }
        if (relation === 'qualifies') {
          // The claimed later paper must be one of the pair and really be later
          // (same month allowed), by publication date.
          if (!v.later_id || (v.later_id !== pair.aId && v.later_id !== pair.bId)) {
            preReject('grounding', 'A qualifies relation must name later_id as one of the pair.');
            continue;
          }
          const otherId = v.later_id === pair.aId ? pair.bId : pair.aId;
          const mLater = earliestMonth(getNode(graph, v.later_id), paperInfo);
          const mOther = earliestMonth(getNode(graph, otherId), paperInfo);
          if (mLater && mOther && mLater < mOther) {
            preReject('grounding', 'The claimed "later" paper is published earlier than the other.');
            continue;
          }
        }
        const goalId = v.gap.goal_id;
        const ea = earliestAnswer(a, paperInfo);
        const eb = earliestAnswer(b, paperInfo);
        reviewProps.push({
          ref: `REL_${ref}`,
          kind: relation,
          parentId: goalId,
          question: v.statement || relation,
          conflict: {
            relation,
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
          gapType: GAP_TYPE[relation],
          grounds: [pair.aId, pair.bId],
          relation: v.statement
        });
        ctxByRef.set(ref, { pair, verdict: v, relation, goalId });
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
          notes,
          choices
        });
        const vByRef = new Map(verdicts2.map((v) => [v.ref, v]));
        for (const [ref, ctx] of ctxByRef) {
          const { pair, verdict, relation, goalId } = ctx;
          const relV = vByRef.get(`REL_${ref}`);
          const gapV = vByRef.get(`GAP_${ref}`);
          const relationAccepted = relV && relV.verdict === 'accept';
          if (relationAccepted) {
            linkRelation(graph, pair.aId, pair.bId, relation, verdict.statement, { step: 'conflicts', reason: verdict.statement });
            linked += 1;
            byRelation[relation] = (byRelation[relation] || 0) + 1;
          } else if (relV) {
            recordRejection(graph, {
              proposedQuestion: verdict.statement,
              failedTest: relV.failed_test,
              tests: relV.tests,
              reason: relV.reason,
              nodeIds: [pair.aId, pair.bId],
              step: 'conflicts',
              category: 'generated_gap'
            });
            rejectCount(relV.failed_test);
          }
          // The gap is placed only when both the relation and the gap are accepted.
          const gapAccepted = gapV && gapV.verdict === 'accept';
          if (relationAccepted && gapAccepted) {
            addGap(
              graph,
              {
                question: verdict.gap.question,
                parentIds: [goalId],
                origin: 'generated',
                rationale: verdict.statement || verdict.gap.question,
                relation: verdict.statement,
                gapType: GAP_TYPE[relation],
                grounds: [pair.aId, pair.bId],
                review: { verdict: 'machine_accepted', tests: gapV.tests || [], reason: gapV.reason }
              },
              { step: 'conflicts', reason: `${relation} gap from a cross-branch relation.` }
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
      // The batch is applied: mark every pair in it as examined under the current
      // prompt version, then persist. A budget stop or provider error thrown above
      // (during the find call or the review call) skips this, so the in-flight
      // batch stays unmarked and a later run retries it (Q2d).
      for (const pair of batch) doneMap[pair.key] = promptVersion;
      persist();
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      persist();
      flagChangedGoals(notes, changedGoals, notesPath);
      logger.error(err.message);
      return { stopped: true, examined, proposed, linked, gaps: gapsAdded, rejected, rejected_by_test: rejectedByTest, by_relation: byRelation, graph };
    }
    throw err;
  }

  persist();
  flagChangedGoals(notes, changedGoals, notesPath);
  logger.log(
    `Conflicts: examined ${examined} pair(s), ${proposed} proposed relation(s), linked ${linked} ` +
      `(conflict ${byRelation.conflict}, qualifies ${byRelation.qualifies}, scope_gap ${byRelation.scope_gap}), ` +
      `gaps ${gapsAdded}, rejected ${rejected}.`
  );
  return { stopped: false, examined, proposed, linked, gaps: gapsAdded, rejected, rejected_by_test: rejectedByTest, by_relation: byRelation, graph };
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
