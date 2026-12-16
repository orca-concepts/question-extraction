import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { seedRun } from '../src/seed.js';
import { gapsRun } from '../src/gaps.js';
import { placeRun } from '../src/place.js';
import { readGraph, readNotes, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, childrenOf } from '../src/graph.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';
import { SEED_RESPONSE, mockModel } from './fixtures/graph-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
const ans = (paper, text) => ({ paper_id: paper, answer: text, answer_type: 'direct', evidence_anchor: 'R1' });

function temp(prefix) {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return { base, dir: join(base, 'run') };
}

// --- G1 + G2: ids and grounds in the gap / review context ----------------

test('G1/G2: the gap context shows child ids and papers; the review shows gap type and grounds text', async () => {
  const { base, dir } = temp('qx-g12-');
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 3 } },
      // Three closed from two papers so o2 qualifies for generated gaps (v0.7).
      build: (g) => {
        addClosed(g, { question: 'Does an SAE recover features on model A?', parentIds: ['o2'], answers: [ans('arxiv-p1', 'Yes.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
        addClosed(g, { question: 'Does an SAE recover features on model B?', parentIds: ['o2'], answers: [ans('arxiv-p2', 'Yes.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
        addClosed(g, { question: 'Does an SAE recover features on model C?', parentIds: ['o2'], answers: [ans('arxiv-p1', 'Yes.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
      }
    });
    // Register the paper id so it is a known id and can appear in the context.
    const g0 = readGraph(dir);
    g0.papers.push({ id: 'arxiv-p1', title: 'SAE paper', link: 'u', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: ['c1'] });
    writeJsonAtomic(runPaths(dir).graph, g0);

    const prompts = [];
    const gaps = (prompt) =>
      prompt.includes('goal (o2):')
        ? { gaps: [{ question: 'Does the method hold on a second model family?', rationale: 'r', gap_type: 'missing_aspect', grounds: ['o2', 'c1'] }] }
        : { gaps: [] };
    await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    const gapPrompt = prompts.find((p) => p.includes('# Generate gap') && p.includes('goal (o2):'));
    assert.ok(gapPrompt, 'a gap-generation prompt for o2 was built');
    assert.ok(gapPrompt.includes('(c1) [closed, answers: direct] Does an SAE recover features on model A?'), 'child id shown');
    assert.ok(gapPrompt.includes('[papers: arxiv-p1]'), 'paper ids behind the answer shown');

    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompt, 'a self-review prompt was built');
    assert.ok(reviewPrompt.includes('gap type: missing_aspect'), 'the gap type is shown to the reviewer');
    assert.ok(/grounds:/.test(reviewPrompt), 'a grounds list is shown');
    // Each ground is shown with its text (the node question).
    assert.ok(reviewPrompt.includes('c1: Does an SAE recover features on model A?'), 'ground c1 shown with its question text');
    assert.ok(/o2: How can activations be decomposed\?/.test(reviewPrompt), 'ground o2 shown with its goal text');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- G3a: missing_aspect grounded on the goal's own id passes the pre-check

test('G3: a missing_aspect gap grounded only on the goal\'s own id passes the grounding pre-check', async () => {
  const { base, dir } = temp('qx-g3a-');
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 3 } },
      // Three closed from two papers so o2 qualifies for generated gaps (v0.7).
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2', 'b')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p1', 'c')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const gaps = (prompt) =>
      prompt.includes('goal (o2):')
        ? { gaps: [{ question: 'Is there an untouched side of this goal?', rationale: 'r', gap_type: 'missing_aspect', grounds: ['o2'] }] }
        : { gaps: [] };
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps }), now: at, logger: silent });
    assert.equal(res.generated, 1, 'the gap grounded on the goal id was generated');
    assert.equal(res.rejected, 0, 'it was not dropped by the grounding pre-check');
    const graph = readGraph(dir);
    const gap = childrenOf(graph, 'o2').find((n) => n.origin === 'generated');
    assert.equal(gap.gap_type, 'missing_aspect');
    assert.deepEqual(gap.grounds, ['o2']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- G3b: a placed stated gap keeps depends_on ---------------------------

test('G3: a placed stated gap of kind dependency keeps its depends_on', async () => {
  const { base, dir } = temp('qx-g3b-');
  try {
    initRun({ dir, name: 'run' });
    const paths = runPaths(dir);
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'Root?', origin: 'seed_review', rationale: 'root', ideal: 'met', review }, { step: 'seed' });
    addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'met', review }, { step: 'seed' });
    writeJsonAtomic(paths.graph, g);
    writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-p', arxiv_id: 'p', title: 'P', abstract: 'a', authors: [], published: '2025-03-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/x.txt', char_count: 100, processed: true }] });
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-p.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:p', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'x', cites_seed_review: false },
      questions: [{ question: 'Does an SAE recover features on model A?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [{ question: 'Can the method scale to frontier models?', kind: 'dependency', depends_on: 'Does the method hold at small scale?', evidence_anchor: 'Discussion' }],
      verification: [{ question: 'Does an SAE recover features on model A?', status: 'faithful' }]
    }));

    const model = async (config, prompt) => {
      const usage = { inputTokens: 10, outputTokens: 5 };
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*(\w+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'ok' })) }), usage };
      }
      if (prompt.includes('# Place')) {
        return { text: JSON.stringify({ decisions: [
          { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'shows one route works' },
          { ref: 'S0', decision: 'place_under', target_id: 'o2', relation: 'a prerequisite for the goal' }
        ] }), usage };
      }
      throw new Error('unexpected');
    };
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    const graph = readGraph(dir);
    const statedGap = graph.nodes.find((n) => n.origin === 'stated_in_paper');
    assert.ok(statedGap, 'the stated gap was placed');
    assert.equal(statedGap.depends_on, 'Does the method hold at small scale?');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- G4: seed --force clears notes.json (and summaries/) -----------------

test('G4: seed --force deletes notes.json and the summaries folder and logs it', async () => {
  const { base, dir } = temp('qx-g4-');
  try {
    initRun({ dir, name: 'run' });
    const paths = runPaths(dir);
    // A prior run's graph, notes and summaries.
    writeJsonAtomic(paths.graph, createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } }));
    writeJsonAtomic(paths.notes, { o1: { ideal: 'x', aspects: [], thread: '', updated: { date: '2026-11-01', child_ids: [], children_covered: 0 } } });
    const summariesDir = join(dir, 'summaries');
    mkdirSync(summariesDir, { recursive: true });
    writeFileSync(join(summariesDir, 'arxiv-old.txt'), 'old summary');

    assert.ok(existsSync(paths.notes) && existsSync(summariesDir));
    const logs = [];
    await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 'review text', force: true, now: at, logger: { log: (m) => logs.push(m), error: () => {} } });

    assert.equal(existsSync(paths.notes), false, 'notes.json deleted');
    assert.equal(existsSync(summariesDir), false, 'summaries/ deleted');
    assert.ok(logs.some((l) => /cleared notes\.json and summaries\//.test(l)), 'the clearing was logged');
    // A fresh graph was written.
    assert.ok(readGraph(dir).nodes.length >= 1);
    assert.equal(readNotes(dir).o1, undefined, 'no stale note remains');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
