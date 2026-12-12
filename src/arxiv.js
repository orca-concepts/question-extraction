import { QxError } from './errors.js';

export const ARXIV_API_BASE = 'https://export.arxiv.org/api/query';

// A descriptive User-Agent, as arXiv's API terms ask for. Names the tool and the
// repository so arXiv can contact the operator if a run misbehaves.
export const ARXIV_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A rate-limited arXiv client: at most one request every `minIntervalMs` (3s by
// default), and only one connection at a time (requests are serialized through a
// promise chain). `fetchImpl`, `now` and `sleep` are injectable so tests drive a
// fake clock with no real network.
export function createArxivClient({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  minIntervalMs = 3000,
  userAgent = ARXIV_USER_AGENT,
  base = ARXIV_API_BASE
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  let chain = Promise.resolve();
  let lastRequestAt = -Infinity;

  // Serialize `fn` behind the rate limit and the single-connection guarantee:
  // wait out the interval, mark the time, run `fn`, and read its body before the
  // next request is allowed to start.
  function schedule(url, read) {
    const task = chain.then(async () => {
      const wait = minIntervalMs - (now() - lastRequestAt);
      if (wait > 0) await sleep(wait);
      lastRequestAt = now();
      const res = await fetchImpl(url, { headers: { 'User-Agent': userAgent } });
      if (!res.ok) {
        throw new QxError(`arXiv request failed with HTTP ${res.status}.`);
      }
      return read(res);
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

// Search every term across all pages, merging and de-duplicating by arXiv id.
// Returns the list of unique candidate entries.
export async function searchAllTerms(
  client,
  { categories, terms, from, to, pageSize = 100 }
) {
  const byId = new Map();
  for (const term of terms) {
    let start = 0;
    for (;;) {
      const { totalResults, entries } = await client.searchPage(
        buildSearchQuery({ categories, term, from, to }),
        { start, pageSize }
      );
      for (const entry of entries) {
        if (!byId.has(entry.arxiv_id)) byId.set(entry.arxiv_id, entry);
      }
      start += entries.length;
      if (entries.length === 0 || start >= totalResults) break;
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
