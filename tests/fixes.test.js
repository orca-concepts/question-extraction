import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { extractRun, isOlderVersion } from '../src/extract-run.js';
import { placeRun } from '../src/place.js';
import { readStage1, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

const okExtract = {
  goal_link: 'explicit',
  stated_motivation: { statement: 'Whether X holds.', cites_seed_review: true },
  questions: [
    { question: 'Does X hold on model A?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }
  ],
  stated_open_questions: []
};

function makeRunWithPaper(dir, { processed, promptVersion }) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  mkdirSync(paths.cacheDir, { recursive: true });
  writeFileSync(join(paths.cacheDir, 'arxiv-2501.00001.txt'), 'Paper body text.');
  writeJsonAtomic(paths.papers, {
    papers: [{
      id: 'arxiv-2501.00001', arxiv_id: '2501.00001', title: 'A paper', abstract: 'a', authors: [],
      published: '2025-02-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r',
      text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-2501.00001.txt', char_count: 100, processed: Boolean(processed)
    }]
  });
  if (promptVersion) {
    // A pre-existing stage 1 record from an older prompt version.
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-2501.00001.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:2501.00001', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: promptVersion, framework_version: '0.3.0', run_date: '2026-11-01' },
      goal_link: 'none',
      questions: [{ question: 'Old q?', answer: 'Old.', answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: []
    }));
  }
  return paths;
}

// --- F1: relations reach the reviewer ------------------------------------

test('F1: a goal proposal review prompt contains its parent_relation and member relations', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-f1-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const paths = runPaths(dir);
    const graph = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    addOpen(graph, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'A full decomposition.', review }, { step: 'seed' });
    writeJsonAtomic(paths.graph, graph);
    writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-x', arxiv_id: 'x', title: 'P', abstract: 'a', authors: [], published: '2025-03-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/x.txt', char_count: 100, processed: true }] });
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-x.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:x', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'Evaluating decomposition methods.', cites_seed_review: false },
      questions: [{ question: 'Does metric M score decomposition quality on model A?', answer: 'Yes.', central: true, answer_type: 'method', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [],
      verification: [{ question: 'Does metric M score decomposition quality on model A?', status: 'faithful' }]
    }));

    const PARENT_REL = 'Evaluating decompositions narrows which decomposition routes count as faithful.';
    const MEMBER_REL = 'Shows whether metric M captures one facet of decomposition quality.';
    const prompts = [];
    const model = async (config, prompt) => {
      prompts.push(prompt);
      const usage = { inputTokens: 10, outputTokens: 5 };
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*(\w+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'ok' })) }), usage };
      }
      if (prompt.includes('# Place')) {
        return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'propose_open', question: 'How can decomposition quality be evaluated?', parent_id: 'o1', rationale: 'evaluation is a distinct goal', ideal: 'Quality is measurable.', parent_relation: PARENT_REL, relation: MEMBER_REL }] }), usage };
      }
      throw new Error('unexpected');
    };
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompt, 'a self-review call was made');
    assert.ok(reviewPrompt.includes(PARENT_REL), 'the proposal relation (parent_relation) is shown');
    assert.ok(reviewPrompt.includes('Does metric M score decomposition quality on model A?'), 'the member question is shown');
    assert.ok(reviewPrompt.includes(MEMBER_REL), 'the member question relation is shown');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- F2: the seed review reaches extraction ------------------------------

test('F2: extract-run fills the seed review title into the prompt', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-f2-'));
  const dir = join(base, 'run');
  try {
    makeRunWithPaper(dir, { processed: false });
    const prompts = [];
    const model = async (config, prompt) => {
      prompts.push(prompt);
      return { text: JSON.stringify(okExtract), usage: { inputTokens: 10, outputTokens: 5 } };
    };
    await extractRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    // The config template's seed review title is "Open Problems in Mechanistic Interpretability".
    assert.ok(prompts[0].includes('Open Problems in Mechanistic Interpretability'));
    assert.ok(prompts[0].includes('arXiv:2501.16496'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- F3: stale records are re-extracted ----------------------------------

test('isOlderVersion compares dotted versions and treats missing as older', () => {
  assert.equal(isOlderVersion('0.3', '0.4'), true);
  assert.equal(isOlderVersion('0.4', '0.4'), false);
  assert.equal(isOlderVersion('0.5', '0.4'), false);
  assert.equal(isOlderVersion(undefined, '0.4'), true);
});

test('R5: extract-run leaves an older-prompt record alone by default (no re-extraction)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-f3-'));
  const dir = join(base, 'run');
  try {
    makeRunWithPaper(dir, { processed: true, promptVersion: '0.3' });
    let calls = 0;
    const model = async () => {
      calls += 1;
      return { text: JSON.stringify(okExtract), usage: { inputTokens: 10, outputTokens: 5 } };
    };
    const res = await extractRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(calls, 0, 'did not re-extract the stale paper by default');
    assert.equal(res.redone, 0);
    const s1 = readStage1(dir, 'arxiv-2501.00001');
    assert.equal(s1.provenance.prompt_version, '0.3', 'the older-prompt record is left unchanged');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R5: extract-run --re-extract redoes a processed paper whose stage 1 predates the current prompt', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-f3re-'));
  const dir = join(base, 'run');
  try {
    makeRunWithPaper(dir, { processed: true, promptVersion: '0.3' });
    let calls = 0;
    const model = async () => {
      calls += 1;
      return { text: JSON.stringify(okExtract), usage: { inputTokens: 10, outputTokens: 5 } };
    };
    const res = await extractRun({ dir, env: ENV, reExtract: true, callModelImpl: model, now: at, logger: silent });
    assert.equal(calls, 1, 're-extracted the stale paper');
    assert.equal(res.redone, 1);
    const s1 = readStage1(dir, 'arxiv-2501.00001');
    assert.equal(s1.provenance.prompt_version, '0.8', 'record upgraded to the current prompt version');
    assert.ok(Array.isArray(s1.verification) === false, 'the re-extracted record is unverified again');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('F3: extract-run leaves a current-version record alone', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-f3b-'));
  const dir = join(base, 'run');
  try {
    makeRunWithPaper(dir, { processed: true, promptVersion: '0.8' });
    let calls = 0;
    const model = async () => { calls += 1; return { text: JSON.stringify(okExtract), usage: { inputTokens: 10, outputTokens: 5 } }; };
    const res = await extractRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(calls, 0, 'nothing to redo');
    assert.equal(res.redone, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
