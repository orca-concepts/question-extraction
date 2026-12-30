import { createRateLimitedClient } from './discovery/http.js';

// Phase V (docs/MISSING_SOURCES.md) V4, route 3: LessWrong's documented public API
// (https://www.lesswrong.com/api). Confirmed December 28, 2026:
//   - /api/tag/<slug>?limit=100&page=<n> — Markdown; pages start at 0; a line
//     "Showing posts 1 to 100 of 178"; each post is a level-3 heading `### [title](url)`
//     (titles may themselves contain brackets, e.g. "[Linkpost] ...").
//   - /api/search?search=<words> — Markdown; results are a bulleted list, each
//     `- [title](url)` with a date.
//   - /api/post/<id> — a post's text (the article).
// The Alignment Forum shares the same posts (same url/id), so one record is kept per
// post. At most one request every two seconds, with the tool's User-Agent.
export const LESSWRONG_API_BASE = 'https://www.lesswrong.com/api';
export const LESSWRONG_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

const TAG_PAGE_SIZE = 100;
const SEARCH_PAGE_SIZE = 20;

export function createLessWrongClient({ fetchImpl, now, sleep, minIntervalMs = 2000, base = LESSWRONG_API_BASE, logger = console } = {}) {
  const client = createRateLimitedClient({
    fetchImpl,
    now,
    sleep,
    minIntervalMs,
    headers: { 'User-Agent': LESSWRONG_USER_AGENT },
    label: 'LessWrong',
    logger
  });
  return { ...client, base };
}

const DATE_RE = /(\d{4}-\d{2}-\d{2})[ T]\d{2}:\d{2}:\d{2}Z/;
// A markdown link whose TEXT may itself contain brackets ("[Linkpost] Title"), and
// whose URL may be RELATIVE ("/api/post/<id>") — the live LessWrong API gives
// relative post links, not absolute ones (item 2).
const LINK_RE = /\[(.+?)\]\((\/[^)\s]+|https?:\/\/[^)\s]+)\)/;
const LW_ORIGIN = 'https://www.lesswrong.com';

function resolveUrl(u) {
  return u.startsWith('/') ? LW_ORIGIN + u : u;
}

function postRecord(title, rawUrl, rest) {
  const url = resolveUrl(rawUrl);
  const dateMatch = rest ? rest.match(DATE_RE) : null;
  const published = dateMatch ? dateMatch[1] : null;
  let authors = [];
  if (dateMatch) {
    const line = (rest.split('\n').find((l) => DATE_RE.test(l)) || '');
    const before = line.slice(0, line.search(DATE_RE)).replace(/[|•·,[\]]+$/, '').replace(/[-*]\s*$/, '').trim();
    if (before && before.length < 120) authors = [before.replace(/\s{2,}/g, ' ')];
  }
  let linkOut = null;
  for (const m of (rest || '').matchAll(/\((https?:\/\/[^)]+)\)/g)) {
    if (!/lesswrong\.com|alignmentforum\.org/.test(m[1]) && m[1] !== url) {
      linkOut = m[1];
      break;
    }
  }
  return { forum_id: url, title: title.trim(), url, published, authors, link_out: linkOut, venue: 'LessWrong / Alignment Forum', found_via: 'lesswrong' };
}

// Parse a page of LessWrong Markdown into { total, posts }. Handles both the tag
// format (level-3 headings) and the search format (a bulleted list). `total` is the
// page's own "of N" count.
export function parseLessWrongMarkdown(md) {
  const text = String(md || '');
  // Tag pages say "Showing posts 1 to N of 178"; search pages say "## Posts (107
  // total)". Take the post-specific count.
  const totalMatch =
    text.match(/Showing posts \d+(?:\s*[-–to]+\s*\d+)? of ([\d,]+)/i) ||
    text.match(/##\s*Posts \(([\d,]+) total\)/i);
  const total = totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : null;

  // A post link points at /api/post/<id> (relative) or an absolute LW/AF url.
  const isPostLink = (u) => /\/api\/post\//.test(u) || /(lesswrong\.com|alignmentforum\.org)\/(posts|api\/post)\//.test(u);
  const posts = [];
  const seen = new Set();
  // Tag format: level-3 heading blocks.
  for (const block of text.split(/\n(?=###\s)/)) {
    const head = block.match(/^###\s+(.*)$/m);
    if (!head) continue;
    const link = head[1].match(LINK_RE);
    if (!link || !isPostLink(link[2])) continue;
    const url = resolveUrl(link[2].trim());
    if (seen.has(url)) continue;
    seen.add(url);
    posts.push(postRecord(link[1], link[2].trim(), block.slice(head.index + head[0].length)));
  }
  // Search format: bulleted list items `- [title](/api/post/id) - ... | date: ...`.
  for (const m of text.matchAll(/^[-*]\s+(.*)$/gm)) {
    const link = m[1].match(LINK_RE);
    if (!link || !isPostLink(link[2])) continue;
    const url = resolveUrl(link[2].trim());
    if (seen.has(url)) continue;
    seen.add(url);
    posts.push(postRecord(link[1], link[2].trim(), m[1]));
  }
  return { total, posts };
}

async function pageAll(client, urlFor, pageSize, maxPages = Infinity) {
  const out = [];
  let total = null;
  let page = 0;
  let endedEarly = false; // stopped before reading the whole list (a 400, or a short page)
  for (;;) {
    const res = await client.requestText(urlFor(page, pageSize), { allowStatuses: [400, 404] });
    if (res && res.notOk) {
      endedEarly = total == null || out.length < total; // a bad page before the end
      break;
    }
    const parsed = parseLessWrongMarkdown(res);
    // Take the total from the FIRST page that reports one; later pages repeat a
    // per-page range ("of 78") that is not the grand total (step 5).
    if (total == null && parsed.total != null) total = parsed.total;
    if (!parsed.posts.length) {
      endedEarly = total != null && out.length < total; // an empty page before the end
      break;
    }
    out.push(...parsed.posts);
    if (total != null && out.length >= total) break; // read the whole list
    page += 1;
    if (page > 2000 || page >= maxPages) {
      endedEarly = total != null && out.length < total;
      break;
    }
  }
  // De-duplicate across pages by url. A deduped count below `total` is NOT "ended
  // early" — the API repeats some posts across pages (step 9).
  const byUrl = new Map();
  for (const p of out) if (!byUrl.has(p.url)) byUrl.set(p.url, p);
  const posts = [...byUrl.values()];
  return { posts, total, read: out.length, short: endedEarly };
}

export function lessWrongPostsByTag(client, slug, { pageSize = TAG_PAGE_SIZE, maxPages = Infinity } = {}) {
  return pageAll(client, (page, size) => `${client.base}/tag/${encodeURIComponent(slug)}?limit=${size}&page=${page}`, pageSize, maxPages);
}

export function lessWrongPostsBySearch(client, query, { pageSize = SEARCH_PAGE_SIZE, maxPages = Infinity } = {}) {
  return pageAll(client, (page, size) => `${client.base}/search?search=${encodeURIComponent(query)}&limit=${size}&page=${page}`, pageSize, maxPages);
}

// Fetch one post's article text (item 1): /api/post/<id>. Returns the plain text, or
// null. `id` is the post's _id — the first path segment after /posts/ in its url.
export async function lessWrongPostText(client, url) {
  const m = /\/api\/post\/([^/?#]+)/.exec(String(url || '')) || /\/posts\/([A-Za-z0-9]+)/.exec(String(url || ''));
  if (!m) return null;
  try {
    const res = await client.requestText(`${client.base}/post/${m[1]}`, { allowStatuses: [400, 404] });
    if (res && res.notOk) return null;
    return typeof res === 'string' ? res : null;
  } catch {
    return null;
  }
}

// The tag slugs a post carries (V4, step 4): the /api/post response lists them as
// "*   Tag: [Name](/w/<slug>)". Returns the unique slugs.
export function parseLessWrongTags(md) {
  const slugs = new Set();
  for (const m of String(md || '').matchAll(/Tag:\s*\[[^\]]*\]\(\/w\/([a-z0-9-]+)\)/gi)) slugs.add(m[1]);
  return [...slugs];
}

// Fetch one cited post and read its tags, so the graph's cited LessWrong/Alignment
// Forum posts widen the set of tags we page through (V4, step 4).
export async function lessWrongPostTags(client, url) {
  const m = /\/api\/post\/([^/?#]+)/.exec(String(url || '')) || /\/posts\/([A-Za-z0-9]+)/.exec(String(url || ''));
  if (!m) return [];
  try {
    const res = await client.requestText(`${client.base}/post/${m[1]}`, { allowStatuses: [400, 404] });
    if (res && res.notOk) return [];
    return parseLessWrongTags(typeof res === 'string' ? res : '');
  } catch {
    return [];
  }
}

// Merge several post lists, keeping one record per post url/id.
export function dedupePosts(lists) {
  const byId = new Map();
  for (const list of lists) {
    for (const w of list || []) {
      if (w && w.forum_id && !byId.has(w.forum_id)) byId.set(w.forum_id, w);
    }
  }
  return [...byId.values()];
}
