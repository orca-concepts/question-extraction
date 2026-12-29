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

// Parse the Transformer Circuits index page into entries (title + url), including
// its short updates. Same-host links whose text reads as a title are kept.
export function parseTransformerCircuitsIndex(html, base = 'https://transformer-circuits.pub/') {
  // Keep only article links — their path carries a year (e.g. /2025/april-update/) —
  // so site chrome ("Transformer Circuits Thread", About, etc.) is dropped.
  return linksFromIndex(html, base)
    .filter((l) => l.title && l.title.length > 3 && /transformer-circuits\.pub\/20\d\d\//.test(l.url))
    .map((l) => ({ ...l, date: yearFromUrl(l.url) ? `${yearFromUrl(l.url)}-01-01` : null }));
}

// A page's published date from an entry URL like ".../2025/april-update/" or a
// date in the text. Best-effort: a YYYY in the path, else null.
export function yearFromUrl(url) {
  const m = /\/(20\d\d)\//.exec(String(url));
  return m ? Number(m[1]) : null;
}
