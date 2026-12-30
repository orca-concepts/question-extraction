import { QxError, RateLimitError, MAX_SLEEP_MS } from './errors.js';
import { plausibleArxivId } from './arxiv.js';
import { cleanTitle } from './discovery/merge.js';

// Phase V (docs/MISSING_SOURCES.md) V2, route 1: Semantic Scholar's Academic Graph
// API. Used two ways:
//   - backwards: a paper's references, already split into title, year, venue and
//     ids, to fill in reference titles that the raw bibliography could not read;
//   - forwards: the works that cite a paper, to find citing papers published since
//     the window start.
//
// Semantic Scholar needs no key, but its unauthenticated limit is shared, so 429s
// are expected. We send at most one request a second, back off on 429/5xx honoring
// Retry-After, and resume like the arXiv and OpenAlex clients. If S2_API_KEY is set
// it is sent as the documented `x-api-key` header and never logged.
//
// API reference (api.semanticscholar.org/api-docs, Academic Graph v1, Dec 2026):
//   GET /graph/v1/paper/{id}/references?fields=...&offset=&limit=   (paged)
//   GET /graph/v1/paper/{id}/citations?fields=...&offset=&limit=    (paged)
//   {id} may be an S2 paperId, "ARXIV:<id>", "DOI:<doi>", "URL:<url>", etc.
//   limit is at most 1000; offset + limit must stay at or below 10000.
export const S2_API_BASE = 'https://api.semanticscholar.org/graph/v1';
export const S2_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 5;
const REQUEST_TIMEOUT_MS = 60000;
const MAX_WINDOW = 10000; // offset + limit ceiling for references/citations
const PAGE_LIMIT = 1000;

export function getS2ApiKey(env = process.env) {
  return env.S2_API_KEY || null;
}

function isTimeoutError(err) {
  return Boolean(err) && (err.name === 'TimeoutError' || err.name === 'AbortError');
}
function describeTransportError(err) {
  if (isTimeoutError(err)) return 'request timed out';
  return `network error (${(err && err.message) || err})`;
}
function getHeader(res, name) {
  const headers = res.headers;
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  return headers[name] ?? headers[name.toLowerCase()] ?? null;
}
function retryAfterSeconds(res) {
  const raw = getHeader(res, 'retry-after');
  if (raw == null) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

// A rate-limited Semantic Scholar client: at most one request a second, one
// connection at a time, with 429/5xx and transport errors retried with backoff.
// The api key is sent as a header and never logged.
export function createS2Client({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  minIntervalMs = 1000,
  timeoutMs = REQUEST_TIMEOUT_MS,
  maxRetries = MAX_RETRIES,
  maxBackoffMs = Infinity,
  // A wait longer than this (the RAW Retry-After, before the maxBackoffMs cap) is not
  // sat out (point 5): the client throws so the caller stops asking.
  maxWaitMs = MAX_SLEEP_MS,
  // Circuit breaker (step 1): after `breakerFails` terminal failures in a row, or once
  // `maxTotalWaitMs` has been spent waiting in one run, every further request fails
  // immediately (the search moves on and comes back at the end). Off by default.
  breakerFails = Infinity,
  maxTotalWaitMs = Infinity,
  apiKey = null,
  userAgent = S2_USER_AGENT,
  base = S2_API_BASE,
  logger = console
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  let chain = Promise.resolve();
  let lastRequestAt = -Infinity;
  let consecutiveFails = 0;
  let totalWaitMs = 0;
  let circuitOpen = false;
  let everOpened = false;

  function scheduleJson(path, init = {}) {
    const url = path.startsWith('http') ? path : `${base}${path}`;
    const task = chain.then(async () => {
      if (circuitOpen) throw new QxError('Semantic Scholar paused (circuit open after repeated refusals).');
      let retries = 0;
      for (;;) {
        const wait = minIntervalMs - (now() - lastRequestAt);
        if (wait > 0) await sleep(wait);
        lastRequestAt = now();

        const headers = { 'User-Agent': userAgent, ...(init.headers || {}) };
        if (apiKey) headers['x-api-key'] = apiKey; // never logged
        let res = null;
        let caught = null;
        try {
          res = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
        } catch (err) {
          caught = err;
        }
        if (!caught && res.ok) {
          consecutiveFails = 0;
          return res.json();
        }

        const status = caught ? null : res.status;
        const retryable = caught != null || RETRYABLE_STATUSES.has(status);
        const reason = caught ? describeTransportError(caught) : `returned HTTP ${status}`;
        if (retryable && retries < maxRetries && totalWaitMs < maxTotalWaitMs) {
          // Keyless, the shared limit 429s hard; cap each wait (step 1/4) so one work
          // cannot stall the whole search.
          const raw = (caught ? null : retryAfterSeconds(res)) ?? 30 * 2 ** retries;
          // A very long requested wait is not sat out at all (point 5).
          if (raw * 1000 > maxWaitMs) {
            throw new RateLimitError('Semantic Scholar', raw, { resetAtMs: now() + raw * 1000 });
          }
          const seconds = Math.min(maxBackoffMs / 1000, raw);
          retries += 1;
          logger.log(`Semantic Scholar ${reason}; waiting ${seconds} s before retrying.`);
          await sleep(seconds * 1000);
          totalWaitMs += seconds * 1000;
          if (totalWaitMs >= maxTotalWaitMs) {
            circuitOpen = true;
            everOpened = true;
          } // spent the run's budget
          continue;
        }
        // Terminal failure: count it, and open the breaker after too many in a row.
        consecutiveFails += 1;
        if (consecutiveFails >= breakerFails) {
          circuitOpen = true;
          everOpened = true;
        }
        if (retryable) {
          throw new QxError(
            caught
              ? `Semantic Scholar request failed (${describeTransportError(caught)}) after ${retries} retries.`
              : `Semantic Scholar request failed with HTTP ${status} after ${retries} retries.`
          );
        }
        throw new QxError(`Semantic Scholar request failed with HTTP ${status}.`);
      }
    });
    chain = task.then(
      () => {},
      () => {}
    );
    return task;
  }

  return {
    request: scheduleJson,
    // The search opens the breaker during a pass, then resets the consecutive-failure
    // count to retry the skipped works at the end (the total-wait budget still holds).
    resetCircuit() {
      consecutiveFails = 0;
      if (totalWaitMs < maxTotalWaitMs) circuitOpen = false;
    },
    circuitState() {
      return { open: circuitOpen, everOpened, consecutiveFails, totalWaitMs };
    }
  };
}

// Whether an error is the circuit-open signal (so the caller marks the work "not
// asked" rather than "incomplete").
export function isCircuitOpen(err) {
  return Boolean(err) && /circuit open/i.test(err.message || '');
}

// Normalize an S2 externalIds / paper shape into our fields.
function mapPaper(p) {
  if (!p) return null;
  const ext = p.externalIds || {};
  return {
    s2_id: p.paperId || null,
    title: cleanTitle(p.title) || null,
    year: p.year ?? null,
    venue: p.venue || null,
    abstract: p.abstract || null,
    published: p.publicationDate || (p.year ? `${p.year}-01-01` : null),
    arxiv_id: plausibleArxivId(ext.ArXiv), // an impossible id is dropped (point 1)
    doi: ext.DOI ? String(ext.DOI).toLowerCase() : null
  };
}

// Page through a references or citations endpoint for one paper id, returning the
// mapped `citedPaper`/`citingPaper` objects. `which` is 'references' or
// 'citations'; `inner` the key to read on each row.
async function pageEdges(client, paperId, which, inner, fields, { pageLimit = PAGE_LIMIT, meta } = {}) {
  const out = [];
  let offset = 0;
  for (;;) {
    const limit = Math.min(pageLimit, MAX_WINDOW - offset);
    if (limit <= 0) break;
    const params = new URLSearchParams({ fields, offset: String(offset), limit: String(limit) });
    let data;
    try {
      data = await client.request(`/paper/${encodeURIComponent(paperId)}/${which}?${params.toString()}`);
    } catch (err) {
      // A later page that fails keeps the pages already read and marks the work
      // incomplete (step 1); only a first-page failure propagates.
      if (out.length) {
        if (meta) meta.incomplete = true;
        break;
      }
      throw err;
    }
    const rows = (data && data.data) || [];
    for (const row of rows) {
      const mapped = mapPaper(row[inner]);
      if (mapped) out.push(mapped);
    }
    if (data && data.next != null && rows.length > 0) offset = data.next;
    else break;
  }
  return out;
}

// A paper's references (backwards), split into title/year/venue/ids/abstract (V2,
// B1). `meta.incomplete` is set when a later page failed.
export async function s2References(client, paperId, { pageLimit, meta } = {}) {
  return pageEdges(client, paperId, 'references', 'citedPaper', 'title,year,venue,externalIds,abstract', { pageLimit, meta });
}

// The works that cite a paper (forwards), with their dates and abstracts (V2, B1).
export async function s2Citations(client, paperId, { pageLimit, meta } = {}) {
  return pageEdges(client, paperId, 'citations', 'citingPaper', 'title,year,venue,externalIds,publicationDate,abstract', { pageLimit, meta });
}

// Batch the citations and/or references of many papers at once with NESTED edge
// fields (step 1): one POST for ~`chunkSize` papers. The nested arrays are capped by
// Semantic Scholar, so each paper reports `citationsShort`/`referencesShort` when the
// array came back shorter than its count — the caller pages those few individually.
// Returns a Map from the input id to { s2_id, citations, references, citationCount,
// referenceCount, citationsShort, referencesShort } (null for an unmatched id).
export async function s2BatchEdges(client, ids, { chunkSize = 50, want = 'both' } = {}) {
  const parts = ['externalIds'];
  if (want === 'citations' || want === 'both') parts.push('citationCount', 'citations.title', 'citations.year', 'citations.venue', 'citations.externalIds', 'citations.publicationDate', 'citations.abstract');
  if (want === 'references' || want === 'both') parts.push('referenceCount', 'references.title', 'references.year', 'references.venue', 'references.externalIds', 'references.publicationDate', 'references.abstract');
  const fields = parts.join(',');
  const byInput = new Map();

  const store = (chunk, data) => {
    (Array.isArray(data) ? data : []).forEach((p, j) => {
      const inputId = chunk[j];
      if (!p) {
        byInput.set(inputId, null);
        return;
      }
      const citations = (p.citations || []).map(mapPaper).filter(Boolean);
      const references = (p.references || []).map(mapPaper).filter(Boolean);
      byInput.set(inputId, {
        s2_id: p.paperId || null,
        citations,
        references,
        citationCount: p.citationCount ?? null,
        referenceCount: p.referenceCount ?? null,
        citationsShort: p.citationCount != null && citations.length < p.citationCount,
        referencesShort: p.referenceCount != null && references.length < p.referenceCount
      });
    });
  };

  // Try one chunk; on a "too large" refusal (HTTP 400/413/414) split it in half, down
  // to a single paper. A throttling/other failure is re-thrown so the caller stops but
  // keeps the chunks already answered (1.3).
  const tryChunk = async (chunk) => {
    try {
      const data = await client.request(`/paper/batch?fields=${encodeURIComponent(fields)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: chunk })
      });
      store(chunk, data);
    } catch (err) {
      const tooLarge = /HTTP (400|413|414)/.test(err.message || '');
      if (tooLarge && chunk.length > 1) {
        const mid = Math.floor(chunk.length / 2);
        await tryChunk(chunk.slice(0, mid));
        await tryChunk(chunk.slice(mid));
        return;
      }
      throw err;
    }
  };

  try {
    for (let i = 0; i < ids.length; i += chunkSize) {
      await tryChunk(ids.slice(i, i + chunkSize));
    }
  } catch {
    // Throttling or the circuit opened mid-way: keep what was answered (1.3).
  }
  return byInput;
}

// Look up many papers at once (B2): POST /paper/batch with up to 500 ids
// ("ARXIV:<id>", "DOI:<doi>", or S2 ids), returning the mapped papers (abstracts
// included). Rows with no match come back null and are skipped.
export async function s2Batch(client, ids, { fields = 'title,year,venue,externalIds,publicationDate,abstract', chunkSize = 500 } = {}) {
  const out = [];
  let stop = false;
  // Try one chunk; on a "too large" refusal (HTTP 400/413/414) split it in half, down to
  // a single id, and leave out the bad one. A long rate-limit wait or the circuit opening
  // stops the whole batch (keeping what worked); any other ordinary failure (a 429 after
  // its last retry, say) skips just this chunk and goes on to the next (0).
  const tryChunk = async (chunk) => {
    if (stop || !chunk.length) return;
    let data;
    try {
      data = await client.request(`/paper/batch?fields=${encodeURIComponent(fields)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: chunk })
      });
    } catch (err) {
      if (err && (err.rateLimited || isCircuitOpen(err))) {
        stop = true;
        return;
      }
      const tooLarge = /HTTP (400|413|414)/.test(err.message || '');
      if (tooLarge && chunk.length > 1) {
        const mid = Math.floor(chunk.length / 2);
        await tryChunk(chunk.slice(0, mid));
        await tryChunk(chunk.slice(mid));
      }
      return; // a single id that 400s is dropped; any other failure skips this chunk
    }
    for (const p of data || []) {
      const mapped = mapPaper(p);
      if (mapped) out.push(mapped);
    }
  };
  for (let i = 0; i < ids.length && !stop; i += chunkSize) {
    await tryChunk(ids.slice(i, i + chunkSize));
  }
  return out;
}

// Match one title to its paper (B2): GET /paper/search/match?query=<title>. Returns
// the mapped best match, or null when there is none.
export async function s2SearchMatch(client, title, { fields = 'title,year,venue,externalIds,publicationDate,abstract' } = {}) {
  const params = new URLSearchParams({ query: title, fields });
  // A request error (429 / circuit open) propagates, so the caller can tell "not asked"
  // from "asked, no match" (1.5). A 404 from match means "no match".
  let data;
  try {
    data = await client.request(`/paper/search/match?${params.toString()}`);
  } catch (err) {
    if (/HTTP 404/.test(err.message || '')) return null;
    throw err;
  }
  const row = data && data.data && data.data[0];
  return row ? mapPaper(row) : null;
}

// Bulk search by venue and year (the computer-vision conferences, which CVF's own site
// refuses the tool's User-Agent for): GET /paper/search/bulk with a boolean `query` (the
// topic phrases joined with "|"), a comma-separated `venue` list, and `year=<from>-`,
// paging through `token` to the end. Returns mapped papers (abstracts included). A
// refusal (429 / circuit open) propagates so the caller records it as "ask again".
export async function s2BulkSearch(client, { query, venues = [], yearFrom, fields = 'title,abstract,externalIds,publicationDate,venue', max = 10000 } = {}) {
  const out = [];
  let token = null;
  for (;;) {
    const params = new URLSearchParams({ query, fields });
    if (venues.length) params.set('venue', venues.join(','));
    if (yearFrom) params.set('year', `${yearFrom}-`);
    if (token) params.set('token', token);
    const data = await client.request(`/paper/search/bulk?${params.toString()}`);
    const rows = (data && data.data) || [];
    for (const p of rows) {
      const m = mapPaper(p);
      if (m) out.push(m);
    }
    token = data && data.token;
    if (!token || !rows.length || out.length >= max) break;
  }
  return out;
}

// A Semantic Scholar paper id for one of our paper records: prefer the arXiv id,
// then the DOI. Returns null when neither is known.
export function s2PaperIdFor({ arxiv_id, doi, s2_id } = {}) {
  const aid = plausibleArxivId(arxiv_id); // never ask for an impossible id (point 1)
  if (aid) return `ARXIV:${aid}`;
  if (doi) return `DOI:${String(doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`;
  if (s2_id) return s2_id; // a bare Semantic Scholar paperId (for a title-matched work)
  return null;
}
