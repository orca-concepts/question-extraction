import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { paperSummary, buildPaperSummary } from '../src/paper-summary.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, addGap } from '../src/graph.js';

const silent = { log: () => {}, error: () => {} };
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

function build() {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'Full decomposition.', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'Activations decompose.', review }, { step: 'seed' });
  addClosed(g, { question: 'Do sparse autoencoders recover features on model A?', parentIds: [o2], answers: [{ paper_id: 'arxiv-px', answer: 'Yes, cleanly.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  addClosed(g, { question: 'Can decomposition be scored without ground truth?', parentIds: [o2], answers: [{ paper_id: 'arxiv-px', answer: 'A metric is proposed.', answer_type: 'method', evidence_anchor: 'R2' }], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  addGap(g, { question: 'Do sparse autoencoders scale to frontier models?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'arxiv-px', anchor: 'Discussion' }], rationale: 'gap' }, { step: 'place' });
  addGap(g, { question: 'Do features transfer across model families?', parentIds: [o2], origin: 'generated', gapType: 'missing_aspect', grounds: ['c1'], rationale: 'gap', review }, { step: 'gaps' });
  g.papers.push({ id: 'arxiv-px', title: 'SAEs recover features', link: 'https://arxiv.org/abs/px', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: ['c1', 'c2'] });
  return g;
}

const STAGE1 = {
  paper_doi: 'arXiv:px', input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'explicit', stated_motivation: { statement: 'x', cites_seed_review: false },
  questions: [
    { question: 'Do sparse autoencoders recover features on model A?', answer: 'Yes, cleanly.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' },
    { question: 'Can decomposition be scored without ground truth?', answer: 'A metric is proposed.', central: false, answer_type: 'method', evidence_anchor: 'R2', confidence: 'medium', review_status: 'proposed' }
  ],
  stated_open_questions: [],
  verification: []
};

test('buildPaperSummary lists central first, the goal and path, and gaps tagged stated/generated', () => {
  const g = build();
  const text = buildPaperSummary(g, STAGE1, g.papers[0]);
  assert.ok(text.includes('Paper: SAEs recover features'));
  // Central question is listed first and marked.
  const centralIdx = text.indexOf('Do sparse autoencoders recover features on model A?');
  const otherIdx = text.indexOf('Can decomposition be scored without ground truth?');
  assert.ok(centralIdx !== -1 && otherIdx !== -1 && centralIdx < otherIdx, 'central question first');
  assert.ok(text.includes('[central]'));
  assert.ok(text.includes('Answer: Yes, cleanly.'));
  // Goal and path above it.
  assert.ok(text.includes('Goal: How can activations be decomposed?'));
  assert.ok(text.includes('Path: How can a network be decomposed? › How can activations be decomposed?'));
  // Gaps under the goal, tagged by origin.
  assert.ok(text.includes('[stated] Do sparse autoencoders scale to frontier models?'));
  assert.ok(text.includes('[generated] Do features transfer across model families?'));
  // A placeholder link to the graph position.
  assert.ok(/Graph position: <link to arxiv-px/.test(text));
});

test('paper-summary --all writes one file per placed paper', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-sum-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    writeJsonAtomic(runPaths(dir).graph, build());
    writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-px.stage1.json'), JSON.stringify(STAGE1));
    const res = paperSummary({ dir, all: true, logger: silent });
    assert.equal(res.written, 1);
    const file = join(dir, 'summaries', 'arxiv-px.txt');
    assert.ok(existsSync(file));
    assert.ok(readFileSync(file, 'utf8').includes('[central]'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
