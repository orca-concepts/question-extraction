import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { QxError, RateLimitError, MAX_SLEEP_MS } from './errors.js';
import { plausibleArxivId } from './arxiv.js';

// OpenAlex works endpoint. Documentation pages relied on (help.openalex.org,
// December 2026):
//   - api-entities/works/search-works   → title_and_abstract.search. Wrapped in
//     double quotes it is an exact-phrase match; UNQUOTED it matches works whose
//     title or abstract contain every word (implicit AND, stemmed, stop words
//     dropped) in any order and not necessarily adjacent. Phrase search is right
//     for the config's curated terms; keyword search (unquoted) is right for the
//     source step's multi-word queries, which rarely occur verbatim as a phrase.
//   - api-entities/works/filter-works    → from/to_publication_date, locations.source.id
//   - api-entities/works/work-object     → abstract_inverted_index, ids, locations
//   - how-to-use-the-api/get-lists-of-entities/paging → cursor paging, per_page,
//     and basic (page) paging; relevance_score sorting is NOT available with a
//     cursor, so a relevance-sorted keyword search uses page paging (page=1).
//   - how-to-use-the-api/get-lists-of-entities/sort-entities → sort=relevance_score:desc
//     (only meaningful alongside a .search filter)
//   - how-to-use-the-api/get-lists-of-entities/select-fields → select (top-level
//     fields, works with cursor paging; meta.next_cursor still returned)
//   - how-to-use-the-api/rate-limits-and-authentication → api_key param, 429 responses
// The arXiv repository's OpenAlex source id (https://openalex.org/sources/S4306400194).
export const OPENALEX_API_BASE = 'https://api.openalex.org/works';
export const OPENALEX_ARXIV_SOURCE_ID = 'S4306400194';

export const OPENALEX_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry on throttling (429), transient server errors (500/502/503/504), and —
// handled below — network errors and request timeouts, as the arXiv client does.
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 5;
// Each request is aborted after this long so a hung connection becomes a
// retryable timeout rather than hanging the run.
const REQUEST_TIMEOUT_MS = 60000;
// Lighter pages are less likely to time out: ask for 50 works at a time and only
// the fields workToCandidate reads. `select` takes top-level fields and works
// with cursor paging (help.openalex.org/.../select-fields and .../paging).
const OPENALEX_PER_PAGE = 50;
const OPENALEX_SELECT = [
  'id',
  'ids',
  'doi',
  'title',
  'display_name',
  'publication_date',
  'primary_location',
  'locations',
  'authorships',
  'abstract_inverted_index',
  'primary_topic',
  'topics'
].join(',');

function isTimeoutError(err) {
  return Boolean(err) && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

// A short reason for a thrown fetch failure, for logs and error messages.
function describeTransportError(err) {
  if (isTimeoutError(err)) return 'request timed out';
  return `network error (${(err && err.message) || err})`;
}

// Read the OpenAlex API key from the environment. The key is never logged.
export function getOpenAlexApiKey(env = process.env) {
  const key = env.OPENALEX_API_KEY;
  if (!key) {
    throw new QxError(
      'Missing required environment variable: OPENALEX_API_KEY (get a free key from OpenAlex; it is never logged).'
    );
  }
  return key;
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

// A rate-limited OpenAlex client: at most one request every `minIntervalMs`
// (200 ms by default), one connection at a time. On 429/503 it waits and retries
// the same request, honoring Retry-After or else backing off 30/60/120/240/480 s,
// up to `MAX_RETRIES` times. `fetchImpl`, `now` and `sleep` are injectable so
// tests drive a fake clock with no real network. The api key is sent as a query
// parameter and never logged.
export function createOpenAlexClient({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  minIntervalMs = 200,
  timeoutMs = REQUEST_TIMEOUT_MS,
  maxRetries = MAX_RETRIES,
  // A wait longer than this is not sat out (point 5): OpenAlex's daily allowance
  // comes back with a Retry-After of many hours, which we must never sleep through.
  maxWaitMs = MAX_SLEEP_MS,
  apiKey,
  userAgent = OPENALEX_USER_AGENT,
  base = OPENALEX_API_BASE,
  // Where to save answers (step 8): the same http/ cache the requester uses, keyed by
  // a hash of the api-key-free URL so a resumed search does not ask everything again.
  cacheDir = null,
  refresh = false,
  // The shared run state (point 5): once the daily allowance runs out, `exhausted` is
  // set and every later LIVE request fails cheaply — but a saved answer is still served
  // first (point 1), so a limit never stops the reading of a cached answer.
  oaState = null,
  logger = console
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  // A missing apiKey is NOT an error: the client then serves only saved answers from the
  // cache and refuses any live request cheaply (point 1, "with no key, saved OpenAlex
  // answers are still used"). `hasKey` lets the caller see it has no key.
  const hasKey = Boolean(apiKey);
  let chain = Promise.resolve();
  let lastRequestAt = -Infinity;

  // Mark the whole run's OpenAlex as used up (point 5), logging the one allowance line.
  const markExhausted = (reason, resetAtMs) => {
    if (oaState && !oaState.exhausted) {
      oaState.exhausted = true;
      oaState.resetAtMs = resetAtMs || null;
      oaState.reason = reason;
      logger.log(`discover: ${reason} No more OpenAlex this run; the next run asks only for what is left.`);
    }
  };

  const cacheKeyPath = (url) => {
    const clean = url.replace(/([?&])api_key=[^&]*/i, (_m, sep) => (sep === '?' ? '?' : '')).replace(/[?&]$/, '');
    return join(cacheDir, 'http', `oa-${createHash('sha1').update(clean).digest('hex')}.json`);
  };
  const readCache = (url) => {
    if (!cacheDir) return null;
    try {
      const p = cacheKeyPath(url);
      return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).json : null;
    } catch {
      return null;
    }
  };
  const writeCache = (url, json) => {
    if (!cacheDir) return;
    try {
      const p = cacheKeyPath(url);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, JSON.stringify({ url: url.replace(/([?&])api_key=[^&]*/i, '$1api_key=REMOVED'), json }));
    } catch {
      /* ignore cache write errors */
    }
  };

  // Serialize requests behind the rate limit and single-connection guarantee. A
  // 429/5xx response, a network error, or a timeout waits out the backoff and
  // retries, up to MAX_RETRIES times. Answers are cached under cacheDir/http (step 8).
  function scheduleJson(url) {
    // A saved answer ALWAYS counts (point 1): the cache is read before any limit, pause
    // or missing-key gate, so a used-up allowance never stops the reading of a cached
    // answer.
    if (!refresh) {
      const hit = readCache(url);
      if (hit) return Promise.resolve(hit);
    }
    // Only a cache MISS is gated. Once the allowance is used up, or there is no key, a
    // live request fails cheaply.
    if (oaState && oaState.exhausted) {
      return Promise.reject(new QxError('OpenAlex skipped (today’s allowance was used up earlier this run).'));
    }
    if (!hasKey) {
      return Promise.reject(new QxError('OpenAlex skipped (OPENALEX_API_KEY not set); saved answers were still used.'));
    }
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
        if (!caught && res.ok) {
          const json = await res.json();
          writeCache(url, json);
          return json;
        }

        const status = caught ? null : res.status;
        const retryable = caught != null || RETRYABLE_STATUSES.has(status);
        const reason = caught ? describeTransportError(caught) : `returned HTTP ${status}`;

        if (retryable && retries < maxRetries) {
          const seconds = (caught ? null : retryAfterSeconds(res)) ?? 30 * 2 ** retries;
          // The daily allowance comes back with a Retry-After of hours; never sleep it
          // off (point 5). Mark the run exhausted and throw so the caller stops asking.
          if (seconds * 1000 > maxWaitMs) {
            markExhausted(`OpenAlex's daily allowance is used up (asked to wait ${seconds} s).`, now() + seconds * 1000);
            throw new RateLimitError('OpenAlex', seconds, { resetAtMs: now() + seconds * 1000 });
          }
          retries += 1;
          logger.log(`OpenAlex ${reason}; waiting ${seconds} s before retrying.`);
          await sleep(seconds * 1000);
          continue;
        }
        if (retryable) {
          throw new QxError(
            caught
              ? `OpenAlex request failed (${describeTransportError(caught)}) after ${maxRetries} retries.`
              : `OpenAlex request failed with HTTP ${status} after ${maxRetries} retries.`
          );
        }
        throw new QxError(`OpenAlex request failed with HTTP ${status}.`);
      }
    });
    chain = task.then(
      () => {},
      () => {}
    );
    return task;
  }

  // One page of a works search for a filter value. `select` keeps the payload
  // small (only the fields workToCandidate reads). By default it uses cursor
  // paging (`cursor`, default '*'); pass `page` (and optionally `sort`) to use
  // basic page paging instead, which is required for relevance_score sorting
  // (help.openalex.org .../paging).
  function searchPage(filterValue, { cursor, page, perPage = OPENALEX_PER_PAGE, sort } = {}) {
    const params = new URLSearchParams({
      filter: filterValue,
      select: OPENALEX_SELECT,
      per_page: String(perPage)
    });
    if (sort) params.set('sort', sort);
    if (page != null) params.set('page', String(page));
    else params.set('cursor', cursor || '*');
    params.set('api_key', apiKey);
    return scheduleJson(`${base}?${params.toString()}`);
  }

  return { request: scheduleJson, searchPage, hasKey };
}

// The works filter for one term: tied to the arXiv source, within the date
// window, with the term matched across title and abstract. `mode` picks how the
// term is matched: 'phrase' (default) wraps it in quotes for an exact-phrase
// match (the config's curated terms); 'keyword' leaves it unquoted so every word
// must appear but not as one phrase (the source step's multi-word queries). See
// the search-works note at the top of this file.
// `arxivOnly` (default true) keeps today's behaviour: the works are tied to the
// arXiv source. Phase V route 2 (docs/MISSING_SOURCES.md V3) passes false to run
// the same terms WITHOUT the arXiv restriction, keeping the date window and (in the
// caller) the field filter and required_terms. The default-true means the existing
// search sends exactly the same requests as before.
export function buildWorksFilter({ term, from, to, mode = 'phrase', arxivOnly = true }) {
  const parts = [];
  if (arxivOnly) parts.push(`locations.source.id:${OPENALEX_ARXIV_SOURCE_ID}`);
  if (from) parts.push(`from_publication_date:${from}`);
  if (to) parts.push(`to_publication_date:${to}`);
  parts.push(`title_and_abstract.search:${mode === 'keyword' ? term : `"${term}"`}`);
  return parts.join(',');
}

// Rebuild the plaintext abstract from OpenAlex's abstract_inverted_index, which
// maps each word to the list of positions at which it appears.
export function rebuildAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return null;
  const slots = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const pos of positions) slots[pos] = word;
  }
  const text = [...slots].filter((w) => w !== undefined).join(' ').trim();
  return text || null;
}

// Extract a bare arXiv id (any version suffix dropped), handling new-style
// (2501.16496) and old-style (hep-th/9901001, math.AG/0309136) ids, from a URL,
// an arXiv DOI (10.48550/arXiv.<id>), or a plain id string.
export function extractArxivId(value) {
  if (!value) return null;
  const s = String(value);
  const idPattern = '([a-z-]+(?:\\.[A-Za-z-]+)?\\/\\d{7}|\\d{4}\\.\\d{4,5})';
  const patterns = [
    new RegExp(`10\\.48550\\/arxiv\\.${idPattern}`, 'i'),
    new RegExp(`arxiv\\.org\\/(?:abs|pdf)\\/${idPattern}`, 'i'),
    new RegExp(`^(?:arxiv:)?${idPattern}(?:v\\d+)?$`, 'i')
  ];
  for (const re of patterns) {
    const m = s.match(re);
    // An impossible id (e.g. "2023.00039") is not an arXiv id at all (point 1).
    if (m) return plausibleArxivId(m[1]);
  }
  return null;
}

// How many values OpenAlex allows in one OR filter list (help.openalex.org
// filter-works: "up to 50 values"). openAlexByDois chunks by this.
export const OPENALEX_MAX_OR = 50;

// Look up many works by DOI at once (Phase V, point 4): `filter=doi:a|b|c`, up to
// OPENALEX_MAX_OR per request, returning general work records (abstracts included).
// A DOI containing a comma or a pipe is left out, since it would break the OR filter
// and lose the other 49 of its batch; a batch that still gets HTTP 400 is split in half
// down to one DOI, and the one bad DOI dropped (0). Other failures (a rate-limit
// refusal, say) propagate so the caller can stop.
export async function openAlexByDois(client, dois) {
  const clean = [
    ...new Set(
      (dois || [])
        .map((d) => String(d || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim())
        .filter(Boolean)
        .filter((d) => !/[,|]/.test(d))
    )
  ];
  const out = [];
  const tryChunk = async (chunk) => {
    if (!chunk.length) return;
    let page;
    try {
      page = await client.searchPage(`doi:${chunk.join('|')}`, { page: 1, perPage: chunk.length });
    } catch (err) {
      if (/HTTP 400/.test(err.message || '') && chunk.length > 1) {
        const mid = Math.floor(chunk.length / 2);
        await tryChunk(chunk.slice(0, mid));
        await tryChunk(chunk.slice(mid));
        return;
      }
      if (/HTTP 400/.test(err.message || '')) return; // a single bad DOI → drop it
      throw err;
    }
    for (const w of (page && page.results) || []) out.push(workToWorkRecord(w));
  };
  for (let i = 0; i < clean.length; i += OPENALEX_MAX_OR) {
    await tryChunk(clean.slice(i, i + OPENALEX_MAX_OR));
  }
  return out;
}

// Find a recoverable arXiv id for an OpenAlex work: from ids.arxiv, the arXiv
// DOI, or any arxiv.org location URL. Returns null if none is present.
export function arxivIdFromWork(work) {
  const candidates = [];
  if (work.ids && work.ids.arxiv) candidates.push(work.ids.arxiv);
  if (work.doi) candidates.push(work.doi);
  const locations = [work.primary_location, ...(work.locations || [])].filter(Boolean);
  for (const loc of locations) {
    if (loc.landing_page_url) candidates.push(loc.landing_page_url);
    if (loc.pdf_url) candidates.push(loc.pdf_url);
  }
  for (const candidate of candidates) {
    const id = extractArxivId(candidate);
    if (id) return id;
  }
  return null;
}

// Map an OpenAlex work to a candidate with the same shape arXiv candidates have,
// or null when no arXiv id can be recovered.
export function workToCandidate(work) {
  const arxivId = arxivIdFromWork(work);
  if (!arxivId) return null;
  const authors = (work.authorships || [])
    .map((a) => a.author && a.author.display_name)
    .filter(Boolean);
  return {
    arxiv_id: arxivId,
    title: work.title ?? work.display_name ?? null,
    abstract: rebuildAbstract(work.abstract_inverted_index),
    authors,
    published: work.publication_date || null,
    primary_category: null,
    url: `https://arxiv.org/abs/${arxivId}`,
    found_via: 'openalex'
  };
}

// Map an OpenAlex work to a general work record that does NOT require an arXiv id
// (Phase V route 2, the no-arXiv-restriction search). Keeps the arXiv id when there
// is one, plus the DOI, OpenReview id, venue and a best landing URL.
export function workToWorkRecord(work) {
  const arxivId = arxivIdFromWork(work);
  const authors = (work.authorships || [])
    .map((a) => a.author && a.author.display_name)
    .filter(Boolean);
  const doi = work.doi ? String(work.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') : null;
  const source = work.primary_location && work.primary_location.source;
  const venue = source && source.display_name ? source.display_name : null;
  // An OpenReview id sometimes appears in a landing URL (openreview.net/forum?id=…).
  let openreviewId = null;
  const locs = [work.primary_location, ...(work.locations || [])].filter(Boolean);
  for (const loc of locs) {
    const u = loc.landing_page_url || '';
    const m = /openreview\.net\/forum\?id=([A-Za-z0-9_-]+)/.exec(u);
    if (m) {
      openreviewId = m[1];
      break;
    }
  }
  const url =
    (work.primary_location && work.primary_location.landing_page_url) ||
    (arxivId ? `https://arxiv.org/abs/${arxivId}` : null) ||
    (doi ? `https://doi.org/${doi}` : null);
  return {
    openalex_id: work.id || null,
    arxiv_id: arxivId,
    doi,
    openreview_id: openreviewId,
    title: work.title ?? work.display_name ?? null,
    abstract: rebuildAbstract(work.abstract_inverted_index),
    authors,
    published: work.publication_date || null,
    venue,
    url,
    found_via: 'openalex'
  };
}

// A second source for forward citations (V4, step 4), for a work Semantic Scholar did
// not answer: find the work by its arXiv DOI (10.48550/arxiv.<id>), then page through
// everything that cites it since `from`, with abstracts. Returns { found, works }.
export async function openAlexForwardCites(client, { arxivId, from, to }) {
  const look = await client.searchPage(`doi:10.48550/arxiv.${String(arxivId).replace(/v\d+$/i, '')}`, { page: 1, perPage: 1 });
  const work = (look && look.results && look.results[0]) || null;
  if (!work || !work.id) return { found: false, works: [] };
  const wid = String(work.id).split('/').pop();
  const parts = [`cites:${wid}`];
  if (from) parts.push(`from_publication_date:${from}`);
  if (to) parts.push(`to_publication_date:${to}`);
  const filter = parts.join(',');
  const works = [];
  let cursor = '*';
  for (;;) {
    const page = await client.searchPage(filter, { cursor });
    const results = (page && page.results) || [];
    for (const w of results) works.push(workToWorkRecord(w));
    cursor = page && page.meta ? page.meta.next_cursor : null;
    if (!cursor || !results.length) break;
  }
  return { found: true, works };
}

// Find a work by its title (step 3): a title search, returning the best match as a
// work record, or null. The caller accepts it only when the titles match exactly.
export async function openAlexTitleMatch(client, title) {
  const filter = `title.search:${String(title).replace(/[,:]/g, ' ')}`;
  const page = await client.searchPage(filter, { page: 1, perPage: 1, sort: 'relevance_score:desc' });
  const work = page && page.results && page.results[0];
  return work ? workToWorkRecord(work) : null;
}

// The last path segment of an OpenAlex field id, so "https://openalex.org/fields/17",
// "fields/17" and "17" all compare equal.
export function normalizeFieldId(id) {
  return String(id).trim().split('/').pop().toLowerCase();
}

// Whether a work belongs to one of the configured OpenAlex fields. A work with no
// topics is kept (OpenAlex assigns no topic to about 10% of works, and
// `topics.field.id` cannot be OR-combined with a null to catch them in the query;
// see help.openalex.org filter docs). `fields` is normalized ids.
export function workInFields(work, fields) {
  if (!fields || fields.size === 0) return true;
  const topics = [work.primary_topic, ...(work.topics || [])].filter(Boolean);
  if (topics.length === 0) return true; // no topic → keep
  return topics.some((t) => t.field && fields.has(normalizeFieldId(t.field.id)));
}

// Search one term. Returns the mapped candidates plus how many works were seen,
// how many were skipped for lacking an arXiv id, and how many were skipped for
// being outside the configured OpenAlex fields. `fields` is a list of field ids
// (empty or absent = no field filter).
//
// `mode: 'phrase'` (default) pages through every matching work via the cursor.
// `mode: 'keyword'` matches each word rather than the exact phrase and returns
// only the first page — at most 50 works, sorted by relevance — rather than
// paging through everything (the source step wants the best few, not all).
export async function openAlexSearchTerm(
  client,
  { term, from, to, perPage = OPENALEX_PER_PAGE, fields = [], mode = 'phrase', arxivOnly = true }
) {
  const filterValue = buildWorksFilter({ term, from, to, mode, arxivOnly });
  const fieldSet = new Set((fields || []).map(normalizeFieldId));
  const entries = [];
  let found = 0;
  let skippedNoId = 0;
  let skippedOffField = 0;

  const collect = (results) => {
    for (const work of results) {
      found += 1;
      // With the arXiv restriction (today's behaviour), a work without a
      // recoverable arXiv id is skipped, then the field filter is applied — exactly
      // as before. Without the restriction (Phase V route 2), every in-field work is
      // kept as a general work record.
      if (arxivOnly) {
        const candidate = workToCandidate(work);
        if (!candidate) {
          skippedNoId += 1;
          continue;
        }
        if (!workInFields(work, fieldSet)) {
          skippedOffField += 1;
          continue;
        }
        entries.push(candidate);
      } else {
        if (!workInFields(work, fieldSet)) {
          skippedOffField += 1;
          continue;
        }
        entries.push(workToWorkRecord(work));
      }
    }
  };

  if (mode === 'keyword') {
    const page = await client.searchPage(filterValue, {
      page: 1,
      perPage: Math.min(perPage, OPENALEX_PER_PAGE),
      sort: 'relevance_score:desc'
    });
    collect((page && page.results) || []);
    return { entries, found, skippedNoId, skippedOffField };
  }

  let cursor = '*';
  for (;;) {
    const page = await client.searchPage(filterValue, { cursor, perPage });
    const results = (page && page.results) || [];
    collect(results);
    cursor = page && page.meta ? page.meta.next_cursor : null;
    if (!cursor || results.length === 0) break;
  }
  return { entries, found, skippedNoId, skippedOffField };
}
