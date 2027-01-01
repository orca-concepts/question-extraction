// Phase W (approaches) tests. No real API or network: every model call is mocked,
// and --dry-run makes no call at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readApproaches, readApproachesTrial, approachesTrialPaths, readGraph } from '../src/runs.js';
import { reasonTextProblem } from '../src/reasons.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';
import {
  firstChildIndex,
  qualifyingPages,
  answerKey,
  trialPages,
  buildContext,
  checkApproaches,
  sourceHash,
  needsApproaches,
  trialMeasures,
  approachesRun
} from '../src/approaches.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-30T00:00:00Z');
const USAGE = { inputTokens: 100, outputTokens: 50 };
const ans = (pid) => [{ paper_id: pid, answer: 'Yes, clearly.', answer_type: 'direct', evidence_anchor: 'R1' }];
const REAL = join(process.cwd(), 'runs', 'mechinterp-decomposition', 'graph.json');
// The real graph has a GitHub project of its own, so a fresh copy of the tool has
// neither it nor the first owner's trial files.
const REAL_ONLY = {
  skip: [REAL, join(process.cwd(), 'runs', 'mechinterp-decomposition', 'approaches-expected.json')].every((p) => existsSync(p)) ? false : 'needs the real graph and its trial files'
};

function temp(prefix = 'qx-w-') {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return { base, dir: join(base, 'run') };
}

function newGraph() {
  return createGraph({
    name: 'run',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 10, max_depth: 6 }
  });
}

// A page o2 with four closed children c1..c4 (and an unrelated o3 so o2 is not root).
function pageGraph() {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root goal', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'Which optimization target yields interpretable parts?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const ids = {};
  for (const [n, q] of [['c1', 'does speed help?'], ['c2', 'does geometry help?'], ['c3', 'does scale help?'], ['c4', 'does depth help?']]) {
    ids[n] = addClosed(g, { question: q, parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  }
  return { g, o1, o2, ...ids };
}

// A mock approaches model: `respond({ ids, prompt, model })` returns the JSON object
// to send. onCall records (prompt, config) for every call.
function approachesModel(respond, onCall) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt, config);
    const ids = [...prompt.matchAll(/^- (\w+) \(/gm)].map((x) => x[1]);
    return { text: JSON.stringify(respond({ ids, prompt, model: config.model })), usage: USAGE };
  };
}

// A well-formed two-approach answer that places every shown child.
function split2(ids, { a = ids.slice(0, Math.ceil(ids.length / 2)), b = ids.slice(Math.ceil(ids.length / 2)) } = {}) {
  return {
    rivals: true,
    choice: 'What to optimize for interpretable parts',
    kind: 'approaches',
    approaches: [
      { name: 'Alpha family of methods', description: 'One route to the same end, grouping the first few questions here.', children: a },
      { name: 'Beta family of methods', description: 'A rival route to the same end, grouping the remaining questions here.', children: b }
    ],
    shared: [],
    other: [],
    other_choice: null
  };
}

// ---------------------------------------------------------------------------
// The context never reveals the answer key.
// ---------------------------------------------------------------------------

test('W1 the context never contains a gap_type, grounds or rationale, on every page of the real graph', REAL_ONLY, () => {
  const g = JSON.parse(readFileSync(REAL, 'utf8'));
  const notes = JSON.parse(readFileSync(join(process.cwd(), 'runs', 'mechinterp-decomposition', 'notes.json'), 'utf8'));
  const index = firstChildIndex(g);
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const fp = (n) => (n.parent_ids && n.parent_ids[0]) || null;
  const childrenById = new Map();
  for (const n of g.nodes) {
    if (n.status !== 'active') continue;
    const p = fp(n);
    if (p) (childrenById.get(p) || childrenById.set(p, []).get(p)).push(n);
  }
  let leaks = 0;
  for (const p of qualifyingPages(g, index)) {
    const ctx = buildContext(g, p, { index, notes });
    for (const n of [byId.get(p), ...(childrenById.get(p) || [])]) {
      if (n.rationale && n.rationale.length >= 15 && n.rationale !== n.question && ctx.includes(n.rationale)) leaks += 1;
      if (n.gap_type && ctx.includes(n.gap_type)) leaks += 1;
    }
  }
  assert.equal(leaks, 0, 'no page leaks a rationale or a gap_type');
});

// ---------------------------------------------------------------------------
// Each check fails when it should.
// ---------------------------------------------------------------------------

test('W1 checkApproaches catches every content check', () => {
  const { g, o2, c1, c2, c3, c4 } = pageGraph();
  const index = firstChildIndex(g);
  const childIds = new Set([c1, c2, c3, c4]);
  const prob = (parsed) => checkApproaches(g, index, o2, childIds, parsed).join(' | ');
  const good = split2([c1, c2, c3, c4]);
  assert.equal(checkApproaches(g, index, o2, childIds, good).length, 0, 'a well-formed answer passes');

  // rivals false with no why.
  assert.ok(/no "why"/.test(prob({ rivals: false })));

  // An unknown id.
  const unknown = split2([c1, c2, c3, c4]);
  unknown.approaches[0].children = [c1, 'c999'];
  unknown.approaches[1].children = [c2, c3, c4];
  assert.ok(/not a child of this question/.test(prob(unknown)));

  // A child left out (c4 never placed).
  const leftOut = {
    rivals: true, choice: 'What to optimize here', kind: 'approaches',
    approaches: [
      { name: 'Alpha family of methods', description: 'One plain route to the same end here.', children: [c1, c2] },
      { name: 'Beta family of methods', description: 'Another plain route to the same end here.', children: [c3] }
    ], shared: [], other: [], other_choice: null
  };
  assert.ok(/is not placed/.test(prob(leftOut)));

  // A child in both an approach and shared.
  const both = split2([c1, c2, c3, c4]);
  both.shared = [c1];
  assert.ok(/in an approach and also in "shared"/.test(prob(both)));

  // One approach only.
  const one = { rivals: true, choice: 'What to optimize here', kind: 'approaches', approaches: [{ name: 'Only family here', description: 'One plain route to the same end here.', children: [c1, c2, c3, c4] }], shared: [], other: [], other_choice: null };
  assert.ok(/fewer than 2 approaches/.test(prob(one)));

  // Nine approaches.
  const nine = { rivals: true, choice: 'What to optimize here', kind: 'approaches', approaches: Array.from({ length: 9 }, (_, i) => ({ name: `Family number ${i}`, description: 'One plain route to the same end here.', children: [] })), shared: [], other: [], other_choice: null };
  assert.ok(/more than 8 approaches/.test(prob(nine)));

  // A duplicate name.
  const dup = split2([c1, c2, c3, c4]);
  dup.approaches[1].name = dup.approaches[0].name;
  assert.ok(/share the name/.test(prob(dup)));

  // An id in a name.
  const idName = split2([c1, c2, c3, c4]);
  idName.approaches[0].name = 'Prefer o5 over the rest';
  assert.ok(/internal id/.test(prob(idName)));

  // A building word in a name.
  const buildWord = split2([c1, c2, c3, c4]);
  buildWord.approaches[0].name = 'A parent led family here';
  assert.ok(/building word/.test(prob(buildWord)));

  // A description that is too long.
  const longDesc = split2([c1, c2, c3, c4]);
  longDesc.approaches[0].description = `${'x'.repeat(165)}.`;
  assert.ok(/longer than 160 characters/.test(prob(longDesc)));
});

// ---------------------------------------------------------------------------
// The one retry, failure, resume, a second run with no call, --retry-failed.
// ---------------------------------------------------------------------------

test('W2 a failed first answer is asked once more with the reason, then recorded failed', async () => {
  const { base, dir } = temp();
  try {
    let { c1, c2, c3, c4, o2 } = {};
    makeRun(dir, { build: (g) => {
      const o = 'o2';
      c1 = addClosed(g, { question: 'does speed help?', parentIds: [o], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      c2 = addClosed(g, { question: 'does geometry help?', parentIds: [o], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      c3 = addClosed(g, { question: 'does scale help?', parentIds: [o], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      c4 = addClosed(g, { question: 'does depth help?', parentIds: [o], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      o2 = o;
    } });
    void o2;
    const prompts = [];
    // Always returns an answer with an unknown id, so both attempts fail the check.
    const bad = (ids) => { const r = split2(ids); r.approaches[0].children = ['cZZ']; return r; };
    const model = approachesModel((x) => bad(x.ids), (p) => prompts.push(p));
    const res = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.examined, 0);
    assert.equal(res.failed, 1);
    assert.equal(prompts.length, 2, 'exactly one retry');
    assert.ok(/## Try again/.test(prompts[1]) && /not a child of this question/.test(prompts[1]), 'the retry names the reason');
    const stored = readApproaches(dir);
    assert.ok(stored.o2.failed && !stored.o2.rivals, 'the page is recorded failed');
    void c1; void c2; void c3; void c4;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('W2 resume after a cost stop repeats no call; a second run makes no call', async () => {
  const { base, dir } = temp();
  try {
    // Two pages: o2 (c1..c4) and o3 (c5..c8).
    makeRun(dir, { build: (g) => {
      for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      for (const n of ['c5', 'c6', 'c7', 'c8']) addClosed(g, { question: `${n} under o3?`, parentIds: ['o3'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    } });

    const asked = [];
    const record = (p) => { const ids = [...p.matchAll(/^- (\w+) \(/gm)].map((x) => x[1]); asked.push(ids.some((i) => /under o2/.test(p)) ? 'o2' : 'o3'); };
    const model1 = approachesModel((x) => split2(x.ids), record);
    // A tiny cost limit so only the first page runs (each call costs ~$0.0007).
    const r1 = await approachesRun({ dir, env: ENV, yes: true, maxCost: 0.0005, callModelImpl: model1, now: AT, logger: silent });
    assert.equal(r1.stopped, true);
    assert.deepEqual([...new Set(asked)], ['o2'], 'only the first page was asked');
    assert.equal(Object.keys(readApproaches(dir)).length, 1);

    // Resume with room for the rest: only the second page is asked.
    const asked2 = [];
    const model2 = approachesModel((x) => split2(x.ids), (p) => { const ids = [...p.matchAll(/^- (\w+) \(/gm)].map((x) => x[1]); void ids; asked2.push(/under o2/.test(p) ? 'o2' : 'o3'); });
    const r2 = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: model2, now: AT, logger: silent });
    assert.ok(!r2.stopped);
    assert.deepEqual([...new Set(asked2)], ['o3'], 'the resume asked only the unfinished page');
    assert.equal(Object.keys(readApproaches(dir)).length, 2);

    // A third run finds nothing to do and makes no call.
    const r3 = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.equal(r3.examined, 0);
    assert.equal(r3.pending, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('W2 --retry-failed re-asks a failed page; a plain rerun does not', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => { for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }); } });
    const bad = (ids) => { const r = split2(ids); r.approaches[0].children = ['cZZ']; return r; };
    await approachesRun({ dir, env: ENV, yes: true, callModelImpl: approachesModel((x) => bad(x.ids)), now: AT, logger: silent });
    assert.ok(readApproaches(dir).o2.failed);

    // A plain rerun does not touch the failed entry (no call).
    const r2 = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.equal(r2.pending, 0);

    // --retry-failed re-asks it, and a good answer settles it.
    const r3 = await approachesRun({ dir, env: ENV, yes: true, retryFailed: true, callModelImpl: approachesModel((x) => split2(x.ids)), now: AT, logger: silent });
    assert.equal(r3.examined, 1);
    assert.ok(readApproaches(dir).o2.rivals);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Resume by source hash and stable approach ids.
// ---------------------------------------------------------------------------

test('W2 an unchanged page is not asked again; adding a child re-asks it, shows the earlier approaches, keeps an id and never reuses one', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => { for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }); } });

    // First run: two approaches, no ids supplied -> a1, a2 assigned.
    await approachesRun({ dir, env: ENV, yes: true, callModelImpl: approachesModel((x) => split2(x.ids)), now: AT, logger: silent });
    const first = readApproaches(dir).o2;
    assert.deepEqual(first.approaches.map((a) => a.id).sort(), ['a1', 'a2']);
    assert.equal(first.id_seq, 2);

    // An unchanged rerun makes no call.
    const unchanged = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.equal(unchanged.pending, 0);

    // Add a fifth child, changing the source hash.
    const g = readGraph(dir);
    addClosed(g, { question: 'c5 under o2?', parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);
    const c5 = g.nodes[g.nodes.length - 1].id;

    // Second run: keep a1 (same children), drop a2, add a brand-new approach.
    let seenPrompt = '';
    const model = approachesModel(
      (x) => {
        const [c1, c2, c3, c4] = x.ids;
        return {
          rivals: true, choice: 'What to optimize for interpretable parts', kind: 'approaches',
          approaches: [
            { id: 'a1', name: 'Alpha family of methods', description: 'The kept route grouping the same two questions.', children: [c1, c2] },
            { name: 'Gamma family of methods', description: 'A brand new route grouping the remaining questions here.', children: [c3, c4, x.ids[4]] }
          ], shared: [], other: [], other_choice: null
        };
      },
      (p) => { seenPrompt = p; }
    );
    const r = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(r.examined, 1);
    assert.ok(/a1:/.test(seenPrompt) && /a2:/.test(seenPrompt), 'the earlier approaches a1 and a2 are shown');
    const after = readApproaches(dir).o2;
    const kept = after.approaches.find((a) => a.name === 'Alpha family of methods');
    assert.equal(kept.id, 'a1', 'a kept approach keeps its id');
    const fresh = after.approaches.find((a) => a.name === 'Gamma family of methods');
    assert.equal(fresh.id, 'a3', 'a new approach gets an id past every id ever used — a2 is never reused');
    assert.equal(after.id_seq, 3);
    assert.ok(after.approaches.every((a) => a.id !== 'a2'), 'the dropped id a2 is gone and not reassigned');
    void c5;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// --dry-run.
// ---------------------------------------------------------------------------

test('W2 --dry-run makes no call and needs no API key', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => { for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }); } });
    let calls = 0;
    const res = await approachesRun({ dir, env: {}, dryRun: true, callModelImpl: async () => { calls += 1; return { text: '{}', usage: USAGE }; }, now: AT, logger: silent });
    assert.equal(calls, 0);
    assert.equal(res.dryRun, true);
    assert.equal(res.total, 1);
    assert.equal(res.pending, 1);
    assert.ok(!existsSync(runPaths(dir).approaches), 'nothing was written');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// The trial: fixed pages, no approaches.json, the answer-key exclusion.
// ---------------------------------------------------------------------------

test('W3 the trial always picks the same 20 pages, with o8 and o15 among them', REAL_ONLY, () => {
  const g = JSON.parse(readFileSync(REAL, 'utf8'));
  const a = trialPages(g);
  const b = trialPages(g);
  assert.equal(a.length, 20);
  assert.deepEqual(a, b, 'the choice is deterministic');
  assert.ok(a.includes('o8') && a.includes('o15'));
  // Eight more with an answer key, other than o8.
  const key = answerKey(g);
  const keyChosen = a.filter((p) => key.has(p));
  assert.ok(keyChosen.includes('o8'));
  assert.equal(keyChosen.length, 9, 'o8 plus eight more answer-key pages');
});

test('W3/W4 in the trial the answer-key gap is left out of the page; in a full run it is shown', REAL_ONLY, () => {
  const g = JSON.parse(readFileSync(REAL, 'utf8'));
  const notes = JSON.parse(readFileSync(join(process.cwd(), 'runs', 'mechinterp-decomposition', 'notes.json'), 'utf8'));
  const index = firstChildIndex(g);
  const key = answerKey(g);
  const mcIds = key.get('o8').mcIds;
  assert.ok(mcIds.has('o667'), 'o667 supplies o8\'s answer key');
  const full = buildContext(g, 'o8', { index, notes });
  const trial = buildContext(g, 'o8', { index, notes, excludeIds: mcIds });
  assert.ok(full.includes('o667'), 'the full-run context shows the gap');
  assert.ok(!trial.includes('o667'), 'the trial context omits it');
});

test('W3 the trial writes approaches-trial files, runs both models, resumes, and never writes approaches.json', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => {
      for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      for (const n of ['c5', 'c6', 'c7', 'c8']) addClosed(g, { question: `${n} under o3?`, parentIds: ['o3'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    } });

    const models = new Set();
    const model = approachesModel((x) => split2(x.ids), (_p, cfg) => models.add(cfg.model));
    const res = await approachesRun({ dir, trial: true, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.ok(!res.stopped);
    assert.deepEqual(res.pages.sort(), ['o2', 'o3']);
    assert.equal(models.size, 2, 'both the place and judge models were used');
    const tp = approachesTrialPaths(dir, '0.3');
    assert.ok(existsSync(tp.json) && existsSync(tp.md));
    assert.ok(!existsSync(runPaths(dir).approaches), 'the trial never writes approaches.json');

    // Every (page, model) has two stored answers.
    const stored = readApproachesTrial(dir, '0.3');
    for (const p of ['o2', 'o3']) for (const m of ['place', 'judge']) {
      assert.equal(stored.results[p][m].filter(Boolean).length, 2);
    }

    // A rerun makes no call (all slots filled).
    const res2 = await approachesRun({ dir, trial: true, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.ok(!res2.stopped);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// W4 measures, worked out by hand on a small example.
// ---------------------------------------------------------------------------

test('W4 each measure on a small hand-worked example', () => {
  // Two pages, o2 (answer key: c1 vs c2) and o3 (no key). The place model: for o2
  // the first answer separates c1/c2 and the second puts them together; for o3 the
  // first answer failed and the second found rivals.
  const { g, o1, o2, c1, c2, c3, c4 } = pageGraph();
  const o3 = addOpen(g, { question: 'a second goal?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const c = {};
  for (const n of ['c5', 'c6', 'c7', 'c8']) c[n] = addClosed(g, { question: `${n}?`, parentIds: [o3], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const index = firstChildIndex(g);

  const key = new Map([[o2, { pairs: new Set([[c1, c2].sort().join('|')]), children: new Set([c1, c2]), mcIds: new Set() }]]);
  const pages = [o2, o3];

  const ans1 = { rivals: true, choice: 'ch', kind: 'approaches', approaches: [{ id: 'a1', name: 'A', description: 'd', children: [c1, c3] }, { id: 'a2', name: 'B', description: 'd', children: [c2, c4] }], shared: [], other: [] };
  const ans2 = { rivals: true, choice: 'ch', kind: 'approaches', approaches: [{ id: 'a1', name: 'A', description: 'd', children: [c1, c2] }, { id: 'a2', name: 'B', description: 'd', children: [c3, c4] }], shared: [], other: [] };
  const ans3 = { rivals: true, choice: 'ch', kind: 'approaches', approaches: [{ id: 'a1', name: 'A', description: 'd', children: [c.c5, c.c6] }, { id: 'a2', name: 'B', description: 'd', children: [c.c7, c.c8] }], shared: [], other: [] };

  const stored = { pages, results: {
    [o2]: { place: [{ ok: true, cost: 0.01, result: ans1 }, { ok: true, cost: 0, result: ans2 }] },
    [o3]: { place: [{ ok: false, cost: 0.02, failed: 'x' }, { ok: true, cost: 0, result: ans3 }] }
  } };

  const m = trialMeasures({ graph: g, index, pages, key, model: 'place', stored });

  assert.equal(m.pagesWithKey, 1);
  // Measure 1 counts both answers of the key page o2 (W4a point 9): both found rivals.
  assert.equal(m.keyAnswers, 2);
  assert.equal(m.keyRivalAnswers, 2);
  assert.equal(m.keyRivalsRate, 1);
  // Measure 2 over both answers: ans1 separates c1/c2, ans2 puts them together.
  assert.equal(m.pairsConsidered, 2);
  assert.equal(m.pairsSeparated, 1);
  assert.equal(m.pairsLeftOut, 0);
  assert.equal(m.pairSeparatedRate, 0.5);
  assert.equal(m.agreeDenom, 1, 'only o2 has both answers present');
  assert.equal(m.agreePages, 1);
  assert.equal(m.pairAgreeDenom, 6, 'all six child pairs of o2 are placed by both answers');
  assert.equal(m.pairAgree, 2, 'the two pairs both answers agree on');
  assert.equal(m.failedPages, 1, 'o3 had a failed answer');
  assert.equal(m.avgApproaches, 2);
  assert.equal(m.childrenInApproachShare, 1);
  assert.equal(Number(m.costPerPage.toFixed(4)), 0.015);
  assert.equal(Number(m.estimatedAllPages.toFixed(4)), 0.03, '0.015 over two qualifying pages');
});

// ---------------------------------------------------------------------------
// sourceHash / needsApproaches.
// ---------------------------------------------------------------------------

test('W2 sourceHash covers the question and its children; needsApproaches tracks missing, stale, failed', () => {
  const { g, o2 } = pageGraph();
  const index = firstChildIndex(g);
  const h = sourceHash(g, o2, '0.1', index);
  assert.equal(sourceHash(g, o2, '0.1', index), h);
  assert.notEqual(sourceHash(g, o2, '0.2', index), h, 'the prompt version is part of the hash');

  const stored = {};
  assert.equal(needsApproaches(g, o2, stored, '0.1', { index }), true, 'missing needs asking');
  assert.equal(needsApproaches(g, o2, { [o2]: { source_hash: h, rivals: true } }, '0.1', { index }), false, 'a current entry is settled');
  assert.equal(needsApproaches(g, o2, { [o2]: { source_hash: 'stale', rivals: true } }, '0.1', { index }), true, 'a stale hash needs asking');
  assert.equal(needsApproaches(g, o2, { [o2]: { source_hash: h, failed: 'x' } }, '0.1', { index }), false, 'a failed entry is settled');
  assert.equal(needsApproaches(g, o2, { [o2]: { source_hash: h, failed: 'x' } }, '0.1', { index, retryFailed: true }), true, '--retry-failed re-asks a failure');
});

// ---------------------------------------------------------------------------
// W4b point 1: an approach may stand on a single question; the minimum is gone.
// ---------------------------------------------------------------------------

test('W4b-1 an approach may stand on one question, including a page where every approach has one', () => {
  const { g, o2, c1, c2, c3, c4 } = pageGraph();
  const index = firstChildIndex(g);
  const childIds = new Set([c1, c2, c3, c4]);

  // One closed child alone in an approach (weight 1), the rest together: accepted.
  const oneClosed = {
    rivals: true, choice: 'Which route is best here', kind: 'approaches',
    approaches: [
      { name: 'The single route here', description: 'Holds one route by itself here, a clearly different one.', children: [c1] },
      { name: 'Everything else here', description: 'Holds the other three routes together here.', children: [c2, c3, c4] }
    ], shared: [], other: [], other_choice: null
  };
  assert.equal(checkApproaches(g, index, o2, childIds, oneClosed).length, 0, 'an approach with one closed question is accepted');

  // A page where every approach holds exactly one question: accepted.
  const allSingles = {
    rivals: true, choice: 'Which route is best here', kind: 'approaches',
    approaches: [
      { name: 'Route A on its own', description: 'The first route standing alone here.', children: [c1] },
      { name: 'Route B on its own', description: 'The second route standing alone here.', children: [c2] },
      { name: 'Route C on its own', description: 'The third route standing alone here.', children: [c3] },
      { name: 'Route D on its own', description: 'The fourth route standing alone here.', children: [c4] }
    ], shared: [], other: [], other_choice: null
  };
  assert.equal(checkApproaches(g, index, o2, childIds, allSingles).length, 0, 'a page where every approach has one question is accepted');
});

// ---------------------------------------------------------------------------
// W4a point 4: short names; reasons' check is unchanged.
// ---------------------------------------------------------------------------

test('W4a-4 the name "Masking" passes, a two-letter name does not, and qx reasons still refuses 9 characters', () => {
  const { g, o2, c1, c2, c3, c4 } = pageGraph();
  const index = firstChildIndex(g);
  const childIds = new Set([c1, c2, c3, c4]);
  const prob = (name) => {
    const p = split2([c1, c2, c3, c4]);
    p.approaches[0].name = name;
    return checkApproaches(g, index, o2, childIds, p).join(' | ');
  };
  assert.equal(prob('Masking'), '', 'a 7-character name passes');
  assert.ok(/shorter than 3 characters/.test(prob('Ma')), 'a two-letter name is refused');
  // The wording check reasons uses is unchanged: 9 characters still too short.
  assert.ok(/shorter than 10 characters/.test(reasonTextProblem('nine char')), 'reasons still wants at least 10');
});

// ---------------------------------------------------------------------------
// W4a point 5: a field's own word is allowed when shown in a route or an answer.
// ---------------------------------------------------------------------------

test('W4a-5 "graph" in a description passes when shown in a route or an answer, and fails when shown nowhere', () => {
  // A page whose first child's answer mentions a graph; a note whose route does too.
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root goal', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How should the circuit be traced?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const withGraph = [{ paper_id: 'p1', answer: 'We built an attribution graph of the circuit.', answer_type: 'direct', evidence_anchor: 'R1' }];
  const c1 = addClosed(g, { question: 'does tracing A work?', parentIds: [o2], answers: withGraph, origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c2 = addClosed(g, { question: 'does tracing B work?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c3 = addClosed(g, { question: 'does tracing C work?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c4 = addClosed(g, { question: 'does tracing D work?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const index = firstChildIndex(g);
  const childIds = new Set([c1, c2, c3, c4]);

  const withDesc = () => {
    const p = split2([c1, c2, c3, c4]);
    p.approaches[0].description = 'The attribution graph route gathers the first two here.';
    return p;
  };

  // Shown in an answer on the page -> allowed.
  assert.equal(checkApproaches(g, index, o2, childIds, withDesc(), {}).length, 0, '"graph" is allowed when an answer uses it');
  // Shown in a route of the note -> allowed.
  const notes = { [o2]: { aspects: [{ aspect: 'tracing', routes: ['attribution graph construction'], children: [] }], disputes: '' } };
  // Rebuild without the graph-bearing answer so only the route supplies it.
  const g2 = newGraph();
  const p1 = addOpen(g2, { question: 'root goal', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const q2 = addOpen(g2, { question: 'How should the circuit be traced?', parentIds: [p1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const d = [];
  for (const n of ['does A?', 'does B?', 'does C?', 'does D?']) d.push(addClosed(g2, { question: n, parentIds: [q2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }));
  const idx2 = firstChildIndex(g2);
  const pDesc = split2(d);
  pDesc.approaches[0].description = 'The attribution graph route gathers the first two here.';
  assert.equal(checkApproaches(g2, idx2, q2, new Set(d), pDesc, { notes: { [q2]: notes[o2] } }).length, 0, '"graph" is allowed when a route uses it');
  // Shown nowhere -> refused.
  assert.ok(/building word "graph"/.test(checkApproaches(g2, idx2, q2, new Set(d), pDesc, {}).join(' | ')), '"graph" is refused when nothing on the page uses it');
});

// ---------------------------------------------------------------------------
// W4a point 3: an open child shows up to 4 of its sub-questions, and an answer-key
// question left out of the page is left out here too.
// ---------------------------------------------------------------------------

test('W4a-3 an open child shows at most four sub-questions and omits an excluded one', () => {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root goal', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'the page goal?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const open = addOpen(g, { question: 'an open child with many questions beneath?', parentIds: [o2], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  for (const n of ['b', 'c', 'd']) addClosed(g, { question: `sibling ${n}?`, parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const subs = [];
  for (const n of ['SUBONE', 'SUBTWO', 'SUBTHREE', 'SUBFOUR', 'SUBFIVE']) subs.push(addClosed(g, { question: `${n} sub-question?`, parentIds: [open], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }));
  const index = firstChildIndex(g);

  const full = buildContext(g, o2, { index });
  const openLine = full.split('\n').filter((l) => l.includes('SUB')).length;
  assert.equal(openLine, 4, 'only four of the five sub-questions are shown');
  assert.ok(!full.includes('SUBFIVE'), 'the fifth is cut');

  // Excluding the first sub-question (as the trial excludes an answer-key question)
  // drops it from the open child's list; the next four are shown instead.
  const trimmed = buildContext(g, o2, { index, excludeIds: new Set([subs[0]]) });
  assert.ok(!trimmed.includes('SUBONE'), 'the excluded sub-question is omitted');
  assert.ok(trimmed.includes('SUBFIVE'), 'the one that was cut before now has room');
});

// ---------------------------------------------------------------------------
// W4a point 6: a useful retry reports every problem with the previous answer.
// ---------------------------------------------------------------------------

test('W4a-6 a reply with three mistakes gets all three back, with its previous answer', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => { for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }); } });
    const prompts = [];
    let call = 0;
    // First answer has three mistakes: a duplicate name, a too-long description and
    // an unknown id. The second answer is clean.
    const model = approachesModel((x) => {
      call += 1;
      if (call === 1) {
        const [c1, c2, c3, c4] = x.ids;
        return {
          rivals: true, choice: 'What to optimize here', kind: 'approaches',
          approaches: [
            { name: 'Same name here', description: `${'x'.repeat(170)}.`, children: [c1, c2, 'cZZ'] },
            { name: 'Same name here', description: 'A valid route grouping two questions here.', children: [c3, c4] }
          ], shared: [], other: [], other_choice: null
        };
      }
      return split2(x.ids);
    }, (p) => prompts.push(p));
    const res = await approachesRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.examined, 1);
    assert.equal(prompts.length, 2, 'one retry');
    const retry = prompts[1];
    assert.ok(/two approaches share the name/.test(retry), 'problem 1 is reported');
    assert.ok(/longer than 160 characters/.test(retry), 'problem 2 is reported');
    assert.ok(/not a child of this question/.test(retry), 'problem 3 is reported');
    assert.ok(/Your previous answer was:/.test(retry) && /cZZ/.test(retry), 'the previous answer is included');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// W4a point 7: ids are kept through "no rivals" and failure, and never reused.
// ---------------------------------------------------------------------------

test('W4a-7 ids are never reused across approaches -> no rivals -> approaches, or with a failure between', async () => {
  const renamed = (r) => ({ ...r, approaches: r.approaches.map((a) => ({ ...a, name: `Other ${a.name}`.slice(0, 50) })) });
  const mutate = (dir, q) => {
    const g = readGraph(dir);
    const first = g.nodes.find((n) => n.parent_ids[0] === 'o2' && n.kind === 'closed');
    first.question = q;
    writeJsonAtomic(runPaths(dir).graph, g);
  };
  const build = (g) => { for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' }); };

  // Variant A: approaches -> no rivals -> approaches.
  const a = temp();
  try {
    makeRun(a.dir, { build });
    let phase = 'approaches';
    let lastPrompt = '';
    const model = approachesModel((x) => {
      if (phase === 'norivals') return { rivals: false, why: 'These are plain parts, each needed on its own here.' };
      return phase === 'others' ? renamed(split2(x.ids)) : split2(x.ids);
    }, (p) => { lastPrompt = p; });
    await approachesRun({ dir: a.dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.deepEqual(readApproaches(a.dir).o2.approaches.map((x) => x.id).sort(), ['a1', 'a2']);

    phase = 'norivals';
    mutate(a.dir, 'c1 under o2, reworded once?');
    await approachesRun({ dir: a.dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    const after2 = readApproaches(a.dir).o2;
    assert.equal(after2.rivals, false);
    assert.equal(after2.id_seq, 2, 'the id counter is kept through "no rivals"');

    phase = 'others'; // other approaches: one with an earlier name keeps its id (phase-y.test.js)
    mutate(a.dir, 'c1 under o2, reworded twice?');
    await approachesRun({ dir: a.dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    const after3 = readApproaches(a.dir).o2;
    assert.deepEqual(after3.approaches.map((x) => x.id).sort(), ['a3', 'a4'], 'new approaches never reuse a1 or a2');
    assert.ok(/a1:/.test(lastPrompt) && /a2:/.test(lastPrompt), 'the earlier approaches are still shown');
  } finally {
    rmSync(a.base, { recursive: true, force: true });
  }

  // Variant B: approaches -> failure -> approaches.
  const b = temp();
  try {
    makeRun(b.dir, { build });
    let phase = 'approaches';
    const model = approachesModel((x) => {
      if (phase === 'fail') { const r = split2(x.ids); r.approaches[0].children = ['cZZ']; return r; }
      return phase === 'others' ? renamed(split2(x.ids)) : split2(x.ids);
    });
    await approachesRun({ dir: b.dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.deepEqual(readApproaches(b.dir).o2.approaches.map((x) => x.id).sort(), ['a1', 'a2']);

    phase = 'fail';
    mutate(b.dir, 'c1 under o2, reworded once?');
    await approachesRun({ dir: b.dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.ok(readApproaches(b.dir).o2.failed, 'the page failed');
    assert.equal(readApproaches(b.dir).o2.id_seq, 2, 'the id counter is kept through a failure');

    phase = 'others'; // other approaches: one with an earlier name keeps its id (phase-y.test.js)
    mutate(b.dir, 'c1 under o2, reworded twice?');
    await approachesRun({ dir: b.dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.deepEqual(readApproaches(b.dir).o2.approaches.map((x) => x.id).sort(), ['a3', 'a4'], 'new approaches never reuse a1 or a2 after a failure');
  } finally {
    rmSync(b.base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// W4a point 8 / W4b: a new prompt version (0.3) starts a new trial and does not
// reuse or change the older 0.2 (or 0.1) files.
// ---------------------------------------------------------------------------

test('W4b-8 a 0.3 run writes 0.3 files and leaves the 0.2 files untouched', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => {
      for (const n of ['c1', 'c2', 'c3', 'c4']) addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      for (const n of ['c5', 'c6', 'c7', 'c8']) addClosed(g, { question: `${n} under o3?`, parentIds: ['o3'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    } });
    // An old trial from the previous prompt version (0.2) is already on disk.
    const old = approachesTrialPaths(dir, '0.2');
    writeJsonAtomic(old.json, { pages: ['oOld'], results: { marker: true } });

    await approachesRun({ dir, trial: true, env: ENV, yes: true, callModelImpl: approachesModel((x) => split2(x.ids)), now: AT, logger: silent });

    // The current (0.3) trial was written; the old 0.2 files are untouched.
    assert.ok(existsSync(approachesTrialPaths(dir, '0.3').json), 'the 0.3 trial file was written');
    assert.ok(existsSync(old.json), 'the 0.2 trial file still exists');
    assert.deepEqual(readApproachesTrial(dir, '0.2').pages, ['oOld'], 'the old 0.2 trial is unchanged');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// W4a point 1 & 10: no example in the prompt comes from this field.
// ---------------------------------------------------------------------------

test('W4a-1 the prompt names none of this field\'s words', () => {
  const text = readFileSync(join(process.cwd(), 'prompts', 'approaches.md'), 'utf8');
  for (const w of ['sparsity', 'sparse', 'latent', 'autoencoder', 'neural']) {
    assert.ok(!new RegExp(`\\b${w}\\b`, 'i').test(text), `the prompt must not contain "${w}"`);
  }
});

// ---------------------------------------------------------------------------
// W4b point 8: the trial's pages come from approaches-expected.json, in its order.
// ---------------------------------------------------------------------------

test('W4b --trial uses the expected pages in order, else the seeded 20, and stops on a non-qualifying page', REAL_ONLY, () => {
  const g = JSON.parse(readFileSync(REAL, 'utf8'));
  const index = firstChildIndex(g);
  const expected = JSON.parse(readFileSync(join(process.cwd(), 'runs', 'mechinterp-decomposition', 'approaches-expected.json'), 'utf8'));
  const want = Object.keys(expected.pages);
  assert.equal(want.length, 20, 'the expected file lists 20 pages');
  assert.deepEqual(trialPages(g, index, expected), want, 'exactly the expected pages, in the file order');
  // Without the file, the same seeded 20 as before.
  assert.equal(trialPages(g, index).length, 20);
  assert.ok(trialPages(g, index).includes('o8') && trialPages(g, index).includes('o15'));
  // A page that does not qualify stops with a message that names it.
  assert.throws(() => trialPages(g, index, { pages: { o8: 'rivals', o999: 'none' } }), /o999/);
});

// ---------------------------------------------------------------------------
// W4b: no label, gap_type, grounds or rationale reaches a prompt built for the
// trial's pages; the label never changes a prompt.
// ---------------------------------------------------------------------------

test('W4b no label, gap_type, grounds or rationale reaches a trial prompt', async () => {
  const build = (g) => {
    const c = [];
    for (const n of ['c1', 'c2', 'c3', 'c4']) c.push(addClosed(g, { question: `${n} under o2?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: `RATIONALEMARKER ${n}` }, { step: 'place' }));
    for (const n of ['c5', 'c6', 'c7', 'c8']) addClosed(g, { question: `${n} under o3?`, parentIds: ['o3'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    // A missing_comparison gap under o2 — the answer key, left out of the page in a
    // trial, carrying its own gap_type, grounds and a distinctive rationale.
    addOpen(g, { question: 'How do the first two routes under o2 compare?', parentIds: ['o2'], origin: 'generated', rationale: 'GAPRATIONALE', gapType: 'missing_comparison', grounds: [c[0], c[1]] }, { step: 'gaps' });
  };

  const runCapture = async (withExpected) => {
    const { base, dir } = temp();
    try {
      makeRun(dir, { build });
      if (withExpected) writeJsonAtomic(runPaths(dir).approachesExpected, { pages: { o2: 'rivals', o3: 'none' } });
      const prompts = {};
      const model = approachesModel((x) => split2(x.ids), (p) => {
        const page = /under o2/.test(p) ? 'o2' : 'o3';
        if (!prompts[page]) prompts[page] = p;
      });
      await approachesRun({ dir, trial: true, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
      return prompts;
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };

  const withoutExp = await runCapture(false);
  const withExp = await runCapture(true);

  for (const prompts of [withoutExp, withExp]) {
    for (const p of Object.values(prompts)) {
      for (const w of ['RATIONALEMARKER', 'GAPRATIONALE', 'gap_type', 'grounds', 'rationale']) {
        assert.ok(!p.includes(w), `a trial prompt leaked "${w}"`);
      }
    }
  }
  // The label never changes a prompt: o2 and o3 get identical prompts either way.
  assert.equal(withExp.o2, withoutExp.o2, 'the label does not change o2\'s prompt');
  assert.equal(withExp.o3, withoutExp.o3, 'the label does not change o3\'s prompt');
});

// ---------------------------------------------------------------------------
// W4b point 9: the two label measures, on a page of each label, with a failed
// answer counting as a miss on both kinds.
// ---------------------------------------------------------------------------

test('W4b the two label measures count hits and misses, a failed answer a miss on both', () => {
  const { g, o1, o2, c1, c2, c3, c4 } = pageGraph();
  const o3 = addOpen(g, { question: 'a second goal?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  for (const n of ['c5', 'c6', 'c7', 'c8']) addClosed(g, { question: `${n}?`, parentIds: [o3], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const o4 = addOpen(g, { question: 'a third goal?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  for (const n of ['c9', 'c10', 'c11', 'c12']) addClosed(g, { question: `${n}?`, parentIds: [o4], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const index = firstChildIndex(g);

  const rivalsAns = { rivals: true, choice: 'ch', kind: 'approaches', approaches: [{ id: 'a1', name: 'A', description: 'd', children: [c1, c2] }, { id: 'a2', name: 'B', description: 'd', children: [c3, c4] }], shared: [], other: [] };
  const noneAns = { rivals: false, why: 'plain parts here' };
  const fail = { ok: false, cost: 0, failed: 'x' };

  const expected = { [o2]: 'rivals', [o3]: 'none', [o4]: 'unclear' };
  const pages = [o2, o3, o4];
  const key = new Map();
  const stored = { pages, results: {
    [o2]: { place: [{ ok: true, cost: 0, result: rivalsAns }, fail] }, // rivals page: a hit, then a failed miss
    [o3]: { place: [{ ok: true, cost: 0, result: noneAns }, fail] },   // none page: a hit, then a failed miss
    [o4]: { place: [{ ok: true, cost: 0, result: rivalsAns }, fail] }  // unclear page: counts in neither
  } };

  const m = trialMeasures({ graph: g, index, pages, key, model: 'place', stored, expected });
  assert.equal(m.labelRivalsHit, 1);
  assert.equal(m.labelRivalsTotal, 2, 'the failed answer counts as a miss on the rivals page; the unclear page is excluded');
  assert.equal(m.labelRivalsRate, 0.5);
  assert.equal(m.labelNoneHit, 1);
  assert.equal(m.labelNoneTotal, 2, 'the failed answer counts as a miss on the none page');
  assert.equal(m.labelNoneRate, 0.5);
});
