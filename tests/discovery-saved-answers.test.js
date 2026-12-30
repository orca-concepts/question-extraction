import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createOpenAlexClient } from '../src/openalex.js';
import { createS2Client } from '../src/semantic-scholar.js';
import { createRequester, adaptClients } from '../src/discovery/requests.js';
import { S2_API_BASE } from '../src/semantic-scholar.js';
import { unionRouteWorks } from '../src/discovery/works.js';
import { parseAclVenueYears, aclVenueYears } from '../src/acl-anthology.js';
import { openPages, lessWrongTitle } from '../src/discovery/open-pages.js';
import { runWords } from '../src/discovery/route-words.js';
import { writeDiscoveryReport } from '../src/discover-report.js';
import { QxError } from '../src/errors.js';

// Phase V fix (the full search threw away its best source at the end). These are fast,
// deterministic tests for each point; the real-saved-data checks are a separate script.

const quiet = { log: () => {}, error: () => {} };

// Write an OpenAlex answer into the client's own http cache, keyed exactly as the client
// keys it (api_key stripped, sha1 of the clean URL).
function seedOaCache(cacheDir, url, json) {
  const clean = url.replace(/([?&])api_key=[^&]*/i, (_m, sep) => (sep === '?' ? '?' : '')).replace(/[?&]$/, '');
  mkdirSync(join(cacheDir, 'http'), { recursive: true });
  writeFileSync(join(cacheDir, 'http', `oa-${createHash('sha1').update(clean).digest('hex')}.json`), JSON.stringify({ url: clean, json }));
}

// ---- Point 1: a saved answer always counts (a limit never stops reading the cache) ----

test('point 1: OpenAlex serves a saved answer even after the allowance is used up', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-oa-exh-'));
  const url = 'https://api.openalex.org/works?filter=cites:W1&api_key=SECRET';
  seedOaCache(cacheDir, url, { results: [{ id: 'W9' }], meta: { next_cursor: null } });
  let live = 0;
  const oaState = { exhausted: true }; // used up earlier this run
  const client = createOpenAlexClient({
    apiKey: 'k', cacheDir, oaState, now: () => 0, logger: quiet,
    fetchImpl: async () => { live += 1; throw new Error('must not go live'); }
  });
  const r = await client.request(url);
  assert.deepEqual(r.results, [{ id: 'W9' }]);
  assert.equal(live, 0, 'the cache was read before the exhausted gate');
  // A cache MISS, now, is refused cheaply (no live call).
  await assert.rejects(() => client.request('https://api.openalex.org/works?filter=cites:W2&api_key=k'), (e) => /allowance/.test(e.message));
  assert.equal(live, 0);
});

test('point 1: with no OPENALEX_API_KEY, saved OpenAlex answers are still used', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-oa-nokey-'));
  const url = 'https://api.openalex.org/works?filter=cites:W1';
  seedOaCache(cacheDir, url, { results: [{ id: 'W7' }] });
  let live = 0;
  const client = createOpenAlexClient({
    apiKey: null, cacheDir, now: () => 0, logger: quiet,
    fetchImpl: async () => { live += 1; throw new Error('must not go live'); }
  });
  assert.equal(client.hasKey, false);
  const r = await client.request(url);
  assert.deepEqual(r.results, [{ id: 'W7' }]);
  await assert.rejects(() => client.request('https://api.openalex.org/works?filter=cites:W2'), (e) => /OPENALEX_API_KEY/.test(e.message));
  assert.equal(live, 0, 'never went live without a key');
});

test('point 1: an open Semantic Scholar circuit does not stop a cached answer (every host via the requester)', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-s2-cache-'));
  // Seed the requester cache for an S2 citations GET.
  const path = '/paper/ARXIV:2501.00001/citations?fields=title&offset=0&limit=1000';
  const url = `${S2_API_BASE}${path}`;
  const key = createHash('sha1').update(`json\nGET\n${url}\n`).digest('hex');
  mkdirSync(join(cacheDir, 'http'), { recursive: true });
  writeFileSync(join(cacheDir, 'http', `${key}.json`), JSON.stringify({ url, method: 'GET', result: { json: { next: null, data: [{ citingPaper: { title: 'cached citer' } }] } } }));

  // An S2 client whose circuit is open: any live request throws immediately.
  const s2Client = createS2Client({ fetchImpl: async () => { throw new Error('must not go live'); }, now: () => 0, sleep: async () => {}, breakerFails: 0, logger: quiet });
  const requester = createRequester({ cacheDir, clients: { s2Client }, logger: quiet, now: () => new Date(0) });
  const clients = adaptClients(requester, { s2Client });
  const data = await clients.s2Client.request(path);
  assert.equal(data.data[0].citingPaper.title, 'cached citer', 'the cached S2 answer was served, circuit notwithstanding');
});

// ---- Point 2: a worse result never replaces a better one -----------------------

test('point 2: an empty run never overwrites a route cache; a non-empty run adds to it', () => {
  const prev = [
    { arxiv_id: '2501.11111', title: 'Alpha', routes: ['citations'], found_by: [{ route: 'citations', via: 's1' }] },
    { arxiv_id: '2501.22222', title: 'Beta', routes: ['citations'], found_by: [{ route: 'citations', via: 's2' }] }
  ];
  // A refused run returns nothing: the 36,973-style records survive.
  assert.equal(unionRouteWorks(prev, [], {}).length, 2);
  // A fresh find is added, a duplicate is merged (not doubled).
  const next = [
    { arxiv_id: '2501.22222', title: 'Beta', routes: ['citations'], found_by: [{ route: 'citations', via: 's3' }] },
    { arxiv_id: '2501.33333', title: 'Gamma', routes: ['venues'], found_by: [{ route: 'venues', via: 'ICLR' }] }
  ];
  const merged = unionRouteWorks(prev, next, {});
  assert.equal(merged.length, 3, 'Beta merged, Gamma added');
  // --refresh starts fresh.
  assert.equal(unionRouteWorks(prev, [], { refresh: true }).length, 0);
});

test('point 2: a >10% fall in new works is flagged at the top of the report', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-drop-'));
  mkdirSync(join(dir, 'discovery'), { recursive: true });
  writeFileSync(join(dir, 'discovery', 'candidates.json'), JSON.stringify({ works: [], drop_warning: { previous: 2442, current: 900, drop_pct: 63 } }));
  writeFileSync(join(dir, 'discovery', 'sites.json'), JSON.stringify({ sites: [], single_cited: [] }));
  writeDiscoveryReport({ dir, config: { scope: 's', field: 'f', seed_review: { title: 't', section: '1' }, models: {}, prices_usd_per_mtok: {}, window: { from: '2025-01-01', to: '2026' }, search: {} } });
  const report = readFileSync(join(dir, 'discovery', 'report.md'), 'utf8');
  assert.match(report, /WARNING: new works fell 63%/);
  assert.match(report, /route cache may have been wiped/);
});

// ---- Point 3: route 4 reports honestly whether any word was read ---------------

test('point 3: route 4 does not claim read: true when OpenAlex answered no word', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-words-'));
  const openAlexClient = { hasKey: true, searchPage: async () => { throw new QxError('OpenAlex skipped (today’s allowance was used up earlier this run).'); } };
  const r = await runWords(dir, {
    config: { search: { openalex_fields: [], required_terms: [] }, window: { from: '2025-01-01', to: '2026-12-31' } },
    settings: { extra_words: ['feature circuits', 'dictionary learning'] },
    clients: { openAlexClient }, paths: { outDir: join(dir, 'discovery'), cacheDir: join(dir, 'cache') }, now: () => new Date(0), logger: quiet
  });
  assert.equal(r.read, false, 'no word was answered, so read is false (not a bare read: true)');
  assert.match(r.reason, /no word was answered/);
});

// ---- Point 4: the ACL Anthology's own event list ------------------------------

test('point 4: the ACL venue page years are read; a year it did not hold is absent', () => {
  const html = `
    <a href="/events/naacl-2025/">NAACL 2025</a>
    <a href="/events/naacl-2024/">NAACL 2024</a>
    <a href="/events/eacl-2024/">EACL 2024</a>`;
  const naacl = parseAclVenueYears(html, 'naacl');
  assert.ok(naacl.has(2025) && naacl.has(2024));
  assert.ok(!naacl.has(2026), 'NAACL 2026 did not take place');
  const eacl = parseAclVenueYears(html, 'eacl');
  assert.ok(eacl.has(2024) && !eacl.has(2025), 'EACL 2025 did not take place');
});

test('point 4: aclVenueYears returns null when the venue page cannot be read', async () => {
  const client = { base: 'https://aclanthology.org', requestText: async () => ({ notOk: true, status: 404 }) };
  assert.equal(await aclVenueYears(client, 'naacl'), null);
});

test('point 4: a LessWrong post title is read from its page', () => {
  const body = '\n\n# Sparse autoencoders find interpretable features\n\n*   By Someone\n*   2025-03-01\n\nThe post body.';
  assert.equal(lessWrongTitle(body), 'Sparse autoencoders find interpretable features');
  assert.equal(lessWrongTitle('no heading here\nmore'), null);
});

// ---- Point 3: open-pages skips dead and broken hosts, caps retries -------------

test('point 3: open-pages never opens a broken (mis-split) host, and skips a host after two failures', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-pages-'));
  let opens = 0;
  // A requester that fails every page open, and carries the run-wide dead-host set.
  const requester = {
    deadHosts: new Set(),
    getText: async (url) => {
      if (url.endsWith('/robots.txt')) return { text: 'User-agent: *\nAllow: /' };
      opens += 1;
      return { error: 'fetch failed' };
    }
  };
  const works = [
    { url: 'transformer-', title: null, routes: ['citations'] }, // a mis-split host — must not be opened
    { url: 'https://deadsite.org/a', title: 'A', routes: ['citations'] },
    { url: 'https://deadsite.org/b', title: 'B', routes: ['citations'] },
    { url: 'https://deadsite.org/c', title: 'C', routes: ['citations'] } // after two failures the host is skipped
  ];
  const r = await openPages(works, { requester, cacheDir, now: () => 0, logger: quiet });
  assert.equal(works[0].text_skipped, 'no openable address', 'the broken host was never opened');
  assert.ok(requester.deadHosts.has('deadsite.org'), 'the host is dropped for the rest of the run');
  assert.ok(/skipped/.test(works[3].text_skipped), 'the third page on the dead host was skipped, not opened');
  assert.ok(opens <= 2, `opened at most two pages on the dead host (was ${opens})`);
});
