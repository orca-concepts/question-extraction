import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { matchRun, computeCandidates } from '../src/match.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, addGap, getNode, childrenOf } from '../src/graph.js';
import { loadPromptByName } from '../src/prompts.js';
import { makeRun } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
const ans = (paper, text) => ({ paper_id: paper, answer: text, answer_type: 'direct', evidence_anchor: 'R1' });

function temp() {
  const base = mkdtempSync(join(tmpdir(), 'qx-match-'));
  return { base, dir: join(base, 'run') };
}

function paperInfoFrom(papers) {
  const m = new Map();
  for (const p of papers) m.set(p.id, { title: p.title || p.id, published: p.published });
  return m;
}

// A model that answers the match and self-review prompts. `matches` is an array or
// a function(prompt)->array; `reviews` maps a ref to a verdict (default accept).
function matchModel({ matches = [], reviews = {}, onCall } = {}) {
  return async (_config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Match raised questions')) {
      const list = typeof matches === 'function' ? matches(prompt) : matches;
      return { text: JSON.stringify({ matches: list }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
      return {
        text: JSON.stringify({
          reviews: refs.map((ref) => {
            const v = reviews[ref] || 'accept';
            return { ref, verdict: v, tests: [{ test: 'fit', pass: v === 'accept' }, { test: 'grounding', pass: v === 'accept' }], failed_test: v === 'accept' ? '' : 'grounding', reason: 'r' };
          })
        }),
        usage
      };
    }
    throw new Error(`matchModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
}

test('candidate selection: subtree scope, own subtree, raising paper and earlier papers excluded', () => {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  const o1 = addOpen(g, { question: 'Root?', origin: 'seed_review', rationale: 'r', ideal: 'i', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'Goal A?', parentIds: [o1], origin: 'seed_review', rationale: 'r', ideal: 'i', review }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'Goal B?', parentIds: [o1], origin: 'seed_review', rationale: 'r', ideal: 'i', review }, { step: 'seed' });
  const raised = addGap(g, { question: 'Does the method hold at scale?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'pr', anchor: 'D1' }], rationale: 'r', review }, { step: 'place' });
  const cGood = addClosed(g, { question: 'Does the method hold at 7B?', parentIds: [o2], answers: [ans('pA', 'Yes.')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cEarly = addClosed(g, { question: 'Earlier result', parentIds: [o2], answers: [ans('pOld', 'x')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cRaising = addClosed(g, { question: 'Same paper result', parentIds: [o2], answers: [ans('pr', 'x')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  addClosed(g, { question: 'Sibling goal result', parentIds: [o3], answers: [ans('pB', 'x')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  addClosed(g, { question: 'Own subtree result', parentIds: [raised], answers: [ans('pC', 'x')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const oNest = addOpen(g, { question: 'Nested goal?', parentIds: [o2], origin: 'seed_review', rationale: 'r', ideal: 'i', review }, { step: 'seed' });
  const cNested = addClosed(g, { question: 'Nested closed result', parentIds: [oNest], answers: [ans('pD', 'y')], origin: 'extracted', rationale: 'r' }, { step: 'place' });

  const info = paperInfoFrom([
    { id: 'pr', published: '2025-01-01' },
    { id: 'pA', published: '2025-03-01' },
    { id: 'pOld', published: '2024-12-01' },
    { id: 'pB', published: '2025-04-01' },
    { id: 'pC', published: '2025-05-01' },
    { id: 'pD', published: '2025-04-01' }
  ]);
  const cands = computeCandidates(g, getNode(g, raised), 'pr', '2025-01', info).map((c) => c.node.id).sort();
  assert.deepEqual(cands, [cGood, cNested].sort());
  assert.ok(!cands.includes(cEarly) && !cands.includes(cRaising));
});

test('candidate selection caps at 40 by shared content words', () => {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 80, max_depth: 5 } });
  const o1 = addOpen(g, { question: 'Root?', origin: 'seed_review', rationale: 'r', ideal: 'i', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'Goal?', parentIds: [o1], origin: 'seed_review', rationale: 'r', ideal: 'i', review }, { step: 'seed' });
  const raised = addGap(g, { question: 'Does sparse autoencoder scaling hold reliably?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'pr', anchor: 'D1' }], rationale: 'r', review }, { step: 'place' });
  const papers = [{ id: 'pr', published: '2025-01-01' }];
  // 40 candidates that share "autoencoder" with the raised question...
  for (let i = 0; i < 40; i++) {
    const pid = `q${i}`;
    papers.push({ id: pid, published: '2025-06-01' });
    addClosed(g, { question: `autoencoder measurement number ${i}?`, parentIds: [o2], answers: [ans(pid, 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  }
  // ...and one that shares nothing, which the 40-cap should drop.
  papers.push({ id: 'qz', published: '2025-06-01' });
  const unrelated = addClosed(g, { question: 'Quantum teleportation photon fidelity?', parentIds: [o2], answers: [ans('qz', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });

  const cands = computeCandidates(g, getNode(g, raised), 'pr', '2025-01', paperInfoFrom(papers)).map((c) => c.node.id);
  assert.equal(cands.length, 40);
  assert.ok(!cands.includes(unrelated), 'the no-overlap candidate is dropped by the word-overlap cap');
});

// Build a run with one raised question (oR under o2) and candidate closed nodes.
// Returns the ids and paths.
function setupRun(dir, { papers, buildExtra, notes } = {}) {
  const ids = {};
  makeRun(dir, {
    config: { shape: {} },
    build: (g) => {
      ids.raised = addGap(g, { question: 'Does the method hold at larger scale?', parentIds: ['o2'], origin: 'stated_in_paper', sources: [{ source_id: 'pr', anchor: 'D1' }], rationale: 'r', review }, { step: 'place' });
      ids.cAns = addClosed(g, { question: 'Does the method hold at 7B scale?', parentIds: ['o2'], answers: [ans('pA', 'Yes, cleanly.'), ans('pA2', 'Replicated.')], origin: 'extracted', rationale: 'r', relation: 'old relation' }, { step: 'place' });
      if (buildExtra) buildExtra(g, ids);
    }
  });
  const paths = runPaths(dir);
  writeJsonAtomic(paths.papers, { papers: papers || [
    { id: 'pr', title: 'Raising paper', published: '2025-01-01', screen: 'in_scope' },
    { id: 'pA', title: 'Answering paper', published: '2025-04-01', screen: 'in_scope' },
    { id: 'pA2', title: 'Replicating paper', published: '2025-05-01', screen: 'in_scope' }
  ] });
  if (notes) writeJsonAtomic(paths.notes, notes);
  return { ids, paths };
}

test('an accepted match moves the candidate beneath the raised question, setting its relation and keeping answers', async () => {
  const { base, dir } = temp();
  try {
    const noteFor = (ideal) => ({ ideal, aspects: [], thread: '', disputes: '', dependencies: '', revision: 1, surprises: [], check_counts: {}, surprise_load: 0, needs_refresh: false, child_goal_revisions: {}, sources: [], updated: { date: '2026-11-01', child_ids: [], children_covered: 0 } });
    const { ids, paths } = setupRun(dir, { notes: { o1: noteFor('root'), o2: noteFor('goal') } });
    const matches = [{ id: ids.cAns, relation: 'answers the scaling question at 7B', closeness: 'full' }];
    const res = await matchRun({ dir, env: ENV, callModelImpl: matchModel({ matches }), now: at, logger: silent });
    assert.equal(res.stopped, false);
    assert.equal(res.accepted, 1);
    assert.equal(res.matched, 1);

    const graph = readGraph(dir);
    const moved = getNode(graph, ids.cAns);
    assert.deepEqual(moved.parent_ids, [ids.raised], 'the candidate now sits beneath the raised question');
    assert.equal(moved.relation, 'answers the scaling question at 7B', 'the match relation is stored');
    assert.equal(moved.answers.length, 2, 'answers survive the move');
    // The raised question keeps its origin.
    assert.equal(getNode(graph, ids.raised).origin, 'stated_in_paper');
    assert.ok(graph.history.some((h) => h.step === 'match' && h.action === 'move' && h.node_ids.includes(ids.cAns)));

    // Notes flagged for the old parent (o2) and the raised question's ancestors (o1).
    const notes = JSON.parse(readFileSync(paths.notes, 'utf8'));
    assert.equal(notes.o2.needs_refresh, true);
    assert.equal(notes.o1.needs_refresh, true);

    // Resumability: the raised question id is recorded as done.
    const done = JSON.parse(readFileSync(paths.matchDone, 'utf8'));
    assert.ok(done.includes(ids.raised));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('no model call is made for a raised question with no candidates', async () => {
  const { base, dir } = temp();
  try {
    // Only an earlier-paper closed question under o2, so no candidate qualifies.
    const { ids } = setupRun(dir, {
      papers: [
        { id: 'pr', title: 'Raising', published: '2025-06-01', screen: 'in_scope' },
        { id: 'pOld', title: 'Old', published: '2025-01-01', screen: 'in_scope' }
      ],
      buildExtra: (g) => addClosed(g, { question: 'Earlier result', parentIds: ['o2'], answers: [ans('pOld', 'x')], origin: 'extracted', rationale: 'r' }, { step: 'place' })
    });
    // cAns (from setupRun) is answered by pA (2025-04), earlier than raising 2025-06,
    // so it is excluded too — no candidates at all.
    let matchCalls = 0;
    const onCall = (p) => { if (p.includes('# Match raised questions')) matchCalls += 1; };
    const res = await matchRun({ dir, env: ENV, callModelImpl: matchModel({ onCall, matches: () => { throw new Error('should not call the match model'); } }), now: at, logger: silent });
    assert.equal(matchCalls, 0, 'the match model was never called');
    assert.equal(res.skipped, 1);
    assert.equal(res.matched, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a match naming an id that is not a candidate is dropped (shape), and the node is not moved', async () => {
  const { base, dir } = temp();
  try {
    const { ids } = setupRun(dir);
    const res = await matchRun({ dir, env: ENV, callModelImpl: matchModel({ matches: [{ id: 'c999', relation: 'r', closeness: 'full' }] }), now: at, logger: silent });
    assert.equal(res.accepted, 0);
    assert.equal(res.rejected_by_test.shape, 1);
    const graph = readGraph(dir);
    assert.deepEqual(getNode(graph, ids.cAns).parent_ids, ['o2'], 'the real candidate was not moved');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a closed question matched to two raised questions keeps the full match over the partial', async () => {
  const { base, dir } = temp();
  try {
    const ids = {};
    makeRun(dir, {
      build: (g) => {
        ids.r1 = addGap(g, { question: 'RAISED ONE early?', parentIds: ['o2'], origin: 'stated_in_paper', sources: [{ source_id: 'pr1', anchor: 'D1' }], rationale: 'r', review }, { step: 'place' });
        ids.r2 = addGap(g, { question: 'RAISED TWO later?', parentIds: ['o2'], origin: 'stated_in_paper', sources: [{ source_id: 'pr2', anchor: 'D1' }], rationale: 'r', review }, { step: 'place' });
        ids.cAns = addClosed(g, { question: 'A later answer?', parentIds: ['o2'], answers: [ans('pA', 'Yes.')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const paths = runPaths(dir);
    writeJsonAtomic(paths.papers, { papers: [
      { id: 'pr1', title: 'Raiser one', published: '2025-01-01', screen: 'in_scope' },
      { id: 'pr2', title: 'Raiser two', published: '2025-02-01', screen: 'in_scope' },
      { id: 'pA', title: 'Answer', published: '2025-06-01', screen: 'in_scope' }
    ] });
    // r1 (earlier) proposes a partial match; r2 (later) proposes a full match.
    const matches = (prompt) => {
      if (/RAISED ONE/.test(prompt)) return [{ id: ids.cAns, relation: 'partial', closeness: 'partial' }];
      if (/RAISED TWO/.test(prompt)) return [{ id: ids.cAns, relation: 'full', closeness: 'full' }];
      return [];
    };
    await matchRun({ dir, env: ENV, callModelImpl: matchModel({ matches }), now: at, logger: silent });
    const graph = readGraph(dir);
    assert.deepEqual(getNode(graph, ids.cAns).parent_ids, [ids.r2], 'the full match (r2) wins over the partial (r1)');
    assert.equal(childrenOf(graph, ids.r1).length, 0, 'r1 gained no child');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('match is resumable: a raised question recorded in match_done.json is skipped on rerun', async () => {
  const { base, dir } = temp();
  try {
    const { ids, paths } = setupRun(dir);
    // Pretend the raised question was already processed.
    writeJsonAtomic(paths.matchDone, [ids.raised]);
    let matchCalls = 0;
    const onCall = (p) => { if (p.includes('# Match raised questions')) matchCalls += 1; };
    const res = await matchRun({ dir, env: ENV, callModelImpl: matchModel({ onCall, matches: [{ id: ids.cAns, relation: 'r', closeness: 'full' }] }), now: at, logger: silent });
    assert.equal(matchCalls, 0, 'the done raised question is not re-examined');
    assert.equal(res.examined, 0);
    const graph = readGraph(dir);
    assert.deepEqual(getNode(graph, ids.cAns).parent_ids, ['o2'], 'nothing was moved');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the self-review prompt shows a match block (raised question and candidate)', async () => {
  const { base, dir } = temp();
  try {
    const { ids } = setupRun(dir);
    let reviewPrompt = null;
    const onCall = (p) => { if (p.includes('# Self-review')) reviewPrompt = p; };
    await matchRun({ dir, env: ENV, callModelImpl: matchModel({ onCall, matches: [{ id: ids.cAns, relation: 'answers it', closeness: 'full' }] }), now: at, logger: silent });
    assert.ok(reviewPrompt, 'a self-review call was made');
    assert.ok(/proposal kind: match/.test(reviewPrompt));
    assert.ok(/raised question/.test(reviewPrompt));
    assert.ok(/Does the method hold at larger scale\?/.test(reviewPrompt), 'the raised question text is shown');
    assert.ok(/Does the method hold at 7B scale\?/.test(reviewPrompt), 'the candidate question is shown');
    assert.ok(/candidate answer to move beneath it/.test(reviewPrompt));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the match and review prompts declare their versions', () => {
  assert.equal(loadPromptByName('match').version, '0.1');
  assert.equal(loadPromptByName('review').version, '0.10');
});
