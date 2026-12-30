import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { discoverSearch } from '../src/discover.js';
import {
  isPlausibleArxivId,
  plausibleArxivId,
  arxivMetaByIds,
  createArxivClient,
  ARXIV_HTML_BASE
} from '../src/arxiv.js';
import { createOpenAlexClient, openAlexByDois } from '../src/openalex.js';
import { createS2Client, s2Batch, s2BulkSearch } from '../src/semantic-scholar.js';
import { createRateLimitedClient } from '../src/discovery/http.js';
import { createRequester, adaptClients } from '../src/discovery/requests.js';
import { QxError, RateLimitError, isRateLimit } from '../src/errors.js';

const NOW = () => new Date('2026-12-30T00:00:00Z');
const quietLogger = { log: () => {}, error: () => {} };

// ---- Point 1: which arXiv ids can exist --------------------------------------

test('point 1: impossible arXiv ids are rejected, possible ones kept', () => {
  const now = new Date('2026-12-30T00:00:00Z');
  const ok = (id) => isPlausibleArxivId(id, now);
  // The developer's three examples: a month out of 01–12 is impossible.
  assert.equal(ok('9868.2011'), false);
  assert.equal(ok('2023.00039'), false);
  assert.equal(ok('2297.8555'), false);
  // Real ids.
  assert.equal(ok('2501.16496'), true);
  assert.equal(ok('2501.16496v3'), true); // a version suffix is fine
  assert.equal(ok('0704.0001'), true); // the first month of the new scheme
  assert.equal(ok('0703.0001'), false); // nothing before April 2007
  assert.equal(ok('2701.00001'), false); // the future
  // Four digits up to Dec 2014, five from Jan 2015.
  assert.equal(ok('1412.9999'), true);
  assert.equal(ok('1412.99999'), false);
  assert.equal(ok('1501.0001'), false);
  assert.equal(ok('1501.00001'), true);
  // Old scheme.
  assert.equal(ok('hep-th/9901001'), true);
  assert.equal(ok('math.AG/0309136'), true);
  assert.equal(ok('hep-th/9913001'), false); // month 13
});

test('point 1: plausibleArxivId drops the version and nulls an impossible id', () => {
  assert.equal(plausibleArxivId('arXiv:2501.16496v2', NOW()), '2501.16496');
  assert.equal(plausibleArxivId('9868.2011', NOW()), null);
  assert.equal(plausibleArxivId(null), null);
});

// ---- Section 0: s2Batch and openAlexByDois keep what works --------------------

function s2PapersFor(ids) {
  return ids.map((id) => ({ paperId: id, externalIds: {}, title: `T ${id}`, abstract: `abs ${id}` }));
}

test('0: s2Batch keeps the batches that worked when a later one fails for an ordinary reason', async () => {
  const client = {
    request: async (_path, init) => {
      const ids = JSON.parse(init.body).ids;
      if (ids.includes('ARXIV:2502.00001')) throw new QxError('Semantic Scholar request failed with HTTP 429 after 5 retries.');
      return s2PapersFor(ids);
    }
  };
  const got = await s2Batch(client, ['ARXIV:2501.00001', 'ARXIV:2502.00001', 'ARXIV:2503.00001'], { chunkSize: 1 });
  assert.deepEqual(got.map((p) => p.title).sort(), ['T ARXIV:2501.00001', 'T ARXIV:2503.00001']);
});

test('0: s2Batch splits a batch that gets HTTP 400 and drops the one bad id', async () => {
  const client = {
    request: async (_path, init) => {
      const ids = JSON.parse(init.body).ids;
      if (ids.includes('BAD')) throw new QxError('Semantic Scholar request failed with HTTP 400.');
      return s2PapersFor(ids);
    }
  };
  const got = await s2Batch(client, ['A', 'B', 'BAD'], { chunkSize: 3 });
  assert.deepEqual(got.map((p) => p.title).sort(), ['T A', 'T B']);
});

test('0: s2Batch stops on a long rate-limit refusal, keeping earlier batches', async () => {
  let n = 0;
  const client = {
    request: async (_path, init) => {
      const ids = JSON.parse(init.body).ids;
      n += 1;
      if (n === 1) return s2PapersFor(ids);
      const e = new Error('rate'); e.rateLimited = true; throw e;
    }
  };
  const got = await s2Batch(client, ['A', 'B'], { chunkSize: 1 });
  assert.equal(got.length, 1);
});

test('0: s2BulkSearch pages through the token and maps papers with abstracts', async () => {
  const calls = [];
  const client = {
    request: async (path) => {
      calls.push(path);
      if (/token=NEXT/.test(path)) return { token: null, data: [{ paperId: 'b', title: 'Vision SAE', abstract: 'abs2', venue: 'ICCV', publicationDate: '2025-06-01', externalIds: {} }] };
      return { token: 'NEXT', data: [{ paperId: 'a', title: 'Vision interp', abstract: 'abs1', venue: 'CVPR', publicationDate: '2025-03-01', externalIds: {} }] };
    }
  };
  const out = await s2BulkSearch(client, { query: 'sparse autoencoder | interpretability', venues: ['CVPR', 'ICCV', 'WACV'], yearFrom: 2025 });
  assert.deepEqual(out.map((p) => p.title).sort(), ['Vision SAE', 'Vision interp']);
  assert.ok(out.every((p) => p.abstract));
  assert.ok(calls[0].includes('venue=CVPR%2CICCV%2CWACV') && calls[0].includes('year=2025-'), calls[0]);
  assert.equal(calls.length, 2); // paged once via the token, then stopped
});

function oaWork(doi) {
  return { id: `W-${doi}`, doi, title: `t ${doi}`, abstract_inverted_index: { a: [0] }, primary_location: {}, locations: [], authorships: [] };
}

test('0: openAlexByDois leaves out a DOI with a comma or pipe and still fetches the rest', async () => {
  const seen = [];
  const client = {
    searchPage: async (filter) => {
      seen.push(filter);
      const ids = filter.replace('doi:', '').split('|');
      return { results: ids.map(oaWork) };
    }
  };
  const out = await openAlexByDois(client, ['10.1/a', '10.2/b,c', '10.3/d|e']);
  const asked = seen.join(' ');
  assert.ok(asked.includes('10.1/a'), 'the clean DOI is asked for');
  assert.ok(!asked.includes('10.2/b'), 'a DOI with a comma is left out');
  assert.ok(!asked.includes('10.3/d'), 'a DOI with a pipe is left out');
  assert.deepEqual(out.map((w) => w.doi), ['10.1/a']);
});

test('0: openAlexByDois splits a batch that gets HTTP 400 and drops the one bad DOI', async () => {
  const client = {
    searchPage: async (filter) => {
      const ids = filter.replace('doi:', '').split('|');
      if (ids.includes('10.9/bad')) throw new QxError('OpenAlex request failed with HTTP 400.');
      return { results: ids.map(oaWork) };
    }
  };
  const out = await openAlexByDois(client, ['10.1/a', '10.9/bad', '10.2/c']);
  assert.deepEqual(out.map((w) => w.doi).sort(), ['10.1/a', '10.2/c']);
});

test('0: a long rate-limit refusal keeps its rateLimited mark through adaptClients', async () => {
  const raw = {
    s2Client: {
      request: async () => {
        throw new RateLimitError('Semantic Scholar', 49317, { resetAtMs: 1 });
      }
    }
  };
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-req-'));
  const requester = createRequester({ cacheDir, clients: raw, logger: quietLogger, now: () => new Date(0) });
  const adapted = adaptClients(requester, raw);
  await assert.rejects(() => adapted.s2Client.request('/paper/x/references'), (e) => e.rateLimited === true && /allowance/.test(e.message));
});

// ---- Point 2: an HTTP 400 batch is split in half, the bad id dropped ----------

// A tiny Atom feed with one <entry> per id (title + summary), for the fake client.
function feedFor(ids) {
  const entries = ids
    .map(
      (id) =>
        `<entry><id>http://arxiv.org/abs/${id}</id><title>Title ${id}</title><summary>Abstract for ${id}</summary></entry>`
    )
    .join('');
  return `<feed><opensearch:totalResults>${ids.length}</opensearch:totalResults>${entries}</feed>`;
}

function idsInUrl(url) {
  return new URL(url).searchParams.get('id_list').split(',');
}

test('point 2: one bad id among 100 is dropped, the other 99 still load', async () => {
  const BAD = '2412.09999'; // a possible id that this fake arXiv has no metadata for
  const good = Array.from({ length: 99 }, (_, i) => `2501.${String(i + 1).padStart(5, '0')}`);
  const all = [...good.slice(0, 50), BAD, ...good.slice(50)];
  let requests = 0;
  const client = {
    request: async (url) => {
      requests += 1;
      const ids = idsInUrl(url);
      if (ids.includes(BAD)) throw new QxError('arXiv request failed with HTTP 400.');
      return feedFor(ids);
    }
  };
  const metas = await arxivMetaByIds(client, all, { logger: quietLogger, now: () => 0 });
  assert.equal(metas.length, 99, 'every good id loaded');
  assert.ok(!metas.some((m) => m.arxiv_id === BAD), 'the bad id was dropped');
  // 100 → split 50/50; the half with BAD keeps halving down to one id, the other half
  // loads in a single request. So the whole thing is far fewer than 100 single calls.
  assert.ok(requests < 20, `split-in-half, not one-by-one (was ${requests} requests)`);
});

test('point 2: a batch that fails another way does not lose the others', async () => {
  const client = {
    request: async (url) => {
      const ids = idsInUrl(url);
      if (ids.includes('2502.00001')) throw new QxError('arXiv request failed with HTTP 503 after 5 retries.');
      return feedFor(ids);
    }
  };
  const metas = await arxivMetaByIds(client, ['2501.00001', '2502.00001'], { chunkSize: 1, logger: quietLogger, now: () => 0 });
  assert.deepEqual(metas.map((m) => m.arxiv_id), ['2501.00001']);
});

// ---- Point 5: a very long Retry-After is not sat out --------------------------

function always429(retryAfter) {
  return async () => ({ ok: false, status: 429, headers: { get: (n) => (n.toLowerCase() === 'retry-after' ? String(retryAfter) : null) } });
}

test('point 5: Retry-After 49317 does not sleep — arXiv', async () => {
  const sleeps = [];
  const client = createArxivClient({ fetchImpl: always429(49317), now: () => 0, sleep: async (ms) => sleeps.push(ms), logger: quietLogger });
  await assert.rejects(() => client.request('https://export.arxiv.org/x'), (e) => isRateLimit(e) && /allowance/.test(e.message));
  assert.deepEqual(sleeps, [], 'never slept');
});

test('point 5: Retry-After 49317 does not sleep — OpenAlex', async () => {
  const sleeps = [];
  const client = createOpenAlexClient({ apiKey: 'k', fetchImpl: always429(49317), now: () => 0, sleep: async (ms) => sleeps.push(ms), logger: quietLogger });
  await assert.rejects(() => client.searchPage('doi:10.1/x', { page: 1 }), (e) => isRateLimit(e) && e.retryAfterSeconds === 49317);
  assert.deepEqual(sleeps, []);
});

test('point 5: Retry-After 49317 does not sleep — Semantic Scholar (even with a backoff cap)', async () => {
  const sleeps = [];
  const client = createS2Client({ fetchImpl: always429(49317), now: () => 0, sleep: async (ms) => sleeps.push(ms), maxBackoffMs: 300000, logger: quietLogger });
  await assert.rejects(() => client.request('/paper/x/references'), (e) => isRateLimit(e));
  assert.deepEqual(sleeps, []);
});

test('point 3: the shared page client does at most two short retries (5 s, 20 s), ignoring a huge Retry-After', async () => {
  // Pages and site lists must not sit out a 30–480 s backoff or a huge Retry-After
  // (that cost 15 minutes a dead address last run). Two short retries, then give up.
  const sleeps = [];
  const client = createRateLimitedClient({ fetchImpl: always429(49317), now: () => 0, sleep: async (ms) => sleeps.push(ms), label: 'LessWrong', logger: quietLogger });
  await assert.rejects(() => client.requestText('https://www.lesswrong.com/x'), (e) => /after 2 retries/.test(e.message));
  // Ignoring the 1 s rate-limit spacing, the two backoffs are the fixed 5 s and 20 s.
  assert.deepEqual(sleeps.filter((s) => s >= 5000), [5000, 20000], 'two short retries only, not the server’s Retry-After');
  assert.ok(Math.max(...sleeps) <= 20000, 'never sat out the huge Retry-After');
});

// ---- Points 3/5/6: a run that merges first, only fetches new works, and whose --
// ---- report survives OpenAlex's allowance running out mid-fill ----------------

function setup() {
  const parent = mkdtempSync(join(tmpdir(), 'qx-abstracts-'));
  const dir = join(parent, 'run');
  initRun({ dir, name: 'disc' });
  const paths = runPaths(dir);
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  config.window = { from: '2025-01-01', to: '2026-12-31' };
  config.search.terms = ['sparse autoencoder'];
  config.search.required_terms = ['transformer', 'neural net'];
  config.search.openalex_fields = [];
  writeJsonAtomic(paths.config, config);

  const graph = createGraph({
    name: 'disc', field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'q', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const c1 = addClosed(graph, { question: 'c1', parentIds: [o1], answers: [{ paper_id: 'arxiv-2501.00001', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  graph.papers = [
    { id: 'arxiv-2501.00001', title: 'SAE paper', link: 'https://arxiv.org/abs/2501.00001', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [c1], placed_seq: 1 }
  ];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  return dir;
}

// A bibliography with one pre-window reference (2024, must NOT get an abstract fetch)
// and the graph paper also forward-cites one post-window work with no abstract.
function bibHtml() {
  return `<article><section class="ltx_bibliography"><ul class="ltx_biblist">
  <li class="ltx_bibitem"><span class="ltx_bibblock">Foo. Earlier SAE work. <a href="https://arxiv.org/abs/2401.11111">arXiv:2401.11111</a>, 2024.</span></li>
  </ul></section></article>`;
}

function baseClients({ onIdList } = {}) {
  return {
    arxivClient: {
      request: async (url) => {
        if (url.startsWith(ARXIV_HTML_BASE)) return bibHtml();
        if (url.includes('id_list')) {
          const ids = idsInUrl(url);
          if (onIdList) onIdList(ids);
          return feedFor(ids);
        }
        throw new QxError('arXiv request failed with HTTP 404.');
      },
      requestBytes: async () => { throw new Error('no pdf'); }
    },
    s2Client: {
      request: async (path) => {
        if (path.includes('/references')) return { next: null, data: [{ citedPaper: { title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } } }] };
        if (path.includes('/citations')) return { next: null, data: [{ citingPaper: { title: 'Forward citing SAE paper for transformers', publicationDate: '2025-06-01', externalIds: { ArXiv: '2506.33333' } } }] };
        if (path.includes('/paper/batch')) return [];
        return { data: [] };
      }
    },
    openReviewClient: { base: 'https://api2.openreview.net', requestJson: async () => ({ notes: [], groups: [] }) },
    aclClient: { base: 'https://aclanthology.org', requestText: async () => ({ notOk: true, status: 404 }) },
    lessWrongClient: { base: 'https://www.lesswrong.com/api', requestText: async () => 'Showing posts 1 to 0 of 0' },
    siteClient: { requestText: async (url) => (url.endsWith('/robots.txt') ? 'User-agent: *\nAllow: /' : { notOk: true, status: 404 }) }
  };
}

test('point 3: only new (in-window) works have abstracts fetched; old citations do not', async () => {
  const asked = [];
  const clients = baseClients({ onIdList: (ids) => asked.push(...ids) });
  // No OpenAlex in this run, so the only abstract source is arXiv.
  await discoverSearch({ dir: setup(), now: NOW, logger: quietLogger, skipProbe: true, openAlexClient: null, ...clients });
  assert.ok(asked.includes('2506.33333'), 'the in-window forward citation with no abstract was fetched');
  assert.ok(!asked.includes('2401.11111'), 'the 2024 backward citation (out of the window) was never fetched');
});

test('points 5+6: when OpenAlex’s allowance runs out mid-fill, the run finishes with a usable report', async () => {
  const dir = setup();
  const sleeps = [];
  const oa = createOpenAlexClient({ apiKey: 'k', fetchImpl: always429(49317), now: () => 0, sleep: async (ms) => sleeps.push(ms), logger: quietLogger });

  let reportExistedWhenFillStarted = null;
  const clients = baseClients({
    onIdList: () => {
      // The arXiv abstract fill is the first network work after the pre-fill save.
      if (reportExistedWhenFillStarted === null) reportExistedWhenFillStarted = existsSync(join(dir, 'discovery', 'report.md'));
    }
  });

  const result = await discoverSearch({ dir, now: NOW, logger: quietLogger, skipProbe: true, openAlexClient: oa, ...clients });

  // The run completed and recorded that OpenAlex ran out.
  assert.ok(result.openalex_exhausted, 'candidates.json records the used-up allowance');
  assert.equal(reportExistedWhenFillStarted, true, 'a report was written before the slow fill began (point 6)');

  // The report and candidates are on disk and parseable (point 6).
  const reportPath = join(dir, 'discovery', 'report.md');
  assert.ok(existsSync(reportPath), 'report.md exists');
  assert.ok(readFileSync(reportPath, 'utf8').includes('allowance'), 'the report names the used-up allowance');
  const candidates = JSON.parse(readFileSync(join(dir, 'discovery', 'candidates.json'), 'utf8'));
  assert.ok(Array.isArray(candidates.works));

  // No long sleep ever happened (point 5).
  assert.ok(!sleeps.some((ms) => ms > 600000), 'never slept out a multi-hour wait');
});
