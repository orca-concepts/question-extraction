// Phase R1: the `qx update` orchestrator, end to end, with mocked search, fetch
// and model calls. No real network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph, readPapers } from '../src/runs.js';
import { addClosed } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { updateRun } from '../src/update.js';
import { latestUpdate, updatePaths } from '../src/update-runs.js';
import { readUsageLines } from '../src/usage.js';
import { runWithRetry } from '../src/run.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-26T00:00:00Z');

// A fake arXiv client that serves both search (searchPage) and fetch (request).
function fakeClient(entries) {
  return {
    async searchPage(q, { start = 0 } = {}) {
      return start > 0 ? { totalResults: entries.length, entries: [] } : { totalResults: entries.length, entries };
    },
    async request(url) {
      if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`;
      return '<feed></feed>';
    },
    async requestBytes() {
      throw new Error('no pdf needed');
    }
  };
}

// One mock model for every step, branching on the prompt heading.
function mockModel(onCall) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 5, outputTokens: 5 };
    if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'a decomposition method' }), usage };
    if (prompt.includes('Stage 1 — Extract')) {
      return {
        text: JSON.stringify({
          goal_link: 'none',
          stated_motivation: { statement: 'A new decomposition method.', cites_seed_review: false },
          questions: [{ question: 'Does the new method decompose activations well?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
          stated_open_questions: []
        }),
        usage
      };
    }
    if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
    if (prompt.includes('# Place')) {
      return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'shows one route works', reason: 'a decomposition result' }] }), usage };
    }
    if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
    if (prompt.includes('Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
    }
    throw new Error('mockModel: unexpected prompt: ' + prompt.slice(0, 70));
  };
}

// A finished run: a seeded graph with one existing, already-placed paper.
function finishedRun(dir) {
  let existingClosed;
  makeRun(dir, {
    build: (g) => {
      existingClosed = addClosed(
        g,
        { question: 'an existing result?', parentIds: ['o2'], answers: [{ paper_id: 'arxiv-existing', answer: 'Known.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' },
        { step: 'place' }
      );
      g.papers = [{ id: 'arxiv-existing', title: 'Existing paper', link: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [existingClosed], placed_seq: 1, late: false }];
    }
  });
  writeJsonAtomic(runPaths(dir).papers, {
    papers: [
      { id: 'arxiv-existing', arxiv_id: '2501.09999', title: 'Existing paper', url: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-existing.txt', char_count: 9000, processed: true }
    ]
  });
  return { existingClosed };
}

const NEW_ENTRY = {
  arxiv_id: '2506.11111',
  title: 'A new decomposition method',
  abstract: 'We propose a new decomposition method.',
  authors: ['N. Author'],
  published: '2026-06-01',
  primary_category: 'cs.LG',
  url: 'https://arxiv.org/abs/2506.11111'
};

test('R1 a full update adds the new paper, leaves the existing one untouched, and writes a chained export', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-r1-'));
  const dir = join(base, 'run');
  try {
    const { existingClosed } = finishedRun(dir);
    const beforeExisting = readFileSync(runPaths(dir).graph, 'utf8');

    const extractCalls = [];
    const model = mockModel((p) => {
      if (p.includes('Stage 1 — Extract')) extractCalls.push(p);
    });
    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient([NEW_ENTRY]), callModelImpl: model, now: AT, logger: silent });

    assert.equal(res.added, 1, 'one paper added');
    const graph = readGraph(dir);
    const newPaper = graph.papers.find((p) => p.id === 'arxiv-2506.11111');
    assert.ok(newPaper && newPaper.processed, 'the new paper was placed');
    assert.equal(newPaper.placed_seq, 2, 'it took the next placement position');

    // The existing paper was never re-extracted (extraction only touched the new id).
    assert.equal(extractCalls.length, 1, 'only the new paper was extracted');
    const existing = graph.nodes.find((n) => n.id === existingClosed);
    assert.equal(existing.question, 'an existing result?', 'the existing question keeps its wording');
    assert.equal((existing.answers || []).length, 1, 'the existing answer is unchanged');

    // The update record is complete and names its export.
    const u = latestUpdate(dir);
    assert.equal(u.status, 'complete');
    assert.deepEqual(u.chosen_paper_ids, ['arxiv-2506.11111']);
    assert.ok(u.export_id, 'an export id was recorded');

    // The export was written, with the version chain fields, keeping existing ids.
    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.equal(orca.source.export_id, u.export_id);
    assert.equal(orca.source.update_number, u.number);
    assert.ok(orca.questions.some((q) => q.id === existingClosed), 'the existing question id is kept in the export');

    // Every usage line for this update is stamped with its number.
    const updLines = readUsageLines(runPaths(dir).usage).filter((l) => l.update === u.number);
    assert.ok(updLines.length > 0, 'usage lines were stamped with the update number');

    // The update report was written.
    assert.ok(existsSync(updatePaths(dir, u.number).reportMd));
    void beforeExisting;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R1 --search-only stops after the search, opening no update and making no model call', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-r1so-'));
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    let modelCalls = 0;
    const res = await updateRun({ dir, env: ENV, searchOnly: true, client: fakeClient([NEW_ENTRY]), callModelImpl: async () => { modelCalls += 1; return { text: '{}', usage: {} }; }, now: AT, logger: silent });
    assert.equal(res.searchOnly, true);
    assert.ok(res.pendingCandidates >= 1, 'the new candidate was found');
    assert.equal(modelCalls, 0, 'no model call during --search-only');
    assert.equal(latestUpdate(dir), null, 'no update was opened');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R1 no new papers closes the update and writes no export', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-r1none-'));
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient([]), callModelImpl: mockModel(), now: AT, logger: silent });
    assert.equal(res.noNewPapers, true);
    assert.equal(res.added, 0);
    assert.equal(latestUpdate(dir).status, 'complete', 'the empty update was closed');
    assert.ok(!existsSync(runPaths(dir).orcaImport), 'no export was written');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R1 without --yes and not interactive, the update stops with everything saved', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-r1ni-'));
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    const res = await updateRun({ dir, env: ENV, yes: false, interactive: false, client: fakeClient([NEW_ENTRY]), callModelImpl: mockModel(), now: AT, logger: silent });
    assert.equal(res.stopped, true);
    assert.equal(res.reason, 'non-interactive');
    // The update is open (screened), so a later run with --yes resumes it.
    assert.equal(latestUpdate(dir).status, 'open');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R1 answering the confirmation with "n" stops with everything saved', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-r1no-'));
  const dir = join(base, 'run');
  try {
    finishedRun(dir);
    const res = await updateRun({ dir, env: ENV, yes: false, interactive: true, ask: async () => 'n', client: fakeClient([NEW_ENTRY]), callModelImpl: mockModel(), now: AT, logger: silent });
    assert.equal(res.stopped, true);
    assert.equal(res.reason, 'declined');
    assert.equal(latestUpdate(dir).status, 'open');
    assert.ok(!existsSync(runPaths(dir).orcaImport), 'no export was written');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R6 a validation retry keeps the cached prefix byte-identical', async () => {
  const prefix = 'FIXED OUTLINE BLOCK\n\n';
  const prompt = prefix + '## This paper\nbody';
  const seen = [];
  let attempt = 0;
  const callModelImpl = async (config, p, opts) => {
    seen.push({ cachePrefix: opts.cachePrefix, startsWith: p.startsWith(prefix) });
    attempt += 1;
    // First response is invalid JSON (forces a retry); second is valid.
    return { text: attempt === 1 ? 'not json {{' : '{"ok":true}', usage: { inputTokens: 1, outputTokens: 1 } };
  };
  const result = await runWithRetry({
    config: { provider: 'anthropic', model: 'm' },
    basePrompt: prompt,
    cachePrefix: prefix,
    mergeFields: (parsed) => parsed,
    validate: () => ({ valid: true, errors: [] }),
    callModelImpl
  });
  assert.ok(result.ok);
  assert.equal(seen.length, 2, 'retried once');
  assert.equal(seen[0].cachePrefix, prefix);
  assert.equal(seen[1].cachePrefix, prefix, 'the cached prefix is unchanged on the retry');
  assert.ok(seen[0].startsWith && seen[1].startsWith, 'the prompt still begins with the cached prefix on both attempts');
});
