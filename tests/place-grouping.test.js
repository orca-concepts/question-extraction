import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { seedRun } from '../src/seed.js';
import { placeRun } from '../src/place.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { SEED_RESPONSE } from './fixtures/graph-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

function closed(question, extra = {}) {
  return {
    question,
    answer: 'An answer.',
    answer_type: 'direct',
    evidence_anchor: 'Results 1',
    confidence: 'high',
    review_status: 'proposed',
    ...extra
  };
}

// Set up a seeded run (roots o1 and children o2, o3) holding one paper, and
// return a placeRun bound to the given place/review model. `reviewVerdict`
// decides every proposal: 'accept' or 'reject'.
async function seededRun({ questions, statedOpen = [], decisions, reviewVerdict = 'accept' }) {
  const base = mkdtempSync(join(tmpdir(), 'qx-b7-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  const paper = {
    id: 'arxiv-2501.00099',
    arxiv_id: '2501.00099',
    title: 'A decomposition paper',
    abstract: 'abstract',
    authors: [],
    published: '2025-03-01',
    primary_category: 'cs.LG',
    url: 'https://arxiv.org/abs/2501.00099',
    screen: 'in_scope',
    screen_reason: 'r',
    text_status: 'full_text',
    input_type: 'full_text',
    text_path: 'cache/arxiv-2501.00099.txt',
    char_count: 1000,
    processed: true
  };
  writeJsonAtomic(runPaths(dir).papers, { papers: [paper] });
  const stage1 = {
    paper_doi: 'arXiv:2501.00099',
    input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none',
    stated_motivation: { statement: 'A decomposition study.', cites_seed_review: false },
    questions,
    stated_open_questions: statedOpen,
    verification: questions.map((q) => ({ question: q.question, status: 'faithful' }))
  };
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00099.stage1.json'), JSON.stringify(stage1));

  const prompts = [];
  const model = async (config, prompt) => {
    prompts.push(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Seed')) return { text: JSON.stringify(SEED_RESPONSE), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([PG]\d+)/g)].map((m) => m[1]);
      const reviews = refs.map((ref) =>
        reviewVerdict === 'accept'
          ? { ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'ok' }
          : { ref, verdict: 'reject', tests: [{ test: 'novelty', pass: false }], failed_test: 'novelty', reason: 'already covered' }
      );
      return { text: JSON.stringify({ reviews }), usage };
    }
    if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions }), usage };
    throw new Error('unexpected prompt');
  };

  await seedRun({ dir, env: ENV, callModelImpl: model, seedText: 't', now: at, logger: silent });
  const result = await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
  return { base, dir, prompts, result, graph: readGraph(dir) };
}

test('three closed questions proposing the same goal are one review entry, all placed under the accepted node', async () => {
  const goal = 'How can decomposition methods be benchmarked?';
  const { base, prompts, result, graph } = await seededRun({
    questions: [
      closed('Does method A benchmark well on task T?'),
      closed('Does method B benchmark well on task T?'),
      closed('Does method C benchmark well on task T?')
    ],
    // Same goal text, varied in whitespace/case, same parent — one proposal.
    decisions: [
      { ref: 'C0', decision: 'propose_open', question: goal, parent_id: 'o1', rationale: 'benchmarking is a shared goal' },
      { ref: 'C1', decision: 'propose_open', question: `  ${goal}  `, parent_id: 'o1', rationale: 'benchmarking is a shared goal' },
      { ref: 'C2', decision: 'propose_open', question: goal.toUpperCase(), parent_id: 'o1', rationale: 'benchmarking is a shared goal' }
    ],
    reviewVerdict: 'accept'
  });
  try {
    assert.equal(result.placed, 1);
    // Exactly one self-review call, judging exactly one proposal.
    const reviewPrompts = prompts.filter((p) => p.includes('# Self-review'));
    assert.equal(reviewPrompts.length, 1);
    assert.equal((reviewPrompts[0].match(/proposed open question:/g) || []).length, 1);

    // One new goal node, with all three closed questions under it.
    const generated = graph.nodes.filter((n) => n.kind === 'open' && n.origin === 'generated');
    assert.equal(generated.length, 1);
    assert.equal(generated[0].question, goal);
    const children = graph.nodes.filter((n) => n.kind === 'closed' && n.parent_ids.includes(generated[0].id));
    assert.equal(children.length, 3);

    // No rejection: the duplicates were grouped, not rejected.
    assert.equal(graph.history.filter((h) => h.action === 'reject').length, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a proposal matching an existing node under the same parent is placed there, with no review', async () => {
  // o2 already exists under o1 with this exact question (from the seed).
  const existing = "How can a model's activations be decomposed with sparse dictionary learning?";
  const { base, prompts, graph } = await seededRun({
    questions: [closed('Does a sparse autoencoder recover features on model M?')],
    decisions: [{ ref: 'C0', decision: 'propose_open', question: existing, parent_id: 'o1', rationale: 'dup of o2' }]
  });
  try {
    // No self-review call was needed.
    assert.equal(prompts.filter((p) => p.includes('# Self-review')).length, 0);
    // No new goal node was created; nothing rejected.
    assert.equal(graph.nodes.filter((n) => n.kind === 'open' && n.origin === 'generated').length, 0);
    assert.equal(graph.history.filter((h) => h.action === 'reject').length, 0);
    // The closed question sits under the pre-existing o2.
    const closedNode = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('recover features on model M'));
    assert.ok(closedNode);
    assert.deepEqual(closedNode.parent_ids, ['o2']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a stated gap goes through self-review and a rejected one is recorded, not placed', async () => {
  const { base, graph } = await seededRun({
    questions: [closed('Does method A work on task T?')],
    statedOpen: [{ question: 'Does the method hold on much larger models?', kind: 'future_work', evidence_anchor: 'Discussion' }],
    decisions: [
      { ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'fits sparse dictionary learning' },
      { ref: 'S0', decision: 'place_under', target_id: 'o2', reason: 'a stated gap for this goal' }
    ],
    reviewVerdict: 'reject'
  });
  try {
    // The stated gap was not placed.
    assert.equal(graph.nodes.filter((n) => n.origin === 'stated_in_paper').length, 0);
    // It was recorded as a rejection.
    const rejection = graph.history.find((h) => h.action === 'reject');
    assert.ok(rejection);
    assert.ok(rejection.proposed_question.includes('much larger models'));
    assert.equal(rejection.failed_test, 'novelty');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an implementation stated question is never placed and never reviewed', async () => {
  const { base, prompts, graph } = await seededRun({
    questions: [closed('Does method A work on task T?')],
    statedOpen: [
      { question: 'Would a larger calibration set reduce the error?', kind: 'implementation', evidence_anchor: 'Discussion' }
    ],
    decisions: [
      { ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'fits' },
      // Even though the place model asks to place it, the tool must ignore it.
      { ref: 'S0', decision: 'place_under', target_id: 'o2', reason: 'the model tried to place it' }
    ]
  });
  try {
    // No gap node, no proposal, no rejection, and no self-review call at all.
    assert.equal(graph.nodes.filter((n) => n.origin === 'stated_in_paper').length, 0);
    assert.equal(graph.history.filter((h) => h.action === 'reject').length, 0);
    assert.equal(prompts.filter((p) => p.includes('# Self-review')).length, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
