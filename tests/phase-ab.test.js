// Phase AB1 tests: later work that changes how an earlier answer reads (`bears_on`),
// exported from the relations that were read one by one (later_work.json). No model.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGraph, addOpen, addClosed, addGap, getNode, linkRelation } from '../src/graph.js';
import { buildOrcaImport, validateOrcaImport, diffExport } from '../src/export-orca.js';
import { laterWorkPairs, bearsOnFor } from '../src/export-fields.js';
import { PROJECT_FILES, keepIgnoreList } from '../src/graph-project.js';

const PAPERS = [
  { id: 'p-old', title: 'The earlier paper', link: 'https://arxiv.org/abs/2501.00001', published: '2025-01-01' },
  { id: 'p-new', title: 'The later paper', link: 'https://arxiv.org/abs/2601.00001', published: '2026-01-01' },
  { id: 'p-same', title: 'A paper of the same day', link: 'https://arxiv.org/abs/2501.00002', published: '2025-01-01' }
];
const dateOf = (id) => (PAPERS.find((p) => p.id === id) || {}).published || '';

// Two goals, an earlier and a later answer, and the relation recorded on both.
function make({ relation = 'qualifies', statement = 'The later result narrows the earlier one.' } = {}) {
  const graph = createGraph({
    name: 'demo',
    field: 'f',
    seed_review: { id: 'i', title: 't', url: 'u', section: 's' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 3, fan_out_max: 10, max_depth: 6 }
  });
  graph.papers.push(...PAPERS.map((p) => ({ ...p, screen: 'in_scope', processed: true, closed_question_ids: [] })));
  const goal = (question, parentIds) => addOpen(graph, { question, parentIds, origin: 'seed_review', rationale: 'r' });
  const ans = (paper_id, answer) => ({ paper_id, answer, answer_type: 'direct', evidence_anchor: 'Section 1' });
  const root = goal('How does it all work?', []);
  const a = goal('How does one part work?', [root]);
  const b = goal('How does the other part work?', [root]);
  const laterId = addClosed(graph, { question: 'Is it stable?', parentIds: [a], answers: [ans('p-new', 'Only in part.')], rationale: 'r', relation: 'r' });
  const earlierId = addClosed(graph, { question: 'Is it found again?', parentIds: [b], answers: [ans('p-old', 'Yes, always.')], rationale: 'r', relation: 'r' });
  linkRelation(graph, laterId, earlierId, relation, statement, { step: 'conflicts', reason: statement });
  const [later, earlier] = [getNode(graph, laterId), getNode(graph, earlierId)];
  return { graph, earlier, later, a };
}
const build = (graph, extra = {}) =>
  buildOrcaImport({ graph, papers: PAPERS, version: '0.0', generatedOn: '2027-01-01', includeRelations: false, ...extra });
const reading = (graph, r) => Object.fromEntries(laterWorkPairs(graph, dateOf).map((p) => [p.key, { hash: p.hash, ...r }]));

test('AB1: a relation that held up is a field of the later answer, once, and the file is valid', () => {
  const { graph, earlier, later } = make();
  const { data, counts } = build(graph, { laterWork: reading(graph, { show: true }) });
  assert.ok(data.provides.includes('bears_on'));
  const on = data.answers.filter((a) => a.bears_on);
  assert.equal(on.length, 1);
  assert.equal(on[0].id, `${later.id}:p-new`);
  assert.deepEqual(on[0].bears_on, [{ answer: `${earlier.id}:p-old`, kind: 'qualifies', text: 'The later result narrows the earlier one.' }]);
  assert.equal(counts.bears_on, 1);
  assert.equal(counts.bears_on_unread, 0);
  assert.deepEqual(validateOrcaImport(data), []);
});

test('AB1: without later_work.json nothing changes, and the kind is not listed', () => {
  const { graph } = make();
  const { data } = build(graph);
  assert.ok(!data.provides.includes('bears_on'));
  assert.ok(data.answers.every((a) => a.bears_on === undefined));
});

test('AB1: held back, never read, or read before something changed: it stays out and is counted', () => {
  const { graph, earlier } = make();
  const held = build(graph, { laterWork: reading(graph, { show: false, why: 'too far apart' }) });
  assert.deepEqual([held.counts.bears_on, held.counts.bears_on_unread], [0, 0]);
  assert.ok(held.data.provides.includes('bears_on'), 'an empty set is still the whole truth');
  assert.equal(build(graph, { laterWork: {} }).counts.bears_on_unread, 1);
  const before = reading(graph, { show: true });
  earlier.answers[0].orca = { text: 'The owner corrected this answer.' };
  const after = build(graph, { laterWork: before });
  assert.deepEqual([after.counts.bears_on, after.counts.bears_on_unread], [0, 1]);
});

test('AB1: a wording for readers replaces the recorded sentence, cut to 400 characters', () => {
  const { graph } = make();
  const long = 'word '.repeat(120).trim();
  const { byAnswer } = bearsOnFor(graph, dateOf, reading(graph, { show: true, text: long }));
  const [item] = [...byAnswer.values()][0];
  assert.ok(item.text.startsWith('word') && item.text.length <= 400);
});

test('AB1: two papers of one day have no later one, and a conflict is not later work', () => {
  const { graph, later } = make();
  later.answers[0].paper_id = 'p-same';
  assert.equal(laterWorkPairs(graph, dateOf).length, 0);
  assert.equal(laterWorkPairs(make({ relation: 'conflict' }).graph, dateOf).length, 0);
});

test('AB1: the links do not let the questions out that an AI drew from the same relations', () => {
  const { graph, earlier, later, a } = make();
  const gap = addGap(graph, { question: 'Does it still hold?', parentIds: [a], origin: 'generated', rationale: 'r', gapType: 'qualified_result', grounds: [earlier.id, later.id] }, { step: 'conflicts', reason: 'x' });
  const { data, counts } = build(graph, { laterWork: reading(graph, { show: true }) });
  assert.equal(counts.bears_on, 1);
  assert.equal(counts.relation_gaps_held_back, 1);
  assert.ok(!data.questions.some((q) => q.id === gap));
});

test('AB1: links alone are no change of an answer, also where relations are exported', () => {
  const { graph } = make();
  const was = build(graph).data;
  const now = build(graph, { laterWork: reading(graph, { show: true }) }).data;
  const d = diffExport(was, now);
  assert.deepEqual([d.changedAnswers, d.newAnswers, d.movedQuestions], [0, 0, 0]);
  const both = build(graph, { laterWork: reading(graph, { show: true }), includeRelations: true }).data;
  assert.ok(both.answers.every((x) => !/Later work bearing/.test(x.comment)), 'not also as text in the answer');
});

test('AB1: the validation names a wrong link, and the graph project saves the file', () => {
  const { graph, later } = make();
  const { data } = build(graph, { laterWork: reading(graph, { show: true }) });
  const a = data.answers.find((x) => x.id === `${later.id}:p-new`);
  a.bears_on = [{ answer: 'c99:nobody', kind: 'other', text: '' }, { answer: a.id, kind: 'qualifies', text: 'x' }];
  assert.equal(validateOrcaImport(data).filter((e) => e.includes('bears_on')).length, 4);
  assert.ok(PROJECT_FILES.includes('later_work.json'));
});

test('AB1: a project published before later_work.json existed takes it at the next save', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-ab-'));
  try {
    const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    const old = ['# Only the files of the graph belong to this project.', '/*', '!/graph.json', '!/.gitignore', '*.tmp-*', ''].join('\n');
    writeFileSync(join(dir, '.gitignore'), old);
    for (const f of ['graph.json', 'later_work.json', 'private.txt']) writeFileSync(join(dir, f), '{}\n');
    assert.throws(() => execFileSync('git', ['add', '-A', '--', 'later_work.json'], { cwd: dir, stdio: 'pipe' }), 'Git refuses it today');
    assert.equal(keepIgnoreList(dir), true);
    git('add', '-A', '--', '.gitignore', 'graph.json', 'later_work.json');
    assert.deepEqual(git('ls-files').trim().split('\n'), ['.gitignore', 'graph.json', 'later_work.json']);
    assert.throws(() => execFileSync('git', ['add', '--', 'private.txt'], { cwd: dir, stdio: 'pipe' }), 'other files stay out');
    assert.ok(readFileSync(join(dir, '.gitignore'), 'utf8').endsWith('*.tmp-*\n'));
    assert.equal(keepIgnoreList(dir), false, 'the second time there is nothing to do');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
