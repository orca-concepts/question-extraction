// Phase R (qx update) tests. No real API or network: every model, search and
// fetch call is mocked, and --dry-run paths make no call at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeFileAtomic } from '../src/atomic.js';
import {
  createRunModel,
  readUpdateTotal,
  readUsageTotal,
  resolveBudget,
  appendUsage,
  BudgetReachedError
} from '../src/usage.js';
import {
  newUpdateRecord,
  writeUpdate,
  readUpdate,
  latestUpdate,
  nextUpdateNumber,
  listUpdateNumbers,
  lastCompleteExportId,
  exportSourceFields,
  updatePaths
} from '../src/update-runs.js';
import { choosePapers, givenUpPaperIds } from '../src/update-choose.js';
import { corpusSearch, corpusFetch } from '../src/corpus.js';
import { initRun } from '../src/init.js';
import { runPaths, readPapers } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';

const silent = { log() {}, error() {} };

// A fake arXiv search client: no search results, and a metadata feed for one id.
function fakeArxivClient(metaById = {}) {
  return {
    async searchPage() {
      return { totalResults: 0, entries: [] };
    },
    async request(url) {
      const m = /id_list=([^&]+)/.exec(url);
      const id = m ? decodeURIComponent(m[1]) : null;
      const meta = id && metaById[id];
      if (!meta) return '<feed></feed>';
      return (
        '<feed><entry>' +
        `<id>http://arxiv.org/abs/${id}</id>` +
        `<title>${meta.title}</title>` +
        `<summary>${meta.abstract || 'abs'}</summary>` +
        `<published>${meta.published}T00:00:00Z</published>` +
        '<author><name>A. Author</name></author>' +
        '</entry></feed>'
      );
    }
  };
}

function temp(prefix = 'qx-r-') {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return { base };
}

const PRICES = { m: { input: 1, output: 0 } };

// ---------------------------------------------------------------------------
// R10: file locks — writeFileAtomic retries the rename on EPERM/EACCES/EBUSY.
// ---------------------------------------------------------------------------

test('R10 writeFileAtomic retries a transient rename failure then succeeds', () => {
  const { base } = temp();
  try {
    const path = join(base, 'state.json');
    let attempts = 0;
    const waits = [];
    const renameImpl = (from, to) => {
      attempts += 1;
      if (attempts < 3) {
        const err = new Error('locked');
        err.code = 'EBUSY';
        throw err;
      }
      // Succeed on the third try by doing the real move.
      writeFileSync(to, readFileSync(from));
      rmSync(from);
    };
    writeFileAtomic(path, 'hello\n', { renameImpl, sleep: (ms) => waits.push(ms), stepMs: 5 });
    assert.equal(attempts, 3, 'retried until the rename succeeded');
    assert.equal(readFileSync(path, 'utf8'), 'hello\n');
    assert.deepEqual(waits, [5, 5], 'waited between the two failed attempts');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R10 writeFileAtomic gives up after the retry window and removes its temp file', () => {
  const { base } = temp();
  try {
    const path = join(base, 'state.json');
    let unlinked = null;
    const renameImpl = () => {
      const err = new Error('still locked');
      err.code = 'EPERM';
      throw err;
    };
    assert.throws(
      () =>
        writeFileAtomic(path, 'x', {
          renameImpl,
          retryMs: 0, // give up immediately
          sleep: () => {},
          unlinkImpl: (p) => {
            unlinked = p;
          }
        }),
      /EPERM|still locked/
    );
    assert.ok(unlinked && unlinked.includes('.tmp-'), 'the temporary file was removed on failure');
    assert.ok(!existsSync(path), 'no target file was left behind');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// R3: the limit counts only an update's own usage lines; lifetime cost outside
// the update does not block it.
// ---------------------------------------------------------------------------

test('R3 resolveBudget scopes to the update when one is active, else lifetime', () => {
  const config = { budgets: { max_cost_usd: 450 } };
  assert.deepEqual(resolveBudget(config, undefined), { maxCostUsd: 450, updateNumber: null });
  assert.deepEqual(resolveBudget(config, { updateNumber: 2, maxCostUsd: 30 }), { maxCostUsd: 30, updateNumber: 2 });
});

test('R3 createRunModel stamps update lines and counts only this update against the limit', async () => {
  const { base } = temp();
  try {
    const path = join(base, 'usage.jsonl');
    // A big lifetime spend that is NOT part of this update must not block it.
    appendUsage(path, { step: 'place', model: 'm', input_tokens: 0, output_tokens: 0, cost: 400 });
    let calls = 0;
    const fakeCall = async () => {
      calls += 1;
      return { text: '{}', usage: { inputTokens: 1_000_000, outputTokens: 0 } }; // $1 at PRICES
    };
    const runModel = createRunModel({
      usagePath: path,
      prices: PRICES,
      step: 'place',
      id: 'p1',
      maxCostUsd: 3, // this update's limit
      updateNumber: 7,
      now: () => new Date('2026-12-26T00:00:00Z'),
      callModelImpl: fakeCall
    });
    // Three calls at $1 each: the fourth is blocked because this update's total hits $3.
    await runModel({ model: 'm' }, 'p', {});
    await runModel({ model: 'm' }, 'p', {});
    await runModel({ model: 'm' }, 'p', {});
    await assert.rejects(() => runModel({ model: 'm' }, 'p', {}), BudgetReachedError);
    assert.equal(calls, 3, 'the fourth call never happened');
    assert.equal(readUpdateTotal(path, 7), 3, 'only this update counted');
    assert.equal(readUsageTotal(path), 403, 'lifetime total includes the pre-existing spend');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// R2: update records, numbering, resume detection, export-id chaining.
// ---------------------------------------------------------------------------

test('R2 update records are numbered, written atomically, and resumable', () => {
  const { base } = temp();
  try {
    const dir = base; // treat as the run dir
    assert.equal(nextUpdateNumber(dir), 1);
    assert.equal(latestUpdate(dir), null);

    const u1 = newUpdateRecord({ number: 1, started: '2026-12-26T00:00:00Z' });
    u1.chosen_paper_ids = ['arxiv-1', 'arxiv-2'];
    u1.export_id = 'uuid-1';
    u1.status = 'complete';
    writeUpdate(dir, u1);
    assert.ok(existsSync(updatePaths(dir, 1).json));

    // A second, still-open update.
    const u2 = newUpdateRecord({ number: nextUpdateNumber(dir), started: '2026-12-27T00:00:00Z', previousExportId: lastCompleteExportId(dir) });
    assert.equal(u2.number, 2);
    assert.equal(u2.previous_export_id, 'uuid-1', 'chains to the last complete update');
    writeUpdate(dir, u2);

    assert.deepEqual(listUpdateNumbers(dir), [1, 2]);
    const latest = latestUpdate(dir);
    assert.equal(latest.number, 2);
    assert.equal(latest.status, 'open', 'a re-run would resume the open update');

    // A plain export repeats the latest update's fields only when it is complete.
    assert.equal(exportSourceFields(dir), null, 'latest update is still open');
    u2.export_id = 'uuid-2';
    u2.status = 'complete';
    writeUpdate(dir, u2);
    assert.deepEqual(exportSourceFields(dir), { export_id: 'uuid-2', previous_export_id: 'uuid-1', update_number: 2 });
    assert.equal(readUpdate(dir, 2).export_id, 'uuid-2');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// R4: choosing papers — hand-listed first, oldest next, cap at max_papers, rest
// deferred and offered first next time; a graph past budgets.max_papers still
// takes new papers.
// ---------------------------------------------------------------------------

test('R4 choosePapers caps at max_papers oldest-first and defers the rest', () => {
  const papers = [
    { id: 'c', title: 'C', screen: 'in_scope', published: '2026-03-01' },
    { id: 'a', title: 'A', screen: 'in_scope', published: '2026-01-01' },
    { id: 'b', title: 'B', screen: 'in_scope', published: '2026-02-01' },
    { id: 'old', title: 'Old', screen: 'in_scope', published: '2026-01-15' }, // already in the graph
    { id: 'out', title: 'Out', screen: 'out_of_scope', published: '2026-01-01' }
  ];
  const { chosen, deferred } = choosePapers({ papers, graphPaperIds: ['old'], maxPapers: 2 });
  assert.deepEqual(chosen, ['a', 'b'], 'the two oldest in-scope, not-in-graph papers');
  assert.deepEqual(deferred, ['c'], 'the newest is deferred');
});

test('R4 choosePapers offers hand-listed first and previously deferred before fresh ones', () => {
  const papers = [
    { id: 'fresh', title: 'Fresh', screen: 'in_scope', published: '2026-01-01' },
    { id: 'deferred', title: 'Deferred', screen: 'in_scope', published: '2026-05-01' },
    { id: 'hand', title: 'Hand', screen: 'in_scope', published: '2026-09-01', found_via: 'manual' }
  ];
  const { chosen } = choosePapers({ papers, maxPapers: 3, previouslyDeferred: ['deferred'] });
  assert.deepEqual(chosen, ['hand', 'deferred', 'fresh'], 'hand-listed, then previously-deferred, then fresh');
});

test('R4 a graph already past budgets.max_papers still takes new papers', () => {
  // choosePapers uses the update max_papers, not the run-wide budgets.max_papers,
  // and does not count papers already in the graph against it.
  const inGraph = Array.from({ length: 700 }, (_, i) => `g${i}`);
  const papers = [
    ...inGraph.map((id) => ({ id, title: id, screen: 'in_scope', published: '2025-01-01' })),
    { id: 'new1', title: 'New 1', screen: 'in_scope', published: '2026-11-01' },
    { id: 'new2', title: 'New 2', screen: 'in_scope', published: '2026-11-02' }
  ];
  const { chosen } = choosePapers({ papers, graphPaperIds: inGraph, maxPapers: 60 });
  assert.deepEqual(chosen, ['new1', 'new2']);
});

test('R4 givenUpPaperIds lists papers that failed in three updates', () => {
  const updates = [
    { failed_papers: [{ id: 'x', step: 'fetch' }, { id: 'y', step: 'place' }] },
    { failed_papers: [{ id: 'x', step: 'fetch' }] },
    { failed_papers: [{ id: 'x', step: 'extract' }, { id: 'y', step: 'place' }] }
  ];
  assert.deepEqual(givenUpPaperIds(updates).sort(), ['x'], 'x failed in all three; y only twice');
});

// ---------------------------------------------------------------------------
// R4: hand-listed papers from sources.json.
// ---------------------------------------------------------------------------

function initRunDir(base) {
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  // Use the arXiv source and no search terms matter (the fake client returns none).
  return dir;
}

test('R4 a hand-listed arxiv_id outside the window is added and enriched from arXiv', async () => {
  const { base } = temp();
  try {
    const dir = initRunDir(base);
    writeJsonAtomic(runPaths(dir).sources, [{ arxiv_id: '2201.00001', venue: 'NeurIPS 2022' }]);
    const client = fakeArxivClient({ '2201.00001': { title: 'Toy Models of Superposition', published: '2022-09-01', abstract: 'We study superposition.' } });
    const res = await corpusSearch({ dir, client, arxivClient: client, logger: silent });
    assert.equal(res.manualAdded, 1);
    const p = readPapers(dir).papers.find((x) => x.id === 'arxiv-2201.00001');
    assert.ok(p, 'uses the id arxiv-<id>');
    assert.equal(p.found_via, 'manual_arxiv');
    assert.equal(p.screen, 'in_scope');
    assert.equal(p.title, 'Toy Models of Superposition', 'title came from arXiv');
    assert.equal(p.published, '2022-09-01', 'date came from arXiv, outside the 2025+ window');
    assert.equal(p.venue, 'NeurIPS 2022');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R4 a hand-listed entry without an arxiv_id keeps its own id and web route; a known one is skipped', async () => {
  const { base } = temp();
  try {
    const dir = initRunDir(base);
    writeJsonAtomic(runPaths(dir).sources, [
      { id: 'blog-1', title: 'A blog post', url: 'https://example.com/post' },
      { arxiv_id: '2201.00002', title: 'Already here', published: '2022-01-01' }
    ]);
    // Pretend the arxiv one is already in papers.json (known) so it is skipped.
    const state = readPapers(dir);
    state.papers.push({ id: 'arxiv-2201.00002', arxiv_id: '2201.00002', screen: 'in_scope', text_status: 'pending', processed: false });
    writeJsonAtomic(runPaths(dir).papers, state);

    const res = await corpusSearch({ dir, client: fakeArxivClient(), logger: silent });
    assert.equal(res.manualAdded, 1, 'only the new blog source was added');
    const p = readPapers(dir).papers.find((x) => x.id === 'blog-1');
    assert.ok(p);
    assert.equal(p.arxiv_id, null);
    assert.equal(p.found_via, 'manual');
    assert.equal(p.url, 'https://example.com/post');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R4 a hand-listed page that yields only its title is recorded as failed, not extracted', async () => {
  const { base } = temp();
  try {
    const dir = initRunDir(base);
    const manual = {
      id: 'blog-1', arxiv_id: null, title: 'A blog post', abstract: null, authors: [], published: '2026-01-01',
      primary_category: null, url: 'https://example.com/post', screen: 'in_scope', screen_reason: 'Hand-picked manual source.',
      text_status: 'pending', input_type: null, text_path: null, char_count: null, processed: false, found_via: 'manual'
    };
    writeJsonAtomic(runPaths(dir).papers, { papers: [manual] });
    const shortPage = async () => ({ ok: true, text: async () => '<html><body><main>tiny</main></body></html>' });
    const res = await corpusFetch({ dir, client: {}, webFetchImpl: shortPage, logger: silent });
    assert.equal(res.counts.failed, 1);
    const p = readPapers(dir).papers[0];
    assert.equal(p.text_status, 'failed');
    assert.equal(p.fetch_error, "the page's text could not be read");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// R6: cheaper placement — a cached fixed prefix reused across a batch, an
// "Added since the outline above" block, and cache-token cost.
// ---------------------------------------------------------------------------

import { placeRun } from '../src/place.js';
import { readGraph } from '../src/runs.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { costFor } from '../src/usage.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };

function stage1For(q) {
  return {
    paper_doi: 'arXiv:x', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false },
    questions: [{ question: q, answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: [],
    verification: [{ question: q, status: 'faithful' }]
  };
}

function fixedPrefixOf(prompt) {
  const i = prompt.indexOf('## This paper');
  return i === -1 ? prompt : prompt.slice(0, i);
}

test('R6 cost adds cached tokens, using default multiples when no cache price is set', () => {
  // input $2/Mtok: cache_write defaults to 1.25× = $2.5, cache_read to 0.1× = $0.2.
  const prices = { m: { input: 2, output: 10 } };
  // 1e6 input + 1e6 cache_write + 1e6 cache_read: 2 + 2.5 + 0.2 = 4.7
  assert.equal(costFor(prices, 'm', 1_000_000, 0, 1_000_000, 1_000_000), 4.7);
  // An explicit cache_read price overrides the default.
  const priced = { m: { input: 2, output: 10, cache_read: 0.1 } };
  assert.equal(costFor(priced, 'm', 0, 0, 0, 1_000_000), 0.1);
});

test('R6 the fixed outline prefix is identical across a batch, and additions are listed for later papers', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    makeRun(dir, {});
    const papers = {
      papers: [
        { id: 'p1', arxiv_id: null, title: 'P1', url: 'u1', published: '2025-01-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', processed: true },
        { id: 'p2', arxiv_id: null, title: 'P2', url: 'u2', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', processed: true }
      ]
    };
    writeJsonAtomic(runPaths(dir).papers, papers);
    writeFileSync(join(runPaths(dir).stage1Dir, 'p1.stage1.json'), JSON.stringify(stage1For('Does p1 work?')));
    writeFileSync(join(runPaths(dir).stage1Dir, 'p2.stage1.json'), JSON.stringify(stage1For('Does p2 work?')));

    const prompts = [];
    const mock = async (config, prompt) => {
      const usage = { inputTokens: 10, outputTokens: 5 };
      if (prompt.includes('# Place')) {
        prompts.push(prompt);
        return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' }] }), usage };
      }
      if (prompt.includes('# Self-review')) return { text: JSON.stringify({ reviews: [] }), usage };
      throw new Error('unexpected prompt');
    };
    await placeRun({ dir, env: ENV, callModelImpl: mock, logger: silent });

    assert.equal(prompts.length, 2);
    assert.equal(fixedPrefixOf(prompts[0]), fixedPrefixOf(prompts[1]), 'the cached fixed prefix is identical across the batch');
    // p1 created a closed node (c1) that did not exist when the outline was taken,
    // so p2's "Added since" block lists it.
    const addedForP2 = prompts[1].slice(prompts[1].indexOf('Added since the outline above'));
    assert.ok(/c1 · closed/.test(addedForP2), 'the node p1 added is listed for p2');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R6 a paper is placed under a goal created earlier in the same batch', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    makeRun(dir, {});
    const papers = {
      papers: [
        { id: 'p1', arxiv_id: null, title: 'P1', url: 'u1', published: '2025-01-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', processed: true },
        { id: 'p2', arxiv_id: null, title: 'P2', url: 'u2', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', processed: true }
      ]
    };
    writeJsonAtomic(runPaths(dir).papers, papers);
    writeFileSync(join(runPaths(dir).stage1Dir, 'p1.stage1.json'), JSON.stringify(stage1For('Does p1 work?')));
    writeFileSync(join(runPaths(dir).stage1Dir, 'p2.stage1.json'), JSON.stringify(stage1For('Does p2 work?')));

    const mock = async (config, prompt) => {
      const usage = { inputTokens: 10, outputTokens: 5 };
      if (prompt.includes('# Place')) {
        const idMatch = prompt.match(/Paper id:\s*\*\*([^*]+)\*\*/);
        const id = idMatch ? idMatch[1].trim() : '';
        if (id === 'p1') {
          return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'propose_open', question: 'How can p-things be evaluated?', parent_id: 'o1', rationale: 'new goal', ideal: 'ideal', parent_relation: 'pr', relation: 'r' }] }), usage };
        }
        // p2 places under the goal p1 created (o4), which it sees in "Added since".
        assert.ok(/o4 · open/.test(prompt), 'p2 sees the new goal in Added since');
        return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o4', relation: 'r', reason: 'r' }] }), usage };
      }
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
      }
      throw new Error('unexpected prompt');
    };
    await placeRun({ dir, env: ENV, callModelImpl: mock, logger: silent });

    const graph = readGraph(dir);
    const newGoal = graph.nodes.find((n) => n.question === 'How can p-things be evaluated?');
    assert.ok(newGoal, 'the goal was created');
    const p2Closed = graph.nodes.find((n) => n.kind === 'closed' && n.question === 'Does p2 work?');
    assert.equal(p2Closed.parent_ids[0], newGoal.id, 'p2 was placed under the same-batch goal');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// R7: during an update, split examines only over-full goals that grew enough.
// ---------------------------------------------------------------------------

import { splitRun, seedSplitExamined } from '../src/split.js';
import { readSplitExamined } from '../src/runs.js';
import { addClosed } from '../src/graph.js';

function overFullRun(dir, childCount) {
  const ans = (pid) => [{ paper_id: pid, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }];
  makeRun(dir, {
    build: (g) => {
      for (let i = 0; i < childCount; i++) {
        addClosed(g, { question: `child ${i}?`, parentIds: ['o2'], answers: ans(`p${i}`), origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    }
  });
}

test('R7 an unchanged over-full goal costs nothing in an update', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    overFullRun(dir, 5); // o2 has 5 children, over fan_out_max 3
    // Seed the baseline from the current graph: growth is zero.
    seedSplitExamined(dir, readGraph(dir));
    let calls = 0;
    const mock = async () => {
      calls += 1;
      return { text: JSON.stringify({ intermediates: [] }), usage: { inputTokens: 1, outputTokens: 1 } };
    };
    const res = await splitRun({ dir, env: ENV, inUpdate: true, callModelImpl: mock, logger: silent });
    assert.equal(calls, 0, 'no split model call for an unchanged over-full goal');
    assert.equal(res.proposed, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R7 a goal that gained enough children is examined once', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    overFullRun(dir, 7); // o2 now has 7 children
    // It was last examined at 4 children: growth is 3, the default threshold.
    writeJsonAtomic(runPaths(dir).splitExamined, { o2: 4 });
    let calls = 0;
    const mock = async (config, prompt) => {
      if (prompt.includes('Self-review')) return { text: JSON.stringify({ reviews: [] }), usage: { inputTokens: 1, outputTokens: 1 } };
      calls += 1;
      return { text: JSON.stringify({ intermediates: [] }), usage: { inputTokens: 1, outputTokens: 1 } };
    };
    await splitRun({ dir, env: ENV, inUpdate: true, callModelImpl: mock, logger: silent });
    assert.equal(calls, 1, 'the grown goal was examined exactly once');
    assert.equal(readSplitExamined(dir).o2, 7, 'its examined count was updated to the current child count');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
