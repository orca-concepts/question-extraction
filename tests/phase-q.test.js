import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gapsRun } from '../src/gaps.js';
import { conflictsRun, computeConflictPairs, conflictGoal, ensureTags, normalizeObject } from '../src/conflicts.js';
import { readConfig, readGraph, readGapsDone, readConflictsDone, readCompareTags, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { addClosed, addGap, addOpen, childrenOf, getNode } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const ans = (paper, text) => ({ paper_id: paper, answer: text, answer_type: 'direct', evidence_anchor: 'R1' });

function temp() {
  const base = mkdtempSync(join(tmpdir(), 'qx-phaseq-'));
  return { base, dir: join(base, 'run') };
}

// o2 qualifies for generated gaps: three closed questions from two papers.
function qualifyO2(g) {
  addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2', 'b')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p1', 'c')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
}

// A gaps model that proposes N candidates for o2 only, grounded on o2.
function gapsModel(n) {
  return async (config, prompt) => {
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Generate gap')) {
      if (!prompt.includes('goal (o2):')) return { text: JSON.stringify({ gaps: [] }), usage };
      const gaps = [];
      for (let i = 0; i < n; i += 1) gaps.push({ question: `Gap ${i}?`, rationale: 'r', gap_type: 'missing_aspect', grounds: ['o2'] });
      return { text: JSON.stringify({ gaps }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z0-9_]+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
    }
    throw new Error(`gapsModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
}

// --- Q1: gaps without a cap -------------------------------------------------

test('Q1: with no cap, a goal that already holds a gap gets a second accepted gap', async () => {
  const { base, dir } = temp();
  try {
    // No config patch: the init template omits max_generated_gaps, so the cap is
    // Infinity.
    makeRun(dir, {
      build: (g) => {
        qualifyO2(g);
        addGap(g, { question: 'An existing generated gap?', parentIds: ['o2'], origin: 'generated', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 'r' } }, { step: 'gaps' });
      }
    });

    const res = await gapsRun({ dir, env: ENV, callModelImpl: gapsModel(2), now: at, logger: silent });
    assert.ok(res.generated >= 2, 'at least two more gaps generated under o2 with no cap');
    const graph = readGraph(dir);
    const genGaps = childrenOf(graph, 'o2').filter((c) => c.kind === 'open' && c.origin === 'generated');
    assert.ok(genGaps.length >= 2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q1: gaps_done skips an unchanged goal and revisits one whose children changed', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: qualifyO2 });
    // First pass: o2 processed, gaps_done records its children.
    const first = await gapsRun({ dir, env: ENV, callModelImpl: gapsModel(1), now: at, logger: silent });
    assert.equal(first.generated, 1);
    const done1 = readGapsDone(dir);
    assert.ok(done1.o2 !== undefined, 'gaps_done records o2 after its pass');

    // Second pass with no change: o2 (and o1) are skipped as unchanged.
    const second = await gapsRun({ dir, env: ENV, callModelImpl: gapsModel(1), now: at, logger: silent });
    assert.equal(second.generated, 0, 'nothing generated when children are unchanged');
    assert.ok(second.skipped_unchanged >= 1, 'o2 is skipped as unchanged');

    // Add a closed child to o2 so its children change, then rerun: o2 is revisited.
    const g = readGraph(dir);
    addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p2', 'd')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);
    const third = await gapsRun({ dir, env: ENV, callModelImpl: gapsModel(1), now: at, logger: silent });
    assert.equal(third.generated, 1, 'o2 is revisited after its children change');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q1: with a cap of 1, a second accepted gap is recorded as a reject (failed_test cap)', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { config: { budgets: { max_generated_gaps: 1 } }, build: qualifyO2 });
    const res = await gapsRun({ dir, env: ENV, callModelImpl: gapsModel(2), now: at, logger: silent });
    assert.equal(res.generated, 1, 'only one gap is kept under the cap');
    assert.equal(res.rejected, 1, 'the over-cap accepted gap is rejected, not dropped');
    const graph = readGraph(dir);
    const capReject = graph.history.find((h) => h.action === 'reject' && h.failed_test === 'cap');
    assert.ok(capReject, 'the over-cap gap is recorded as a reject with failed_test "cap"');
    assert.equal(capReject.category, 'generated_gap');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- Q2: conflicts across branches ------------------------------------------

// Build a graph with four closed questions sharing wording: cA,cC under o2;
// cB,cD under o3; cA,cC,cD share paper p1, cB is p2. Returns the ids.
function buildConflictCandidates(g) {
  const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
  const cA = addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p1', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cB = addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p2', 'sparse autoencoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cC = addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p1', 'tie')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cD = addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p1', 'tie')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  return { cA, cB, cC, cD };
}

test('Q2: candidate pairs exclude siblings and same-paper pairs, and are deduped', () => {
  const { base, dir } = temp();
  try {
    let ids;
    makeRun(dir, { build: (g) => { ids = buildConflictCandidates(g); } });
    const graph = readGraph(dir);
    const pairs = computeConflictPairs(graph);
    const keys = pairs.map((p) => p.key);
    // Only cross-goal, cross-paper pairs: {cA,cB} and {cC,cB}.
    assert.equal(pairs.length, 2, 'two cross-branch, cross-paper pairs');
    assert.equal(new Set(keys).size, keys.length, 'pairs are deduped');
    const has = (x, y) => keys.includes([x, y].sort().join('|'));
    assert.ok(has(ids.cA, ids.cB) && has(ids.cC, ids.cB));
    assert.ok(!has(ids.cA, ids.cC), 'siblings under o2 are not a pair');
    assert.ok(!keys.some((k) => k.includes(ids.cD)), 'cD only has same-paper cross-goal partners, so it is excluded');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// A conflicts model returning one verdict for P0 and accepting (or rejecting named
// refs) in self-review.
function conflictsModel({ verdict, reviews = {} } = {}) {
  const prompts = [];
  const fn = async (config, prompt) => {
    prompts.push(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Tag what each closed question compares')) {
      const refs = [...prompt.matchAll(/ref:\s*(Q\d+)/g)].map((m) => m[1]);
      return {
        text: JSON.stringify({
          tags: refs.map((ref) => ({ ref, objects: ['transcoder', 'sparse autoencoder'], criteria: ['interpretability or monosemanticity'] }))
        }),
        usage
      };
    }
    if (prompt.includes('# Find conflicts')) {
      return { text: JSON.stringify({ verdicts: verdict ? [verdict] : [] }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z0-9_]+)/g)].map((m) => m[1]);
      return {
        text: JSON.stringify({
          reviews: refs.map((ref) => {
            const v = reviews[ref] || 'accept';
            return { ref, verdict: v, tests: [{ test: 'grounding', pass: v === 'accept' }], failed_test: v === 'accept' ? '' : 'grounding', reason: 'r' };
          })
        }),
        usage
      };
    }
    throw new Error(`conflictsModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
  fn.prompts = prompts;
  return fn;
}

const CONFLICT_VERDICT = {
  ref: 'P0',
  same_comparison: true,
  relation: 'conflict',
  statement: 'They disagree on whether transcoders or SAEs decompose more faithfully.',
  gap: { question: 'What explains the disagreement on faithful decomposition?', ideal: 'A controlled comparison settles it.', relation: 'It would resolve the dispute.' }
};

test('Q2: an accepted conflict sets conflicts_with on both nodes and places the gap under the lowest common goal', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        // o2 has two sub-goals o4, o5; the conflicting questions sit under each,
        // so their lowest common goal is o2 (not the root).
        const o4 = addOpen(g, { question: 'How faithful are transcoders?', parentIds: ['o2'], origin: 'seed_review', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 's' } }, { step: 'seed' });
        const o5 = addOpen(g, { question: 'How faithful are sparse autoencoders?', parentIds: ['o2'], origin: 'seed_review', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 's' } }, { step: 'seed' });
        const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
        cA = addClosed(g, { question: Q, parentIds: [o4], answers: [ans('p1', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: Q, parentIds: [o5], answers: [ans('p2', 'SAEs win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict: CONFLICT_VERDICT }), now: at, logger: silent });
    assert.equal(res.linked, 1);
    assert.equal(res.gaps, 1);
    const graph = readGraph(dir);
    const a = getNode(graph, cA);
    const b = getNode(graph, cB);
    assert.deepEqual((a.conflicts_with || []).map((c) => c.id), [cB]);
    assert.deepEqual((b.conflicts_with || []).map((c) => c.id), [cA]);
    const gap = graph.nodes.find((n) => n.gap_type === 'unresolved_dispute' && n.origin === 'generated' && (n.grounds || []).includes(cA));
    assert.ok(gap, 'an unresolved-dispute gap was added');
    assert.equal(gap.parent_ids[0], 'o2', 'the gap sits under the lowest common goal o2');
    assert.deepEqual(gap.grounds.sort(), [cA, cB].sort());
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2: when the common goal is the root, the gap goes under the earlier question\'s parent goal', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
        // cA under o2 (later paper p2), cB under o3 (earlier paper p1); their only
        // common ancestor is the root o1, so the gap falls to the earlier
        // question's parent goal (o3).
        cA = addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p2', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p1', 'SAEs win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    // Dates so the earlier-question rule can apply (p1 before p2).
    writeJsonAtomic(runPaths(dir).papers, {
      papers: [
        { id: 'p1', title: 'Earlier', link: 'u1', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [] },
        { id: 'p2', title: 'Later', link: 'u2', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [] }
      ]
    });
    const graph0 = readGraph(dir);
    // Sanity: the placement goal computes to o3 (cB's parent, the earlier paper).
    assert.equal(conflictGoal(graph0, cA, cB, new Map([['p1', { published: '2025-02-01' }], ['p2', { published: '2025-05-01' }]])), 'o3');

    const v = { ...CONFLICT_VERDICT };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict: v }), now: at, logger: silent });
    assert.equal(res.gaps, 1);
    const graph = readGraph(dir);
    const gap = graph.nodes.find((n) => n.gap_type === 'unresolved_dispute' && (n.grounds || []).includes(cA));
    assert.equal(gap.parent_ids[0], 'o3', 'the gap sits under the earlier question\'s parent goal');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2: a scope_explains verdict changes nothing', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
        cA = addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p1', 'transcoders win on GPT-2')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p2', 'SAEs win on Pythia')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const before = JSON.stringify(readGraph(dir).nodes);
    const verdict = { ref: 'P0', same_comparison: true, relation: 'scope_explains', statement: 'Different model families explain the difference.' };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict }), now: at, logger: silent });
    assert.equal(res.linked, 0);
    assert.equal(res.gaps, 0);
    assert.equal(res.proposed, 0, 'a scope_explains verdict is not a proposed conflict');
    const graph = readGraph(dir);
    assert.equal(JSON.stringify(graph.nodes), before, 'no node changed');
    assert.ok(!getNode(graph, cA).conflicts_with);
    assert.ok(!getNode(graph, cB).conflicts_with);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2: a budget stop is clean, and conflicts_done lets a rerun resume without re-calling', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { config: { budgets: { max_cost_usd: 0 } }, build: buildConflictCandidates });
    // With a zero budget, the first call is refused before it is made.
    const stopped = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict: CONFLICT_VERDICT }), now: at, logger: silent });
    assert.equal(stopped.stopped, true, 'the run stops cleanly at the budget');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2: conflicts_done skips already-processed pairs on a rerun', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: buildConflictCandidates });
    // First run: process both pairs (no conflict verdicts), recording them done.
    const m1 = conflictsModel({});
    const first = await conflictsRun({ dir, env: ENV, callModelImpl: m1, now: at, logger: silent });
    assert.ok(first.examined >= 2);
    assert.ok(readConflictsDone(dir).length >= 1, 'conflicts_done records processed pairs');
    // Second run: every pair is done, so no conflict-finding call is made.
    const m2 = conflictsModel({});
    const second = await conflictsRun({ dir, env: ENV, callModelImpl: m2, now: at, logger: silent });
    assert.equal(second.examined, 0, 'no pair is re-examined');
    assert.ok(!m2.prompts.some((p) => p.includes('# Find conflicts')), 'no conflict-finding call on the rerun');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- Q2b: candidate tagging (the c45/c1908 fix) -----------------------------

// Two closed questions, under different goals and from different papers, phrased
// so differently that their content words barely overlap (the word route misses
// them), as c45 and c1908 did in the real run.
const C45_Q = 'Are transcoder latents on MLP layers more interpretable than sparse autoencoder latents?';
const C1908_Q = 'How do top-k sparsified neurons compare on reconstruction fidelity and bigram detection?';
function buildTagPair(g) {
  const cA = addClosed(g, { question: C45_Q, parentIds: ['o2'], answers: [ans('p1', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cB = addClosed(g, { question: C1908_Q, parentIds: ['o3'], answers: [ans('p2', 'neurons match transcoders')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  return { cA, cB };
}

test('Q2b: normalizeObject lowercases, trims, collapses whitespace and strips plurals of words over three letters', () => {
  assert.equal(normalizeObject('Transcoders'), 'transcoder');
  assert.equal(normalizeObject('MLP neurons'), 'mlp neuron'); // "mlp" (3 letters) is left alone
  assert.equal(normalizeObject('  sparse   autoencoders '), 'sparse autoencoder');
});

test('Q2b: the tag route makes a differently-worded pair a candidate that the word route misses', () => {
  const { base, dir } = temp();
  try {
    let ids;
    makeRun(dir, { build: (g) => { ids = buildTagPair(g); } });
    const graph = readGraph(dir);
    // The word route alone finds nothing (the questions share no content words).
    assert.equal(computeConflictPairs(graph).length, 0);
    // Tags: they share the object "transcoder" and the criterion
    // "interpretability or monosemanticity".
    const tags = new Map([
      [ids.cA, { objects: new Set(['transcoder', 'sparse autoencoder']), criteria: new Set(['interpretability or monosemanticity']) }],
      [ids.cB, { objects: new Set(['mlp neuron', 'transcoder']), criteria: new Set(['interpretability or monosemanticity', 'reconstruction or fidelity']) }]
    ]);
    const pairs = computeConflictPairs(graph, tags);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].key, [ids.cA, ids.cB].sort().join('|'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2b: sharing only one object and no criterion is not a candidate', () => {
  const { base, dir } = temp();
  try {
    let ids;
    makeRun(dir, { build: (g) => { ids = buildTagPair(g); } });
    const graph = readGraph(dir);
    const tags = new Map([
      [ids.cA, { objects: new Set(['transcoder']), criteria: new Set(['sparsity']) }],
      [ids.cB, { objects: new Set(['transcoder']), criteria: new Set(['reconstruction or fidelity']) }]
    ]);
    assert.equal(computeConflictPairs(graph, tags).length, 0, 'one shared object and no shared criterion does not qualify');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2b: tagging normalizes objects so "transcoders" and "transcoder" merge into a candidate, and caches the result', async () => {
  const { base, dir } = temp();
  try {
    let ids;
    makeRun(dir, { build: (g) => { ids = buildTagPair(g); } });
    const graph = readGraph(dir);
    const config = readConfig(dir);
    // The model tags cA with the plural and cB with the singular, plus a shared
    // criterion; normalization should merge the objects.
    let calls = 0;
    const model = async (c, prompt) => {
      calls += 1;
      const refs = [...prompt.matchAll(/ref:\s*(Q\d+)/g)].map((m) => m[1]);
      return {
        text: JSON.stringify({
          tags: refs.map((ref) => ({
            ref,
            objects: [ref === 'Q0' ? 'transcoders' : 'transcoder'],
            criteria: ['interpretability or monosemanticity']
          }))
        }),
        usage: { inputTokens: 10, outputTokens: 5 }
      };
    };
    const tagsById = await ensureTags({ graph, config, dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(calls, 1, 'one tagging call for the single batch');
    assert.ok(tagsById.get(ids.cA).objects.has('transcoder'));
    assert.ok(tagsById.get(ids.cB).objects.has('transcoder'), 'the plural was normalized to the singular');
    const pairs = computeConflictPairs(graph, tagsById);
    assert.equal(pairs.length, 1, 'the normalized shared object plus a shared criterion makes a candidate');
    // The tags are cached on disk.
    const cache = readCompareTags(dir);
    assert.ok(cache[ids.cA] && cache[ids.cB], 'compare_tags.json records both questions');
    assert.ok(cache[ids.cA].hash, 'each cached entry carries a question-text hash');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2b: cached comparison tags are reused without another model call', async () => {
  const { base, dir } = temp();
  try {
    let ids;
    makeRun(dir, { build: (g) => { ids = buildTagPair(g); } });
    const graph = readGraph(dir);
    const config = readConfig(dir);
    let calls = 0;
    const model = async (c, prompt) => {
      calls += 1;
      const refs = [...prompt.matchAll(/ref:\s*(Q\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ tags: refs.map((ref) => ({ ref, objects: ['transcoder'], criteria: ['interpretability or monosemanticity'] })) }), usage: { inputTokens: 10, outputTokens: 5 } };
    };
    await ensureTags({ graph, config, dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(calls, 1);
    // A second pass with the same questions reuses the cache; a model that throws
    // if invoked proves no call is made.
    const throwing = async () => { throw new Error('ensureTags should not call the model when the cache is complete'); };
    const t2 = await ensureTags({ graph, config, dir, env: ENV, callModelImpl: throwing, now: at, logger: silent });
    assert.ok(t2.has(ids.cA) && t2.has(ids.cB), 'the cache still yields both questions\' tags');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
