import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { hostOf } from './hosts.js';
import { QxError, RateLimitError } from '../errors.js';
import { S2_API_BASE } from '../semantic-scholar.js';

// Phase V (docs/MISSING_SOURCES.md), step 1: one cached way to make a request.
// `createRequester` is the single door every route (except arXiv) goes through to
// fetch a page. It picks the right rate-limited client by the URL's host, so the
// existing per-service limits and User-Agents stay; it saves every answer under
// `cacheDir/http/`, keyed by a hash of the method, URL and body; and it counts how
// many requests it sent and how many it read from the cache, for each host.
//
//   - A successful answer ({ text } or { json }) is saved at once. The next call
//     reads it from there, unless `refresh` is set.
//   - A refused page (401, 403, 404) returns { notOk, status } and is saved too.
//   - Any other failure returns { error }, is NOT saved, and goes into `failures`,
//     which the report prints.
//   - `api_key` is removed from the URL before it is hashed or saved (the cache and
//     this repository are public).
//
// arXiv pages do NOT come through here: they are large, and each paper's reference
// list is already saved by route 1.

const REFUSED = [401, 403, 404];

// Drop a leading "www." and lower-case the host for the per-host counts.
function bareHost(url) {
  const h = hostOf(url);
  return h || '(unparseable)';
}

// Remove the api_key query parameter from a URL, for hashing and saving. The key
// still travels on the real request (OpenAlex sends it as a query parameter); it
// just never lands in the public cache.
export function stripApiKey(url) {
  try {
    const u = new URL(url);
    u.searchParams.delete('api_key');
    return u.toString();
  } catch {
    return String(url).replace(/([?&])api_key=[^&]*/gi, (_m, sep) => (sep === '?' ? '?' : '')).replace(/\?&/, '?').replace(/[?&]$/, '');
  }
}

// The cache key: a hash of the method, the api-key-free URL, the body and whether
// text or JSON was asked for (so getJson never reads a getText answer, and vice
// versa, on the same address).
function cacheKey(method, cleanUrl, body, want) {
  return createHash('sha1').update(`${want}\n${method}\n${cleanUrl}\n${body || ''}`).digest('hex');
}

// Which rate-limited client serves a host, and how it is called. 'rate' clients
// expose requestText/requestJson (with allowStatuses); 'json' clients expose a
// single `request` that returns parsed JSON (Semantic Scholar, OpenAlex).
function selectClient(host, clients) {
  if (/(^|\.)lesswrong\.com$|(^|\.)alignmentforum\.org$/.test(host)) return { client: clients.lessWrongClient, kind: 'rate' };
  if (/(^|\.)openreview\.net$/.test(host)) return { client: clients.openReviewClient, kind: 'rate' };
  if (/(^|\.)aclanthology\.org$/.test(host)) return { client: clients.aclClient, kind: 'rate' };
  if (/(^|\.)semanticscholar\.org$/.test(host)) return { client: clients.s2Client, kind: 'json' };
  if (/(^|\.)openalex\.org$/.test(host)) return { client: clients.openAlexClient, kind: 'json' };
  return { client: clients.siteClient, kind: 'rate' };
}

// The HTTP status carried by a thrown rate-limit error ("... HTTP 404 ..."), if any.
function statusFromError(err) {
  const m = /HTTP (\d{3})/.exec((err && err.message) || '');
  return m ? Number(m[1]) : null;
}

export function createRequester({ cacheDir, refresh = false, noStore = false, clients = {}, logger = console, now = () => new Date() } = {}) {
  const httpDir = join(cacheDir, 'http');
  const stats = {}; // host -> { sent, cached }
  const failures = []; // { url, host, error }
  // Hosts dropped for the rest of the run after two page opens failed in a row (point 3);
  // shared across every openPages call so a dead host is tried at most twice all run.
  const deadHosts = new Set();

  const bump = (host, field) => {
    if (!stats[host]) stats[host] = { sent: 0, cached: 0 };
    stats[host][field] += 1;
  };

  const readCache = (key) => {
    const path = join(httpDir, `${key}.json`);
    if (!existsSync(path)) return null;
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return null;
    }
  };
  const writeCache = (key, record) => {
    const path = join(httpDir, `${key}.json`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(record, null, 2));
  };

  // Fetch `url` as text or json through the host's client. Returns the bare answer
  // ({ text }|{ json }|{ notOk, status }), or throws for any other failure.
  async function fetchOnce(url, want, options) {
    const host = bareHost(url);
    const { client, kind } = selectClient(host, clients);
    if (!client) throw new Error(`no client for host ${host}`);
    const { method, body, headers, allowStatuses = [] } = options;
    if (kind === 'rate') {
      const opts = { allowStatuses: [...new Set([...REFUSED, ...allowStatuses])] };
      if (method) opts.init = { method, body, headers };
      const res = want === 'json' ? await client.requestJson(url, opts) : await client.requestText(url, opts);
      if (res && res.notOk) return { notOk: true, status: res.status };
      return want === 'json' ? { json: res } : { text: res };
    }
    // A single-`request` JSON client (Semantic Scholar, OpenAlex). The init carries
    // method/body/headers for POST endpoints (S2 batch).
    const init = method ? { method, body, headers } : undefined;
    const json = await client.request(url, init);
    return want === 'json' ? { json } : { text: typeof json === 'string' ? json : JSON.stringify(json) };
  }

  async function run(url, want, options = {}) {
    const host = bareHost(url);
    const method = (options.method || 'GET').toUpperCase();
    const clean = stripApiKey(url);
    const key = cacheKey(method, clean, options.body, want);

    if (!refresh && !noStore) {
      const hit = readCache(key);
      if (hit && hit.result) {
        bump(host, 'cached');
        return hit.result;
      }
    }

    try {
      const result = await fetchOnce(url, want, { method: options.method, body: options.body, headers: options.headers, allowStatuses: options.allowStatuses });
      bump(host, 'sent');
      if (!noStore) writeCache(key, { url: clean, method, time: now().toISOString(), result });
      return result;
    } catch (err) {
      bump(host, 'sent');
      const status = statusFromError(err);
      if (REFUSED.includes(status)) {
        const result = { notOk: true, status };
        if (!noStore) writeCache(key, { url: clean, method, time: now().toISOString(), result });
        return result;
      }
      failures.push({ url: clean, host, error: err.message });
      // A long rate-limit refusal must keep its mark so the caller stops asking that
      // service rather than treating it as an ordinary failure (0).
      if (err && err.rateLimited) return { error: err.message, rateLimited: true, retryAfterSeconds: err.retryAfterSeconds ?? null, resetAtMs: err.resetAtMs ?? null, service: err.service || host };
      return { error: err.message };
    }
  }

  return {
    getText: (url, options) => run(url, 'text', options),
    getJson: (url, options) => run(url, 'json', options),
    stats,
    failures,
    deadHosts,
    // A one-line-per-host summary for the report, newest first by requests sent.
    summary() {
      return Object.entries(stats)
        .map(([host, s]) => ({ host, sent: s.sent, cached: s.cached }))
        .sort((a, b) => b.sent - a.sent || a.host.localeCompare(b.host));
    }
  };
}

// Wrap each rate-limited client (OpenReview, ACL, LessWrong, site) so its functions
// keep their raw contract — requestText returns a string (or { notOk }, else throws),
// requestJson returns parsed JSON — but every request now flows through the requester
// (cached, counted, failure-tracked). `base` is carried through for the functions that
// build URLs from it.
function adaptRate(requester, raw) {
  const mk = (want) => async (url, opts = {}) => {
    const init = opts.init || {};
    const r = await (want === 'json'
      ? requester.getJson(url, { allowStatuses: opts.allowStatuses, method: init.method, body: init.body, headers: init.headers })
      : requester.getText(url, { allowStatuses: opts.allowStatuses, method: init.method, body: init.body, headers: init.headers }));
    if (r.notOk) return { notOk: true, status: r.status };
    if (r.error !== undefined) throw new QxError(r.error);
    return want === 'json' ? r.json : r.text;
  };
  const adapter = { requestText: mk('text'), requestJson: mk('json') };
  if (raw && raw.base) adapter.base = raw.base;
  return adapter;
}

// Build a set of client adapters whose every request flows through `requester`, for
// the search to pass to the client functions (step 3). arXiv is NOT adapted (it never
// goes through the requester), and OpenAlex keeps its own client (its searchPage builds
// its own URLs and is not one of the banned direct request/requestText/requestJson
// calls). Semantic Scholar's single `request(path)` is wrapped to build a full URL and
// re-throw on failure, matching the raw client's contract.
export function adaptClients(requester, raw = {}) {
  return {
    arxivClient: raw.arxivClient,
    openAlexClient: raw.openAlexClient,
    s2Client: {
      request: async (path, init) => {
        const url = String(path).startsWith('http') ? path : `${S2_API_BASE}${path}`;
        const r = await requester.getJson(url, init ? { method: init.method, body: init.body, headers: init.headers } : {});
        if (r.json !== undefined) return r.json;
        if (r.notOk) throw new QxError(`Semantic Scholar request failed with HTTP ${r.status}.`);
        // Re-throw a long rate-limit refusal as such, so s2Batch / s2BatchEdges stop
        // instead of skipping just this chunk (0).
        if (r.rateLimited) throw new RateLimitError('Semantic Scholar', r.retryAfterSeconds, { resetAtMs: r.resetAtMs });
        throw new QxError(r.error || 'Semantic Scholar request failed.');
      },
      // Pass the circuit breaker through, so the end-of-search retry can reopen it (1.1).
      resetCircuit: () => raw.s2Client && raw.s2Client.resetCircuit && raw.s2Client.resetCircuit(),
      circuitState: () => (raw.s2Client && raw.s2Client.circuitState ? raw.s2Client.circuitState() : { open: false, everOpened: false })
    },
    openReviewClient: adaptRate(requester, raw.openReviewClient),
    aclClient: adaptRate(requester, raw.aclClient),
    lessWrongClient: adaptRate(requester, raw.lessWrongClient),
    siteClient: adaptRate(requester, raw.siteClient)
  };
}
