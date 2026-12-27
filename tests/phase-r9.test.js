// Phase R9: export — the version-chain source fields, held-back relations, and
// the refusal to change an existing question's text.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph } from '../src/runs.js';
import { initRun } from '../src/init.js';
import { createGraph, addOpen, addClosed, addGap, linkRelation } from '../src/graph.js';
import { exportOrca, buildOrcaImport } from '../src/export-orca.js';
import { writeUpdate, newUpdateRecord } from '../src/update-runs.js';
import { readJson } from '../src/paths.js';

const silent = { log() {}, error() {} };
const temp = () => ({ base: mkdtempSync(join(tmpdir(), 'qx-r9-')) });

// A small graph with a root, one closed question answered by one paper, and a
// cross-branch relation (conflict) with a conflicts-step gap.
function buildRun(dir) {
  initRun({ dir, name: 'run' });
  const g = createGraph({
    name: 'run',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'https://x', section: '2.1' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const root = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const a = addClosed(g, { question: 'Does method A beat B on faithfulness?', parentIds: [root], answers: [{ paper_id: 'arxiv-1', answer: 'A wins.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const b = addClosed(g, { question: 'Does method B beat A on faithfulness?', parentIds: [root], answers: [{ paper_id: 'arxiv-2', answer: 'B wins.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  // A cross-branch conflict and its conflicts-step gap.
  linkRelation(g, a, b, 'conflict', 'They disagree on which method is more faithful.', { step: 'conflicts' });
  addGap(g, { question: 'What explains the A-vs-B faithfulness disagreement?', parentIds: [root], origin: 'generated', gapType: 'unresolved_dispute', grounds: [a, b], rationale: 'conflict gap' }, { step: 'conflicts' });
  g.papers = [
    { id: 'arxiv-1', title: 'Paper One', link: 'https://arxiv.org/abs/1', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [a] },
    { id: 'arxiv-2', title: 'Paper Two', link: 'https://arxiv.org/abs/2', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [b] }
  ];
  writeJsonAtomic(runPaths(dir).graph, g);
  writeJsonAtomic(runPaths(dir).papers, {
    papers: [
      { id: 'arxiv-1', arxiv_id: '2501.00001', title: 'Paper One', url: 'https://arxiv.org/abs/1', published: '2025-02-01', screen: 'in_scope', processed: true },
      { id: 'arxiv-2', arxiv_id: '2501.00002', title: 'Paper Two', url: 'https://arxiv.org/abs/2', published: '2025-05-01', screen: 'in_scope', processed: true }
    ]
  });
  return readGraph(dir);
}

test('R9 include_relations=false holds back the conflicts-step gap and the relation notes', () => {
  const g = buildRun(join(mkdtempSync(join(tmpdir(), 'qx-r9b-')), 'run'));
  // Build directly to compare both modes on the same graph.
  const withRel = buildOrcaImport({ graph: g, papers: [], version: '0.13', generatedOn: '2026-12-26', includeRelations: true });
  const withoutRel = buildOrcaImport({ graph: g, papers: [], version: '0.13', generatedOn: '2026-12-26', includeRelations: false });

  // The conflicts-step gap is present with relations, absent without.
  const gapText = 'What explains the A-vs-B faithfulness disagreement?';
  assert.ok(withRel.data.questions.some((q) => q.text === gapText), 'gap exported with relations');
  assert.ok(!withoutRel.data.questions.some((q) => q.text === gapText), 'gap held back without relations');
  assert.equal(withoutRel.counts.relation_gaps_held_back, 1);

  // The "Conflicts with:" note appears only with relations.
  const anyConflictNote = (d) => d.answers.some((a) => /Conflicts with:/.test(a.comment));
  assert.ok(anyConflictNote(withRel.data), 'conflict note present with relations');
  assert.ok(!anyConflictNote(withoutRel.data), 'no conflict note without relations');
});

test('R9 a held-back gap that has gained a child is still exported', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'qx-r9c-')), 'run');
  const g = buildRun(dir);
  // Give the conflicts gap a child closed question.
  const gap = g.nodes.find((n) => n.question.includes('A-vs-B faithfulness'));
  addClosed(g, { question: 'A later study on the A-vs-B disagreement?', parentIds: [gap.id], answers: [{ paper_id: 'arxiv-1', answer: 'x', answer_type: 'direct', evidence_anchor: 'R2' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const out = buildOrcaImport({ graph: g, papers: [], version: '0.13', generatedOn: '2026-12-26', includeRelations: false });
  assert.ok(out.data.questions.some((q) => q.id === gap.id), 'the gap with a child is exported anyway');
  assert.equal(out.counts.relation_gaps_held_back, 0);
  rmSync(dir, { recursive: true, force: true });
});

test('R9 the three source fields chain across two updates; a plain export repeats the last complete one', () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    buildRun(dir);
    // No complete update yet: a plain export omits the fields.
    const first = exportOrca({ dir, now: new Date('2026-12-26'), logger: silent });
    assert.equal(first.data.source.export_id, undefined);

    // Update 1 completes with its own export_id.
    const u1 = newUpdateRecord({ number: 1, started: 't' });
    u1.status = 'complete';
    u1.export_id = 'uuid-1';
    writeUpdate(dir, u1);
    const afterU1 = exportOrca({ dir, now: new Date('2026-12-26'), logger: silent });
    assert.equal(afterU1.data.source.export_id, 'uuid-1', 'plain export repeats the complete update fields');
    assert.equal(afterU1.data.source.previous_export_id, null);
    assert.equal(afterU1.data.source.update_number, 1);

    // Update 2 (as the orchestrator would call it) passes its own fields.
    const r = exportOrca({ dir, now: new Date('2026-12-26'), sourceFields: { export_id: 'uuid-2', previous_export_id: 'uuid-1', update_number: 2 }, logger: silent });
    assert.equal(r.data.source.export_id, 'uuid-2');
    assert.equal(r.data.source.previous_export_id, 'uuid-1');
    assert.equal(r.data.source.update_number, 2);
    assert.equal(r.data.source.key, 'question-extraction:run', 'source.key never changes');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R9 the export refuses to change an existing question text under its id', () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    buildRun(dir);
    exportOrca({ dir, now: new Date('2026-12-26'), logger: silent });
    assert.ok(existsSync(runPaths(dir).orcaImport));

    // Change a question's wording in place, then try to export again.
    const g = readGraph(dir);
    const node = g.nodes.find((n) => n.question.startsWith('Does method A'));
    node.question = 'A completely reworded question under the same id';
    writeJsonAtomic(runPaths(dir).graph, g);

    const before = readJson(runPaths(dir).orcaImport);
    assert.throws(() => exportOrca({ dir, now: new Date('2026-12-26'), logger: silent }), /change the text of/);
    // The file on disk is unchanged (no write happened).
    assert.deepEqual(readJson(runPaths(dir).orcaImport), before, 'the existing export was not overwritten');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
