// Phase U (reasons and new angles in the export) tests. No real API or network:
// every model call is mocked, and --dry-run makes no call at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initRun } from '../src/init.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph, readReasons } from '../src/runs.js';
import {
  createGraph,
  addOpen,
  addClosed,
  addGap,
  move,
  insertIntermediate,
  getNode
} from '../src/graph.js';
import {
  reasonSources,
  hashSource,
  needsWording,
  newAngleFor,
  reasonTextProblem,
  buildReasonItem,
  reasonsRun
} from '../src/reasons.js';
import { buildOrcaImport, validateOrcaImport, exportOrca } from '../src/export-orca.js';
import { consolidateRun } from '../src/consolidate.js';
import { updateRun } from '../src/update.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { BudgetReachedError } from '../src/usage.js';
import { newUpdateRecord, writeUpdate, updatePaths, readUpdate } from '../src/update-runs.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-28T00:00:00Z');
const USAGE = { inputTokens: 10, outputTokens: 5 };
const ans = (pid, type = 'direct') => [{ paper_id: pid, answer: 'Yes.', answer_type: type, evidence_anchor: 'R1' }];
const GOOD = 'These examine closely related things and sit well where they now are.';

function temp(prefix = 'qx-u-') {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return { base, dir: join(base, 'run') };
}

function newGraph(shape = { fan_out_min: 2, fan_out_max: 10, max_depth: 6 }) {
  return createGraph({
    name: 'run',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape
  });
}

// A reasons mock: `respond(id, call)` returns the text for an item, or undefined to
// omit it from the response. Records every prompt through onCall.
function reasonsModel(respond, onCall) {
  let call = 0;
  return async (config, prompt) => {
    call += 1;
    if (onCall) onCall(prompt, call);
    const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
    const out = [];
    for (const id of ids) {
      const t = respond(id, call, prompt);
      if (t !== undefined && t !== null) out.push({ id, text: t });
    }
    return { text: JSON.stringify({ reasons: out }), usage: USAGE };
  };
}

// ---------------------------------------------------------------------------
// U1: reasonSources — which questions get a reason, and of which kind.
// ---------------------------------------------------------------------------

test('U1 reasonSources: group (with rationale and with the entry reason), move, and no-reason cases', () => {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'g3', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });

  // Plain closed children of o2 (add_closed -> no reason).
  const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c3 = addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });

  // A group with a non-empty rationale: raw reason is the node's rationale.
  const interA = insertIntermediate(g, { question: 'How do c1 and c2 relate under o2?', parentId: o2, childIds: [c1, c2], rationale: 'GROUP RATIONALE', ideal: 'i', relation: 'r' }, { step: 'split', reason: 'entry reason A' });
  // A group whose node has an empty rationale: raw reason falls back to the entry.
  const interB = insertIntermediate(g, { question: 'How do these others relate?', parentId: o2, childIds: [c3], rationale: '', ideal: 'i', relation: 'r' }, { step: 'split', reason: 'ENTRY REASON B' });

  // A plain move: raw reason is the move entry's reason.
  const cM = addClosed(g, { question: 'cM?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  move(g, cM, [o3], { step: 'match', reason: 'MOVE REASON' });

  // Moved, then gathered under a new question: the gather is the last placing entry
  // and the node is not the new question, so it gets no reason.
  const cMG = addClosed(g, { question: 'cMG?', parentIds: [o2], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const cMG2 = addClosed(g, { question: 'cMG2?', parentIds: [o3], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  move(g, cMG, [o3], { step: 'match', reason: 'moved first' });
  insertIntermediate(g, { question: 'How do cMG and cMG2 relate?', parentId: o3, childIds: [cMG, cMG2], rationale: 'gather', ideal: 'i', relation: 'r' }, { step: 'split', reason: 'gather reason' });

  // Gathered under a new question, then moved: the move is the last placing entry.
  const cGM = addClosed(g, { question: 'cGM?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const cGM2 = addClosed(g, { question: 'cGM2?', parentIds: [o2], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const interC = insertIntermediate(g, { question: 'How do cGM and cGM2 relate?', parentId: o2, childIds: [cGM, cGM2], rationale: 'gather', ideal: 'i', relation: 'r' }, { step: 'split', reason: 'gather C' });
  move(g, cGM, [o3], { step: 'match', reason: 'GATHERED THEN MOVED' });

  const sources = reasonSources(g);
  const byId = new Map(sources.map((s) => [s.id, s]));

  assert.equal(byId.get(interA).kind, 'group');
  assert.equal(byId.get(interA).raw, 'GROUP RATIONALE');
  assert.equal(byId.get(interB).kind, 'group');
  assert.equal(byId.get(interB).raw, 'ENTRY REASON B', 'an empty rationale falls back to the history entry reason');
  assert.equal(byId.get(cM).kind, 'move');
  assert.equal(byId.get(cM).raw, 'MOVE REASON');

  // No reason for the plain closed nodes or the open goals.
  assert.ok(!byId.has(c1) && !byId.has(c2) && !byId.has(c3));
  assert.ok(!byId.has(o1) && !byId.has(o2) && !byId.has(o3));
  // Moved-then-gathered: no reason.
  assert.ok(!byId.has(cMG), 'a question moved then gathered under a new one gets no reason');
  // Gathered-then-moved: the move's reason.
  assert.equal(byId.get(cGM).kind, 'move');
  assert.equal(byId.get(cGM).raw, 'GATHERED THEN MOVED');
  // interC is itself a group source.
  assert.equal(byId.get(interC).kind, 'group');
  // parentId is the node's first parent.
  assert.equal(byId.get(cM).parentId, o3);
});

// ---------------------------------------------------------------------------
// U2: hashSource and needsWording.
// ---------------------------------------------------------------------------

test('U2 hashSource depends on raw, kind and parent; needsWording tracks missing, stale, settled', () => {
  const s = { id: 'c1', kind: 'move', raw: 'a reason', parentId: 'o2' };
  const h = hashSource(s);
  assert.equal(hashSource({ ...s }), h, 'the same source hashes the same');
  assert.notEqual(hashSource({ ...s, raw: 'other' }), h);
  assert.notEqual(hashSource({ ...s, kind: 'group' }), h);
  assert.notEqual(hashSource({ ...s, parentId: 'o3' }), h);

  assert.equal(needsWording(s, {}), true, 'missing needs wording');
  assert.equal(needsWording(s, { c1: { source_hash: 'STALE', text: 'x' } }), true, 'a stale hash needs wording');
  assert.equal(needsWording(s, { c1: { source_hash: h, text: 'x' } }), false, 'a worded, current entry is settled');
  assert.equal(needsWording(s, { c1: { source_hash: h, failed: 'why' } }), false, 'a failed, current entry is settled (no re-ask)');
});

// ---------------------------------------------------------------------------
// U2: the content checks on one worded reason.
// ---------------------------------------------------------------------------

test('U2 reasonTextProblem catches every content check', () => {
  assert.equal(reasonTextProblem(GOOD), null, 'a plain one-sentence reason passes');
  assert.ok(/shorter than 10/.test(reasonTextProblem('too')));
  assert.ok(/longer than 240/.test(reasonTextProblem('A ' + 'x'.repeat(260) + '.')));
  assert.ok(/single sentence/.test(reasonTextProblem('First sentence here. Second one here too.')));
  assert.ok(/internal id/.test(reasonTextProblem('These both sit under o478 as expected now.')));
  assert.ok(/internal id/.test(reasonTextProblem('These relate to c551 in a clear way here.')));
  for (const w of ['goal', 'sub-goal', 'node', 'child', 'parent', 'branch', 'note', 'aspect', 'fan-out', 'band', 'depth', 'flat list', 'graph']) {
    const text = `These relate as a ${w} in the field of study here.`;
    assert.ok(/building word/.test(reasonTextProblem(text) || ''), `the word "${w}" is forbidden`);
  }
  // A word that merely contains a forbidden substring is allowed.
  assert.equal(reasonTextProblem('These bandwidth results sit together reasonably well.'), null, '"bandwidth" is not the word "band"');
});

// ---------------------------------------------------------------------------
// U2: buildReasonItem includes the named questions and, for a group, its children.
// ---------------------------------------------------------------------------

test('U2 buildReasonItem shows named questions and group children', () => {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const c1 = addClosed(g, { question: 'about reconstruction error?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c2 = addClosed(g, { question: 'about feature geometry?', parentIds: [o2], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const inter = insertIntermediate(g, { question: 'How do these relate?', parentId: o2, childIds: [c1, c2], rationale: `sits beside ${c1} and ${c2} under ${o2}`, ideal: 'i', relation: 'r' }, { step: 'split', reason: 'e' });
  const src = reasonSources(g).find((s) => s.id === inter);
  const block = buildReasonItem(g, src);
  assert.ok(block.includes(`Item ${inter} (group)`));
  assert.ok(block.includes('about reconstruction error?'), 'the named question text is shown');
  assert.ok(block.includes('about feature geometry?'), 'both named question texts are shown');
  assert.ok(block.includes('some of the questions gathered here'), 'group children are listed');
});

// ---------------------------------------------------------------------------
// U2: reasonsRun — wording, the one retry, a second failure, missing ids, resume,
// a second run with no call, and a changed raw reason.
// ---------------------------------------------------------------------------

// A run dir whose graph has two move reason sources (cA, cB) and one group (inter).
function twoSourceRun(dir) {
  let ids;
  makeRun(dir, {
    build: (g) => {
      const o2 = 'o2';
      const o3 = 'o3';
      const cA = addClosed(g, { question: 'cA?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      const cB = addClosed(g, { question: 'cB?', parentIds: [o2], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      addClosed(g, { question: 'keep?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      move(g, cA, [o3], { step: 'match', reason: 'cA fits o3 better' });
      move(g, cB, [o3], { step: 'match', reason: 'cB fits o3 better' });
      ids = { cA, cB, o2, o3 };
    }
  });
  return ids;
}

test('U2 reasonsRun words sources, writes reasons.json and reasons.md', async () => {
  const { base, dir } = temp('qx-u-word-');
  try {
    const { cA, cB } = twoSourceRun(dir);
    const res = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: reasonsModel(() => GOOD), now: AT, logger: silent });
    assert.equal(res.worded, 2);
    assert.equal(res.failed, 0);
    const reasons = readReasons(dir);
    assert.equal(reasons[cA].text, GOOD);
    assert.equal(reasons[cB].text, GOOD);
    assert.ok(reasons[cA].source_hash && reasons[cA].kind === 'move');
    assert.ok(existsSync(runPaths(dir).reasonsMd), 'reasons.md was written');
    const md = readFileSync(runPaths(dir).reasonsMd, 'utf8');
    assert.ok(md.includes('raw reason: cA fits o3 better'));
    assert.ok(md.includes(GOOD));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 a failed first attempt is asked again once and accepted on the retry', async () => {
  const { base, dir } = temp('qx-u-retry-');
  try {
    const { cA } = twoSourceRun(dir);
    let calls = 0;
    // cA is too short on the first call, good on the retry; cB is always good.
    const model = reasonsModel((id, call) => {
      if (id === cA && call === 1) return 'no';
      return GOOD;
    }, () => { calls += 1; });
    const res = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.worded, 2, 'both end up worded');
    assert.equal(res.failed, 0);
    assert.equal(calls, 2, 'exactly one retry call was made');
    assert.equal(readReasons(dir)[cA].text, GOOD);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 a second failure leaves no reason (a failed entry)', async () => {
  const { base, dir } = temp('qx-u-fail2-');
  try {
    const { cA, cB } = twoSourceRun(dir);
    // cA is always too short; cB is always good.
    const model = reasonsModel((id) => (id === cA ? 'no' : GOOD));
    const res = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.worded, 1);
    assert.equal(res.failed, 1);
    const reasons = readReasons(dir);
    assert.ok(reasons[cA].failed && !reasons[cA].text, 'cA has a recorded failure and no text');
    assert.equal(reasons[cB].text, GOOD);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 an id missing from the response is a failure, then can succeed on the retry', async () => {
  const { base, dir } = temp('qx-u-missing-');
  try {
    const { cA } = twoSourceRun(dir);
    // cA is omitted entirely on the first call, returned on the retry.
    const model = reasonsModel((id, call) => {
      if (id === cA && call === 1) return undefined;
      return GOOD;
    });
    const res = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.worded, 2);
    assert.equal(readReasons(dir)[cA].text, GOOD);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 an interrupted run resumes without repeating a finished call; a second run makes no call', async () => {
  const { base, dir } = temp('qx-u-resume-');
  try {
    // 21 move sources -> two batches (20 + 1).
    let ids = [];
    makeRun(dir, {
      build: (g) => {
        for (let i = 0; i < 21; i += 1) {
          const c = addClosed(g, { question: `c${i}?`, parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
          move(g, c, ['o3'], { step: 'match', reason: `reason ${i}` });
          ids.push(c);
        }
      }
    });

    // First run: batch 1 words fine; the second call throws a budget stop.
    const seen1 = [];
    const stopModel = reasonsModel(() => GOOD, (prompt, call) => {
      seen1.push([...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]));
      if (call === 2) throw new BudgetReachedError(100, 1);
    });
    const r1 = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: stopModel, now: AT, logger: silent });
    assert.equal(r1.stopped, true, 'the first run stopped at the budget');
    const after1 = readReasons(dir);
    assert.equal(Object.keys(after1).length, 20, 'only the first batch was written');

    // Resume: only the remaining item is asked for.
    const seen2 = [];
    const model2 = reasonsModel(() => GOOD, (prompt) => seen2.push([...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1])));
    const r2 = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: model2, now: AT, logger: silent });
    assert.ok(!r2.stopped);
    const asked2 = seen2.flat();
    assert.equal(asked2.length, 1, 'the resume asked for exactly the one unfinished item');
    const firstBatchIds = seen1[0];
    assert.ok(!asked2.some((id) => firstBatchIds.includes(id)), 'no finished item was re-asked');
    assert.equal(Object.keys(readReasons(dir)).length, 21);

    // A second run finds nothing to do and makes no call.
    const r3 = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.equal(r3.worded, 0);
    assert.equal(r3.pending, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 a changed raw reason is worded again; an unchanged one is not', async () => {
  const { base, dir } = temp('qx-u-changed-');
  try {
    const { cA, cB } = twoSourceRun(dir);
    await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: reasonsModel(() => GOOD), now: AT, logger: silent });

    // Change cB's move reason in the graph history, so its source hash changes.
    const g = readGraph(dir);
    for (const h of g.history) if (h.action === 'move' && h.node_ids[0] === cB) h.reason = 'cB fits o3 much better now';
    writeJsonAtomic(runPaths(dir).graph, g);

    const asked = [];
    const model = reasonsModel(() => GOOD, (prompt) => asked.push(...[...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1])));
    const res = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.worded, 1, 'only the changed reason was reworded');
    assert.deepEqual([...new Set(asked)], [cB], 'only cB was asked for');
    assert.ok(!asked.includes(cA), 'the unchanged cA was not re-asked');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 --dry-run makes no call and reports the counts', async () => {
  const { base, dir } = temp('qx-u-dry-');
  try {
    twoSourceRun(dir);
    let calls = 0;
    const res = await reasonsRun({ dir, env: ENV, dryRun: true, callModelImpl: async () => { calls += 1; return { text: '{}', usage: USAGE }; }, now: AT, logger: silent });
    assert.equal(calls, 0);
    assert.equal(res.dryRun, true);
    assert.equal(res.total, 2);
    assert.equal(res.pending, 2);
    assert.equal(res.byKind.move, 2);
    assert.ok(!existsSync(runPaths(dir).reasons), 'nothing was written');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('U2 reasonsRun drops entries for nodes that no longer have a reason source', async () => {
  const { base, dir } = temp('qx-u-drop-');
  try {
    const { cA } = twoSourceRun(dir);
    // Pre-seed a stale entry for a node id that has no source.
    writeJsonAtomic(runPaths(dir).reasons, { oGhost: { kind: 'move', source_hash: 'x', text: 'gone' } });
    await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: reasonsModel(() => GOOD), now: AT, logger: silent });
    const reasons = readReasons(dir);
    assert.ok(!reasons.oGhost, 'the orphaned entry was dropped');
    assert.ok(reasons[cA], 'real sources are present');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// U3: new angles from the goal notes.
// ---------------------------------------------------------------------------

test('U3 newAngleFor: nearest ancestor, most recent entry, late excluded, none', () => {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'g3', parentIds: [o2], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const cX = addClosed(g, { question: 'cX?', parentIds: [o3], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const cLate = addClosed(g, { question: 'cLate?', parentIds: [o3], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const cNone = addClosed(g, { question: 'cNone?', parentIds: [o3], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });

  const notes = {
    [o3]: {
      surprises: [
        { child: cX, outcome: 'new_aspect', aspect: 'An older angle', date: '2025-01' },
        { child: cX, outcome: 'new_aspect', aspect: 'Neuron basis beyond MLP layers', date: '2025-06' },
        { child: cX, outcome: 'new_route', aspect: 'a route, not an aspect', date: '2025-07' },
        { child: cLate, outcome: 'new_aspect', aspect: 'A late angle', late: true, date: '2025-03' }
      ]
    },
    [o2]: {
      surprises: [{ child: cX, outcome: 'new_aspect', aspect: 'A higher-up angle', date: '2025-02' }]
    }
  };

  // Nearest (o3) wins over the higher ancestor, and the most recent entry's aspect.
  assert.deepEqual(newAngleFor(g, notes, getNode(g, cX)), { parent: o3, text: 'Neuron basis beyond MLP layers' });
  // A late-only surprise gives no new angle.
  assert.equal(newAngleFor(g, notes, getNode(g, cLate)), null);
  // No matching surprise anywhere above: no new angle.
  assert.equal(newAngleFor(g, notes, getNode(g, cNone)), null);
});

test('U3 newAngleFor skips an empty or over-200-character aspect at the nearest match', () => {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const cBig = addClosed(g, { question: 'cBig?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const notes = {
    [o2]: {
      surprises: [{ child: cBig, outcome: 'new_aspect', aspect: 'x'.repeat(201), date: '2025-01' }]
    },
    [o1]: {
      surprises: [{ child: cBig, outcome: 'new_aspect', aspect: 'a fine angle higher up', date: '2025-01' }]
    }
  };
  // The nearest match has an over-long aspect, so no new angle is taken (the walk
  // does not continue past the nearest match).
  assert.equal(newAngleFor(g, notes, getNode(g, cBig)), null);
});

// ---------------------------------------------------------------------------
// U4: the export carries reason and new_angle, counts them, and reports what is
// missing or out of date.
// ---------------------------------------------------------------------------

function exportGraph() {
  const g = newGraph();
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const cKeep = addClosed(g, { question: 'cKeep?', parentIds: [o2], answers: ans('arxiv-p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const cMove = addClosed(g, { question: 'cMove?', parentIds: [o2], answers: ans('arxiv-p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  move(g, cMove, [o3], { step: 'match', reason: 'cMove fits o3 better' });
  g.papers = [{ id: 'arxiv-p1', title: 'P1', link: 'https://arxiv.org/abs/p1', published: '2025-06-01', screen: 'in_scope', processed: true, closed_question_ids: [cKeep, cMove] }];
  return { g, ids: { o1, o2, o3, cKeep, cMove } };
}
const PAPERS = [{ id: 'arxiv-p1', title: 'P1', url: 'https://arxiv.org/abs/p1', published: '2025-06-01' }];

test('U4 a reason is exported only when its source hash matches; a stale one is left out and reported', () => {
  const { g, ids } = exportGraph();
  const src = reasonSources(g).find((s) => s.id === ids.cMove);

  // Fresh hash -> the reason is exported.
  const good = buildOrcaImport({
    graph: g, papers: PAPERS, getStage1: () => null, version: '0.16', generatedOn: '2026-12-28',
    reasons: { [ids.cMove]: { kind: 'move', source_hash: hashSource(src), text: 'Sits better where parameter work collects.' } }
  });
  const q = (id) => good.data.questions.find((x) => x.id === id);
  assert.equal(q(ids.cMove).reason, 'Sits better where parameter work collects.');
  assert.equal(good.counts.reasons, 1);
  assert.equal(good.counts.reasons_missing, 0);
  assert.deepEqual(validateOrcaImport(good.data), []);

  // Stale hash -> no reason exported, and it is counted as missing.
  const stale = buildOrcaImport({
    graph: g, papers: PAPERS, getStage1: () => null, version: '0.16', generatedOn: '2026-12-28',
    reasons: { [ids.cMove]: { kind: 'move', source_hash: 'STALE', text: 'should not appear' } }
  });
  assert.equal(stale.data.questions.find((x) => x.id === ids.cMove).reason, undefined);
  assert.equal(stale.counts.reasons, 0);
  assert.equal(stale.counts.reasons_missing, 1);
});

test('U4 a new_angle is exported for a closed question and counted', () => {
  const { g, ids } = exportGraph();
  const notes = { [ids.o3]: { surprises: [{ child: ids.cMove, outcome: 'new_aspect', aspect: 'A fresh angle', date: '2025-06' }] } };
  const out = buildOrcaImport({ graph: g, papers: PAPERS, getStage1: () => null, version: '0.16', generatedOn: '2026-12-28', notes });
  const q = out.data.questions.find((x) => x.id === ids.cMove);
  assert.deepEqual(q.new_angle, { parent: ids.o3, text: 'A fresh angle' });
  assert.equal(out.counts.new_angles, 1);
  assert.deepEqual(validateOrcaImport(out.data), []);
});

test('U4 the validator checks reason and new_angle at and over their limits', () => {
  const base = {
    format: 'orca-import/1',
    source: { key: 'k' },
    tag_groups: [],
    questions: [
      { id: 'o1', text: 'root', parent: null, tags: {} },
      { id: 'o2', text: 'child', parent: 'o1', tags: {} },
      { id: 'c1', text: 'leaf', parent: 'o2', tags: {} }
    ],
    answers: []
  };
  const withReason = (r) => ({ ...base, questions: base.questions.map((q) => (q.id === 'c1' ? { ...q, reason: r } : q)) });
  assert.deepEqual(validateOrcaImport(withReason('x'.repeat(300))), [], 'a 300-character reason is allowed');
  assert.ok(validateOrcaImport(withReason('x'.repeat(301))).some((e) => /reason must be a string of 1–300/.test(e)));

  const withAngle = (na) => ({ ...base, questions: base.questions.map((q) => (q.id === 'c1' ? { ...q, new_angle: na } : q)) });
  assert.deepEqual(validateOrcaImport(withAngle({ parent: 'o1', text: 'x'.repeat(200) })), [], 'a 200-character new_angle text under an ancestor is allowed');
  assert.ok(validateOrcaImport(withAngle({ parent: 'o1', text: 'x'.repeat(201) })).some((e) => /new_angle.text must be a string of 1–200/.test(e)));
  assert.ok(validateOrcaImport(withAngle({ parent: 'oZ', text: 'ok' })).some((e) => /not a question in the file/.test(e)));
  // A parent that is not above the question (a sibling leaf) is rejected.
  const sibling = { ...base, questions: [...base.questions, { id: 'c2', text: 'other leaf', parent: 'o2', tags: {} }] };
  sibling.questions = sibling.questions.map((q) => (q.id === 'c1' ? { ...q, new_angle: { parent: 'c2', text: 'ok' } } : q));
  assert.ok(validateOrcaImport(sibling).some((e) => /not above it/.test(e)));
});

test('U4 exportOrca reads reasons.json and notes.json and names the command when reasons are missing', () => {
  const { base, dir } = temp('qx-u-exp-');
  try {
    const { g, ids } = exportGraph();
    initRun({ dir, name: 'run' });
    writeJsonAtomic(runPaths(dir).graph, g);
    writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'arxiv-p1', arxiv_id: 'p1', title: 'P1', url: 'https://arxiv.org/abs/p1', published: '2025-06-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/p1.txt', char_count: 100, processed: true }] });

    // No reasons.json yet -> one reason source is missing; the log names the command.
    const logs = [];
    const res = exportOrca({ dir, now: AT(), logger: { log: (m) => logs.push(m), error() {} } });
    assert.equal(res.counts.reasons, 0);
    assert.equal(res.counts.reasons_missing, 1);
    assert.ok(logs.some((l) => /qx reasons run/.test(l)), 'the log names "qx reasons <run>"');

    // Now fill the reason; the export carries it and reports none missing.
    const src = reasonSources(g).find((s) => s.id === ids.cMove);
    writeJsonAtomic(runPaths(dir).reasons, { [ids.cMove]: { kind: 'move', source_hash: hashSource(src), text: 'Sits where parameter work gathers.' } });
    const res2 = exportOrca({ dir, now: AT(), logger: silent });
    assert.equal(res2.counts.reasons, 1);
    assert.equal(res2.counts.reasons_missing, 0);
    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.equal(orca.questions.find((q) => q.id === ids.cMove).reason, 'Sits where parameter work gathers.');
    // The two tag labels changed, keys kept.
    const kind = orca.tag_groups.find((gg) => gg.key === 'kind');
    assert.ok(kind.values.some((v) => v.key === 'review_goal' && v.label === 'From the review'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// U5: qx consolidate and qx update still export when the wording step fails.
// ---------------------------------------------------------------------------

// A consolidation mock whose reasons branch always returns a forbidden word, so
// every reason fails both attempts.
function consolidateMockFailingReasons({ tidyByGoal = {} } = {}) {
  return async (config, prompt) => {
    const usage = USAGE;
    if (prompt.includes('# Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: 't', disputes: '', dependencies: '', checks: [] }), usage };
    if (prompt.includes('# Tidy one goal')) {
      const m = prompt.match(/goal \((o\d+)\):/);
      return { text: JSON.stringify({ proposals: tidyByGoal[m ? m[1] : ''] || [] }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'r' })) }), usage };
    }
    if (prompt.includes('# Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Reword why a question')) {
      const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
      return { text: JSON.stringify({ reasons: ids.map((id) => ({ id, text: 'This belongs under the same goal as the others.' })) }), usage };
    }
    throw new Error('unexpected prompt: ' + prompt.slice(0, 50));
  };
}

test('U5 qx consolidate exports even when the wording step fails; the moved question has no reason', async () => {
  const { base, dir } = temp('qx-u-cons-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 5 });
    const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
    const o4 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'q1?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c3 = addClosed(g, { question: 'q3?', parentIds: [o2], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'q6?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'q4?', parentIds: [o4], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [
      { id: 'p1', title: 'p1', link: 'https://arxiv.org/abs/p1', published: '2025-06-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 1, late: false },
      { id: 'L', title: 'L', link: 'https://arxiv.org/abs/L', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 2, late: true }
    ];
    initRun({ dir, name: 'run' });
    writeJsonAtomic(runPaths(dir).graph, g);
    writeJsonAtomic(runPaths(dir).papers, { papers: [
      { id: 'p1', arxiv_id: 'p1', title: 'p1', url: 'https://arxiv.org/abs/p1', published: '2025-06-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/p1.txt', char_count: 100, processed: true },
      { id: 'L', arxiv_id: 'L', title: 'L', url: 'https://arxiv.org/abs/L', published: '2025-01-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/L.txt', char_count: 100, processed: true }
    ] });

    const tidyByGoal = { [o2]: [{ kind: 'move', node_id: c3, new_parent_id: o4, relation: 'a parameter result', reason: 'fits parameters' }] };
    const res = await consolidateRun({ dir, env: ENV, yes: true, callModelImpl: consolidateMockFailingReasons({ tidyByGoal }), now: AT, logger: silent });
    assert.ok(res.number, 'the consolidation completed');

    // The export was still written, without a reason on the moved question.
    assert.ok(existsSync(runPaths(dir).orcaImport), 'the export was written despite the wording failure');
    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.equal(orca.questions.find((q) => q.id === c3).reason, undefined, 'the moved question carries no reason');
    assert.ok(orca.counts === undefined); // counts live on the build result, not the file
    // The report says the wording could not complete.
    const report = readFileSync(updatePaths(dir, res.number).reportMd, 'utf8');
    assert.ok(/Could not be worded/.test(report));
    // reasons.json recorded the failure for c3.
    assert.ok(readReasons(dir)[c3].failed, 'the failure was recorded');
    void c1;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// A compact arXiv-style client (search returns nothing; metadata + /html/ full text).
function fakeClient(meta = {}) {
  return {
    async searchPage() { return { totalResults: 0, entries: [] }; },
    async request(url) {
      const m = /id_list=([^&]+)/.exec(url);
      if (m) {
        const id = decodeURIComponent(m[1]);
        const d = meta[id];
        if (!d) return '<feed></feed>';
        return `<feed><entry><id>http://arxiv.org/abs/${id}</id><title>${d.title}</title><summary>${d.abstract || 'abs'}</summary><published>${d.published}T00:00:00Z</published><author><name>A. Author</name></author></entry></feed>`;
      }
      if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`;
      return '<feed></feed>';
    },
    async requestBytes() { throw new Error('no pdf'); }
  };
}

test('U5 qx update exports even when the wording step fails; the matched question has no reason', async () => {
  const { base, dir } = temp('qx-u-upd-');
  try {
    // Existing graph: an answer under o2 from 2025 that will answer a raised question.
    let existingClosed;
    makeRun(dir, {
      build: (g) => {
        existingClosed = addClosed(g, { question: 'does method M generalize to larger models?', parentIds: ['o2'], answers: [{ paper_id: 'arxiv-2025', answer: 'Yes, it generalizes.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        g.papers = [{ id: 'arxiv-2025', title: 'A 2025 paper', link: 'https://arxiv.org/abs/2501.00025', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [existingClosed], placed_seq: 1, late: false }];
      }
    });
    writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'arxiv-2025', arxiv_id: '2501.00025', title: 'A 2025 paper', url: 'https://arxiv.org/abs/2501.00025', published: '2025-05-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-2025.txt', char_count: 9000, processed: true }] });
    // A late paper that raises the question the existing answer settles.
    const late = { id: 'arxiv-late', arxiv_id: '2401.03333', title: 'A late 2024 paper', url: 'https://arxiv.org/abs/2401.03333', published: '2024-01-01', screen: 'pending', text_status: 'pending', input_type: null, text_path: null, char_count: null, processed: false };
    const papers = JSON.parse(readFileSync(runPaths(dir).papers, 'utf8')).papers; papers.push(late);
    writeJsonAtomic(runPaths(dir).papers, { papers });

    const model = async (config, prompt) => {
      const usage = USAGE;
      if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'decomposition' }), usage };
      if (prompt.includes('Stage 1 — Extract')) return { text: JSON.stringify({ goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false }, questions: [{ question: 'does the late method work at all?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }], stated_open_questions: [{ question: 'does method M generalize to larger models?', kind: 'future_work', evidence_anchor: 'Discussion' }] }), usage };
      if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
      if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions: [ { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' }, { ref: 'S0', decision: 'place_under', target_id: 'o2', relation: 'states a gap' } ] }), usage };
      if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
      if (prompt.includes('Match raised')) { const hasExisting = prompt.includes('Yes, it generalizes'); return { text: JSON.stringify({ matches: hasExisting ? [{ id: existingClosed, relation: 'full', closeness: 'full' }] : [] }), usage }; }
      if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
      if (prompt.includes('# Self-review')) { const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]); return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage }; }
      // The reasons step always returns a forbidden word, so every reason fails.
      if (prompt.includes('Reword why a question')) { const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]); return { text: JSON.stringify({ reasons: ids.map((id) => ({ id, text: 'This sits under the right goal now.' })) }), usage }; }
      throw new Error('unexpected prompt: ' + prompt.slice(0, 60));
    };

    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient(), callModelImpl: model, now: AT, logger: silent });
    assert.ok(res.number);
    const after = readGraph(dir);
    const raised = after.nodes.find((n) => n.origin === 'stated_in_paper' && n.question === 'does method M generalize to larger models?');
    assert.ok(raised, 'the late paper raised the question');
    assert.equal(getNode(after, existingClosed).parent_ids[0], raised.id, 'the existing answer moved under the raised question (a move reason source)');

    // The export was written despite the wording failure; the moved question has no reason.
    assert.ok(existsSync(runPaths(dir).orcaImport));
    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.equal(orca.questions.find((q) => q.id === existingClosed).reason, undefined);
    assert.ok(readReasons(dir)[existingClosed].failed, 'the failed wording was recorded');
    const report = readFileSync(updatePaths(dir, res.number).reportMd, 'utf8');
    assert.ok(/Could not be worded/.test(report));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
