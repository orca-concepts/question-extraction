import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGraph,
  addOpen,
  addClosed,
  addGap,
  addAnswer,
  markUnplaced,
  insertIntermediate,
  merge,
  move,
  recordRejection,
  getNode,
  childrenOf
} from '../src/graph.js';
import { validateGraph } from '../src/validate.js';

function emptyGraph() {
  return createGraph({
    name: 'r',
    field: 'f',
    seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 3, fan_out_max: 12, max_depth: 5 }
  });
}

const review = { verdict: 'machine_accepted', tests: [], reason: 'ok' };

test('a freshly created graph validates', () => {
  assert.equal(validateGraph(emptyGraph()).valid, true);
});

test('addOpen and addClosed create stable, kind-prefixed ids and history', () => {
  const g = emptyGraph();
  const o1 = addOpen(g, { question: 'How can X be achieved?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const c1 = addClosed(
    g,
    { question: 'Does A do B?', parentIds: [o1], answers: [{ paper_id: 'p1', answer: 'yes', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'leaf' },
    { step: 'place' }
  );
  assert.equal(o1, 'o1');
  assert.equal(c1, 'c1');
  assert.equal(getNode(g, c1).parent_ids[0], 'o1');
  assert.equal(validateGraph(g).valid, true);
  assert.deepEqual(g.history.map((h) => h.action), ['add_open', 'add_closed']);
});

test('addAnswer attaches a second paper to a shared closed question', () => {
  const g = emptyGraph();
  const o1 = addOpen(g, { question: 'Goal?', origin: 'seed_review', rationale: 'r', review });
  const c1 = addClosed(g, { question: 'Q?', parentIds: [o1], answers: [{ paper_id: 'p1', answer: 'a', answer_type: 'direct', evidence_anchor: 'x' }], rationale: 'r' });
  addAnswer(g, c1, { paper_id: 'p2', answer: 'b', answer_type: 'dispute', evidence_anchor: 'y' });
  assert.equal(getNode(g, c1).answers.length, 2);
  assert.equal(g.history.at(-1).action, 'add_answer');
});

test('addGap adds a childless open node tagged by origin', () => {
  const g = emptyGraph();
  const o1 = addOpen(g, { question: 'Goal?', origin: 'seed_review', rationale: 'r', review });
  const gapId = addGap(g, { question: 'Is W untested?', parentIds: [o1], origin: 'stated_in_paper', sources: [{ source_id: 'p1', anchor: 'Discussion' }], rationale: 'gap' });
  assert.equal(getNode(g, gapId).kind, 'open');
  assert.equal(g.history.at(-1).action, 'add_gap');
  assert.equal(childrenOf(g, o1).length, 1);
});

test('markUnplaced holds a closed question with no parent', () => {
  const g = emptyGraph();
  const id = markUnplaced(g, { question: 'Orphan?', answers: [{ paper_id: 'p1', answer: 'a', answer_type: 'direct', evidence_anchor: 'x' }], rationale: 'no fit' }, { reason: 'no root fits' });
  assert.equal(getNode(g, id).status, 'unplaced');
  assert.deepEqual(getNode(g, id).parent_ids, []);
});

test('insertIntermediate reparents chosen children under the new node', () => {
  const g = emptyGraph();
  const parent = addOpen(g, { question: 'Parent goal?', origin: 'seed_review', rationale: 'r', review });
  const c1 = addClosed(g, { question: 'Q1?', parentIds: [parent], answers: [{ paper_id: 'p1', answer: 'a', answer_type: 'direct', evidence_anchor: 'x' }], rationale: 'r' });
  const c2 = addClosed(g, { question: 'Q2?', parentIds: [parent], answers: [{ paper_id: 'p2', answer: 'a', answer_type: 'direct', evidence_anchor: 'x' }], rationale: 'r' });
  const inter = insertIntermediate(g, { question: 'Narrower goal?', parentId: parent, childIds: [c1], rationale: 'groups c1' });
  assert.equal(getNode(g, c1).parent_ids[0], inter);
  assert.equal(getNode(g, c2).parent_ids[0], parent);
  assert.equal(g.history.at(-1).action, 'insert_intermediate');
  assert.equal(validateGraph(g).valid, true);
});

test('merge reparents children and marks the source merged', () => {
  const g = emptyGraph();
  const a = addOpen(g, { question: 'Goal A?', origin: 'seed_review', rationale: 'r', review });
  const b = addOpen(g, { question: 'Goal B (dup)?', origin: 'seed_review', rationale: 'r', review });
  const c1 = addClosed(g, { question: 'Q?', parentIds: [b], answers: [{ paper_id: 'p1', answer: 'a', answer_type: 'direct', evidence_anchor: 'x' }], rationale: 'r' });
  merge(g, b, a, { reason: 'duplicate' });
  assert.equal(getNode(g, b).status, 'merged_into:' + a);
  assert.equal(getNode(g, c1).parent_ids[0], a);
});

test('move changes a node parent', () => {
  const g = emptyGraph();
  const a = addOpen(g, { question: 'A?', origin: 'seed_review', rationale: 'r', review });
  const b = addOpen(g, { question: 'B?', origin: 'seed_review', rationale: 'r', review });
  const c1 = addClosed(g, { question: 'Q?', parentIds: [a], answers: [{ paper_id: 'p1', answer: 'a', answer_type: 'direct', evidence_anchor: 'x' }], rationale: 'r' });
  move(g, c1, [b], { reason: 'better fit' });
  assert.equal(getNode(g, c1).parent_ids[0], b);
  assert.equal(g.history.at(-1).action, 'move');
});

test('recordRejection writes to history only, never to nodes', () => {
  const g = emptyGraph();
  const before = g.nodes.length;
  recordRejection(g, { proposedQuestion: 'A vague goal?', failedTest: 'gap_gain', reason: 'exposes nothing new', step: 'place' });
  assert.equal(g.nodes.length, before);
  const entry = g.history.at(-1);
  assert.equal(entry.action, 'reject');
  assert.equal(entry.failed_test, 'gap_gain');
  assert.equal(entry.proposed_question, 'A vague goal?');
});
