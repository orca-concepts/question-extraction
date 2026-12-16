import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { notesRun } from '../src/notes.js';
import { readNotes, readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
const ans = (paper) => ({ paper_id: paper, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' });

// A notes model that reads the marked children out of the prompt and returns one
// check per marked child, with a configurable outcome/aspect (or "skip" to omit
// the check, so the child is counted unchecked). Aspects are stable per goal
// unless overridden, so aspectsChanged does not fire unexpectedly.
function notesModel({ checksByGoal = {}, aspectsByGoal = {}, onCall } = {}) {
  return async (_config, prompt) => {
    if (onCall) onCall(prompt);
    const goal = (/goal \((o\d+)\):/.exec(prompt) || [])[1] || '?';
    const markedLine = /marked children to check \(against the previous note\): ([^\n]+)/.exec(prompt);
    const marked = markedLine ? markedLine[1].split(',').map((s) => s.trim()) : [];
    const spec = checksByGoal[goal] || {};
    const checks = marked
      .filter((id) => spec[id] !== 'skip')
      .map((id) => ({ child: id, outcome: (spec[id] && spec[id].outcome) || 'expected', aspect: (spec[id] && spec[id].aspect) || 'base', reason: 'r' }));
    const aspects = aspectsByGoal[goal] || [{ aspect: 'base', children: [], routes: [] }];
    return {
      text: JSON.stringify({ ideal: 'met', aspects, thread: 't', disputes: '', dependencies: '', checks }),
      usage: { inputTokens: 10, outputTokens: 5 }
    };
  };
}

// Seed a run with a root o1 and two child goals o2, o3. If `withClosedUnderO2`,
// add a closed child c1 under o2 as well.
function seed(dir, { withClosedUnderO2 = false } = {}) {
  initRun({ dir, name: 'run' });
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', sources: [{ source_id: 'arXiv:1', anchor: '2.1.2' }], rationale: 'root', ideal: 'Full decomposition.', review }, { step: 'seed' });
  addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', sources: [{ source_id: 'arXiv:1', anchor: '2.1.2a' }], rationale: 'c', ideal: 'Activations decompose.', review }, { step: 'seed' });
  addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'Parameters decompose.', review }, { step: 'seed' });
  if (withClosedUnderO2) {
    g.papers.push({ id: 'p1', title: 'P1', link: 'u', published: '2025-01-10', screen: 'in_scope', processed: true, closed_question_ids: [] });
    addClosed(g, { question: 'Does an SAE recover features on model A?', parentIds: ['o2'], answers: [ans('p1')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  }
  writeJsonAtomic(runPaths(dir).graph, g);
  return g;
}

function addClosedUnderO2(dir, paperId, date) {
  const g = readGraph(dir);
  g.papers.push({ id: paperId, title: paperId, link: 'u', published: date, screen: 'in_scope', processed: true, closed_question_ids: [] });
  addClosed(g, { question: `Q from ${paperId}?`, parentIds: ['o2'], answers: [ans(paperId)], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  writeJsonAtomic(runPaths(dir).graph, g);
}

test('a goal\'s first note checks nothing, even when it already has children', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-nc1-'));
  const dir = join(base, 'run');
  try {
    seed(dir, { withClosedUnderO2: true });
    const prompts = [];
    await notesRun({ dir, env: ENV, callModelImpl: notesModel({ onCall: (p) => prompts.push(p) }), now: at, logger: silent });
    const notes = readNotes(dir);
    assert.equal(notes.o2.revision, 1);
    assert.deepEqual(notes.o2.check_counts, { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 });
    assert.deepEqual(notes.o2.surprises, []);
    assert.equal(notes.o2.surprise_load, 0);
    assert.equal(notes.o2.needs_refresh, false);
    const o2Prompt = prompts.find((p) => /goal \(o2\):/.test(p));
    assert.ok(/check nothing/.test(o2Prompt), 'the first-note prompt says to check nothing');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a refresh classifies only the new children against the previous note and stores surprise, counts and load', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-nc2-'));
  const dir = join(base, 'run');
  try {
    seed(dir, { withClosedUnderO2: true });
    await notesRun({ dir, env: ENV, callModelImpl: notesModel(), now: at, logger: silent });
    assert.deepEqual(readNotes(dir).o2.updated.child_ids, ['c1']);

    addClosedUnderO2(dir, 'p2', '2025-03-01'); // c2
    addClosedUnderO2(dir, 'p3', '2025-04-01'); // c3

    const prompts = [];
    await notesRun({
      dir,
      env: ENV,
      callModelImpl: notesModel({
        checksByGoal: { o2: { c2: { outcome: 'new_aspect', aspect: 'geometry' }, c3: { outcome: 'expected' } } },
        onCall: (p) => prompts.push(p)
      }),
      now: at,
      logger: silent
    });

    const o2 = readNotes(dir).o2;
    assert.equal(o2.revision, 2);
    assert.deepEqual(o2.check_counts, { expected: 1, new_route: 0, new_aspect: 1, conflict: 0, unchecked: 0 });
    assert.equal(o2.surprises.length, 1, 'only the new_aspect child is a surprise');
    assert.equal(o2.surprises[0].child, 'c2');
    assert.equal(o2.surprises[0].outcome, 'new_aspect');
    assert.deepEqual(o2.surprises[0].paper_ids, ['p2']);
    assert.equal(o2.surprise_load, 1);
    // c1 was already covered by the previous note, so it is not re-checked.
    const o2Prompt = prompts.find((p) => /goal \(o2\):/.test(p));
    assert.ok(/\(c2\) \[NEW\]/.test(o2Prompt) && /\(c3\) \[NEW\]/.test(o2Prompt));
    assert.equal(/\(c1\) \[NEW\]/.test(o2Prompt), false, 'c1 is not marked new');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a marked child with no returned check is counted as unchecked, never expected', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-nc3-'));
  const dir = join(base, 'run');
  try {
    seed(dir, { withClosedUnderO2: true });
    await notesRun({ dir, env: ENV, callModelImpl: notesModel(), now: at, logger: silent });
    addClosedUnderO2(dir, 'p2', '2025-03-01'); // c2

    await notesRun({ dir, env: ENV, callModelImpl: notesModel({ checksByGoal: { o2: { c2: 'skip' } } }), now: at, logger: silent });

    const o2 = readNotes(dir).o2;
    assert.deepEqual(o2.check_counts, { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 1 });
    assert.deepEqual(o2.surprises, []);
    assert.equal(o2.surprise_load, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a surprise flags the parent and the parent refreshes after the child in the same pass', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-nc5-'));
  const dir = join(base, 'run');
  try {
    // Root o1 with a single child goal o2 (give o2 a closed child so it is a goal).
    initRun({ dir, name: 'run' });
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'full', review }, { step: 'seed' });
    addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'acts', review }, { step: 'seed' });
    g.papers.push({ id: 'p1', title: 'P1', link: 'u', published: '2025-01-10', screen: 'in_scope', processed: true, closed_question_ids: [] });
    addClosed(g, { question: 'q1?', parentIds: ['o2'], answers: [ans('p1')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);

    // First pass: o2 then o1 both get first notes.
    await notesRun({ dir, env: ENV, callModelImpl: notesModel(), now: at, logger: silent });
    assert.equal(readNotes(dir).o1.revision, 1);

    // A new child under o2; its check is a new_aspect (a surprise).
    addClosedUnderO2(dir, 'p2', '2025-03-01'); // c2

    const order = [];
    await notesRun({
      dir,
      env: ENV,
      callModelImpl: notesModel({
        checksByGoal: { o2: { c2: { outcome: 'new_aspect', aspect: 'scaling' } } },
        onCall: (p) => { const m = /goal \((o\d+)\):/.exec(p); if (m) order.push(m[1]); }
      }),
      now: at,
      logger: silent
    });

    // o2 is refreshed before o1 (deepest first), and o1 is refreshed in the same
    // pass because the surprise flowed up to it.
    assert.deepEqual(order, ['o2', 'o1']);
    const notes = readNotes(dir);
    assert.equal(notes.o1.revision, 2, 'the parent refreshed');
    assert.equal(notes.o1.needs_refresh, false, 'the flag is cleared after the refresh');
    // o1 saw o2 as a changed child goal, so it recorded one check.
    const o1Total = Object.values(notes.o1.check_counts).reduce((a, b) => a + b, 0);
    assert.equal(o1Total, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a parent marks a child goal as changed when the child goal\'s revision has moved', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-nc6-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'full', review }, { step: 'seed' });
    addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'acts', review }, { step: 'seed' });
    g.papers.push({ id: 'p1', title: 'P1', link: 'u', published: '2025-01-10', screen: 'in_scope', processed: true, closed_question_ids: [] });
    addClosed(g, { question: 'q1?', parentIds: ['o2'], answers: [ans('p1')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);

    // Hand-write notes: o2 at revision 2; o1 flagged for refresh and last saw o2
    // at revision 1.
    const base0 = { thread: '', disputes: '', dependencies: '', surprises: [], check_counts: { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 }, surprise_load: 0 };
    writeJsonAtomic(runPaths(dir).notes, {
      o2: { ...base0, ideal: 'acts', aspects: [{ aspect: 'base', children: ['c1'], routes: [] }], revision: 2, needs_refresh: false, child_goal_revisions: {}, sources: [], updated: { date: '2026-12-01', child_ids: ['c1'], children_covered: 1 } },
      o1: { ...base0, ideal: 'full', aspects: [{ aspect: 'base', children: [], routes: [] }], revision: 1, needs_refresh: true, child_goal_revisions: { o2: 1 }, sources: [], updated: { date: '2026-12-01', child_ids: ['o2'], children_covered: 1 } }
    });

    const prompts = [];
    await notesRun({ dir, env: ENV, callModelImpl: notesModel({ onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    // Only o1 was stale (via needs_refresh); its prompt marks o2 as [CHANGED].
    const o1Prompt = prompts.find((p) => /goal \(o1\):/.test(p));
    assert.ok(o1Prompt, 'o1 was refreshed');
    assert.ok(/\(o2\) \[CHANGED\]/.test(o1Prompt));
    const notes = readNotes(dir);
    assert.equal(notes.o1.child_goal_revisions.o2, 2, 'o1 now records o2 at its current revision');
    assert.equal(Object.values(notes.o1.check_counts).reduce((a, b) => a + b, 0), 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
