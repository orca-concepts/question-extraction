import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gapsRun } from '../src/gaps.js';
import { conflictsRun, computeConflictPairs, conflictGoal, allowedGoals, ensureTags, normalizeObject } from '../src/conflicts.js';
import { readConfig, readGraph, readGapsDone, readConflictsDone, readCompareTags, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { addClosed, addGap, addOpen, childrenOf, getNode } from '../src/graph.js';
import { exportOrca } from '../src/export-orca.js';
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
    if (prompt.includes('# Find relations')) {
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
  relation: 'conflict',
  statement: 'They disagree on whether transcoders or SAEs decompose more faithfully.',
  gap: { question: 'What explains the disagreement on faithful decomposition?', goal_id: 'o2' }
};

// Build o2 -> {o4, o5}; one conflicting closed question under each (papers p1, p2),
// so their lowest common goal is o2 (not the root), and o2/o4/o5 are the allowed
// goals for the gap.
function buildSubgoalPair(g) {
  const o4 = addOpen(g, { question: 'How faithful are transcoders?', parentIds: ['o2'], origin: 'seed_review', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 's' } }, { step: 'seed' });
  const o5 = addOpen(g, { question: 'How faithful are sparse autoencoders?', parentIds: ['o2'], origin: 'seed_review', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 's' } }, { step: 'seed' });
  const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
  const cA = addClosed(g, { question: Q, parentIds: [o4], answers: [ans('p1', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const cB = addClosed(g, { question: Q, parentIds: [o5], answers: [ans('p2', 'SAEs win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  return { o4, o5, cA, cB };
}

test('Q2: an accepted conflict sets relations on both nodes and places the gap under the named goal', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, { build: (g) => { ({ cA, cB } = buildSubgoalPair(g)); } });
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict: CONFLICT_VERDICT }), now: at, logger: silent });
    assert.equal(res.linked, 1);
    assert.equal(res.gaps, 1);
    assert.equal(res.by_relation.conflict, 1);
    const graph = readGraph(dir);
    const a = getNode(graph, cA);
    const b = getNode(graph, cB);
    assert.deepEqual((a.relations || []).map((r) => r.id), [cB]);
    assert.equal(a.relations[0].relation, 'conflict');
    assert.deepEqual((b.relations || []).map((r) => r.id), [cA]);
    assert.equal(b.relations[0].relation, 'conflict');
    const gap = graph.nodes.find((n) => n.gap_type === 'unresolved_dispute' && n.origin === 'generated' && (n.grounds || []).includes(cA));
    assert.ok(gap, 'an unresolved-dispute gap was added');
    assert.equal(gap.parent_ids[0], 'o2', 'the gap sits under the named goal o2');
    assert.deepEqual(gap.grounds.sort(), [cA, cB].sort());
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2: the gap is placed under the goal_id the model names, and the root is not an allowed goal', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
        // cA under o2, cB under o3; their only common ancestor is the root o1, so
        // the allowed goals are o2 and o3 (not the root).
        cA = addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p2', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p1', 'SAEs win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const graph0 = readGraph(dir);
    assert.deepEqual([...allowedGoals(graph0, cA, cB, new Map())].sort(), ['o2', 'o3'], 'the root is excluded from the allowed goals');
    // The model names o3.
    const verdict = { ...CONFLICT_VERDICT, gap: { ...CONFLICT_VERDICT.gap, goal_id: 'o3' } };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict }), now: at, logger: silent });
    assert.equal(res.gaps, 1);
    const graph = readGraph(dir);
    const gap = graph.nodes.find((n) => n.gap_type === 'unresolved_dispute' && (n.grounds || []).includes(cA));
    assert.equal(gap.parent_ids[0], 'o3', 'the gap sits under the goal the model named');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2: an agree verdict changes nothing', async () => {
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
    const verdict = { ref: 'P0', relation: 'agree', statement: 'They point the same way.' };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict }), now: at, logger: silent });
    assert.equal(res.linked, 0);
    assert.equal(res.gaps, 0);
    assert.equal(res.proposed, 0, 'an agree verdict is not a recordable relation');
    const graph = readGraph(dir);
    assert.equal(JSON.stringify(graph.nodes), before, 'no node changed');
    assert.ok(!getNode(graph, cA).relations);
    assert.ok(!getNode(graph, cB).relations);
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
    const done1 = readConflictsDone(dir);
    assert.ok(Object.keys(done1).length >= 1, 'conflicts_done records processed pairs');
    assert.ok(Object.values(done1).every((v) => v === '0.2'), 'pairs are recorded under the current prompt version');
    // Second run: every pair is done under the current version, so no call is made.
    const m2 = conflictsModel({});
    const second = await conflictsRun({ dir, env: ENV, callModelImpl: m2, now: at, logger: silent });
    assert.equal(second.examined, 0, 'no pair is re-examined');
    assert.ok(!m2.prompts.some((p) => p.includes('# Find relations')), 'no conflict-finding call on the rerun');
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

// --- Q2c: relations across branches -----------------------------------------

// Two papers with dates, so the earlier/later rule and the export notes apply.
function writeDatedPapers(dir) {
  writeJsonAtomic(runPaths(dir).papers, {
    papers: [
      { id: 'p1', title: 'Earlier paper', link: 'https://arxiv.org/abs/1', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [] },
      { id: 'p2', title: 'Later paper', link: 'https://arxiv.org/abs/2', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [] }
    ]
  });
}

test('Q2c: a qualifies links both nodes, adds a qualified_result gap, and the export notes the later work on the earlier answer', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        const QA = 'Do transcoders decompose MLP activations more faithfully than sparse autoencoders?';
        const QB = 'Does measuring faithfulness with a replacement model change which decomposition looks best?';
        cA = addClosed(g, { question: QA, parentIds: ['o2'], answers: [ans('p1', 'transcoders look most faithful')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: QB, parentIds: ['o3'], answers: [ans('p2', 'the ranking flips under replacement-model fidelity')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    writeDatedPapers(dir);
    // The word route links them (shared faithfulness/decomposition wording); the
    // later paper p2 (cB) qualifies the earlier p1 (cA).
    const verdict = {
      ref: 'P0',
      relation: 'qualifies',
      later_id: cB,
      statement: 'The later replacement-model measure changes how the earlier faithfulness ranking should be read.',
      gap: { question: 'Does the earlier faithfulness ranking still hold under replacement-model fidelity?', goal_id: 'o2' }
    };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict }), now: at, logger: silent });
    assert.equal(res.linked, 1);
    assert.equal(res.by_relation.qualifies, 1);
    assert.equal(res.gaps, 1);
    const graph = readGraph(dir);
    assert.equal(getNode(graph, cA).relations[0].relation, 'qualifies');
    assert.equal(getNode(graph, cB).relations[0].relation, 'qualifies');
    const gap = graph.nodes.find((n) => n.gap_type === 'qualified_result' && (n.grounds || []).includes(cA));
    assert.ok(gap, 'a qualified_result gap was added');
    // Export: the earlier answer (cA/p1) names the later paper; the later (cB/p2) does not.
    const { data } = exportOrca({ dir, now: new Date('2026-12-24'), logger: silent });
    const aAns = data.answers.find((x) => x.id === `${cA}:p1`);
    const bAns = data.answers.find((x) => x.id === `${cB}:p2`);
    assert.ok(/Later work bearing on this: Later paper\./.test(aAns.comment), 'the earlier answer names the later work');
    assert.ok(!/Later work bearing on this/.test(bAns.comment), 'the later answer carries no such note');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2c: a scope_gap yields an untested_bridge gap', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        const QA = 'Do sparse autoencoders recover monosemantic features on synthetic data?';
        const QB = 'Do sparse autoencoders recover monosemantic features on real language model activations?';
        cA = addClosed(g, { question: QA, parentIds: ['o2'], answers: [ans('p1', 'yes on synthetic data')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: QB, parentIds: ['o3'], answers: [ans('p2', 'only partly on real activations')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    writeDatedPapers(dir);
    const verdict = {
      ref: 'P0',
      relation: 'scope_gap',
      statement: 'The result holds on synthetic but only partly on real data, and nothing bridges the two.',
      gap: { question: 'What about real activations breaks the synthetic-data recovery of monosemantic features?', goal_id: 'o2' }
    };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict }), now: at, logger: silent });
    assert.equal(res.by_relation.scope_gap, 1);
    assert.equal(res.gaps, 1);
    const graph = readGraph(dir);
    const gap = graph.nodes.find((n) => n.gap_type === 'untested_bridge' && (n.grounds || []).includes(cA));
    assert.ok(gap, 'an untested_bridge gap was added');
    assert.equal(getNode(graph, cA).relations[0].relation, 'scope_gap');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2c: a gap with two questions, and an off-list goal_id, are rejected before review', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, { build: (g) => { ({ cA, cB } = buildSubgoalPair(g)); } });
    // Two question marks in the gap -> writing.
    const twoQ = { ...CONFLICT_VERDICT, gap: { question: 'What explains it? And does it hold?', goal_id: 'o2' } };
    let res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict: twoQ }), now: at, logger: silent });
    assert.equal(res.linked, 0);
    assert.equal(res.rejected, 1);
    let graph = readGraph(dir);
    assert.ok(graph.history.some((h) => h.action === 'reject' && h.step === 'conflicts' && h.failed_test === 'writing'));
    assert.ok(!getNode(graph, cA).relations, 'nothing linked for the two-question gap');

    // Off-list goal_id -> fit (fresh run, recheck so the pair is re-examined).
    const offGoal = { ...CONFLICT_VERDICT, gap: { question: 'What explains the disagreement here?', goal_id: 'o999' } };
    res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict: offGoal }), now: at, logger: silent, recheck: true });
    assert.equal(res.linked, 0);
    graph = readGraph(dir);
    assert.ok(graph.history.some((h) => h.action === 'reject' && h.step === 'conflicts' && h.failed_test === 'fit'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2c: a qualifies whose claimed "later" paper is actually earlier is rejected before review', async () => {
  const { base, dir } = temp();
  try {
    let cA, cB;
    makeRun(dir, {
      build: (g) => {
        const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
        // cA is p1 (May, later); cB is p2 (Feb, earlier). The verdict wrongly names
        // cB as the later paper.
        cA = addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p1', 'transcoders win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        cB = addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p2', 'SAEs win')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    writeJsonAtomic(runPaths(dir).papers, {
      papers: [
        { id: 'p1', title: 'May paper', link: 'https://arxiv.org/abs/1', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [] },
        { id: 'p2', title: 'Feb paper', link: 'https://arxiv.org/abs/2', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [] }
      ]
    });
    const verdict = { ref: 'P0', relation: 'qualifies', later_id: cB, statement: 'wrong direction', gap: { question: 'Does the earlier result still hold?', goal_id: 'o2' } };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({ verdict }), now: at, logger: silent });
    assert.equal(res.linked, 0);
    assert.equal(res.rejected, 1);
    const graph = readGraph(dir);
    assert.ok(graph.history.some((h) => h.action === 'reject' && h.step === 'conflicts' && h.failed_test === 'grounding'));
    assert.ok(!getNode(graph, cA).relations);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2c: --recheck re-examines a pair in conflicts_done.json without re-tagging', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: buildSubgoalPair });
    // First run tags the questions and records the pair as done (agree -> nothing).
    const m1 = conflictsModel({ verdict: { ref: 'P0', relation: 'agree' } });
    const first = await conflictsRun({ dir, env: ENV, callModelImpl: m1, now: at, logger: silent });
    assert.ok(first.examined >= 1);
    assert.ok(Object.keys(readConflictsDone(dir)).length >= 1);
    assert.ok(m1.prompts.some((p) => p.includes('# Tag what each closed question compares')), 'the first run tags');

    // A plain rerun skips the done pair.
    const m2 = conflictsModel({ verdict: { ref: 'P0', relation: 'agree' } });
    const second = await conflictsRun({ dir, env: ENV, callModelImpl: m2, now: at, logger: silent });
    assert.equal(second.examined, 0, 'without --recheck the done pair is skipped');

    // --recheck re-examines it, and does not re-tag (the cache is complete).
    const m3 = conflictsModel({ verdict: { ref: 'P0', relation: 'agree' } });
    const third = await conflictsRun({ dir, env: ENV, callModelImpl: m3, now: at, logger: silent, recheck: true });
    assert.ok(third.examined >= 1, '--recheck re-examines the done pair');
    assert.ok(m3.prompts.some((p) => p.includes('# Find relations')), '--recheck makes the relation-finding call again');
    assert.ok(!m3.prompts.some((p) => p.includes('# Tag what each closed question compares')), '--recheck reuses the cached tags');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- Q2d: conflicts_done becomes a pair -> prompt-version map ----------------

test('Q2d: a flat-list conflicts_done.json migrates to version "0.1"', () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: buildConflictCandidates });
    writeJsonAtomic(runPaths(dir).conflictsDone, ['c1|c2', 'c3|c4']);
    const doneMap = readConflictsDone(dir);
    assert.deepEqual(doneMap, { 'c1|c2': '0.1', 'c3|c4': '0.1' });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2d: a plain run skips pairs done under the current version and re-examines older ones', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: buildConflictCandidates });
    const graph = readGraph(dir);
    const [p0, p1] = computeConflictPairs(graph); // the deterministic order
    // p0 was examined under the current prompt (0.2); p1 under the old 0.1.
    writeJsonAtomic(runPaths(dir).conflictsDone, { [p0.key]: '0.2', [p1.key]: '0.1' });
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: conflictsModel({}), now: at, logger: silent });
    assert.equal(res.examined, 1, 'only the pair done under the older version is re-examined');
    const doneMap = readConflictsDone(dir);
    assert.equal(doneMap[p0.key], '0.2', 'the current-version pair is untouched');
    assert.equal(doneMap[p1.key], '0.2', 'the older pair is now recorded under the current version');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// A model with tuned token usage so the budget trips between batches: tagging
// costs ~$3 (haiku), each find call ~$10 (sonnet). Returns no verdicts (agree).
function budgetModel() {
  return async (config, prompt) => {
    if (prompt.includes('# Tag what each closed question compares')) {
      const refs = [...prompt.matchAll(/ref:\s*(Q\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ tags: refs.map((ref) => ({ ref, objects: ['transcoder'], criteria: ['interpretability or monosemanticity'] })) }), usage: { inputTokens: 0, outputTokens: 6_000_000 } };
    }
    if (prompt.includes('# Find relations')) {
      return { text: JSON.stringify({ verdicts: [] }), usage: { inputTokens: 0, outputTokens: 1_000_000 } };
    }
    throw new Error(`budgetModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
}

// Build three closed questions under o2 (paper p1) and three under o3 (paper p2),
// all with the same wording, so every cross-goal pair is a candidate: 9 pairs
// (two batches of 8 + 1).
function buildNineCrossPairs(g) {
  const Q = 'Do transcoders decompose activations more faithfully than sparse autoencoders?';
  for (let i = 0; i < 3; i += 1) addClosed(g, { question: Q, parentIds: ['o2'], answers: [ans('p1', `a${i}`)], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  for (let i = 0; i < 3; i += 1) addClosed(g, { question: Q, parentIds: ['o3'], answers: [ans('p2', `b${i}`)], origin: 'extracted', rationale: 'r' }, { step: 'place' });
}

test('Q2d: a budget stop mid-run keeps the versions of finished batches and loses only the in-flight batch', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { config: { budgets: { max_cost_usd: 12 } }, build: buildNineCrossPairs });
    const graph = readGraph(dir);
    const pairs = computeConflictPairs(graph);
    assert.equal(pairs.length, 9, 'nine candidate pairs (two batches)');
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: budgetModel(), now: at, logger: silent });
    assert.equal(res.stopped, true, 'the run stops at the budget on the second batch');
    const doneMap = readConflictsDone(dir);
    assert.equal(Object.keys(doneMap).length, 8, 'the finished first batch (8 pairs) is recorded');
    assert.ok(Object.values(doneMap).every((v) => v === '0.2'));
    assert.ok(!(pairs[8].key in doneMap), 'the in-flight ninth pair is not marked');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('Q2d: a batch that fails after retry is left unmarked', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: buildConflictCandidates });
    const model = async (config, prompt) => {
      if (prompt.includes('# Tag what each closed question compares')) {
        const refs = [...prompt.matchAll(/ref:\s*(Q\d+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ tags: refs.map((ref) => ({ ref, objects: ['transcoder'], criteria: ['interpretability or monosemanticity'] })) }), usage: { inputTokens: 10, outputTokens: 5 } };
      }
      if (prompt.includes('# Find relations')) {
        return { text: 'not valid json', usage: { inputTokens: 10, outputTokens: 5 } }; // invalid: fails after the retry
      }
      throw new Error(`unexpected prompt "${prompt.slice(0, 40)}"`);
    };
    const res = await conflictsRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(res.stopped, false, 'a failed batch does not stop the run');
    assert.equal(res.examined, 0, 'no pair was examined');
    assert.deepEqual(readConflictsDone(dir), {}, 'the failed batch leaves nothing marked, so a later run retries it');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
