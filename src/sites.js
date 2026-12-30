import { createRateLimitedClient } from './discovery/http.js';

// Phase V (docs/MISSING_SOURCES.md) V4, route 3: listing a site's pages. robots.txt
// is read first and obeyed; at most one request every two seconds per site, with
// the tool's User-Agent. If a site forbids this, needs a login, shows a bot check,
// or its list appears only when a browser runs its scripts, we do NOT work around
// it: the caller marks it "by hand" with the reason. LessWrong is handled by its
// own API client (lesswrong.js); this covers Transformer Circuits (its index page)
// and any other site (its feed or sitemap, else the links on its index page).
export const SITE_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

export function createSiteClient({ fetchImpl, now, sleep, minIntervalMs = 2000, logger = console } = {}) {
  return createRateLimitedClient({
    fetchImpl,
    now,
    sleep,
    minIntervalMs,
    headers: { 'User-Agent': SITE_USER_AGENT },
    label: 'Site',
    logger
  });
}

// Parse a robots.txt into the rules that apply to our User-Agent and to `*`.
// Returns an object with `allowed(path)`: longest matching rule wins; an Allow ties
// to permit. A site that disallows "/" for us (or for *) blocks listing.
export function parseRobots(text, userAgent = SITE_USER_AGENT) {
  const uaToken = userAgent.split('/')[0].toLowerCase();
  const groups = [];
  let current = null;
  for (const rawLine of String(text || '').split('\n')) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent') {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if ((field === 'disallow' || field === 'allow') && current) {
      current.rules.push({ allow: field === 'allow', path: value });
    }
  }
  // Pick the group for our UA, else the "*" group.
  const forUs = groups.find((g) => g.agents.some((a) => a !== '*' && uaToken.includes(a)));
  const forStar = groups.find((g) => g.agents.includes('*'));
  const rules = (forUs || forStar || { rules: [] }).rules;

  const allowed = (path) => {
    let best = null;
    for (const r of rules) {
      if (r.path === '') continue; // empty Disallow means allow all
      if (path.startsWith(r.path) && (!best || r.path.length > best.path.length)) best = r;
    }
    return best ? best.allow : true;
  };
  return { allowed, rules };
}

// Fetch and parse a site's robots.txt. A 404 (no robots.txt) permits everything.
export async function fetchRobots(client, origin) {
  const res = await client.requestText(`${origin.replace(/\/+$/, '')}/robots.txt`, { allowStatuses: [401, 403, 404] });
  if (res && res.notOk) {
    // 401/403 on robots itself is treated as "allow" for robots, but the caller
    // will still hit a block when listing; 404 means no robots.txt.
    return parseRobots('');
  }
  return parseRobots(res);
}

// Absolute links from an index/research page's HTML, resolved against `base`,
// restricted to the same host and de-duplicated, keeping each anchor's text.
export function linksFromIndex(html, base) {
  const out = [];
  const seen = new Set();
  const origin = new URL(base).host;
  const re = /<a\b[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let url;
    try {
      url = new URL(m[1], base).toString();
    } catch {
      continue;
    }
    if (new URL(url).host !== origin) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const title = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    out.push({ url, title });
  }
  return out;
}

// URLs listed in a sitemap or sitemap index (the <loc> elements). Handles both a
// urlset and a sitemapindex; the caller recurses into child sitemaps.
export function sitemapLocs(xml) {
  const out = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) out.push(m[1]);
  return out;
}

// Whether a sitemap XML is a sitemap index (points at child sitemaps) rather than a
// urlset of pages.
export function isSitemapIndex(xml) {
  return /<sitemapindex\b/i.test(xml);
}

// The <url> entries of a sitemap, each with its <lastmod> when present (step 4), so a
// page last changed before the window can be left out. Returns [{ url, lastmod }].
export function sitemapEntries(xml) {
  const out = [];
  const re = /<(?:url|sitemap)\b[\s\S]*?<\/(?:url|sitemap)>/gi;
  let block;
  while ((block = re.exec(xml)) !== null) {
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/i.exec(block[0]);
    if (!loc) continue;
    const mod = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i.exec(block[0]);
    out.push({ url: loc[1], lastmod: mod ? mod[1].slice(0, 10) : null });
  }
  return out;
}

// The page links in an RSS/Atom feed (V4, step 4): Atom <link href="…">, RSS
// <link>…</link> inside items, and any <loc>. De-duplicated, in order.
export function feedLinks(xml) {
  const out = [];
  const seen = new Set();
  const add = (u) => {
    const v = String(u || '').trim();
    if (v && /^https?:\/\//i.test(v) && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  };
  for (const m of String(xml || '').matchAll(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi)) add(m[1]);
  for (const m of String(xml || '').matchAll(/<link>\s*([^<]+?)\s*<\/link>/gi)) add(m[1]);
  for (const m of String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) add(m[1]);
  return out;
}

// The entries of an RSS/Atom feed with their title and date (step 3): each feed item
// becomes { url, title, date }. Atom <entry> and RSS <item> are both handled.
export function feedEntries(xml) {
  const out = [];
  const seen = new Set();
  const text = String(xml || '');
  const blocks = text.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  for (const b of blocks) {
    const linkM = /<link\b[^>]*href=["']([^"']+)["']/i.exec(b) || /<link>\s*([^<]+?)\s*<\/link>/i.exec(b) || /<guid[^>]*>\s*(https?:\/\/[^<\s]+)\s*<\/guid>/i.exec(b);
    const url = linkM ? linkM[1].trim() : null;
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const titleM = /<title\b[^>]*>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/title>/i.exec(b);
    const dateM = /<(?:pubDate|published|updated|dc:date)[^>]*>\s*([^<]+?)\s*<\/(?:pubDate|published|updated|dc:date)>/i.exec(b);
    let date = null;
    if (dateM) {
      const iso = /(\d{4}-\d{2}-\d{2})/.exec(dateM[1]);
      const parsed = iso ? iso[1] : (() => { const d = new Date(dateM[1]); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); })();
      date = parsed;
    }
    out.push({ url, title: titleM ? titleM[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : null, date });
  }
  return out;
}

// Whether a URL is a site's front page, a wiki/tag/category page, or a bare section
// index (/about, /blog, /research, …) rather than an article (step 3 / point 4).
export function isIndexPath(url) {
  let p;
  try {
    p = new URL(url).pathname;
  } catch {
    return true;
  }
  if (p === '/' || p === '') return true;
  if (/\/(w|tag|tags|category|categories)\//i.test(p)) return true;
  if (/^\/(about|contact|glossary|blog|news|research|press|team|people|jobs|careers|archive|index|home|faq|subscribe|rss|feed)\/?$/i.test(p)) return true;
  return false;
}

// The first path segment of a URL ("/research/x" -> "research"), or '' for the root.
export function firstPathSegment(url) {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean)[0];
    return seg ? seg.toLowerCase() : '';
  } catch {
    return '';
  }
}

// Parse the Transformer Circuits index page into entries, including its short updates
// and its cross-posts. Each entry is an <a href=".../20YY/..."> whose headline is the
// <h3> (step 5: the headline only, NOT the headline and its description together); the
// month comes from the anchor's `data-date` attribute, falling back to the year in the
// URL; the site's own name ("Transformer Circuits Thread") is dropped.
export function parseTransformerCircuitsIndex(html, base = 'https://transformer-circuits.pub/') {
  const out = [];
  const seen = new Set();
  const re = /<a\b([^>]*?)href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = `${m[1]} ${m[3]}`;
    const href = m[2];
    const inner = m[4];
    let url;
    try {
      url = new URL(href, base).toString();
    } catch {
      continue;
    }
    if (!/\/20\d\d\//.test(url) || seen.has(url)) continue;
    const h3 = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const title = (h3 ? h3[1] : inner).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!title || title.length <= 3 || /transformer\s+circuits\s+thread/i.test(title)) continue;
    const dm = attrs.match(/data-date="(\d{4}-\d{2}(?:-\d{2})?)"/i);
    const date = dm ? (dm[1].length === 7 ? `${dm[1]}-01` : dm[1]) : yearFromUrl(url) ? `${yearFromUrl(url)}-01-01` : null;
    seen.add(url);
    out.push({ title, url, date });
  }
  return out;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

// Reference links from a page that is NOT on arXiv (step 5): take links from the
// article only, dropping menu/tag/user/category links and same-page fragments. One
// work per ADDRESS (without anchor or query); never the page itself, the site's front
// page, or an author's home page. Keep a link only when it is external or its anchor
// text is at least three words. The anchor text is returned as `link_text` (a note),
// never a title.
const MENU_PATH = /\/(tag|tags|user|users|author|authors|profile|category|categories|login|sign-?in|search|about|contact|privacy|terms|rss|feed|subscribe|newsletter)(\/|$)/i;
export function articleReferenceLinks(html, base) {
  const out = [];
  const seen = new Set();
  let baseHost = '';
  let baseAddr = '';
  try {
    const b = new URL(base);
    baseHost = b.host;
    baseAddr = `${b.origin}${b.pathname}`.replace(/\/+$/, '');
  } catch {
    /* ignore */
  }
  const re = /<a\b[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[1];
    if (/^(javascript:|mailto:|tel:|#)/i.test(raw)) continue;
    let u;
    try {
      u = new URL(raw, base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    if (MENU_PATH.test(u.pathname)) continue;
    // The address, without anchor or query.
    const addr = `${u.origin}${u.pathname}`.replace(/\/+$/, '');
    if (!addr || addr === baseAddr) continue; // the page itself
    if (u.pathname === '/' || u.pathname === '') continue; // a site front page
    const linkText = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const external = u.host !== baseHost;
    const words = linkText.split(/\s+/).filter(Boolean).length;
    if (!external && words < 3) continue;
    if (seen.has(addr)) continue;
    seen.add(addr);
    out.push({ url: addr, link_text: linkText });
  }
  return out;
}

// A page's published date from an entry URL like ".../2025/april-update/" or a
// date in the text. Best-effort: a YYYY in the path, else null.
export function yearFromUrl(url) {
  const m = /\/(20\d\d)\//.exec(String(url));
  return m ? Number(m[1]) : null;
}
