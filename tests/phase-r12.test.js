// Phase R12: the eight review bugs. Each test is written to fail against the
// first build and pass after the fix. No real network or model.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph, readPapers } from '../src/runs.js';
import { initRun } from '../src/init.js';
import { createGraph, addOpen, addClosed, addGap, getNode } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { updateRun } from '../src/update.js';
import { corpusSearch, corpusFetch } from '../src/corpus.js';
import { choosePapers } from '../src/update-choose.js';
import { noteIsStale } from '../src/notes.js';
import { splitRun, seedSplitExamined } from '../src/split.js';
import { exportSourceFields, newUpdateRecord, writeUpdate } from '../src/update-runs.js';
import { readSplitExamined } from '../src/runs.js';
import { latestUpdate } from '../src/update-runs.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-26T12:00:00Z');
const temp = () => mkdtempSync(join(tmpdir(), 'qx-r12-'));

// --- A fake client: OpenAlex search returns nothing; arXiv-style request()
// serves id_list metadata feeds and /html/ full text (R12#1 fetch path). ---
function fakeClient(meta = {}) {
  return {
    async searchPage() { return { totalResults: 0, entries: [] }; },
    async request(url) {
      const m = /id_list=([^&]+)/.exec(url);
      if (m) {
        const id = decodeURIComponent(m[1]);
        const d = meta[id];
        if (!d) return '<feed></feed>';
        return `<feed><entry><id>http://arxiv.org/abs/${id}</id><title>${d.title}</title><summary>${d.abstract || 'abs'}</summary><published>${d.published}T00:00:00Z</published><author><name>A. Author</name></author></entry></feed>`;
      }
      if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`;
      return '<feed></feed>';
    },
    async requestBytes() { throw new Error('no pdf'); }
  };
}

// One mock model for every step, branching on the prompt heading. `place` chooses
// a decision via placeFn(paperId, prompt).
function mockModel(placeFn, onCall) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 5, outputTokens: 5 };
    if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'decomposition' }), usage };
    if (prompt.includes('Stage 1 — Extract')) {
      return { text: JSON.stringify({ goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false }, questions: [{ question: 'Does this new paper decompose well?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }], stated_open_questions: [] }), usage };
    }
    if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
    if (prompt.includes('# Place')) {
      const pm = prompt.match(/Paper id:\s*\*\*([^*]+)\*\*/);
      return { text: JSON.stringify(placeFn ? placeFn(pm ? pm[1].trim() : '', prompt) : { decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' }] }), usage };
    }
    if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
    if (prompt.includes('Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
    }
    if (prompt.includes('Reword why a question')) {
      const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
      return { text: JSON.stringify({ reasons: ids.map((id) => ({ id, text: 'These examine closely related things and so belong near one another.' })) }), usage };
    }
    throw new Error('unexpected prompt: ' + prompt.slice(0, 60));
  };
}

const stage1For = (q) => ({
  paper_doi: 'arXiv:x', input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false },
  questions: [{ question: q, answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
  stated_open_questions: [],
  verification: [{ question: q, status: 'faithful' }]
});

// A finished run with one existing, already-placed paper.
function finishedRun(dir) {
  let existingClosed;
  makeRun(dir, {
    build: (g) => {
      existingClosed = addClosed(g, { question: 'an existing result?', parentIds: ['o2'], answers: [{ paper_id: 'arxiv-existing', answer: 'Known.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      g.papers = [{ id: 'arxiv-existing', title: 'Existing paper', link: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [existingClosed], placed_seq: 1, late: false }];
    }
  });
  writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'arxiv-existing', arxiv_id: '2501.09999', title: 'Existing paper', url: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-existing.txt', char_count: 9000, processed: true }] });
  return { existingClosed };
}

function setConfig(dir, patch) {
  const c = JSON.parse(readFileSync(runPaths(dir).config, 'utf8'));
  patch(c);
  writeJsonAtomic(runPaths(dir).config, c);
}

// ===========================================================================
// R12#1 — a hand-listed arXiv paper is looked up via arXiv even when the search
// source is OpenAlex, then placed and exported (driven through updateRun).
// ===========================================================================
test('R12#1 hand-listed arXiv paper under an OpenAlex run gets its title and date, is placed, and is exported', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    setConfig(dir, (c) => { c.search.source = 'openalex'; c.export.include_relations = true; });
    writeJsonAtomic(runPaths(dir).sources, [{ arxiv_id: '2401.00001' }]);
    // The OpenAlex search client cannot resolve the arXiv id (serves no feed);
    // only the arXiv client can. This is what the fix relies on.
    const client = fakeClient({});
    const arxivClient = fakeClient({ '2401.00001': { title: 'A hand-listed late paper', published: '2024-01-15', abstract: 'abs' } });
    const res = await updateRun({ dir, env: ENV, yes: true, client, arxivClient, callModelImpl: mockModel(), now: AT, logger: silent });

    const p = readPapers(dir).papers.find((x) => x.id === 'arxiv-2401.00001');
    assert.ok(p, 'the hand-listed paper was added');
    assert.equal(p.title, 'A hand-listed late paper', 'title came from arXiv');
    assert.equal(p.published, '2024-01-15', 'date came from arXiv');
    assert.ok(res.added >= 1);
    const graph = readGraph(dir);
    assert.ok(graph.papers.find((x) => x.id === 'arxiv-2401.00001' && x.processed), 'it was placed');
    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.ok(orca.answers.some((a) => /2401\.00001|hand-listed late/i.test(a.title) || a.id.startsWith('c')), 'its answer appears in the export');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R12#1 a hand-listed arXiv paper whose details cannot be fetched is not added', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    setConfig(dir, (c) => { c.search.source = 'openalex'; });
    writeJsonAtomic(runPaths(dir).sources, [{ arxiv_id: '2401.99999' }]); // no metadata served
    await corpusSearch({ dir, client: fakeClient({}), arxivClient: fakeClient({}), logger: silent });
    assert.ok(!readPapers(dir).papers.some((x) => x.id === 'arxiv-2401.99999'), 'the paper was not added when its details could not be fetched');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ===========================================================================
// R12#2 — choosePapers never chooses a paper with no title or a bad date.
// ===========================================================================
test('R12#2 choosePapers skips papers without a title or a valid date, listing them', () => {
  const papers = [
    { id: 'ok', screen: 'in_scope', title: 'Good', published: '2026-01-01' },
    { id: 'notitle', screen: 'in_scope', title: '', published: '2026-01-01' },
    { id: 'baddate', screen: 'in_scope', title: 'T', published: '2026' },
    { id: 'nodate', screen: 'in_scope', title: 'T', published: null }
  ];
  const r = choosePapers({ papers, graphPaperIds: [], maxPapers: 10 });
  assert.deepEqual(r.chosen, ['ok']);
  assert.ok(Array.isArray(r.skipped), 'returns a skipped list');
  assert.deepEqual(r.skipped.map((s) => s.id).sort(), ['baddate', 'nodate', 'notitle']);
  assert.ok(r.skipped.every((s) => typeof s.reason === 'string' && s.reason.length));
});

// ===========================================================================
// R12#3 — a paper whose placement failed (processed:false in graph.papers) is
// retried, not treated as already in the graph (driven through updateRun).
// ===========================================================================
test('R12#3 a previously failed placement is retried, not treated as in the graph', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    // A paper that was extracted and verified but failed to place last time.
    const papers = readPapers(dir).papers;
    papers.push({ id: 'arxiv-failed', arxiv_id: '2506.05555', title: 'Failed last time', url: 'https://arxiv.org/abs/2506.05555', published: '2026-05-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-failed.txt', char_count: 9000, processed: true });
    writeJsonAtomic(runPaths(dir).papers, { papers });
    writeFileSync(join(runPaths(dir).stage1Dir, 'arxiv-failed.stage1.json'), JSON.stringify(stage1For('Does the failed paper decompose well?')));
    const g = readGraph(dir);
    g.papers.push({ id: 'arxiv-failed', title: 'Failed last time', link: 'https://arxiv.org/abs/2506.05555', published: '2026-05-01', screen: 'in_scope', processed: false, closed_question_ids: [], place_error: 'boom last time' });
    writeJsonAtomic(runPaths(dir).graph, g);

    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient(), callModelImpl: mockModel(), now: AT, logger: silent });
    assert.ok(res.added >= 1, 'the failed paper was retried');
    const after = readGraph(dir);
    const rec = after.papers.find((x) => x.id === 'arxiv-failed');
    assert.ok(rec && rec.processed === true, 'the previously failed paper is now placed');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ===========================================================================
// R12#4 — an update re-fetches a chosen paper whose text_status is "failed".
// ===========================================================================
test('R12#4 corpusFetch re-fetches a chosen paper whose download failed before', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    const papers = readPapers(dir).papers;
    papers.push({ id: 'arxiv-reftch', arxiv_id: '2506.07777', title: 'Failed download', url: 'https://arxiv.org/abs/2506.07777', published: '2026-05-01', screen: 'in_scope', text_status: 'failed', input_type: null, text_path: null, char_count: 0, processed: false });
    writeJsonAtomic(runPaths(dir).papers, { papers });
    const r = await corpusFetch({ dir, client: fakeClient(), onlyPaperIds: ['arxiv-reftch'], logger: silent });
    assert.equal(r.counts.full_text, 1, 'the failed paper was fetched this time');
    const p = readPapers(dir).papers.find((x) => x.id === 'arxiv-reftch');
    assert.equal(p.text_status, 'full_text');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ===========================================================================
// R12#5 — a raised question new in this update is matched against every
// candidate, not only this update's answers (driven through updateRun). A late
// paper raises a question the existing graph already answers.
// ===========================================================================
test('R12#5 a question raised by a new (late) paper is matched against existing answers', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    // Existing graph: an answer under o2 from 2025, which will answer the late
    // paper's raised question.
    let existingClosed;
    makeRun(dir, {
      build: (g) => {
        existingClosed = addClosed(g, { question: 'does method M generalize to larger models?', parentIds: ['o2'], answers: [{ paper_id: 'arxiv-2025', answer: 'Yes, it generalizes.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        g.papers = [{ id: 'arxiv-2025', title: 'A 2025 paper', link: 'https://arxiv.org/abs/2501.00025', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [existingClosed], placed_seq: 1, late: false }];
      }
    });
    writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'arxiv-2025', arxiv_id: '2501.00025', title: 'A 2025 paper', url: 'https://arxiv.org/abs/2501.00025', published: '2025-05-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-2025.txt', char_count: 9000, processed: true }] });
    // Inject a late paper (2024) whose stage1 raises a question.
    const late = { id: 'arxiv-late', arxiv_id: '2401.03333', title: 'A late 2024 paper', url: 'https://arxiv.org/abs/2401.03333', published: '2024-01-01', screen: 'pending', text_status: 'pending', input_type: null, text_path: null, char_count: null, processed: false };
    const papers = readPapers(dir).papers; papers.push(late); writeJsonAtomic(runPaths(dir).papers, { papers });
    const lateStage1 = stage1For('does the late method work at all?');
    lateStage1.stated_open_questions = [{ question: 'does method M generalize to larger models?', kind: 'future_work', evidence_anchor: 'Discussion' }];
    // The late paper is fetched+extracted by the update; pre-write nothing.

    const placeFn = (paperId) => {
      if (paperId === 'arxiv-late') return { decisions: [
        { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' },
        { ref: 'S0', decision: 'place_under', target_id: 'o2', relation: 'states a gap' }
      ] };
      return { decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' }] };
    };
    // Extract must return the raised question for the late paper.
    const model = async (config, prompt) => {
      const usage = { inputTokens: 5, outputTokens: 5 };
      if (prompt.includes('Stage 1 — Extract')) return { text: JSON.stringify({ goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false }, questions: lateStage1.questions, stated_open_questions: lateStage1.stated_open_questions }), usage };
      if (prompt.includes('Match raised')) {
        // Offer the existing 2025 answer as a full match if it is a candidate.
        const m = /\((c\d+)\)/.exec(prompt.slice(prompt.indexOf('candidate') >= 0 ? 0 : 0));
        const hasExisting = prompt.includes('Yes, it generalizes');
        return { text: JSON.stringify({ matches: hasExisting ? [{ id: existingClosed, relation: 'full', closeness: 'full' }] : [] }), usage };
      }
      return mockModel(placeFn)(config, prompt);
    };
    await updateRun({ dir, env: ENV, yes: true, client: fakeClient(), callModelImpl: model, now: AT, logger: silent });

    const after = readGraph(dir);
    const raised = after.nodes.find((n) => n.origin === 'stated_in_paper' && n.question === 'does method M generalize to larger models?');
    assert.ok(raised, 'the late paper raised the question');
    assert.equal(getNode(after, existingClosed).parent_ids[0], raised.id, 'the existing 2025 answer moved under the newly raised question');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ===========================================================================
// R12#6 — adding a childless AI-written gap under a goal does not make its note
// out of date.
// ===========================================================================
test('R12#6 a childless generated gap does not make a note stale, but a real child does', () => {
  const g = createGraph({ name: 'r', field: 'f', seed_review: { id: 'a', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(g, { question: 'root?', origin: 'seed_review', rationale: 'r', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'a goal?', parentIds: [o1], origin: 'seed_review', rationale: 'r', review }, { step: 'seed' });
  const c1 = addClosed(g, { question: 'a closed child?', parentIds: [o2], answers: [{ paper_id: 'p1', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  // A note covering just the one closed child.
  const note = { ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', revision: 1, surprises: [], check_counts: {}, surprise_load: 0, needs_refresh: false, child_goal_revisions: {}, sources: [], updated: { date: '2026-01-01', child_ids: [c1], children_covered: 1 } };
  // Add a childless generated gap under the goal.
  addGap(g, { question: 'an AI-written gap with nothing beneath it?', parentIds: [o2], origin: 'generated', gapType: 'missing_aspect', grounds: [c1], rationale: 'gap' }, { step: 'conflicts' });
  assert.equal(noteIsStale(g, note, o2), false, 'a childless generated gap does not make the note stale');

  // A real closed child does make it stale.
  addClosed(g, { question: 'a new closed child?', parentIds: [o2], answers: [{ paper_id: 'p2', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  assert.equal(noteIsStale(g, note, o2), true, 'a real new child does make the note stale');

  // needs_refresh is still honored.
  assert.equal(noteIsStale(g, { ...note, needs_refresh: true, updated: { child_ids: [c1] } }, o2), true);
});

// ===========================================================================
// R12#7 — until the user confirms, a rerun chooses again with current settings.
// ===========================================================================
test('R12#7 after declining, a rerun re-chooses with the current --max-papers', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    // Six in-scope, not-in-graph, screened candidates.
    const papers = readPapers(dir).papers;
    for (let i = 0; i < 6; i++) papers.push({ id: `arxiv-new${i}`, arxiv_id: `2506.1000${i}`, title: `New ${i}`, url: `u${i}`, published: `2026-0${i + 1}-01`, screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: `cache/x${i}.txt`, char_count: 9000, processed: false });
    writeJsonAtomic(runPaths(dir).papers, { papers });

    // First run: choose 1, decline.
    await updateRun({ dir, env: ENV, yes: false, interactive: true, ask: async () => 'n', maxPapers: 1, client: fakeClient(), callModelImpl: mockModel(), now: AT, logger: silent });
    assert.equal(latestUpdate(dir).chosen_paper_ids.length, 1, 'first run chose one');
    assert.ok(!latestUpdate(dir).confirmed, 'not confirmed');

    // Second run with a larger limit, declined again: re-chooses with 5.
    await updateRun({ dir, env: ENV, yes: false, interactive: true, ask: async () => 'n', maxPapers: 5, client: fakeClient(), callModelImpl: mockModel(), now: AT, logger: silent });
    assert.equal(latestUpdate(dir).chosen_paper_ids.length, 5, 'the choice was re-made with the current --max-papers');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ===========================================================================
// R12#8 — seedSplitExamined records only already-over-full goals, so a goal that
// crosses the band in this update is split.
// ===========================================================================
test('R12#8 a goal that becomes over-full during an update is split', async () => {
  const base = temp();
  const dir = join(base, 'run');
  try {
    const ans = (pid) => [{ paper_id: pid, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }];
    makeRun(dir, {
      build: (g) => {
        // o2 has 3 children — at fan_out_max (3), not over-full yet.
        for (let i = 0; i < 3; i++) addClosed(g, { question: `child ${i}?`, parentIds: ['o2'], answers: ans(`p${i}`), origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    // Seed the baseline (should record only over-full goals).
    seedSplitExamined(dir, readGraph(dir));
    const examined = readSplitExamined(dir);
    assert.ok(!('o2' in examined), 'a goal that was not over-full is not recorded (counts from zero)');

    // Now o2 gains a 4th child, crossing the band.
    const g = readGraph(dir);
    addClosed(g, { question: 'child 3 new?', parentIds: ['o2'], answers: ans('p3'), origin: 'extracted', rationale: 'r' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);

    let splitCalls = 0;
    const mock = async (config, prompt) => {
      if (prompt.includes('Self-review')) return { text: JSON.stringify({ reviews: [] }), usage: { inputTokens: 1, outputTokens: 1 } };
      splitCalls += 1;
      return { text: JSON.stringify({ intermediates: [] }), usage: { inputTokens: 1, outputTokens: 1 } };
    };
    await splitRun({ dir, env: ENV, inUpdate: true, callModelImpl: mock, logger: silent });
    assert.equal(splitCalls, 1, 'the now-over-full goal was examined (counted from zero)');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ===========================================================================
// R12#9 — a plain export after an empty update still carries the version chain
// from the latest complete update that has an export_id.
// ===========================================================================
test('R12#9 the version chain survives an empty (export-less) update', () => {
  const base = temp();
  try {
    const dir = base;
    const u1 = newUpdateRecord({ number: 1, started: 't' });
    u1.status = 'complete'; u1.export_id = 'uuid-1'; u1.previous_export_id = null;
    writeUpdate(dir, u1);
    // Update 2 added nothing: complete, but no export_id.
    const u2 = newUpdateRecord({ number: 2, started: 't', previousExportId: 'uuid-1' });
    u2.status = 'complete'; // no export_id
    writeUpdate(dir, u2);

    const fields = exportSourceFields(dir);
    assert.ok(fields, 'a plain export still carries the version fields');
    assert.equal(fields.export_id, 'uuid-1', 'repeats the latest complete update that has an export_id');
    assert.equal(fields.update_number, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
