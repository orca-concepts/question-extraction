import { QxError, RateLimitError, MAX_SLEEP_MS } from './errors.js';

export const ARXIV_API_BASE = 'https://export.arxiv.org/api/query';

// Phase V (point 1): whether an arXiv id *can* exist, so an impossible id read from a
// bibliography or a service (e.g. "9868.2011", "2023.00039", "2297.8555") is dropped
// rather than asked for. New scheme: YYMM with a month 01–12, from 0704 (April 2007)
// up to the current month, four digits after the point up to 1412 and five from 1501.
// Old scheme: a subject class (optionally with a .SC) then a slash and seven digits,
// e.g. hep-th/9901001. A version suffix (v2) is allowed. `now` is injectable so tests
// are not tied to the real date.
export function isPlausibleArxivId(id, now = new Date()) {
  if (!id) return false;
  const s = String(id).trim().replace(/^arxiv:/i, '').replace(/v\d+$/i, '');
  // Old scheme: archive(.SC)/YYMMNNN.
  if (/^[a-z-]+(?:\.[a-z-]+)?\/\d{7}$/i.test(s)) {
    const digits = s.split('/')[1];
    const mm = Number(digits.slice(2, 4));
    return mm >= 1 && mm <= 12;
  }
  // New scheme: YYMM.NNNN(N).
  const m = /^(\d{2})(\d{2})\.(\d{4,5})$/.exec(s);
  if (!m) return false;
  const yy = Number(m[1]);
  const mm = Number(m[2]);
  const seqLen = m[3].length;
  if (mm < 1 || mm > 12) return false;
  const yymm = yy * 100 + mm;
  if (yymm <= 1412 && seqLen !== 4) return false; // four digits up to Dec 2014
  if (yymm >= 1501 && seqLen !== 5) return false; // five digits from Jan 2015
  const year = 2000 + yy;
  if (year < 2007 || (year === 2007 && mm < 4)) return false; // no earlier than 0704
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  if (year > nowYear || (year === nowYear && mm > nowMonth)) return false; // not the future
  return true;
}

// The bare, plausible arXiv id (version suffix dropped), or null when the value is
// not a possible id. Case is preserved (callers lower-case where they need to).
export function plausibleArxivId(id, now = new Date()) {
  if (!id) return null;
  const bare = String(id).trim().replace(/^arxiv:/i, '').replace(/v\d+$/i, '');
  return isPlausibleArxivId(bare, now) ? bare : null;
}

// A descriptive User-Agent, as arXiv's API terms ask for. Names the tool and the
// repository so arXiv can contact the operator if a run misbehaves.
export const ARXIV_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry on throttling (429), transient server errors (500/502/503/504), and —
// handled below — network errors and request timeouts. All mean "wait and retry".
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 5;
// Each request is aborted after this long so a hung connection becomes a
// retryable timeout rather than hanging the run.
const REQUEST_TIMEOUT_MS = 60000;

function isTimeoutError(err) {
  return Boolean(err) && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

// A short reason for a thrown fetch failure, for logs and error messages.
function describeTransportError(err) {
  if (isTimeoutError(err)) return 'request timed out';
  return `network error (${(err && err.message) || err})`;
}

// Read a response header, tolerating both a Headers object and a plain object.
function getHeader(res, name) {
  const headers = res.headers;
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  return headers[name] ?? headers[name.toLowerCase()] ?? null;
}

// The Retry-After value in whole seconds, or null if absent or not a number.
function retryAfterSeconds(res) {
  const raw = getHeader(res, 'retry-after');
  if (raw == null) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

// A rate-limited arXiv client: at most one request every `minIntervalMs` (3s by
// default), and only one connection at a time (requests are serialized through a
// promise chain). On a 429 or 503 it waits and retries the same request, honoring
// a Retry-After header or else backing off 30/60/120/240/480 s, up to
// `MAX_RETRIES` retries. `fetchImpl`, `now` and `sleep` are injectable so tests
// drive a fake clock with no real network.
export function createArxivClient({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  minIntervalMs = 3000,
  timeoutMs = REQUEST_TIMEOUT_MS,
  maxRetries = MAX_RETRIES,
  // A wait longer than this is not sat out (point 5): the client throws a
  // RateLimitError so the caller stops asking rather than sleeping for hours.
  maxWaitMs = MAX_SLEEP_MS,
  userAgent = ARXIV_USER_AGENT,
  base = ARXIV_API_BASE,
  logger = console
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  let chain = Promise.resolve();
  let lastRequestAt = -Infinity;

  // Serialize `fn` behind the rate limit and the single-connection guarantee:
  // every attempt (including a retry) waits out the interval, marks the time,
  // and runs `fn`; the body is read before the next request is allowed to start.
  // A 429/5xx response, a network error, or a timeout waits out the backoff and
  // retries, up to MAX_RETRIES times.
  function schedule(url, read) {
    const task = chain.then(async () => {
      let retries = 0;
      for (;;) {
        const wait = minIntervalMs - (now() - lastRequestAt);
        if (wait > 0) await sleep(wait);
        lastRequestAt = now();

        let res = null;
        let caught = null;
        try {
          res = await fetchImpl(url, {
            headers: { 'User-Agent': userAgent },
            signal: AbortSignal.timeout(timeoutMs)
          });
        } catch (err) {
          caught = err;
        }
        if (!caught && res.ok) return read(res);

        const status = caught ? null : res.status;
        const retryable = caught != null || RETRYABLE_STATUSES.has(status);
        const reason = caught ? describeTransportError(caught) : `returned HTTP ${status}`;

        if (retryable && retries < maxRetries) {
          // Honor Retry-After if present, else back off 30, 60, 120, 240, 480 s.
          const seconds = (caught ? null : retryAfterSeconds(res)) ?? 30 * 2 ** retries;
          // A wait longer than maxWaitMs is not sat out (point 5).
          if (seconds * 1000 > maxWaitMs) {
            throw new RateLimitError('arXiv', seconds, { resetAtMs: now() + seconds * 1000 });
          }
          retries += 1;
          logger.log(`arXiv ${reason}; waiting ${seconds} s before retrying.`);
          await sleep(seconds * 1000);
          continue;
        }
        if (retryable) {
          throw new QxError(
            caught
              ? `arXiv request failed (${describeTransportError(caught)}) after ${maxRetries} retries.`
              : `arXiv request failed with HTTP ${status} after ${maxRetries} retries.`
          );
        }
        throw new QxError(`arXiv request failed with HTTP ${status}.`);
      }
    });
    // Keep the chain alive even if this request rejects, so later ones still run.
    chain = task.then(
      () => {},
      () => {}
    );
    return task;
  }

  // Fetch one URL as text (feeds, HTML), waiting out the rate limit.
  function request(url) {
    return schedule(url, (res) => res.text());
  }

  // Fetch one URL as bytes (PDFs), waiting out the rate limit.
  function requestBytes(url) {
    return schedule(url, async (res) => new Uint8Array(await res.arrayBuffer()));
  }

  // One page of a search, returning the parsed feed.
  async function searchPage(searchQuery, { start = 0, pageSize = 100 } = {}) {
    const params = new URLSearchParams({
      search_query: searchQuery,
      start: String(start),
      max_results: String(pageSize),
      sortBy: 'submittedDate',
      sortOrder: 'ascending'
    });
    const xml = await request(`${base}?${params.toString()}`);
    return parseAtomFeed(xml);
  }

  return { request, requestBytes, searchPage };
}

export const ARXIV_HTML_BASE = 'https://arxiv.org/html';
export const ARXIV_PDF_BASE = 'https://export.arxiv.org/pdf';

// Build the arXiv search_query value for one term within the given categories
// and date window. Not URL-encoded (searchPage encodes it).
export function buildSearchQuery({ categories, term, from, to }) {
  const cats = categories.map((c) => `cat:${c}`).join(' OR ');
  const parts = [`(${cats})`, `all:"${term}"`];
  if (from && to) {
    parts.push(`submittedDate:[${toArxivDate(from, '0000')} TO ${toArxivDate(to, '2359')}]`);
  }
  return parts.join(' AND ');
}

// "2025-01-01" + "0000" -> "202501010000" (arXiv's submittedDate format).
function toArxivDate(isoDate, time) {
  return isoDate.replaceAll('-', '') + time;
}

// Look up one arXiv paper's metadata by id, for a hand-listed source that gives
// only an id (Phase R4). Returns a parsed entry ({ arxiv_id, title, abstract,
// authors, published, primary_category, url }) or null when arXiv returns none.
export async function arxivMetaById(client, arxivId) {
  const bare = String(arxivId).replace(/v\d+$/, '');
  const url = `${ARXIV_API_BASE}?${new URLSearchParams({ id_list: bare }).toString()}`;
  const xml = await client.request(url);
  const { entries } = parseAtomFeed(xml);
  return entries[0] || null;
}

// Look up many arXiv papers at once (Phase V, B2): one request with a
// comma-separated id_list (arXiv allows up to ~100 ids per call), returning the
// parsed entries. Impossible ids are dropped first (point 1) and version suffixes
// removed. Chunks of `chunkSize`.
//
// A chunk that comes back HTTP 400 (one bad id among the hundred) is split in half,
// down to a single id, and the one bad id is left out — the rest of the chunk still
// loads (point 2). A chunk that fails another way (a timeout, say) keeps every chunk
// already read and goes on to the next; a very long rate-limit wait stops arXiv for
// this run, again keeping what was read. Prints progress about once a minute (point 7).
export async function arxivMetaByIds(client, arxivIds, { chunkSize = 100, logger = console, now = () => Date.now() } = {}) {
  const bare = [...new Set(arxivIds.map((id) => plausibleArxivId(id)).filter(Boolean))];
  const out = [];
  if (!bare.length) return out;

  const chunks = [];
  for (let i = 0; i < bare.length; i += chunkSize) chunks.push(bare.slice(i, i + chunkSize));

  // Split a chunk in half on HTTP 400 down to one id, dropping the bad one.
  const fetchChunk = async (ids) => {
    try {
      const url = `${ARXIV_API_BASE}?${new URLSearchParams({ id_list: ids.join(','), max_results: String(ids.length) }).toString()}`;
      return parseAtomFeed(await client.request(url)).entries;
    } catch (err) {
      if (/HTTP 400/.test(err.message || '')) {
        if (ids.length === 1) {
          logger.log(`arXiv: dropped one id with no metadata (${ids[0]}).`);
          return [];
        }
        const mid = Math.floor(ids.length / 2);
        return [...(await fetchChunk(ids.slice(0, mid))), ...(await fetchChunk(ids.slice(mid)))];
      }
      throw err; // another failure — handled per chunk below
    }
  };

  const perReqMs = 3000; // one request every three seconds (the client's rate limit)
  const etaS = Math.round((chunks.length * perReqMs) / 1000);
  logger.log(`arXiv abstracts: ${bare.length} id(s) in ${chunks.length} batch(es), about ${Math.max(1, Math.round(etaS / 60))} min at this rate.`);
  const start = now();
  let lastLog = start;
  let done = 0;
  for (const chunk of chunks) {
    try {
      out.push(...(await fetchChunk(chunk)));
    } catch (err) {
      if (err && err.rateLimited) {
        logger.log(`arXiv abstracts: ${err.message} Stopping arXiv for this run (${done}/${chunks.length} batches done).`);
        break;
      }
      logger.log(`arXiv abstracts: a batch failed (${err.message}); keeping the others and going on.`);
    }
    done += 1;
    const t = now();
    if (t - lastLog >= 60000 && done < chunks.length) {
      lastLog = t;
      logger.log(`arXiv abstracts: ${done}/${chunks.length} batches, ${out.length} abstract(s) so far.`);
    }
  }
  return out;
}

// Search one term across all its pages, returning its entries in order.
export async function searchTerm(client, { categories, term, from, to, pageSize = 100 }) {
  const query = buildSearchQuery({ categories, term, from, to });
  const entries = [];
  let start = 0;
  for (;;) {
    const { totalResults, entries: page } = await client.searchPage(query, { start, pageSize });
    entries.push(...page);
    start += page.length;
    if (page.length === 0 || start >= totalResults) break;
  }
  return entries;
}

// Search every term across all pages, merging and de-duplicating by arXiv id.
// Returns the list of unique candidate entries.
export async function searchAllTerms(
  client,
  { categories, terms, from, to, pageSize = 100 }
) {
  const byId = new Map();
  for (const term of terms) {
    const entries = await searchTerm(client, { categories, term, from, to, pageSize });
    for (const entry of entries) {
      if (!byId.has(entry.arxiv_id)) byId.set(entry.arxiv_id, entry);
    }
  }
  return [...byId.values()];
}

const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'"
};

function decode(text) {
  return text
    .replace(/&amp;|&lt;|&gt;|&quot;|&apos;|&#39;/g, (m) => ENTITIES[m])
    .replace(/\s+/g, ' ')
    .trim();
}

function firstTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return m ? decode(m[1]) : null;
}

// Parse an arXiv Atom feed into { totalResults, entries: [...] }. A small regex
// parser is enough for arXiv's stable, flat feed; it avoids an XML dependency.
export function parseAtomFeed(xml) {
  const totalMatch = xml.match(/<opensearch:totalResults[^>]*>(\d+)<\/opensearch:totalResults>/);
  const totalResults = totalMatch ? Number(totalMatch[1]) : 0;

  const entries = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRe.exec(xml)) !== null) {
    const body = m[1];
    const idUrl = firstTag(body, 'id') || '';
    const absMatch = idUrl.match(/arxiv\.org\/abs\/(.+)$/);
    const rawId = absMatch ? absMatch[1] : idUrl;
    const arxivId = rawId.replace(/v\d+$/, '');

    const authors = [];
    const authorRe = /<author>\s*<name>([\s\S]*?)<\/name>/g;
    let a;
    while ((a = authorRe.exec(body)) !== null) authors.push(decode(a[1]));

    const catMatch = body.match(/<arxiv:primary_category[^>]*term="([^"]+)"/);

    entries.push({
      arxiv_id: arxivId,
      title: firstTag(body, 'title'),
      abstract: firstTag(body, 'summary'),
      authors,
      published: (firstTag(body, 'published') || '').slice(0, 10),
      primary_category: catMatch ? catMatch[1] : null,
      url: `https://arxiv.org/abs/${arxivId}`
    });
  }
  return { totalResults, entries };
}
