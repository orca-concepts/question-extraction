import { QxError } from './errors.js';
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

  function scheduleJson(path, init = {}) {
    const url = path.startsWith('http') ? path : `${base}${path}`;
    const task = chain.then(async () => {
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
        if (!caught && res.ok) return res.json();

        const status = caught ? null : res.status;
        const retryable = caught != null || RETRYABLE_STATUSES.has(status);
        const reason = caught ? describeTransportError(caught) : `returned HTTP ${status}`;
        if (retryable && retries < maxRetries) {
          // Keyless, the shared limit 429s hard; cap each wait (step 4: up to ~5 min,
          // then the caller moves on) so one work cannot stall the whole search.
          const seconds = Math.min(maxBackoffMs / 1000, (caught ? null : retryAfterSeconds(res)) ?? 30 * 2 ** retries);
          retries += 1;
          logger.log(`Semantic Scholar ${reason}; waiting ${seconds} s before retrying.`);
          await sleep(seconds * 1000);
          continue;
        }
        if (retryable) {
          throw new QxError(
            caught
              ? `Semantic Scholar request failed (${describeTransportError(caught)}) after ${maxRetries} retries.`
              : `Semantic Scholar request failed with HTTP ${status} after ${maxRetries} retries.`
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

  return { request: scheduleJson };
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
    arxiv_id: ext.ArXiv ? String(ext.ArXiv).replace(/v\d+$/i, '') : null,
    doi: ext.DOI ? String(ext.DOI).toLowerCase() : null
  };
}

// Page through a references or citations endpoint for one paper id, returning the
// mapped `citedPaper`/`citingPaper` objects. `which` is 'references' or
// 'citations'; `inner` the key to read on each row.
async function pageEdges(client, paperId, which, inner, fields, pageLimit = PAGE_LIMIT) {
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
      // A later page that fails keeps the pages already read and stops (the work is
      // then incomplete); only a first-page failure propagates (step 4).
      if (out.length) break;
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
// B1). Requesting `abstract` gives the reference text to judge by.
export async function s2References(client, paperId, { pageLimit } = {}) {
  return pageEdges(client, paperId, 'references', 'citedPaper', 'title,year,venue,externalIds,abstract', pageLimit);
}

// The works that cite a paper (forwards), with their dates and abstracts (V2, B1).
export async function s2Citations(client, paperId, { pageLimit } = {}) {
  return pageEdges(client, paperId, 'citations', 'citingPaper', 'title,year,venue,externalIds,publicationDate,abstract', pageLimit);
}

// Look up many papers at once (B2): POST /paper/batch with up to 500 ids
// ("ARXIV:<id>", "DOI:<doi>", or S2 ids), returning the mapped papers (abstracts
// included). Rows with no match come back null and are skipped.
export async function s2Batch(client, ids, { fields = 'title,year,venue,externalIds,publicationDate,abstract' } = {}) {
  const out = [];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const data = await client.request(`/paper/batch?fields=${encodeURIComponent(fields)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: chunk })
    });
    for (const p of data || []) {
      const mapped = mapPaper(p);
      if (mapped) out.push(mapped);
    }
  }
  return out;
}

// Match one title to its paper (B2): GET /paper/search/match?query=<title>. Returns
// the mapped best match, or null when there is none.
export async function s2SearchMatch(client, title, { fields = 'title,year,venue,externalIds,publicationDate,abstract' } = {}) {
  const params = new URLSearchParams({ query: title, fields });
  let data;
  try {
    data = await client.request(`/paper/search/match?${params.toString()}`);
  } catch {
    return null;
  }
  const row = data && data.data && data.data[0];
  return row ? mapPaper(row) : null;
}

// A Semantic Scholar paper id for one of our paper records: prefer the arXiv id,
// then the DOI. Returns null when neither is known.
export function s2PaperIdFor({ arxiv_id, doi } = {}) {
  if (arxiv_id) return `ARXIV:${String(arxiv_id).replace(/v\d+$/i, '')}`;
  if (doi) return `DOI:${String(doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`;
  return null;
}
