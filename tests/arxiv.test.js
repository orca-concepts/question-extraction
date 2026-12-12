import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createArxivClient,
  parseAtomFeed,
  buildSearchQuery,
  searchAllTerms,
  ARXIV_USER_AGENT
} from '../src/arxiv.js';

test('the User-Agent names the orca-concepts repository URL', () => {
  assert.ok(ARXIV_USER_AGENT.includes('https://github.com/orca-concepts/question-extraction'));
});

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, 'fixtures');

function fixture(name) {
  return readFileSync(join(fixtures, name), 'utf8');
}

// A fetch that serves the two fixture pages by their `start` query parameter.
function pagedFetch() {
  return async (url) => {
    const start = new URL(url).searchParams.get('start');
    const xml = fixture(start === '0' ? 'arxiv-page1.xml' : 'arxiv-page2.xml');
    return { ok: true, text: async () => xml };
  };
}

test('parseAtomFeed reads entries, strips the version, and decodes entities', () => {
  const { totalResults, entries } = parseAtomFeed(fixture('arxiv-page1.xml'));
  assert.equal(totalResults, 3);
  assert.equal(entries.length, 2);
  const first = entries[0];
  assert.equal(first.arxiv_id, '2501.00001');
  assert.equal(first.title, 'Sparse autoencoders for feature decomposition & analysis');
  assert.deepEqual(first.authors, ['Ada Lovelace', 'Alan Turing']);
  assert.equal(first.published, '2025-01-05');
  assert.equal(first.primary_category, 'cs.LG');
  assert.equal(first.url, 'https://arxiv.org/abs/2501.00001');
  // version suffix dropped from a v2 id
  assert.equal(entries[1].arxiv_id, '2501.00002');
});

test('buildSearchQuery combines categories, term and the date window', () => {
  const q = buildSearchQuery({
    categories: ['cs.LG', 'cs.CL'],
    term: 'sparse autoencoder',
    from: '2025-01-01',
    to: '2026-12-31'
  });
  assert.ok(q.includes('(cat:cs.LG OR cat:cs.CL)'));
  assert.ok(q.includes('all:"sparse autoencoder"'));
  assert.ok(q.includes('submittedDate:[202501010000 TO 202612312359]'));
});

test('searchAllTerms paginates and de-duplicates across terms', async () => {
  const client = createArxivClient({
    fetchImpl: pagedFetch(),
    now: () => 0,
    sleep: async () => {}
  });
  const entries = await searchAllTerms(client, {
    categories: ['cs.LG'],
    terms: ['sparse autoencoder', 'monosemanticity'],
    from: '2025-01-01',
    to: '2026-12-31',
    pageSize: 2
  });
  // Two terms each return the same 3 papers over 2 pages → 3 unique.
  assert.equal(entries.length, 3);
  assert.deepEqual(
    entries.map((e) => e.arxiv_id).sort(),
    ['2501.00001', '2501.00002', '2501.00003']
  );
});

test('the client spaces requests at least 3 seconds apart, one connection at a time', async () => {
  let clock = 0;
  const now = () => clock;
  const sleep = async (ms) => {
    clock += ms;
  };
  const callTimes = [];
  let active = 0;
  let maxActive = 0;
  const fetchImpl = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    callTimes.push(now());
    await Promise.resolve();
    active -= 1;
    return { ok: true, text: async () => '<feed></feed>' };
  };
  const client = createArxivClient({ fetchImpl, now, sleep, minIntervalMs: 3000 });

  // Fire three requests at once; the client must still serialize and space them.
  await Promise.all([client.request('u1'), client.request('u2'), client.request('u3')]);

  assert.equal(callTimes.length, 3);
  for (let i = 1; i < callTimes.length; i++) {
    assert.ok(
      callTimes[i] - callTimes[i - 1] >= 3000,
      `requests ${i - 1} and ${i} were ${callTimes[i] - callTimes[i - 1]}ms apart`
    );
  }
  assert.equal(maxActive, 1, 'never more than one connection at a time');
});

test('requestBytes returns the response body as bytes', async () => {
  const fetchImpl = async () => ({
    ok: true,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer
  });
  const client = createArxivClient({ fetchImpl, now: () => 0, sleep: async () => {} });
  const bytes = await client.requestBytes('u');
  assert.deepEqual([...bytes], [1, 2, 3]);
});

test('a non-ok arXiv response rejects but keeps the client usable', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 503 };
    return { ok: true, text: async () => 'ok' };
  };
  const client = createArxivClient({ fetchImpl, now: () => 0, sleep: async () => {} });
  await assert.rejects(() => client.request('u1'), /HTTP 503/);
  assert.equal(await client.request('u2'), 'ok');
});
