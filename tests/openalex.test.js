import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { corpusSearch } from '../src/corpus.js';
import { readConfig, readPapers, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import {
  getOpenAlexApiKey,
  createOpenAlexClient,
  buildWorksFilter,
  rebuildAbstract,
  extractArxivId,
  arxivIdFromWork,
  workToCandidate,
  openAlexSearchTerm,
  normalizeFieldId,
  workInFields,
  OPENALEX_ARXIV_SOURCE_ID
} from '../src/openalex.js';

const silent = { log: () => {}, error: () => {} };

// --- Abstract rebuilding -------------------------------------------------

test('rebuildAbstract reconstructs text from an inverted index, repeats included', () => {
  const index = {
    Sparse: [0, 5],
    autoencoders: [1],
    recover: [2],
    monosemantic: [3],
    features: [4],
    again: [6]
  };
  assert.equal(rebuildAbstract(index), 'Sparse autoencoders recover monosemantic features Sparse again');
});

test('rebuildAbstract returns null for a missing or empty index', () => {
  assert.equal(rebuildAbstract(null), null);
  assert.equal(rebuildAbstract(undefined), null);
  assert.equal(rebuildAbstract({}), null);
});

// --- arXiv id extraction -------------------------------------------------

test('extractArxivId handles new-style ids, version suffixes, old-style ids, DOIs and bare ids', () => {
  assert.equal(extractArxivId('https://arxiv.org/abs/2501.16496'), '2501.16496');
  assert.equal(extractArxivId('https://arxiv.org/abs/2501.16496v2'), '2501.16496');
  assert.equal(extractArxivId('http://arxiv.org/pdf/2401.01234v10'), '2401.01234');
  assert.equal(extractArxivId('https://arxiv.org/abs/hep-th/9901001'), 'hep-th/9901001');
  assert.equal(extractArxivId('https://arxiv.org/abs/math.AG/0309136v2'), 'math.AG/0309136');
  assert.equal(extractArxivId('https://doi.org/10.48550/arXiv.2402.05555'), '2402.05555');
  assert.equal(extractArxivId('2501.16496'), '2501.16496');
  assert.equal(extractArxivId('arxiv:2501.16496v3'), '2501.16496');
  assert.equal(extractArxivId('https://example.com/not-arxiv'), null);
  assert.equal(extractArxivId(null), null);
});

test('arxivIdFromWork prefers ids.arxiv, then DOI, then any arxiv.org location', () => {
  assert.equal(arxivIdFromWork({ ids: { arxiv: 'https://arxiv.org/abs/2502.00001' } }), '2502.00001');
  assert.equal(arxivIdFromWork({ doi: 'https://doi.org/10.48550/arXiv.2502.00002' }), '2502.00002');
  assert.equal(
    arxivIdFromWork({ primary_location: { landing_page_url: 'https://arxiv.org/abs/2502.00003' } }),
    '2502.00003'
  );
  assert.equal(
    arxivIdFromWork({ locations: [{ pdf_url: 'https://arxiv.org/pdf/2502.00004v1' }] }),
    '2502.00004'
  );
  assert.equal(arxivIdFromWork({ doi: 'https://doi.org/10.1234/not-arxiv', locations: [] }), null);
});

test('workToCandidate maps a work, or returns null without an arXiv id', () => {
  const work = {
    title: 'A decomposition paper',
    publication_date: '2025-06-01',
    primary_location: { landing_page_url: 'https://arxiv.org/abs/2505.01010' },
    abstract_inverted_index: { We: [0], decompose: [1], networks: [2] },
    authorships: [{ author: { display_name: 'A. One' } }, { author: { display_name: 'B. Two' } }]
  };
  const c = workToCandidate(work);
  assert.equal(c.arxiv_id, '2505.01010');
  assert.equal(c.title, 'A decomposition paper');
  assert.equal(c.abstract, 'We decompose networks');
  assert.deepEqual(c.authors, ['A. One', 'B. Two']);
  assert.equal(c.published, '2025-06-01');
  assert.equal(c.url, 'https://arxiv.org/abs/2505.01010');
  assert.equal(c.found_via, 'openalex');
  assert.equal(workToCandidate({ title: 'No id', locations: [] }), null);
});

// --- Request shape -------------------------------------------------------

test('buildWorksFilter ties to the arXiv source, the date window, and a phrase', () => {
  const f = buildWorksFilter({ term: 'sparse autoencoder', from: '2025-01-01', to: '2026-12-31' });
  assert.ok(f.includes(`locations.source.id:${OPENALEX_ARXIV_SOURCE_ID}`));
  assert.ok(f.includes('from_publication_date:2025-01-01'));
  assert.ok(f.includes('to_publication_date:2026-12-31'));
  assert.ok(f.includes('title_and_abstract.search:"sparse autoencoder"'));
});

test('the client sends the filter, date window, select, per_page=50, cursor and api key, and never logs the key', async () => {
  let captured = null;
  const logs = [];
  const fetchImpl = async (url) => {
    captured = url;
    return { ok: true, json: async () => ({ results: [], meta: { next_cursor: null } }) };
  };
  const client = createOpenAlexClient({
    fetchImpl,
    apiKey: 'secret-key-123',
    now: () => 0,
    sleep: async () => {},
    logger: { log: (m) => logs.push(m) }
  });
  await client.searchPage(buildWorksFilter({ term: 'monosemanticity', from: '2025-01-01', to: '2026-12-31' }), {
    cursor: '*'
  });
  const u = new URL(captured);
  const filter = u.searchParams.get('filter');
  assert.ok(filter.includes('from_publication_date:2025-01-01'));
  assert.ok(filter.includes('to_publication_date:2026-12-31'));
  assert.ok(filter.includes(`locations.source.id:${OPENALEX_ARXIV_SOURCE_ID}`));
  assert.ok(filter.includes('title_and_abstract.search:"monosemanticity"'));
  assert.equal(u.searchParams.get('per_page'), '50');
  // The lighter query asks only for the fields workToCandidate reads.
  const select = u.searchParams.get('select');
  assert.ok(select && select.split(',').includes('abstract_inverted_index'));
  assert.ok(select.split(',').includes('primary_location'));
  assert.ok(select.split(',').includes('authorships'));
  assert.ok(select.split(',').includes('ids'));
  assert.equal(u.searchParams.get('cursor'), '*');
  assert.equal(u.searchParams.get('api_key'), 'secret-key-123');
  assert.equal(logs.some((l) => l.includes('secret-key-123')), false);
});

test('buildWorksFilter in keyword mode leaves the term unquoted (all words, not a phrase)', () => {
  const f = buildWorksFilter({ term: 'crosscoder feature alignment', from: '2025-01-01', to: '2026-12-31', mode: 'keyword' });
  assert.ok(f.includes('title_and_abstract.search:crosscoder feature alignment'));
  assert.equal(f.includes('"'), false, 'no quotes, so OpenAlex matches each word, not one phrase');
  // The source tie and date window are still applied.
  assert.ok(f.includes(`locations.source.id:${OPENALEX_ARXIV_SOURCE_ID}`));
  assert.ok(f.includes('from_publication_date:2025-01-01'));
});

test('a phrase page request is unchanged: cursor paging, no sort, no page', async () => {
  let captured = null;
  const fetchImpl = async (url) => {
    captured = url;
    return { ok: true, json: async () => ({ results: [], meta: { next_cursor: null } }) };
  };
  const client = createOpenAlexClient({ fetchImpl, apiKey: 'k', now: () => 0, sleep: async () => {} });
  await client.searchPage(buildWorksFilter({ term: 'monosemanticity', from: '2025-01-01', to: '2026-12-31' }), { cursor: '*' });
  const u = new URL(captured);
  assert.equal(u.searchParams.get('cursor'), '*');
  assert.equal(u.searchParams.get('per_page'), '50');
  assert.equal(u.searchParams.get('sort'), null);
  assert.equal(u.searchParams.get('page'), null);
  assert.ok(u.searchParams.get('filter').includes('title_and_abstract.search:"monosemanticity"'));
});

test('a keyword page request uses basic page paging with a relevance sort and no cursor', async () => {
  let captured = null;
  const fetchImpl = async (url) => {
    captured = url;
    return { ok: true, json: async () => ({ results: [], meta: {} }) };
  };
  const client = createOpenAlexClient({ fetchImpl, apiKey: 'k', now: () => 0, sleep: async () => {} });
  await client.searchPage(buildWorksFilter({ term: 'foo bar', from: '2025-01-01', to: '2026-12-31', mode: 'keyword' }), {
    page: 1,
    perPage: 50,
    sort: 'relevance_score:desc'
  });
  const u = new URL(captured);
  assert.equal(u.searchParams.get('page'), '1');
  assert.equal(u.searchParams.get('sort'), 'relevance_score:desc');
  assert.equal(u.searchParams.get('cursor'), null, 'relevance_score sort forbids cursor paging');
  assert.equal(u.searchParams.get('per_page'), '50');
});

test('openAlexSearchTerm keyword mode fetches one relevance-sorted page of at most 50 and does not follow the cursor', async () => {
  const work = (id) => ({ primary_location: { landing_page_url: `https://arxiv.org/abs/${id}` }, title: id });
  const calls = [];
  const client = {
    searchPage: async (filter, opts) => {
      calls.push({ filter, opts });
      // A next_cursor is present but must be ignored in keyword mode.
      return { results: [work('2501.00001'), work('2501.00002')], meta: { next_cursor: 'CUR2' } };
    }
  };
  const { entries, found } = await openAlexSearchTerm(client, {
    term: 'sparse autoencoder vision',
    from: '2025-01-01',
    to: '2026-12-31',
    mode: 'keyword'
  });
  assert.equal(calls.length, 1, 'only the first page is requested');
  assert.equal(calls[0].opts.page, 1);
  assert.equal(calls[0].opts.sort, 'relevance_score:desc');
  assert.ok(calls[0].opts.perPage <= 50);
  assert.equal(calls[0].filter.includes('"'), false, 'the keyword filter is unquoted');
  assert.equal(found, 2);
  assert.deepEqual(entries.map((e) => e.arxiv_id), ['2501.00001', '2501.00002']);
});

// --- Cursor paging -------------------------------------------------------

test('openAlexSearchTerm pages through the cursor and skips works with no arXiv id', async () => {
  const work = (id) => ({ primary_location: { landing_page_url: `https://arxiv.org/abs/${id}` }, title: id });
  const pages = {
    '*': { results: [work('2501.00001'), { title: 'no id', locations: [] }], meta: { next_cursor: 'CUR2' } },
    CUR2: { results: [work('2501.00002')], meta: { next_cursor: null } }
  };
  const seenCursors = [];
  const client = {
    searchPage: async (_filter, { cursor }) => {
      seenCursors.push(cursor);
      return pages[cursor];
    }
  };
  const { entries, found, skippedNoId } = await openAlexSearchTerm(client, {
    term: 't',
    from: '2025-01-01',
    to: '2026-12-31'
  });
  assert.deepEqual(seenCursors, ['*', 'CUR2']);
  assert.equal(found, 3);
  assert.equal(skippedNoId, 1);
  assert.deepEqual(entries.map((e) => e.arxiv_id), ['2501.00001', '2501.00002']);
  assert.ok(entries.every((e) => e.found_via === 'openalex'));
});

// --- Subject (field) filter ---------------------------------------------

test('normalizeFieldId reduces any id form to its last segment', () => {
  assert.equal(normalizeFieldId('https://openalex.org/fields/17'), '17');
  assert.equal(normalizeFieldId('fields/17'), '17');
  assert.equal(normalizeFieldId('17'), '17');
});

test('workInFields keeps in-field works and no-topic works, drops off-field works', () => {
  const fields = new Set(['17']);
  const inField = { primary_topic: { field: { id: 'https://openalex.org/fields/17' } } };
  const offField = { topics: [{ field: { id: 'https://openalex.org/fields/22' } }] };
  const noTopic = { title: 'no topics here' };
  assert.equal(workInFields(inField, fields), true);
  assert.equal(workInFields(noTopic, fields), true); // ~10% of works have no topic → kept
  assert.equal(workInFields(offField, fields), false);
  // An empty field set means no filter.
  assert.equal(workInFields(offField, new Set()), true);
});

test('openAlexSearchTerm drops off-field works, keeps no-topic works, and counts both skips', async () => {
  const mk = (id, fieldId) => ({
    primary_location: { landing_page_url: `https://arxiv.org/abs/${id}` },
    title: id,
    ...(fieldId ? { primary_topic: { field: { id: `https://openalex.org/fields/${fieldId}` } } } : {})
  });
  const client = {
    searchPage: async () => ({
      results: [
        mk('2501.00001', '17'), // in CS → kept
        mk('2501.00002', '22'), // physics → dropped
        mk('2501.00003', null), // no topic → kept
        { title: 'no id', locations: [] } // no arXiv id → skippedNoId
      ],
      meta: { next_cursor: null }
    })
  };
  const { entries, found, skippedNoId, skippedOffField } = await openAlexSearchTerm(client, {
    term: 't',
    from: '2025-01-01',
    to: '2026-12-31',
    fields: ['fields/17']
  });
  assert.equal(found, 4);
  assert.equal(skippedNoId, 1);
  assert.equal(skippedOffField, 1);
  assert.deepEqual(entries.map((e) => e.arxiv_id).sort(), ['2501.00001', '2501.00003']);
});

test('the request select includes topics so the field filter can run', async () => {
  let captured = null;
  const fetchImpl = async (url) => {
    captured = url;
    return { ok: true, json: async () => ({ results: [], meta: { next_cursor: null } }) };
  };
  const client = createOpenAlexClient({ fetchImpl, apiKey: 'k', now: () => 0, sleep: async () => {} });
  await client.searchPage('filter', { cursor: '*' });
  const select = new URL(captured).searchParams.get('select').split(',');
  assert.ok(select.includes('topics'));
  assert.ok(select.includes('primary_topic'));
});

// --- Rate limiting / 429 -------------------------------------------------

test('a 429 is retried after a backoff, and the request then succeeds', async () => {
  let clock = 0;
  const sleeps = [];
  const logs = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls <= 2) return { ok: false, status: 429 };
    return { ok: true, json: async () => ({ results: [], meta: { next_cursor: null } }) };
  };
  const client = createOpenAlexClient({
    fetchImpl,
    apiKey: 'k',
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    logger: { log: (m) => logs.push(m) }
  });
  const page = await client.searchPage('filter', { cursor: '*' });
  assert.deepEqual(page, { results: [], meta: { next_cursor: null } });
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [30000, 60000]);
  assert.ok(logs.some((l) => /OpenAlex returned HTTP 429; waiting 30 s before retrying/.test(l)));
});

// A fake-clock harness: `behaviors[i]` drives the i-th fetch — 'ok', { status }
// (a non-ok HTTP response), or { throw } (a network error or timeout). The last
// behavior repeats for any further attempts.
function retryHarness(behaviors) {
  let clock = 0;
  const sleeps = [];
  const logs = [];
  let calls = 0;
  const okResp = { ok: true, json: async () => ({ results: [], meta: { next_cursor: null } }) };
  const fetchImpl = async () => {
    const b = behaviors[Math.min(calls, behaviors.length - 1)];
    calls += 1;
    if (b === 'ok') return okResp;
    if (b.throw) throw b.throw;
    return { ok: false, status: b.status };
  };
  const client = createOpenAlexClient({
    fetchImpl,
    apiKey: 'k',
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    logger: { log: (m) => logs.push(m) }
  });
  return { client, sleeps, logs, get calls() { return calls; } };
}

const timeoutError = () => Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' });
const networkError = () => Object.assign(new Error('ECONNRESET'), { name: 'Error' });

test('a 504, 502 or 500 is retried then succeeds', async () => {
  for (const status of [504, 502, 500]) {
    const h = retryHarness([{ status }, 'ok']);
    const page = await h.client.searchPage('f', { cursor: '*' });
    assert.deepEqual(page, { results: [], meta: { next_cursor: null } });
    assert.equal(h.calls, 2);
    assert.deepEqual(h.sleeps, [30000]);
    assert.ok(h.logs.some((l) => new RegExp(`OpenAlex returned HTTP ${status}; waiting 30 s before retrying`).test(l)));
  }
});

test('a thrown network error is retried then succeeds', async () => {
  const h = retryHarness([{ throw: networkError() }, { throw: networkError() }, 'ok']);
  const page = await h.client.searchPage('f', { cursor: '*' });
  assert.deepEqual(page, { results: [], meta: { next_cursor: null } });
  assert.equal(h.calls, 3);
  assert.deepEqual(h.sleeps, [30000, 60000]);
  assert.ok(h.logs.some((l) => /OpenAlex network error \(ECONNRESET\); waiting 30 s before retrying/.test(l)));
});

test('a request timeout is retried then succeeds', async () => {
  const h = retryHarness([{ throw: timeoutError() }, 'ok']);
  const page = await h.client.searchPage('f', { cursor: '*' });
  assert.deepEqual(page, { results: [], meta: { next_cursor: null } });
  assert.equal(h.calls, 2);
  assert.deepEqual(h.sleeps, [30000]);
  assert.ok(h.logs.some((l) => /OpenAlex request timed out; waiting 30 s before retrying/.test(l)));
});

test('a persistent 504 gives up after 5 retries, naming the status', async () => {
  const h = retryHarness([{ status: 504 }]);
  await assert.rejects(() => h.client.searchPage('f', { cursor: '*' }), /HTTP 504 after 5 retries/);
  assert.equal(h.calls, 6);
  assert.deepEqual(h.sleeps, [30000, 60000, 120000, 240000, 480000]);
});

test('a persistent timeout gives up after 5 retries, naming the timeout', async () => {
  const h = retryHarness([{ throw: timeoutError() }]);
  await assert.rejects(() => h.client.searchPage('f', { cursor: '*' }), /request timed out\) after 5 retries/);
  assert.equal(h.calls, 6);
  assert.deepEqual(h.sleeps, [30000, 60000, 120000, 240000, 480000]);
});

test('requests are spaced at least 200 ms apart, one connection at a time', async () => {
  let clock = 0;
  const callTimes = [];
  let active = 0;
  let maxActive = 0;
  const fetchImpl = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    callTimes.push(clock);
    await Promise.resolve();
    active -= 1;
    return { ok: true, json: async () => ({ results: [], meta: { next_cursor: null } }) };
  };
  const client = createOpenAlexClient({
    fetchImpl,
    apiKey: 'k',
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    minIntervalMs: 200
  });
  await Promise.all([client.searchPage('f', {}), client.searchPage('f', {}), client.searchPage('f', {})]);
  assert.equal(callTimes.length, 3);
  for (let i = 1; i < callTimes.length; i++) {
    assert.ok(callTimes[i] - callTimes[i - 1] >= 200);
  }
  assert.equal(maxActive, 1);
});

// --- API key ------------------------------------------------------------

test('getOpenAlexApiKey names the missing variable and never echoes a value', () => {
  assert.throws(() => getOpenAlexApiKey({}), /OPENALEX_API_KEY/);
  assert.equal(getOpenAlexApiKey({ OPENALEX_API_KEY: 'abc' }), 'abc');
});

// --- Corpus integration --------------------------------------------------

function setupOpenAlexRun() {
  const base = mkdtempSync(join(tmpdir(), 'qx-oa-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  const config = readConfig(dir);
  config.search.source = 'openalex';
  config.search.terms = ['alpha'];
  writeJsonAtomic(runPaths(dir).config, config);
  return { base, dir };
}

test('corpus search over OpenAlex adds new candidates, counts skips, and never overwrites screen results', async () => {
  const { base, dir } = setupOpenAlexRun();
  try {
    // An existing candidate already screened in — must be left untouched.
    writeJsonAtomic(runPaths(dir).papers, {
      papers: [
        {
          id: 'arxiv-2501.00001',
          arxiv_id: '2501.00001',
          title: 'Existing',
          abstract: 'a',
          authors: [],
          published: '2025-02-01',
          primary_category: null,
          url: 'https://arxiv.org/abs/2501.00001',
          screen: 'in_scope',
          screen_reason: 'kept',
          text_status: 'pending',
          input_type: null,
          text_path: null,
          char_count: null,
          processed: false
        }
      ]
    });

    const work = (id) => ({
      primary_location: { landing_page_url: `https://arxiv.org/abs/${id}` },
      title: `Work ${id}`,
      publication_date: '2025-06-01',
      abstract_inverted_index: { Word: [0] },
      authorships: [{ author: { display_name: 'X' } }]
    });
    const client = {
      searchPage: async () => ({
        results: [work('2501.00001'), work('2502.00002'), { title: 'no id', locations: [] }],
        meta: { next_cursor: null }
      })
    };

    const logs = [];
    const result = await corpusSearch({ dir, client, logger: { log: (m) => logs.push(m), error: () => {} } });

    assert.equal(result.added, 1); // only 2502.00002 is new
    assert.equal(result.skippedNoId, 1); // the no-id work
    assert.ok(logs.some((l) => l.includes('Term "alpha": 3 found, 1 new.')));

    const byId = Object.fromEntries(readPapers(dir).papers.map((p) => [p.id, p]));
    assert.equal(byId['arxiv-2501.00001'].screen, 'in_scope'); // untouched
    assert.ok(byId['arxiv-2502.00002']);
    assert.equal(byId['arxiv-2502.00002'].found_via, 'openalex');
    assert.equal(byId['arxiv-2502.00002'].screen, 'pending');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('corpus search over OpenAlex without a key fails, naming the variable', async () => {
  const { base, dir } = setupOpenAlexRun();
  try {
    await assert.rejects(() => corpusSearch({ dir, env: {}, logger: silent }), /OPENALEX_API_KEY/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
