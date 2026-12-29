// Phase U review fixes (1 technical words, 2 wording-step errors, 3 abbreviations,
// 4 --retry-failed). No real API or network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initRun } from '../src/init.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readReasons } from '../src/runs.js';
import { createGraph, addOpen, addClosed, move } from '../src/graph.js';
import { reasonTextProblem, reasonsRun } from '../src/reasons.js';
import { consolidateRun } from '../src/consolidate.js';
import { updateRun } from '../src/update.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { updatePaths } from '../src/update-runs.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-28T00:00:00Z');
const USAGE = { inputTokens: 10, outputTokens: 5 };
const ans = (pid, type = 'direct') => [{ paper_id: pid, answer: 'Yes.', answer_type: type, evidence_anchor: 'R1' }];
const GOOD = 'These examine closely related things and sit well where they now are.';

function temp(prefix = 'qx-uf-') {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return { base, dir: join(base, 'run') };
}
function newGraph(shape = { fan_out_min: 2, fan_out_max: 10, max_depth: 5 }) {
  return createGraph({ name: 'run', field: 'Mechanistic interpretability', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape });
}
// A reasons mock: respond(id, call) -> text, or undefined to omit the item.
function reasonsModel(respond, onCall) {
  let call = 0;
  return async (config, prompt) => {
    call += 1;
    if (onCall) onCall(prompt, call);
    const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
    const out = [];
    for (const id of ids) { const t = respond(id, call, prompt); if (t !== undefined && t !== null) out.push({ id, text: t }); }
    return { text: JSON.stringify({ reasons: out }), usage: USAGE };
  };
}
function twoSourceRun(dir) {
  let ids;
  makeRun(dir, {
    build: (g) => {
      const cA = addClosed(g, { question: 'cA?', parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      const cB = addClosed(g, { question: 'cB?', parentIds: ['o2'], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      addClosed(g, { question: 'keep?', parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
      move(g, cA, ['o3'], { step: 'match', reason: 'cA fits o3 better' });
      move(g, cB, ['o3'], { step: 'match', reason: 'cB fits o3 better' });
      ids = { cA, cB };
    }
  });
  return ids;
}
function fakeClient(meta = {}) {
  return {
    async searchPage() { return { totalResults: 0, entries: [] }; },
    async request(url) {
      const m = /id_list=([^&]+)/.exec(url);
      if (m) { const id = decodeURIComponent(m[1]); const d = meta[id]; if (!d) return '<feed></feed>'; return `<feed><entry><id>http://arxiv.org/abs/${id}</id><title>${d.title}</title><summary>${d.abstract || 'abs'}</summary><published>${d.published}T00:00:00Z</published><author><name>A. Author</name></author></entry></feed>`; }
      if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`;
      return '<feed></feed>';
    },
    async requestBytes() { throw new Error('no pdf'); }
  };
}

// ---------------------------------------------------------------------------
// Fix 1: technical words allowed only when the item's questions use them.
// ---------------------------------------------------------------------------

test('fix1 reasonTextProblem allows a technical word only when the context uses it; always-forbidden words and ids never', () => {
  assert.equal(reasonTextProblem('Both look at how depth changes the measured error here.', 'Does layer depth change reconstruction error?'), null);
  assert.ok(/building word "depth"/.test(reasonTextProblem('Both look at how depth changes the measured error here.', 'Does dictionary size change reconstruction error?')));
  assert.equal(reasonTextProblem('These compare attribution graph methods side by side here.', 'builds an attribution graph of the network'), null);
  assert.ok(/building word "graph"/.test(reasonTextProblem('These compare attribution graph methods side by side here.', 'a question with no such term in it')));
  assert.equal(reasonTextProblem('These both trace how parent features split into finer ones.', 'How do parent features relate to child features?'), null, 'a plural form in the context unlocks the singular');
  assert.ok(/building word "goal"/.test(reasonTextProblem('These serve the same overall goal in the end here.', 'A question that literally says goal in it.')));
  assert.ok(/building word "fan-out"/i.test(reasonTextProblem('These reduce the fan-out of the whole thing here.', 'A question that says fan-out in it.')));
  assert.ok(/internal id/.test(reasonTextProblem('These both sit beside o478 as before now.', 'o478 appears in this question text')));
});

test('fix1 reasonsRun words a reason using a technical word the item uses, and fails one that does not', async () => {
  const { base, dir } = temp('qx-uf-tech-');
  try {
    let ids;
    makeRun(dir, {
      build: (g) => {
        const cDepth = addClosed(g, { question: 'Does layer depth change reconstruction error?', parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
        const cPlain = addClosed(g, { question: 'Does dictionary size change reconstruction error?', parentIds: ['o2'], answers: ans('p2'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
        addClosed(g, { question: 'keep?', parentIds: ['o2'], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
        move(g, cDepth, ['o3'], { step: 'match', reason: 'cDepth moved' });
        move(g, cPlain, ['o3'], { step: 'match', reason: 'cPlain moved' });
        ids = { cDepth, cPlain };
      }
    });
    const model = reasonsModel(() => 'Both look at how depth changes the measured error here.');
    const res = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    const reasons = readReasons(dir);
    assert.ok(reasons[ids.cDepth].text, 'the item whose question uses "depth" is worded');
    assert.ok(reasons[ids.cPlain].failed && /depth/.test(reasons[ids.cPlain].failed), 'the item whose question does not use "depth" fails');
    assert.equal(res.worded, 1);
    assert.equal(res.failed, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Fix 3: abbreviations do not count as sentence ends.
// ---------------------------------------------------------------------------

test('fix3 abbreviations are not sentence ends; a real period still is', () => {
  assert.equal(reasonTextProblem('Results beat the baseline, e.g. on the larger models tested here.'), null);
  assert.equal(reasonTextProblem('This was confirmed by Smith et al. across several model families here.'), null);
  assert.equal(reasonTextProblem('It improves on the earlier approach vs. the simpler one here.'), null);
  assert.equal(reasonTextProblem('It improves on larger models as reported earlier, e.g.'), null, 'an abbreviation ending the text is the full stop');
  assert.ok(/single sentence/.test(reasonTextProblem('The model keeps its config. It then works well across the board.')), '"config." is a real sentence end, not "fig."');
  assert.ok(/single sentence/.test(reasonTextProblem('It works well here now. It also scales to bigger models too.')));
});

// ---------------------------------------------------------------------------
// Fix 4: --retry-failed re-words entries recorded as failed.
// ---------------------------------------------------------------------------

test('fix4 --retry-failed re-words a failed entry; the default leaves it, and the closing line names the option', async () => {
  const { base, dir } = temp('qx-uf-retry-');
  try {
    const { cA } = twoSourceRun(dir);
    // First run: cA always too short -> failed; cB good. The closing line, with a
    // failure present, names --retry-failed.
    const logs1 = [];
    await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: reasonsModel((id) => (id === cA ? 'no' : GOOD)), now: AT, logger: { log: (m) => logs1.push(m), error() {} } });
    assert.ok(readReasons(dir)[cA].failed && !readReasons(dir)[cA].text);
    assert.ok(logs1.some((l) => /--retry-failed/.test(l)), 'the closing line names --retry-failed when some failed');

    const askedDefault = [];
    const r2 = await reasonsRun({ dir, env: ENV, yes: true, callModelImpl: reasonsModel(() => GOOD, (p) => askedDefault.push(...[...p.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]))), now: AT, logger: silent });
    assert.equal(r2.worded, 0);
    assert.equal(askedDefault.length, 0, 'no call on a default rerun');

    const askedRetry = [];
    const r3 = await reasonsRun({ dir, env: ENV, yes: true, retryFailed: true, callModelImpl: reasonsModel(() => GOOD, (p) => askedRetry.push(...[...p.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]))), now: AT, logger: silent });
    assert.equal(r3.worded, 1);
    assert.deepEqual([...new Set(askedRetry)], [cA], 'only the previously failed item was asked for');
    assert.equal(readReasons(dir)[cA].text, GOOD);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Fix 2: a thrown error in the wording step does not stop update or consolidate.
// ---------------------------------------------------------------------------

test('fix2 qx consolidate still exports when the wording call itself throws', async () => {
  const { base, dir } = temp('qx-uf-consthrow-');
  try {
    const g = newGraph();
    const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
    const o4 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
    const c3 = addClosed(g, { question: 'q3?', parentIds: [o2], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'q6?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'q4?', parentIds: [o4], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [
      { id: 'p1', title: 'p1', link: 'https://arxiv.org/abs/p1', published: '2025-06-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 1, late: false },
      { id: 'L', title: 'L', link: 'https://arxiv.org/abs/L', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 2, late: true }
    ];
    initRun({ dir, name: 'run' });
    writeJsonAtomic(runPaths(dir).graph, g);
    writeJsonAtomic(runPaths(dir).papers, { papers: [
      { id: 'p1', arxiv_id: 'p1', title: 'p1', url: 'https://arxiv.org/abs/p1', published: '2025-06-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/p1.txt', char_count: 100, processed: true },
      { id: 'L', arxiv_id: 'L', title: 'L', url: 'https://arxiv.org/abs/L', published: '2025-01-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/L.txt', char_count: 100, processed: true }
    ] });

    const model = async (config, prompt) => {
      const usage = USAGE;
      if (prompt.includes('# Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: 't', disputes: '', dependencies: '', checks: [] }), usage };
      if (prompt.includes('# Tidy one goal')) { const m = prompt.match(/goal \((o\d+)\):/); return { text: JSON.stringify({ proposals: (m && m[1] === o2) ? [{ kind: 'move', node_id: c3, new_parent_id: o4, relation: 'a parameter result', reason: 'fits' }] : [] }), usage }; }
      if (prompt.includes('# Self-review')) { const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]); return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'r' })) }), usage }; }
      if (prompt.includes('# Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
      if (prompt.includes('Reword why a question')) throw new Error('provider exploded');
      throw new Error('unexpected prompt: ' + prompt.slice(0, 50));
    };
    const res = await consolidateRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.ok(res.number, 'the consolidation completed despite the wording error');
    assert.ok(existsSync(runPaths(dir).orcaImport), 'the export was still written');
    const report = readFileSync(updatePaths(dir, res.number).reportMd, 'utf8');
    assert.ok(/The wording step failed/.test(report));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('fix2 qx update still exports when the wording call itself throws', async () => {
  const { base, dir } = temp('qx-uf-updthrow-');
  try {
    let existingClosed;
    makeRun(dir, {
      build: (g) => {
        existingClosed = addClosed(g, { question: 'does method M generalize to larger models?', parentIds: ['o2'], answers: [{ paper_id: 'arxiv-2025', answer: 'Yes, it generalizes.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        g.papers = [{ id: 'arxiv-2025', title: 'A 2025 paper', link: 'https://arxiv.org/abs/2501.00025', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [existingClosed], placed_seq: 1, late: false }];
      }
    });
    writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'arxiv-2025', arxiv_id: '2501.00025', title: 'A 2025 paper', url: 'https://arxiv.org/abs/2501.00025', published: '2025-05-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-2025.txt', char_count: 9000, processed: true }] });
    const late = { id: 'arxiv-late', arxiv_id: '2401.03333', title: 'A late 2024 paper', url: 'https://arxiv.org/abs/2401.03333', published: '2024-01-01', screen: 'pending', text_status: 'pending', input_type: null, text_path: null, char_count: null, processed: false };
    const papers = JSON.parse(readFileSync(runPaths(dir).papers, 'utf8')).papers; papers.push(late);
    writeJsonAtomic(runPaths(dir).papers, { papers });

    const model = async (config, prompt) => {
      const usage = USAGE;
      if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'decomposition' }), usage };
      if (prompt.includes('Stage 1 — Extract')) return { text: JSON.stringify({ goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false }, questions: [{ question: 'does the late method work at all?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }], stated_open_questions: [{ question: 'does method M generalize to larger models?', kind: 'future_work', evidence_anchor: 'Discussion' }] }), usage };
      if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
      if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions: [ { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' }, { ref: 'S0', decision: 'place_under', target_id: 'o2', relation: 'states a gap' } ] }), usage };
      if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
      if (prompt.includes('Match raised')) { const hasExisting = prompt.includes('Yes, it generalizes'); return { text: JSON.stringify({ matches: hasExisting ? [{ id: existingClosed, relation: 'full', closeness: 'full' }] : [] }), usage }; }
      if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
      if (prompt.includes('# Self-review')) { const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]); return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage }; }
      if (prompt.includes('Reword why a question')) throw new Error('provider exploded');
      throw new Error('unexpected prompt: ' + prompt.slice(0, 60));
    };

    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient(), callModelImpl: model, now: AT, logger: silent });
    assert.ok(res.number, 'the update completed despite the wording error');
    assert.ok(existsSync(runPaths(dir).orcaImport), 'the export was still written');
    const report = readFileSync(updatePaths(dir, res.number).reportMd, 'utf8');
    assert.ok(/The wording step failed/.test(report));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
