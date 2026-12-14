import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { initRun } from '../src/init.js';
import { corpusSearch, corpusScreen, corpusFetch, corpusStatus, corpusRefetch } from '../src/corpus.js';
import { extractRun } from '../src/extract-run.js';
import { createArxivClient } from '../src/arxiv.js';
import { readPapers, readConfig, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { appendUsage } from '../src/usage.js';
import { QxError } from '../src/errors.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, 'fixtures');
const html = readFileSync(join(fixtures, 'paper.html'), 'utf8');

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'env-model', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

function setupRun() {
  const base = mkdtempSync(join(tmpdir(), 'qx-run-'));
  const dir = join(base, 'myrun');
  initRun({ dir, name: 'myrun' });
  return { base, dir };
}

// A search client serving the two fixture pages by their `start` parameter.
function searchClient() {
  return createArxivClient({
    fetchImpl: async (url) => {
      const start = new URL(url).searchParams.get('start');
      const xml = readFileSync(join(fixtures, start === '0' ? 'arxiv-page1.xml' : 'arxiv-page2.xml'), 'utf8');
      return { ok: true, text: async () => xml };
    },
    now: () => 0,
    sleep: async () => {}
  });
}

test('corpus search records de-duplicated candidates, and re-running adds nothing new', async () => {
  const { base, dir } = setupRun();
  try {
    const r1 = await corpusSearch({ dir, client: searchClient(), logger: silent });
    assert.equal(r1.added, 3);
    assert.equal(r1.total, 3);
    const r2 = await corpusSearch({ dir, client: searchClient(), logger: silent });
    assert.equal(r2.added, 0);
    assert.equal(r2.total, 3);
    const papers = readPapers(dir).papers;
    assert.equal(papers[0].id, 'arxiv-2501.00001');
    assert.equal(papers[0].screen, 'pending');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus search saves progress after each term, so a later term failing keeps what was found', async () => {
  const { base, dir } = setupRun();
  try {
    const config = readConfig(dir);
    config.search.terms = ['alpha', 'beta'];
    writeJsonAtomic(runPaths(dir).config, config);

    // 'alpha' returns one paper; 'beta' fails (as the client would after exhausting retries).
    const fakeClient = {
      searchPage: async (query) => {
        if (query.includes('"beta"')) {
          throw new QxError('arXiv request failed with HTTP 503 after 5 retries.');
        }
        return {
          totalResults: 1,
          entries: [
            {
              arxiv_id: '2501.09999',
              title: 'Alpha paper',
              abstract: 'a',
              authors: [],
              published: '2025-06-01',
              primary_category: 'cs.LG',
              url: 'https://arxiv.org/abs/2501.09999'
            }
          ]
        };
      }
    };

    await assert.rejects(() => corpusSearch({ dir, client: fakeClient, logger: silent }), /HTTP 503/);

    // 'alpha' finished and was saved before 'beta' failed.
    const papers = readPapers(dir).papers;
    assert.equal(papers.length, 1);
    assert.equal(papers[0].id, 'arxiv-2501.09999');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus screen records in/out of scope and a reason for each candidate', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    // In scope unless the title mentions monosemanticity.
    const callModelImpl = async (_config, prompt) => ({
      text: JSON.stringify({
        in_scope: !prompt.includes('monosemanticity'),
        reason: 'decided from the abstract'
      }),
      usage: { inputTokens: 10, outputTokens: 2 }
    });
    const result = await corpusScreen({ dir, env: ENV, callModelImpl, now: at, logger: silent });
    assert.equal(result.stopped, false);
    assert.equal(result.inScope, 2);
    assert.equal(result.outOfScope, 1);
    const papers = readPapers(dir).papers;
    for (const p of papers) {
      assert.ok(p.screen === 'in_scope' || p.screen === 'out_of_scope');
      assert.equal(p.screen_reason, 'decided from the abstract');
    }
    // A usage line was logged for the run.
    const usage = readFileSync(join(dir, 'usage.jsonl'), 'utf8').trim().split('\n');
    assert.equal(usage.length, 3);
    assert.equal(JSON.parse(usage[0]).step, 'screen');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus screen stops cleanly when the cost budget is already reached', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    // Pre-seed usage above the default budget (60) so the first call stops.
    appendUsage(join(dir, 'usage.jsonl'), { step: 'screen', model: 'm', input_tokens: 0, output_tokens: 0, cost: 100 });
    let called = false;
    const callModelImpl = async () => {
      called = true;
      return { text: '{}', usage: { inputTokens: 0, outputTokens: 0 } };
    };
    const result = await corpusScreen({ dir, env: ENV, callModelImpl, now: at, logger: silent });
    assert.equal(result.stopped, true);
    assert.equal(result.screened, 0);
    assert.equal(called, false);
    // State is consistent: every candidate is still pending.
    assert.ok(readPapers(dir).papers.every((p) => p.screen === 'pending'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// A fetch client: HTML for the first paper, PDF for the second, neither for the
// third (so it falls back to its abstract).
function fetchClient() {
  return {
    request: async (url) => {
      if (url.includes('2501.00001')) return html;
      throw new QxError('no HTML version');
    },
    requestBytes: async (url) => {
      if (url.includes('2501.00002')) return new Uint8Array([37, 80, 68, 70]);
      throw new QxError('no PDF');
    }
  };
}

test('corpus fetch uses HTML, then PDF, then the abstract fallback', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    const callModelImpl = async () => ({
      text: JSON.stringify({ in_scope: true, reason: 'in scope' }),
      usage: { inputTokens: 1, outputTokens: 1 }
    });
    await corpusScreen({ dir, env: ENV, callModelImpl, now: at, logger: silent });

    const extractImpl = async () => 'Extracted PDF text. '.repeat(30); // short, but over the test threshold
    const result = await corpusFetch({ dir, client: fetchClient(), extractImpl, minChars: 100, logger: silent });
    assert.equal(result.counts.full_text, 2);
    assert.equal(result.counts.abstract, 1);

    const byId = Object.fromEntries(readPapers(dir).papers.map((p) => [p.id, p]));
    assert.equal(byId['arxiv-2501.00001'].input_type, 'full_text');
    assert.equal(byId['arxiv-2501.00001'].text_status, 'full_text');
    assert.ok(byId['arxiv-2501.00001'].char_count > 0);
    assert.equal(byId['arxiv-2501.00002'].input_type, 'full_text');
    assert.equal(byId['arxiv-2501.00003'].input_type, 'abstract');
    assert.equal(byId['arxiv-2501.00003'].text_status, 'abstract');
    // The HTML paper's references were stripped out of the cached text.
    const cached = readFileSync(join(dir, byId['arxiv-2501.00001'].text_path), 'utf8');
    assert.equal(cached.includes('must be stripped'), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus fetch falls back to the PDF when the converted HTML is under 8,000 chars', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    const callModelImpl = async () => ({
      text: JSON.stringify({ in_scope: true, reason: 'in scope' }),
      usage: { inputTokens: 1, outputTokens: 1 }
    });
    await corpusScreen({ dir, env: ENV, callModelImpl, now: at, logger: silent });

    // HTML converts to a few characters (just a page header, as the bug produced);
    // the PDF yields a real body over the 8,000-char minimum.
    const client = {
      request: async () => '<html><body><article><p>tiny stub body</p></article></body></html>',
      requestBytes: async () => new Uint8Array([37, 80, 68, 70])
    };
    const extractImpl = async () => 'PDF-LONG '.repeat(1000); // 9,000 chars
    const logs = [];
    const result = await corpusFetch({
      dir,
      client,
      extractImpl,
      logger: { log: () => {}, error: (m) => logs.push(m) }
    });

    assert.equal(result.counts.full_text, 3);
    const byId = Object.fromEntries(readPapers(dir).papers.map((p) => [p.id, p]));
    assert.equal(byId['arxiv-2501.00001'].input_type, 'full_text');
    const cached = readFileSync(join(dir, byId['arxiv-2501.00001'].text_path), 'utf8');
    assert.ok(cached.includes('PDF-LONG'));
    // It logged why the HTML attempt was abandoned.
    assert.ok(logs.some((l) => /HTML text for .* was only \d+ chars \(< 8000\)/.test(l)));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus refetch re-fetches and resets the short papers (and all with --all)', async () => {
  const { base, dir } = setupRun();
  try {
    const { stage1Dir, papers: papersPath } = runPaths(dir);
    const paper = (id, charCount) => ({
      id: `arxiv-${id}`,
      arxiv_id: id,
      title: `T${id}`,
      abstract: `A${id}`,
      authors: [],
      published: '2025-01-01',
      primary_category: 'cs.LG',
      url: `https://arxiv.org/abs/${id}`,
      screen: 'in_scope',
      screen_reason: 'r',
      text_status: 'full_text',
      input_type: 'full_text',
      text_path: `cache/arxiv-${id}.txt`,
      char_count: charCount,
      processed: true
    });
    writeJsonAtomic(papersPath, { papers: [paper('short', 500), paper('long', 12000)] });
    writeJsonAtomic(join(stage1Dir, 'arxiv-short.stage1.json'), { stub: true });
    writeJsonAtomic(join(stage1Dir, 'arxiv-long.stage1.json'), { stub: true });

    // Re-fetch now yields a long HTML body.
    const bigBody = 'word '.repeat(2000);
    const client = {
      request: async () => `<html><body><article><section><h2>Body</h2><p>${bigBody}</p></section></article></body></html>`,
      requestBytes: async () => {
        throw new QxError('no pdf');
      }
    };

    const result = await corpusRefetch({ dir, client, logger: silent });
    assert.deepEqual(result.reset, ['arxiv-short']);

    const byId = Object.fromEntries(readPapers(dir).papers.map((p) => [p.id, p]));
    assert.equal(byId['arxiv-short'].processed, false);
    assert.ok(byId['arxiv-short'].char_count >= 8000);
    assert.equal(byId['arxiv-short'].text_status, 'full_text');
    assert.equal(existsSync(join(stage1Dir, 'arxiv-short.stage1.json')), false);
    // The long paper is left alone.
    assert.equal(byId['arxiv-long'].processed, true);
    assert.equal(byId['arxiv-long'].char_count, 12000);
    assert.ok(existsSync(join(stage1Dir, 'arxiv-long.stage1.json')));

    // --all resets every fetched paper.
    const all = await corpusRefetch({ dir, client, all: true, logger: silent });
    assert.deepEqual(all.reset.sort(), ['arxiv-long', 'arxiv-short']);
    assert.ok(readPapers(dir).papers.every((p) => p.processed === false));
    assert.equal(existsSync(join(stage1Dir, 'arxiv-long.stage1.json')), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('extract-run processes every fetched paper once and is resumable', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    const screenCall = async () => ({
      text: JSON.stringify({ in_scope: true, reason: 'in scope' }),
      usage: { inputTokens: 1, outputTokens: 1 }
    });
    await corpusScreen({ dir, env: ENV, callModelImpl: screenCall, now: at, logger: silent });
    const extractImpl = async () => 'Extracted PDF text. '.repeat(30);
    await corpusFetch({ dir, client: fetchClient(), extractImpl, minChars: 100, logger: silent });

    let extractCalls = 0;
    const extractModel = async () => {
      extractCalls += 1;
      return {
        text: JSON.stringify({
          goal_link: 'none',
          questions: [
            {
              question: 'Does moss cool roofs in population Z?',
              answer: 'Yes.',
              answer_type: 'direct',
              evidence_anchor: 'Results 3',
              confidence: 'high',
              review_status: 'proposed'
            }
          ],
          stated_open_questions: []
        }),
        usage: { inputTokens: 500, outputTokens: 100 }
      };
    };

    const first = await extractRun({ dir, env: ENV, callModelImpl: extractModel, now: at, logger: silent });
    assert.equal(first.processed, 3);
    assert.equal(extractCalls, 3);
    assert.ok(existsSync(join(dir, 'stage1', 'arxiv-2501.00001.stage1.json')));
    const rec = JSON.parse(readFileSync(join(dir, 'stage1', 'arxiv-2501.00001.stage1.json'), 'utf8'));
    assert.equal(rec.paper_doi, 'arXiv:2501.00001');
    assert.equal(rec.provenance.framework_version, '0.3.0');
    assert.ok(readPapers(dir).papers.every((p) => p.processed));

    // Resumability: a second run finds nothing new to do.
    const second = await extractRun({ dir, env: ENV, callModelImpl: extractModel, now: at, logger: silent });
    assert.equal(second.processed, 0);
    assert.equal(extractCalls, 3);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('extract-run continues past a failing paper, records extract_error, and retries it next run', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    const screenCall = async () => ({
      text: JSON.stringify({ in_scope: true, reason: 'in scope' }),
      usage: { inputTokens: 1, outputTokens: 1 }
    });
    await corpusScreen({ dir, env: ENV, callModelImpl: screenCall, now: at, logger: silent });
    const extractImpl = async () => 'Extracted PDF text. '.repeat(30);
    await corpusFetch({ dir, client: fetchClient(), extractImpl, minChars: 100, logger: silent });

    const okResponse = {
      text: JSON.stringify({
        goal_link: 'none',
        questions: [
          {
            question: 'Does X hold?',
            answer: 'Yes.',
            answer_type: 'direct',
            evidence_anchor: 'Results 1',
            confidence: 'high',
            review_status: 'proposed'
          }
        ],
        stated_open_questions: []
      }),
      usage: { inputTokens: 100, outputTokens: 20 }
    };
    // Fail only the PDF paper (arxiv-2501.00002, whose cached text is the PDF marker).
    const failingModel = async (_config, prompt) => {
      if (prompt.includes('Extracted PDF text.')) throw new Error('model exploded');
      return okResponse;
    };

    const first = await extractRun({ dir, env: ENV, callModelImpl: failingModel, now: at, logger: silent });
    assert.equal(first.processed, 2);
    assert.equal(first.failed, 1);

    let byId = Object.fromEntries(readPapers(dir).papers.map((p) => [p.id, p]));
    assert.equal(byId['arxiv-2501.00002'].processed, false);
    assert.match(byId['arxiv-2501.00002'].extract_error, /model exploded/);
    assert.equal(byId['arxiv-2501.00001'].processed, true);
    assert.equal(byId['arxiv-2501.00001'].extract_error, undefined);

    // corpus status reports the one extract error.
    assert.equal(corpusStatus({ dir, logger: silent }).extractErrors, 1);

    // The next run retries only the failed paper; on success the error is cleared.
    const second = await extractRun({ dir, env: ENV, callModelImpl: async () => okResponse, now: at, logger: silent });
    assert.equal(second.processed, 1);
    assert.equal(second.failed, 0);
    byId = Object.fromEntries(readPapers(dir).papers.map((p) => [p.id, p]));
    assert.equal(byId['arxiv-2501.00002'].processed, true);
    assert.equal(byId['arxiv-2501.00002'].extract_error, undefined);
    assert.equal(corpusStatus({ dir, logger: silent }).extractErrors, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('init refuses an existing run folder', () => {
  const { base, dir } = setupRun();
  try {
    assert.throws(() => initRun({ dir, name: 'myrun' }), /already exists/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus status counts screen results, text status and the date range', async () => {
  const { base, dir } = setupRun();
  try {
    await corpusSearch({ dir, client: searchClient(), logger: silent });
    const status = corpusStatus({ dir, logger: silent });
    assert.equal(status.total, 3);
    assert.equal(status.screen.pending, 3);
    assert.equal(status.range.from, '2025-01-05');
    assert.equal(status.range.to, '2025-03-20');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
