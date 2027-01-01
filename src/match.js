import { existsSync } from 'node:fs';
import { readConfig, readGraph, readPapers, readNotes, readMatchDone, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, move, placedByPerson } from './graph.js';
import { reviewProposals } from './review.js';
import { readRunChoices } from './choices.js';
import { QxError } from './errors.js';

const MAX_CANDIDATES = 40;

// Common words of four or more letters that carry no topic content, removed before
// counting shared content words (SPEC.md "Matching raised questions to later
// answers > Candidates"; words under four letters are dropped by length alone).
const STOPWORDS = new Set([
  'this', 'that', 'these', 'those', 'their', 'them', 'they', 'then', 'than', 'with', 'from', 'into',
  'what', 'when', 'which', 'whether', 'while', 'where', 'does', 'done', 'such', 'some', 'same', 'more',
  'most', 'much', 'many', 'have', 'been', 'being', 'were', 'will', 'would', 'could', 'should', 'also',
  'only', 'over', 'under', 'between', 'across', 'about', 'after', 'before', 'using', 'used', 'based',
  'toward', 'towards', 'within', 'without', 'through', 'both', 'each', 'other', 'another', 'whose',
  'here', 'there', 'however', 'because', 'therefore', 'thus', 'hence', 'given', 'onto', 'upon'
]);

// The content words of a text: lowercased, non-letters stripped, stop words and
// words shorter than four letters removed.
export function contentWords(text) {
  const out = new Set();
  for (const w of String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)) {
    if (w.length >= 4 && !STOPWORDS.has(w)) out.add(w);
  }
  return out;
}

const sharedCount = (words, text) => {
  const b = contentWords(text);
  let n = 0;
  for (const w of words) if (b.has(w)) n += 1;
  return n;
};

const monthOf = (published) => {
  const m = /^(\d{4})-(\d{2})/.exec(String(published || ''));
  return m ? `${m[1]}-${m[2]}` : null;
};

const monthsBetween = (fromMonth, toMonth) => {
  const [y1, m1] = fromMonth.split('-').map(Number);
  const [y2, m2] = toMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

// The active closed nodes anywhere beneath an open node (walking open children).
function closedDescendants(graph, rootId, seen = new Set(), out = new Set()) {
  if (seen.has(rootId)) return out;
  seen.add(rootId);
  for (const k of childrenOf(graph, rootId)) {
    if (k.kind === 'closed') out.add(k.id);
    else closedDescendants(graph, k.id, seen, out);
  }
  return out;
}

// The earliest-published answer on a closed node (its answer text, paper id and
// month), ignoring answers whose paper has no known date; null if none is dated.
function earliestAnswer(node, paperInfo) {
  let best = null;
  for (const a of node.answers || []) {
    const month = monthOf((paperInfo.get(a.paper_id) || {}).published);
    if (!month) continue;
    if (!best || month < best.month) best = { answer: a.answer, paperId: a.paper_id, month };
  }
  return best;
}

// The id chain from a node up to its root (following the first parent), including
// the node itself.
function ancestorsOf(graph, id) {
  const out = [];
  const seen = new Set();
  let cur = getNode(graph, id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur.id);
    cur = cur.parent_ids[0] ? getNode(graph, cur.parent_ids[0]) : null;
  }
  return out;
}

// The candidate closed questions for one raised question (SPEC.md "Candidates"):
// active closed nodes in the raised question's parent-goal subtree, excluding the
// raised question's own subtree, whose earliest answer is from another paper
// published in the raising paper's month or later. Over 40, the 40 sharing the
// most content words with the raised question are kept. Each candidate carries its
// earliest answer for display.
// `restrictIds` (Phase R8): in an update, an already-examined raised question is
// re-matched only against closed questions added in this update, so a new answer
// can reach an old raised question without re-running the whole match. When null,
// every eligible candidate is considered, as before.
export function computeCandidates(graph, raised, raisingId, raisingMonth, paperInfo, restrictIds = null) {
  const parentId = raised.parent_ids[0];
  if (!parentId) return [];
  const exclude = closedDescendants(graph, raised.id);
  exclude.add(raised.id);
  const cands = [];
  for (const id of closedDescendants(graph, parentId)) {
    if (exclude.has(id)) continue;
    if (restrictIds && !restrictIds.has(id)) continue;
    const node = getNode(graph, id);
    if (!node || node.status !== 'active' || node.kind !== 'closed') continue;
    if (placedByPerson(node)) continue; // it stays where a person put it (AA3)
    const ea = earliestAnswer(node, paperInfo);
    if (!ea) continue;
    if (ea.paperId === raisingId) continue;
    if (ea.month < raisingMonth) continue;
    cands.push({ node, earliest: ea });
  }
  if (cands.length > MAX_CANDIDATES) {
    const rw = contentWords(raised.question);
    cands.sort((a, b) => sharedCount(rw, b.node.question) - sharedCount(rw, a.node.question) || a.node.id.localeCompare(b.node.id));
    return cands.slice(0, MAX_CANDIDATES);
  }
  return cands;
}

// qx match: move closed questions from later papers beneath the open questions a
// paper raised, where they answer them (SPEC.md "Matching raised questions to
// later answers"). Resumable via match_done.json; respects the cost budget.
export async function matchRun({ dir, env = process.env, budget, donePath = null, newNodeIds = null, onlyRaisedIds = null, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, notes: notesPath, matchDone: matchDonePath, usage: usagePath } = runPaths(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const choices = readRunChoices(dir);
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);
  // In an update (Phase R8), re-examine every raised question — including ones the
  // base run already matched — but only against closed questions added in this
  // update; resume is tracked in the update's own done file (`donePath`). A raised
  // question new in this update is matched against all candidates, as before.
  const effectiveDonePath = donePath || matchDonePath;
  const updateMode = Array.isArray(newNodeIds);
  const newSet = updateMode ? new Set(newNodeIds) : null;
  // Consolidation (Phase T3.6) re-matches only the raised questions that came from
  // the late papers being handled, against all candidates, ignoring the base run's
  // match_done.json (resume uses the consolidation's own done file).
  const consolidateMode = Array.isArray(onlyRaisedIds);
  const onlyRaisedSet = consolidateMode ? new Set(onlyRaisedIds) : null;
  const notes = readNotes(dir);
  const papersState = readPapers(dir);

  // Paper id -> { title, published }: papers.json is authoritative, with the
  // graph's own paper records as a fallback.
  const paperInfo = new Map();
  for (const p of papersState.papers) paperInfo.set(p.id, { title: p.title, published: p.published });
  for (const p of graph.papers) if (!paperInfo.has(p.id)) paperInfo.set(p.id, { title: p.title, published: p.published });

  const usesDoneFile = updateMode || consolidateMode;
  const done = new Set(
    usesDoneFile
      ? (existsSync(effectiveDonePath) ? (Array.isArray(readJson(effectiveDonePath)) ? readJson(effectiveDonePath) : []) : [])
      : readMatchDone(dir)
  );
  const raisingDateOf = (n) => monthOf((paperInfo.get(n.sources && n.sources[0] && n.sources[0].source_id) || {}).published) || '9999-99';
  const raised = graph.nodes
    .filter(
      (n) =>
        n.status === 'active' &&
        n.kind === 'open' &&
        n.origin === 'stated_in_paper' &&
        !done.has(n.id) &&
        (!consolidateMode || onlyRaisedSet.has(n.id))
    )
    .sort((a, b) => raisingDateOf(a).localeCompare(raisingDateOf(b)) || a.id.localeCompare(b.id));

  const { text: template } = loadPromptByName('match', { choices });
  let examined = 0;
  let skipped = 0;
  let matched = 0;
  let proposed = 0;
  let accepted = 0;
  const rejectedByTest = {};
  const changedGoals = new Set();

  const persist = () => {
    writeJsonAtomic(graphPath, graph);
    writeJsonAtomic(effectiveDonePath, [...done]);
  };

  try {
    // Phase 1: ask the model for the matches of each raised question with candidates.
    const perRaised = [];
    for (const r of raised) {
      examined += 1;
      const raisingId = (r.sources && r.sources[0] && r.sources[0].source_id) || null;
      const raisingInfo = raisingId ? paperInfo.get(raisingId) : null;
      const raisingMonth = monthOf(raisingInfo && raisingInfo.published);
      if (!raisingId || !raisingMonth) {
        done.add(r.id);
        skipped += 1;
        logger.error(`Match ${r.id}: the raising paper or its date is unknown; skipping.`);
        continue;
      }
      // A pre-existing raised question is restricted to this update's new closed
      // questions; a raised question new in this update sees all candidates (R8).
      const restrict = updateMode && !newSet.has(r.id) ? newSet : null;
      const cands = computeCandidates(graph, r, raisingId, raisingMonth, paperInfo, restrict);
      if (cands.length === 0) {
        done.add(r.id);
        skipped += 1;
        continue;
      }
      const candById = new Map(cands.map((c) => [c.node.id, c]));
      const candidatesText = cands
        .map((c) => `(${c.node.id}) ${c.node.question} — ${c.earliest.answer} [${c.earliest.paperId}, ${c.earliest.month}]`)
        .join('\n');
      const prompt = fillPlaceholders(template, {
        RAISED_QUESTION: r.question,
        RAISING_PAPER: `${(raisingInfo && raisingInfo.title) || raisingId} (${raisingMonth})`,
        CANDIDATES: candidatesText
      });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'match',
        id: r.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'match'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Match call for ${r.id} failed after retry: ${result.errors.join('; ')}`);
        continue; // leave undone so a rerun retries it
      }
      perRaised.push({ raised: r, raisingId, raisingTitle: (raisingInfo && raisingInfo.title) || raisingId, raisingDate: raisingMonth, candById, proposed: result.record.matches || [] });
    }

    // Phase 2: a candidate matched to several raised questions keeps the closest
    // match (full over partial, ties to the earliest raised question); invalid ids
    // (not a candidate of that raised question) are dropped as `shape`.
    const rank = { full: 2, partial: 1 };
    const flat = [];
    for (const e of perRaised) {
      for (const m of e.proposed) {
        if (!e.candById.has(m.id)) {
          rejectedByTest.shape = (rejectedByTest.shape || 0) + 1;
          logger.error(`Match ${e.raised.id}: "${m.id}" is not a candidate; dropped (shape).`);
          continue;
        }
        flat.push({ raisedId: e.raised.id, raisingDate: e.raisingDate, candidateId: m.id, relation: m.relation, closeness: m.closeness });
      }
    }
    const winnerByCand = new Map();
    for (const f of flat) {
      const cur = winnerByCand.get(f.candidateId);
      if (!cur) {
        winnerByCand.set(f.candidateId, f);
        continue;
      }
      const better =
        rank[f.closeness] > rank[cur.closeness] ||
        (rank[f.closeness] === rank[cur.closeness] && (f.raisingDate < cur.raisingDate || (f.raisingDate === cur.raisingDate && f.raisedId < cur.raisedId)));
      const loser = better ? cur : f;
      logger.log(`Match: dropped weaker match of ${loser.candidateId} to ${loser.raisedId}.`);
      if (better) winnerByCand.set(f.candidateId, f);
    }
    const survivorsByRaised = new Map();
    for (const f of winnerByCand.values()) {
      if (!survivorsByRaised.has(f.raisedId)) survivorsByRaised.set(f.raisedId, []);
      survivorsByRaised.get(f.raisedId).push(f);
    }

    // Phase 3: self-review the surviving matches per raised question and apply the
    // accepted ones with a move.
    for (const e of perRaised) {
      const survivors = survivorsByRaised.get(e.raised.id) || [];
      if (survivors.length) {
        const proposals = survivors.map((f, i) => {
          const cand = e.candById.get(f.candidateId);
          return {
            ref: `M${i}`,
            kind: 'match',
            question: e.raised.question,
            parentId: e.raised.id,
            relation: f.relation,
            raisedPaper: e.raisingTitle,
            raisedPaperId: e.raisingId,
            raisedDate: e.raisingDate,
            match: { id: cand.node.id, question: cand.node.question, answer: cand.earliest.answer, paper: cand.earliest.paperId, date: cand.earliest.month, relation: f.relation }
          };
        });
        proposed += proposals.length;
        const verdicts = await reviewProposals({
          graph,
          config,
          providerConfig: judgeProvider,
          proposals,
          usagePath,
          fetchImpl,
          callModelImpl,
          now,
          choices,
          budget
        });
        const vByRef = new Map(verdicts.map((v) => [v.ref, v]));
        let acceptedHere = 0;
        proposals.forEach((pr, i) => {
          const v = vByRef.get(`M${i}`);
          if (v && v.verdict === 'accept') {
            const node = getNode(graph, pr.match.id);
            const oldParents = node ? [...node.parent_ids] : [];
            move(graph, pr.match.id, [e.raised.id], { step: 'match', reason: v.reason || `Answers ${e.raised.id}.`, relation: pr.relation });
            accepted += 1;
            acceptedHere += 1;
            for (const op of oldParents) changedGoals.add(op);
            for (const anc of ancestorsOf(graph, e.raised.id)) changedGoals.add(anc);
          } else if (v) {
            rejectedByTest[v.failed_test || 'unspecified'] = (rejectedByTest[v.failed_test || 'unspecified'] || 0) + 1;
          }
        });
        if (acceptedHere) matched += 1;
      }
      done.add(e.raised.id);
      persist();
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      persist();
      flagChangedGoals(notes, changedGoals, notesPath);
      logger.error(err.message);
      return { stopped: true, examined, skipped, matched, proposed, accepted, rejected_by_test: rejectedByTest, graph };
    }
    throw err;
  }

  persist();
  flagChangedGoals(notes, changedGoals, notesPath);
  const rejected = Object.values(rejectedByTest).reduce((a, b) => a + b, 0);
  logger.log(
    `Match: examined ${examined}, skipped ${skipped} without candidates, matched ${matched}; ` +
      `proposed ${proposed}, accepted ${accepted}, rejected ${rejected}.`
  );
  return { stopped: false, examined, skipped, matched, proposed, accepted, rejected_by_test: rejectedByTest, graph };
}

// Flag the notes of every goal whose children changed (old parents and the raised
// questions' ancestors) for refresh, then persist. Goals without a note are stale
// anyway and need no mark.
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
