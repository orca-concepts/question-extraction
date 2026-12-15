import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { placeRun } from '../src/place.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, childrenOf } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

// Build a run with a hand-made two-node graph (root o1 → goal o2, which has an
// `ideal`), one processed+verified paper, and the given stage 1 questions and
// place decisions. Returns the captured prompts and the resulting graph.
function setup({ questions, decisions, seedExisting }) {
  const base = mkdtempSync(join(tmpdir(), 'qx-d3-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);

  const graph = createGraph({
    name: 'run', field: 'f',
    seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 }
  });
  const o1 = addOpen(graph, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'A full faithful decomposition.', review }, { step: 'seed' });
  addOpen(graph, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'child', ideal: 'Activations decompose into a sparse monosemantic basis.', review }, { step: 'seed' });
  if (seedExisting) {
    addClosed(graph, { question: seedExisting.question, parentIds: ['o2'], answers: [{ paper_id: 'arxiv-old', answer: 'Old answer.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'existing' }, { step: 'place' });
  }
  writeJsonAtomic(paths.graph, graph);

  writeJsonAtomic(paths.papers, {
    papers: [{
      id: 'arxiv-2501.00077', arxiv_id: '2501.00077', title: 'New paper', abstract: 'a', authors: [],
      published: '2025-06-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r',
      text_status: 'full_text', input_type: 'full_text', text_path: 'cache/x.txt', char_count: 100, processed: true
    }]
  });
  const stage1 = {
    paper_doi: 'arXiv:2501.00077', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'explicit',
    stated_motivation: { statement: 'The paper tackles faithful activation decomposition at small scale.', cites_seed_review: true },
    questions,
    stated_open_questions: [],
    verification: questions.map((q) => ({ question: q.question, status: 'faithful' }))
  };
  writeFileAtomic(join(paths.stage1Dir, 'arxiv-2501.00077.stage1.json'), JSON.stringify(stage1));

  const prompts = [];
  const model = async (config, prompt) => {
    prompts.push(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([PG]\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'ok' })) }), usage };
    }
    if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions }), usage };
    throw new Error('unexpected prompt');
  };
  return { base, dir, model, prompts };
}

test('a placement stores its relation on the closed node, and the prompt shows the stated motivation and the goal ideal', async () => {
  const { base, dir, model, prompts } = setup({
    questions: [{ question: 'Do transcoders cut reconstruction error on a 1-layer model?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'Shows whether one route to faithful decomposition works.', reason: 'a decomposition result' }]
  });
  try {
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    const graph = readGraph(dir);
    const placed = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('transcoders'));
    assert.equal(placed.relation, 'Shows whether one route to faithful decomposition works.');

    const placePrompt = prompts.find((p) => p.includes('# Place'));
    assert.ok(placePrompt.includes('Stated motivation'));
    assert.ok(placePrompt.includes('faithful activation decomposition at small scale'));
    assert.ok(placePrompt.includes('cites the seed review: yes'));
    // The outline shows the goal's ideal on its own line.
    assert.ok(placePrompt.includes('ideal: Activations decompose into a sparse monosemantic basis.'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a same_as whose scope differs is placed as a separate sibling, not merged as another answer', async () => {
  const shared = 'Does a sparse autoencoder recover features on a transformer?';
  const { base, dir, model } = setup({
    seedExisting: { question: shared },
    // The paper tested a different model family, so the place model files a sibling
    // (place_under the shared parent) rather than same_as.
    questions: [{ question: shared, answer: 'Yes, on a vision transformer.', central: true, answer_type: 'direct', evidence_anchor: 'R2', confidence: 'high', review_status: 'proposed' }],
    decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'Shows the route works on a different model family.', reason: 'different scope: vision transformer, not the original text model' }]
  });
  try {
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    const graph = readGraph(dir);
    const siblings = childrenOf(graph, 'o2').filter((n) => n.kind === 'closed' && n.question === shared);
    assert.equal(siblings.length, 2, 'two separate sibling closed nodes, not one merged node');
    // The pre-existing node still has exactly its one original answer (no merge).
    const existing = siblings.find((n) => (n.answers || []).some((a) => a.paper_id === 'arxiv-old'));
    assert.equal(existing.answers.length, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
