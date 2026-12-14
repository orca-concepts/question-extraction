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

test('a non-retryable arXiv response rejects but keeps the client usable', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 404 };
    return { ok: true, text: async () => 'ok' };
  };
  const client = createArxivClient({ fetchImpl, now: () => 0, sleep: async () => {} });
  await assert.rejects(() => client.request('u1'), /HTTP 404/);
  assert.equal(await client.request('u2'), 'ok');
});

// A fake clock whose sleep advances time, recording every wait, plus a logger
// that captures the slow-down messages.
function throttleHarness(responses) {
  let clock = 0;
  const sleeps = [];
  const logs = [];
  let calls = 0;
  const fetchImpl = async () => {
    const r = responses[Math.min(calls, responses.length - 1)];
    calls += 1;
    return r;
  };
  const client = createArxivClient({
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    logger: { log: (m) => logs.push(m) }
  });
  return { client, sleeps, logs, get calls() { return calls; } };
}

const ok = { ok: true, text: async () => 'ok' };
function throttled(status, retryAfter) {
  const headers = retryAfter == null ? undefined : { get: (n) => (n.toLowerCase() === 'retry-after' ? String(retryAfter) : null) };
  return { ok: false, status, headers };
}

test('429 with a Retry-After header waits that many seconds, then retries', async () => {
  const h = throttleHarness([throttled(429, 17), ok]);
  const result = await h.client.request('u');
  assert.equal(result, 'ok');
  assert.deepEqual(h.sleeps, [17000]);
  assert.equal(h.calls, 2);
  assert.ok(h.logs.some((l) => /waiting 17 s before retrying/.test(l)));
});

test('429 without Retry-After follows the 30/60/120/240 backoff sequence', async () => {
  const h = throttleHarness([throttled(429), throttled(429), throttled(429), throttled(429), ok]);
  const result = await h.client.request('u');
  assert.equal(result, 'ok');
  assert.deepEqual(h.sleeps, [30000, 60000, 120000, 240000]);
  assert.equal(h.calls, 5);
});

test('a request succeeds after two 429s', async () => {
  const h = throttleHarness([throttled(429), throttled(429), ok]);
  const result = await h.client.request('u');
  assert.equal(result, 'ok');
  assert.deepEqual(h.sleeps, [30000, 60000]);
  assert.equal(h.calls, 3);
});

test('a 503 is retried the same way as a 429', async () => {
  const h = throttleHarness([throttled(503), ok]);
  const result = await h.client.request('u');
  assert.equal(result, 'ok');
  assert.deepEqual(h.sleeps, [30000]);
  assert.equal(h.calls, 2);
  assert.ok(h.logs.some((l) => /waiting 30 s before retrying/.test(l)));
});

test('a request gives up after 5 retries with an error naming the status', async () => {
  const h = throttleHarness([throttled(429)]); // always throttled
  await assert.rejects(() => h.client.request('u'), /HTTP 429 after 5 retries/);
  // Five backoff waits (the sequence doubles), six fetch attempts in all.
  assert.deepEqual(h.sleeps, [30000, 60000, 120000, 240000, 480000]);
  assert.equal(h.calls, 6);
});

// A fake-clock harness that can also make the injected fetch throw (a network
// error or timeout), to cover the transient transport failures.
function transportHarness(behaviors) {
  let clock = 0;
  const sleeps = [];
  const logs = [];
  let calls = 0;
  const okResp = { ok: true, text: async () => 'ok' };
  const fetchImpl = async () => {
    const b = behaviors[Math.min(calls, behaviors.length - 1)];
    calls += 1;
    if (b === 'ok') return okResp;
    if (b.throw) throw b.throw;
    return { ok: false, status: b.status };
  };
  const client = createArxivClient({
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    logger: { log: (m) => logs.push(m) }
  });
  return { client, sleeps, logs, get calls() { return calls; } };
}

test('arXiv retries HTTP 504, 502 and 500, a network error, and a timeout', async () => {
  for (const status of [504, 502, 500]) {
    const h = transportHarness([{ status }, 'ok']);
    assert.equal(await h.client.request('u'), 'ok');
    assert.equal(h.calls, 2);
    assert.deepEqual(h.sleeps, [30000]);
    assert.ok(h.logs.some((l) => new RegExp(`arXiv returned HTTP ${status}; waiting 30 s before retrying`).test(l)));
  }

  const netErr = Object.assign(new Error('ECONNRESET'), { name: 'Error' });
  const h2 = transportHarness([{ throw: netErr }, 'ok']);
  assert.equal(await h2.client.request('u'), 'ok');
  assert.equal(h2.calls, 2);
  assert.ok(h2.logs.some((l) => /arXiv network error \(ECONNRESET\); waiting 30 s before retrying/.test(l)));

  const timeoutErr = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  const h3 = transportHarness([{ throw: timeoutErr }, 'ok']);
  assert.equal(await h3.client.request('u'), 'ok');
  assert.equal(h3.calls, 2);
  assert.ok(h3.logs.some((l) => /arXiv request timed out; waiting 30 s before retrying/.test(l)));
});

test('arXiv gives up after 5 retries on a persistent timeout, naming it', async () => {
  const timeoutErr = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  const h = transportHarness([{ throw: timeoutErr }]);
  await assert.rejects(() => h.client.request('u'), /request timed out\) after 5 retries/);
  assert.equal(h.calls, 6);
  assert.deepEqual(h.sleeps, [30000, 60000, 120000, 240000, 480000]);
});
