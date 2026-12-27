// Phase S6: corrections after review of the Phase S build (SPEC v0.14). No real
// API or network: every model, search and fetch call is mocked.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initRun } from '../src/init.js';
import { placeRun } from '../src/place.js';
import { extractRun } from '../src/extract-run.js';
import { updateRun } from '../src/update.js';
import { readGraph, readStage1, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, markUnplaced } from '../src/graph.js';
import { readNotFit } from '../src/not-fit.js';
import { BudgetReachedError } from '../src/usage.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { latestUpdate, updatePaths } from '../src/update-runs.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-26T00:00:00Z');
const REVIEW = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
const ans = (pid) => [{ paper_id: pid, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }];
const DECISION_WORDS = /place_under|answer_raised|propose_open|same_as|reached by|reached when|markUnplaced/i;

function paperRec(id, { published = '2025-06-01', processed = true } = {}) {
  return {
    id, arxiv_id: id.replace(/^arxiv-/, ''), title: id, abstract: 'a', authors: [],
    published, primary_category: 'cs.LG', url: `https://arxiv.org/abs/${id}`,
    screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text',
    text_path: `cache/${id}.txt`, char_count: 100, processed
  };
}

function stage1Of(closed, stated = []) {
  return {
    paper_doi: 'arXiv:p', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.9', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false },
    questions: closed.map((q, i) => ({ question: q, answer: 'Yes.', central: i === 0, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' })),
    stated_open_questions: stated.map((q) => ({ question: q, kind: 'future_work', evidence_anchor: 'D' })),
    verification: closed.map((q) => ({ question: q, status: 'faithful' }))
  };
}

// place/self-review model: decisions per paper id, a per-ref review verdict/reason
// from `reviewFn(block)`.
function placeModel({ decisions, reviewFn, prompts = [] }) {
  return async (config, prompt) => {
    prompts.push(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Place')) {
      const m = prompt.match(/Paper id:\s*\*\*([^*]+)\*\*/);
      const id = m ? m[1].trim() : '';
      return { text: JSON.stringify({ decisions: decisions[id] || [] }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const matches = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)];
      const reviews = matches.map((mm, i) => {
        const start = mm.index;
        const end = i + 1 < matches.length ? matches[i + 1].index : prompt.length;
        return { ref: mm[1], ...reviewFn(prompt.slice(start, end)) };
      });
      return { text: JSON.stringify({ reviews }), usage };
    }
    throw new Error('placeModel: unexpected prompt ' + prompt.slice(0, 40));
  };
}

function setupPlace(dir, { shape, build, papers, stage1s }) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  const graph = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape });
  build(graph);
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers });
  for (const [id, s1] of Object.entries(stage1s)) writeFileAtomic(join(paths.stage1Dir, `${id}.stage1.json`), JSON.stringify(s1));
  return paths;
}

// A root o1 with two developed open sub-goals (each with a closed child) → structured.
function structuredBuild(g) {
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
  addClosed(g, { question: 'a?', parentIds: [o2], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
  addClosed(g, { question: 'b?', parentIds: [o3], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
  g.papers = [{ id: 'arxiv-old', title: 'Old', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 1, late: false }];
}

// ---------------------------------------------------------------------------
// Correction 1: a model `unplaced` decision is listed in heldAnswers.
// ---------------------------------------------------------------------------

test('S6.1 a closed question the model marks unplaced is listed in heldAnswers with its reason', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s61-'));
  const dir = join(base, 'run');
  try {
    const build = (g) => {
      addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
      g.papers = [];
    };
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does a vision probe decompose a model nobody has a goal for?']) } });
    const model = placeModel({ decisions: { 'arxiv-new': [{ ref: 'C0', decision: 'unplaced', reason: 'No root in this graph covers vision-probe decomposition.' }] }, reviewFn: () => ({ verdict: 'accept', tests: [], failed_test: '', reason: 'r' }) });
    const notFitPath = join(dir, 'not_fit.json');
    await placeRun({ dir, env: ENV, callModelImpl: model, notFitPath, now: AT, logger: silent });
    const notFit = readNotFit(notFitPath);
    assert.equal(notFit.heldAnswers.length, 1, 'the model-unplaced answer is listed');
    assert.equal(notFit.heldAnswers[0].question, 'Does a vision probe decompose a model nobody has a goal for?');
    assert.ok(/vision-probe decomposition/.test(notFit.heldAnswers[0].reason), 'its reason is the model’s reason');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Correction 2: a rewrite call that throws keeps the valid first response.
// ---------------------------------------------------------------------------

function extractDir(base) {
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  mkdirSync(paths.cacheDir, { recursive: true });
  writeFileSync(join(paths.cacheDir, 'arxiv-x.txt'), 'Paper body.');
  writeJsonAtomic(paths.papers, { papers: [paperRec('arxiv-x', { published: '2025-02-01', processed: false })] });
  return dir;
}

function flaggedResponse() {
  return {
    goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false },
    questions: [{ question: 'Does the method here beat the baseline?', answer: 'It beats the baseline on three datasets.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: []
  };
}

// A model that returns a first response, then throws on the retry.
function throwOnRetryModel(first, err) {
  let calls = 0;
  const f = async () => {
    calls += 1;
    if (calls === 1) return { text: JSON.stringify(first), usage: { inputTokens: 10, outputTokens: 5 } };
    throw err;
  };
  f.callCount = () => calls;
  return f;
}

test('S6.2 a rewrite call that throws an HTTP error keeps the valid first response (two calls, paper not failed)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s62a-'));
  try {
    const dir = extractDir(base);
    const model = throwOnRetryModel(flaggedResponse(), new Error('HTTP 503 from provider'));
    const res = await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(model.callCount(), 2, 'exactly two extraction calls');
    assert.equal(res.failed, 0, 'the paper was not failed');
    const s1 = readStage1(dir, 'arxiv-x');
    assert.ok(s1 && s1.questions[0].question.includes('here'), 'kept the valid first response');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S6.2 a rewrite call that throws a BudgetReachedError keeps the valid first response', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s62b-'));
  try {
    const dir = extractDir(base);
    const model = throwOnRetryModel(flaggedResponse(), new BudgetReachedError(99, 1));
    const res = await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(model.callCount(), 2, 'exactly two extraction calls');
    const s1 = readStage1(dir, 'arxiv-x');
    assert.ok(s1 && s1.questions[0].question.includes('here'), 'kept the valid first response even on a budget stop');
    void res;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Correction 3: the rewrite prompt contains the first response.
// ---------------------------------------------------------------------------

test('S6.3 the rewrite prompt contains the first response’s questions and answers', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s63-'));
  try {
    const dir = extractDir(base);
    const prompts = [];
    const clean = { goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false }, questions: [{ question: 'Does method M beat baseline B on dataset D?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }], stated_open_questions: [] };
    let calls = 0;
    const model = async (config, prompt) => {
      prompts.push(prompt);
      calls += 1;
      return { text: JSON.stringify(calls === 1 ? flaggedResponse() : clean), usage: { inputTokens: 10, outputTokens: 5 } };
    };
    await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(calls, 2);
    const retryPrompt = prompts[1];
    assert.ok(retryPrompt.includes('Does the method here beat the baseline?'), 'the first response’s question is in the retry prompt');
    assert.ok(retryPrompt.includes('It beats the baseline on three datasets.'), 'the first response’s answer is in the retry prompt');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Correction 4: plain held/dropped reasons name the proposed goal, no code names.
// ---------------------------------------------------------------------------

test('S6.4 held and dropped reasons name the proposed goal and contain no decision names', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s64-'));
  const dir = join(base, 'run');
  try {
    const longGoal = 'How can quokkas be decomposed ' + 'into ever more carefully specified interpretable reusable parts '.repeat(5) + 'faithfully?';
    assert.ok(longGoal.length > 250);
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build: structuredBuild, papers: [paperRec('arxiv-old', { published: '2025-01-01' }), paperRec('arxiv-new')], stage1s: {
      'arxiv-new': stage1Of(
        ['Does yak decomposition work on small models?', 'Does quokka decomposition work?', 'Does zebra decomposition work?'],
        ['Does cross-model zebra decomposition generalize?']
      )
    } });
    const decisions = { 'arxiv-new': [
      { ref: 'C0', decision: 'propose_open', question: 'How can yaks be decomposed?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
      { ref: 'C1', decision: 'propose_open', question: longGoal, parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
      { ref: 'C2', decision: 'propose_open', question: 'How can zebras be decomposed?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
      { ref: 'S0', decision: 'place_under', target_ref: 'C2', relation: 'gap for the zebra goal' }
    ] };
    const reviewFn = () => ({ verdict: 'reject', tests: [{ test: 'gap_gain', pass: false }], failed_test: 'gap_gain', reason: 'only one paper would sit under it.' });
    const notFitPath = join(dir, 'not_fit.json');
    await placeRun({ dir, env: ENV, callModelImpl: placeModel({ decisions, reviewFn }), notFitPath, now: AT, logger: silent });
    const notFit = readNotFit(notFitPath);

    const yak = notFit.heldAnswers.find((h) => h.question.includes('yak decomposition'));
    assert.ok(yak, 'the yak answer was held');
    assert.ok(/How can yaks be decomposed\?/.test(yak.reason), 'the held reason names the proposed goal');
    assert.ok(/only one paper would sit under it/.test(yak.reason), 'and gives the reviewer’s reason');
    assert.equal(DECISION_WORDS.test(yak.reason), false, 'no decision names in the held reason: ' + yak.reason);

    const quokka = notFit.heldAnswers.find((h) => h.question.includes('quokka decomposition'));
    assert.ok(quokka, 'the quokka answer was held');
    assert.ok(/quokkas/.test(quokka.reason) && /longer than/.test(quokka.reason), 'the over-long goal is named with a plain reason');
    assert.equal(DECISION_WORDS.test(quokka.reason), false, 'no decision names: ' + quokka.reason);

    const dropped = notFit.raisedNotAdded.find((r) => r.question.includes('cross-model zebra'));
    assert.ok(dropped, 'the raised question was dropped');
    assert.ok(/How can zebras be decomposed\?/.test(dropped.reason), 'the dropped reason names the proposed goal');
    assert.equal(DECISION_WORDS.test(dropped.reason), false, 'no decision names: ' + dropped.reason);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Correction 5: "Goals created" lists only goals; raised questions get a count.
// ---------------------------------------------------------------------------

const NEW_ENTRY = {
  arxiv_id: '2506.22222', title: 'Another decomposition method', abstract: 'We propose another decomposition method.',
  authors: ['N. Author'], published: '2026-06-01', primary_category: 'cs.LG', url: 'https://arxiv.org/abs/2506.22222'
};

function fakeClient(entries) {
  return {
    async searchPage(q, { start = 0 } = {}) { return start > 0 ? { totalResults: entries.length, entries: [] } : { totalResults: entries.length, entries }; },
    async request(url) { if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`; return '<feed></feed>'; },
    async requestBytes() { throw new Error('no pdf'); }
  };
}

function finishedRun(dir) {
  makeRun(dir, {
    build: (g) => {
      const la = addClosed(g, { question: 'existing a?', parentIds: ['o2'], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'r' }, { step: 'place' });
      g.papers = [{ id: 'arxiv-old', title: 'Old paper', link: 'https://arxiv.org/abs/old', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [la], placed_seq: 1, late: false }];
    }
  });
  writeJsonAtomic(runPaths(dir).papers, { papers: [paperRec('arxiv-old', { published: '2025-02-01' })] });
}

// Adds one closed under a newly proposed goal, plus one raised question under it.
function addGoalAndRaisedModel() {
  return async (config, prompt) => {
    const usage = { inputTokens: 5, outputTokens: 5 };
    if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'decomposition' }), usage };
    if (prompt.includes('Stage 1 — Extract')) return { text: JSON.stringify({
      goal_link: 'none', stated_motivation: { statement: 'A new method.', cites_seed_review: false },
      questions: [{ question: 'Does a new decomposition probe work on vision models?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [{ question: 'Does this family of decomposition probes transfer across tasks?', kind: 'future_work', evidence_anchor: 'D' }]
    }), usage };
    if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [] }), usage };
    if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
    if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions: [
      { ref: 'C0', decision: 'propose_open', question: 'How can decomposition probes be built for vision models?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
      { ref: 'S0', decision: 'place_under', target_ref: 'C0', relation: 'states a gap for the new goal' }
    ] }), usage };
    if (prompt.includes('Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
    }
    if (prompt.includes('Link named')) return { text: JSON.stringify({ same: [] }), usage };
    throw new Error('unexpected prompt: ' + prompt.slice(0, 60));
  };
}

test('S6.5 "Goals created" lists only goals, with a separate count of raised questions added', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s65-'));
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient([NEW_ENTRY]), callModelImpl: addGoalAndRaisedModel(), now: AT, logger: silent });
    assert.equal(res.added, 1);
    const number = latestUpdate(dir).number;
    const report = readFileSync(updatePaths(dir, number).reportMd, 'utf8');
    const goalsSection = report.slice(report.indexOf('## Goals created')).split('\n## ')[0];
    assert.ok(/## Goals created \(1\)/.test(goalsSection), 'exactly one goal is counted');
    assert.ok(/How can decomposition probes be built for vision models\?/.test(goalsSection), 'the new goal is listed');
    assert.equal(/decomposition probes transfer across tasks/.test(goalsSection), false, 'the raised question is not listed under Goals created');
    assert.ok(/Raised questions added: 1/.test(report), 'raised questions have their own count line');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
