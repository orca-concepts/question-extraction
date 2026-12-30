import { lessWrongPostsByTag, lessWrongPostsBySearch, lessWrongPostTags, dedupePosts } from '../lesswrong.js';
import { parseRobots, linksFromIndex, sitemapLocs, sitemapEntries, isSitemapIndex, feedEntries, firstPathSegment, isIndexPath, parseTransformerCircuitsIndex, yearFromUrl } from '../sites.js';
import { collectHostCitations, classifySites, hostOf, normalizeUrl } from './hosts.js';
import { topicDecision, matchTitle } from './merge.js';
import { unionRouteWorks } from './works.js';
import { openPages } from './open-pages.js';
import { discoveryPaths, writeRouteCache, readRouteCache } from './settings.js';

// Phase V (docs/MISSING_SOURCES.md) route 3: sites, found from what the graph's
// papers cite. A host cited by two or more graph papers (or already in the graph) is
// a site; each site is listed (LessWrong via its API, Transformer Circuits via its
// index, any other via its sitemap/index), then openPages opens the pages that need
// text, with the per-route limits.

// robots.txt for an origin, read through the requester once.
async function robotsFor(requester, origin) {
  const res = await requester.getText(`${origin.replace(/\/+$/, '')}/robots.txt`);
  return parseRobots(res && res.text ? res.text : '');
}

// List one site's pages (no page opened here). Returns { works, listedBy, reason }.
// `citedUrls` are the pages of this host the graph's papers cite — they seed the
// LessWrong tag set and, for a very large site, the path-segment filter.
export async function listSite(host, { settings, clients, requester, citedUrls = [], logger }) {
  if (LW_FAMILY.test(host)) {
    const coreTags = settings.lesswrong_tags || ['sparse-autoencoders-saes', 'interpretability-ml-and-ai'];
    const searches = settings.lesswrong_searches || [];
    const maxTag = settings.lesswrong_max_tag_posts || 1500;
    const stats = [];
    const lists = [];
    const mark = (posts, open) => posts.map((p) => ({ ...p, _lw_open: open }));

    // Core tags and searches: open every post found (step 9).
    for (const tag of coreTags) {
      try {
        const r = await lessWrongPostsByTag(clients.lessWrongClient, tag);
        lists.push(mark(r.posts, 'all'));
        stats.push({ source: `tag:${tag}`, total: r.total, read: r.posts.length, short: r.short });
      } catch (err) {
        stats.push({ source: `tag:${tag}`, error: err.message });
      }
    }
    for (const q of searches) {
      try {
        const r = await lessWrongPostsBySearch(clients.lessWrongClient, q);
        lists.push(mark(r.posts, 'all'));
        stats.push({ source: `search:${q}`, total: r.total, read: r.posts.length, short: r.short });
      } catch (err) {
        stats.push({ source: `search:${q}`, error: err.message });
      }
    }

    // Extra tags carried by the cited posts: add a tag only when at least two cited
    // posts carry it and its own page has fewer than `maxTag` posts (step 9). Its posts
    // are opened only when their title passes the topic filter (handled in runSites).
    const tagFreq = new Map();
    for (const u of citedUrls.slice(0, 60)) {
      for (const slug of await lessWrongPostTags(clients.lessWrongClient, u)) tagFreq.set(slug, (tagFreq.get(slug) || 0) + 1);
    }
    for (const [slug, freq] of tagFreq) {
      if (freq < 2 || coreTags.includes(slug)) continue;
      try {
        const peek = await lessWrongPostsByTag(clients.lessWrongClient, slug, { pageSize: 100, maxPages: 1 });
        if (peek.total != null && peek.total >= maxTag) {
          stats.push({ source: `tag:${slug}`, total: peek.total, read: 0, skipped: `too wide (${peek.total} >= ${maxTag})` });
          continue;
        }
        const r = await lessWrongPostsByTag(clients.lessWrongClient, slug);
        lists.push(mark(r.posts, 'topic'));
        stats.push({ source: `tag:${slug}`, total: r.total, read: r.posts.length, short: r.short, cited_by: freq });
      } catch (err) {
        stats.push({ source: `tag:${slug}`, error: err.message });
      }
    }

    const posts = dedupePosts(lists);
    // Cited posts the listing lacks become works themselves (step 9).
    const have = new Set(posts.map((p) => normalizeUrl(p.url)));
    for (const cu of citedUrls) {
      if (!/\/(posts|api\/post)\//.test(cu)) continue; // a post, not a front/tag page
      if (have.has(normalizeUrl(cu))) continue;
      have.add(normalizeUrl(cu));
      posts.push({ forum_id: cu, title: null, url: cu, published: null, _lw_open: 'cited', _lw_missing: true });
    }

    const shortSources = stats.filter((s) => s.short).map((s) => s.source);
    const reason = shortSources.length ? `lists that ended early: ${shortSources.join(', ')}` : null;
    return { works: posts, listedBy: 'lesswrong_api', reason, stats };
  }

  const origin = `https://${host}`;
  const robots = await robotsFor(requester, origin);

  if (/transformer-circuits\.pub$/.test(host)) {
    if (!robots.allowed('/')) return { works: [], listedBy: 'by_hand', reason: 'robots.txt disallows listing' };
    const res = await requester.getText(origin + '/');
    if (!res || !res.text) return { works: [], listedBy: 'by_hand', reason: `index returned ${res && res.notOk ? 'HTTP ' + res.status : 'an error'}; list by hand` };
    const entries = parseTransformerCircuitsIndex(res.text, origin + '/');
    const works = entries.map((e) => ({ title: e.title, url: e.url, published: e.date || (yearFromUrl(e.url) ? `${yearFromUrl(e.url)}-01-01` : null) }));
    return { works, listedBy: 'index', reason: null };
  }

  const allowedPath = (u) => {
    try {
      return robots.allowed(new URL(u).pathname);
    } catch {
      return false;
    }
  };
  const windowFrom = settings.__windowFrom || null;
  const beforeWindow = (lastmod) => Boolean(windowFrom && lastmod && lastmod < windowFrom);

  // A generic site is listed from the feed, the sitemap AND the index together, joined
  // by address (step 4): a feed holds only the last handful of posts, so none of the
  // three on its own is a full list.
  // Addresses to leave out (step 3): a site's front page, and tag / wiki / category
  // pages, which are not articles.
  const skipAddr = (url) => isIndexPath(url); // front page, wiki/tag/category, bare index (point 4)
  const byAddr = new Map();
  const add = (url, { title = null, published = null } = {}) => {
    if (!allowedPath(url) || skipAddr(url)) return;
    const key = normalizeUrl(url);
    const existing = byAddr.get(key);
    if (existing) {
      if (title && !existing.title) existing.title = title;
      if (published && !existing.published) existing.published = published;
      return;
    }
    // A year in the address is a rough date; the page's own date replaces it when the
    // page is opened. `lastmod` is NOT used as a date (step 3), only to filter.
    byAddr.set(key, { url, title, published: published || (yearFromUrl(url) ? `${yearFromUrl(url)}-01-01` : null) });
  };
  const listedBy = [];

  // 1. Feed — with its own titles and dates (step 3).
  for (const path of ['/feed', '/rss', '/feed.xml', '/rss.xml', '/atom.xml', '/index.xml']) {
    if (!robots.allowed(path)) continue;
    const f = await requester.getText(origin + path);
    if (f && f.text && /<(rss|feed|rdf)\b/i.test(f.text)) {
      const items = feedEntries(f.text);
      if (items.length) {
        for (const it of items) add(it.url, { title: it.title, published: it.date });
        listedBy.push('feed');
        break;
      }
    }
  }

  // 2. Sitemap, following a sitemap index to all its levels; leave out pages last
  // changed before the window, and when a huge site is narrowed to cited path segments
  // always keep the pages the graph's papers cite.
  if (robots.allowed('/sitemap.xml')) {
    const sm = await requester.getText(origin + '/sitemap.xml');
    if (sm && sm.text) {
      let entries = await collectSitemap(sm.text, { requester, allowedPath, logger });
      entries = entries.filter((e) => allowedPath(e.url) && !beforeWindow(e.lastmod));
      if (entries.length > 300 && citedUrls.length) {
        const segs = new Set(citedUrls.map(firstPathSegment).filter(Boolean));
        const citedSet = new Set(citedUrls.map(normalizeUrl));
        if (segs.size) entries = entries.filter((e) => segs.has(firstPathSegment(e.url)) || citedSet.has(normalizeUrl(e.url)));
      }
      if (entries.length) {
        for (const e of entries) add(e.url); // lastmod filters (above), it is not the date
        listedBy.push('sitemap');
      }
    }
  }

  // 3. Index, and the pages the citations point to (e.g. a /research index).
  if (robots.allowed('/')) {
    const res = await requester.getText(origin + '/');
    if (res && res.text) {
      for (const l of linksFromIndex(res.text, origin + '/')) add(l.url, { title: l.title });
      listedBy.push('index');
    }
  }
  for (const cu of citedUrls) {
    add(cu);
    if (allowedPath(cu)) {
      const sub = await requester.getText(cu);
      if (sub && sub.text) for (const l of linksFromIndex(sub.text, cu)) add(l.url, { title: l.title });
    }
  }

  const works = [...byAddr.values()];
  if (!works.length) {
    if (!robots.allowed('/')) return { works: [], listedBy: 'by_hand', reason: 'robots.txt disallows listing' };
    return { works: [], listedBy: 'by_hand', reason: 'no listable pages (feed, sitemap and index all empty — may need a browser); list by hand' };
  }
  return { works, listedBy: listedBy.join('+') || 'index', reason: null };
}

// Read a sitemap, following a sitemap index to all its levels (step 4). Returns
// [{ url, lastmod }]. Bounded so a pathological sitemap cannot run away.
async function collectSitemap(xml, { requester, allowedPath, logger, depth = 0 }) {
  if (!isSitemapIndex(xml)) return sitemapEntries(xml);
  if (depth >= 3) return [];
  const children = sitemapLocs(xml).filter(allowedPath).slice(0, 50);
  const out = [];
  for (const child of children) {
    const c = await requester.getText(child);
    if (c && c.text) out.push(...(await collectSitemap(c.text, { requester, allowedPath, logger, depth: depth + 1 })));
  }
  return out;
}

// How many pages openPages may open for a site of this host, given the limits.
function pageLimitFor(host, limits) {
  if (/lesswrong\.com$|alignmentforum\.org$/.test(host)) return limits.lwPosts != null ? limits.lwPosts : Infinity;
  return limits.sitePages != null ? limits.sitePages : Infinity;
}

const LW_FAMILY = /lesswrong\.com$|alignmentforum\.org$/;

// The single topic words (stems) used to narrow a very large site (point 3). Only
// these single words count; a multi-word topic phrase must match as a whole phrase,
// never word by word (so "replacement model" no longer lets every "model" page
// through). "sae"/"saes" are matched separately, as whole words only.
const TOPIC_ADDR_WORDS = ['interpret', 'mechanistic', 'autoencoder', 'feature', 'neuron', 'circuit', 'latent', 'superposition', 'activation', 'steering', 'probing', 'dictionary', 'monosemantic', 'polysemantic', 'transcoder', 'crosscoder'];

// The company home sites whose many non-research pages are narrowed by the topic rule,
// but only under a research/blog/news/index/papers path (point 3). ONLY these three
// hosts themselves (with or without www) — never a subdomain such as
// alignment.anthropic.com or alignment.openai.com, which are research blogs.
const COMPANY_SITES = /^(anthropic\.com|openai\.com|deepmind\.google)$/;
const COMPANY_PATHS = /^\/(research|blog|news|index|papers)(\/|$)/i;

export function isCompanySite(host) {
  return COMPANY_SITES.test(String(host || '').toLowerCase().replace(/^www\./, ''));
}

// Whether a company-site page is on a path worth narrowing (research/blog/news/index/
// papers); other paths (careers, pricing, legal …) are never opened.
export function companyPathAllowed(url) {
  try {
    return COMPANY_PATHS.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

// Address + title as one haystack, separators flattened to single spaces and padded
// so whole-phrase and whole-word checks can use spaces as boundaries.
function addrTitleHay(work) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  return ` ${norm(work.url)} ${norm(work.title)} `;
}

// Whether a page's address or title carries a topic word (point 3). A single word is
// matched only when it is one of TOPIC_ADDR_WORDS (as a stem); "sae"/"saes" only as a
// whole word; a multi-word topic phrase only when its words appear together (any of
// "-", "_" or a space between them, since the address was flattened to spaces).
export function addrOrTitleHasTopic(work, topicWords = []) {
  const hay = addrTitleHay(work);
  if (/\bsaes?\b/.test(hay)) return true;
  for (const w of TOPIC_ADDR_WORDS) if (hay.includes(w)) return true;
  for (const phrase of topicWords) {
    const parts = String(phrase).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (parts.length < 2) continue; // single words come from the code list only
    if (hay.includes(` ${parts.join(' ')} `)) return true;
  }
  return false;
}

// Merge several per-host listings into one, dropping pages that share a path or a title
// (point 2: goodfire.ai and goodfire.com are the same company).
function combineListings(parts) {
  const works = [];
  const seenPath = new Set();
  const seenTitle = new Set();
  for (const part of parts) {
    for (const w of part.works || []) {
      let path = null;
      try {
        path = new URL(w.url).pathname.replace(/\/+$/, '').toLowerCase();
      } catch {
        /* no path */
      }
      const tkey = w.title ? matchTitle(w.title) : null;
      if (path && seenPath.has(path)) continue;
      if (tkey && seenTitle.has(tkey)) continue;
      if (path) seenPath.add(path);
      if (tkey) seenTitle.add(tkey);
      works.push(w);
    }
  }
  return {
    works,
    listedBy: [...new Set(parts.map((p) => p.listedBy).filter(Boolean))].join('+') || 'index',
    reason: parts.map((p) => p.reason).filter(Boolean).join('; ') || null,
    stats: parts.flatMap((p) => p.stats || [])
  };
}

export async function runSites(dir, { settings, requiredTerms = [], refsByPaper, graphHosts, clients, requester, byHand, limits = {}, paths, known, refresh = false, now = () => new Date(), logger }) {
  const topicWords = settings.topic_words || [];
  const ignore = settings.ignore_hosts || [];
  const hostMap = collectHostCitations(refsByPaper, ignore);
  const classified = classifySites(hostMap, { ignoreHosts: ignore, graphHosts });
  const single = classified.single;
  const cacheDir = discoveryPaths(dir, paths).cache;

  const normHost = (h) => String(h).toLowerCase().replace(/^www\./, '');
  const papersCiting = (hosts) => {
    const papers = new Set();
    for (const h of hosts) for (const p of (hostMap.get(h) || { papers: [] }).papers) papers.add(p);
    return papers.size;
  };
  const readList = Array.isArray(settings.read_sites) && settings.read_sites.length ? [...new Set(settings.read_sites.map(normHost))] : null;

  let sites;
  if (readList) {
    // An explicit read list (point 2): list exactly these hosts, each read even if only
    // one paper cites it, or none. LessWrong/Alignment Forum are one site (one API), and
    // goodfire.ai/.com are one company; their pages are merged by path or title.
    const used = new Set();
    sites = [];
    const group = (re, canon) => {
      const members = readList.filter((h) => re.test(h) && !used.has(h));
      if (!members.length) return;
      members.forEach((h) => used.add(h));
      sites.push({ host: canon, paper_count: papersCiting(members), _hosts: members });
    };
    group(LW_FAMILY, 'lesswrong.com');
    group(/goodfire\.(ai|com)$/, 'goodfire.ai');
    for (const h of readList) {
      if (used.has(h)) continue;
      sites.push({ host: h, paper_count: papersCiting([h]), _hosts: [h] });
    }
  } else {
    // No read list: fall back to the cited-by-two-or-more rule (V4). LessWrong and the
    // Alignment Forum are still one site.
    const lwFamily = classified.sites.filter((s) => LW_FAMILY.test(s.host));
    sites = classified.sites;
    if (lwFamily.length > 1) {
      const merged = { host: 'lesswrong.com', paper_count: papersCiting(lwFamily.map((s) => s.host)), _hosts: lwFamily.map((s) => s.host) };
      sites = [merged, ...classified.sites.filter((s) => !LW_FAMILY.test(s.host))];
    }
    // A host the developer put in skip_hosts is not listed (its cited pages are already
    // candidates from route 1) (point 3).
    const skip = new Set((settings.skip_hosts || []).map(normHost));
    sites = sites.filter((s) => !skip.has(s.host));
  }

  // With a small-run limit, only the first few "other" sites are listed (LessWrong and
  // Transformer Circuits always run); the full search lists them all.
  const isSpecial = (h) => LW_FAMILY.test(h) || /transformer-circuits\.pub$/.test(h);
  const otherCap = limits.sites != null ? limits.sites : Infinity;
  let othersListed = 0;

  const siteRecords = [];
  const works = [];
  for (const site of sites) {
    if (!isSpecial(site.host)) {
      if (othersListed >= otherCap) continue;
      othersListed += 1;
    }
    const rec = { host: site.host, papers_citing: site.paper_count, listed_by: null, pages_found: 0, new_pages: 0, incomplete: false, reason: null };
    const hosts = site._hosts || [site.host];
    const citedUrls = hosts.flatMap((h) => (hostMap.get(h) || { entries: [] }).entries.flatMap((e) => (e.urls ? e.urls : []))).filter((u) => hosts.includes(hostOf(u)));
    try {
      let listed;
      if (LW_FAMILY.test(site.host) || hosts.length === 1) {
        listed = await listSite(site.host, { settings, clients, requester, citedUrls, logger });
      } else {
        // A multi-host company (goodfire.ai + goodfire.com): list each host, then merge
        // pages with the same path or title (point 2).
        const parts = [];
        for (const h of hosts) parts.push(await listSite(h, { settings, clients, requester, citedUrls: citedUrls.filter((u) => hostOf(u) === h), logger }));
        listed = combineListings(parts);
      }
      rec.listed_by = listed.listedBy;
      rec.reason = listed.reason;
      if (listed.stats) rec.lists = listed.stats; // per-tag / per-search read counts (step 9)
      const listedUrls = new Set(listed.works.map((w) => normalizeUrl(w.url)));
      const missing = citedUrls.filter((u) => !listedUrls.has(normalizeUrl(u)));
      if (listed.listedBy !== 'by_hand' && missing.length) {
        rec.incomplete = true;
        rec.reason = `${rec.reason ? rec.reason + '; ' : ''}listing missed ${missing.length} cited page(s), e.g. ${missing[0]}`;
      }
      const kept = listed.works.filter((w) => !w.published || w.published >= settings.__windowFrom);
      for (const w of kept) {
        w.routes = ['sites'];
        w.found_by = [{ route: 'sites', via: site.host }];
      }
      // Which pages to open (step 9): all core-tag/search and cited LessWrong posts;
      // from an extra (cited) tag, only posts whose title passes the topic filter. Other
      // sites open everything they listed.
      let toOpen = kept.filter((w) => w._lw_open !== 'topic' || topicDecision(w, { title: w.title || '', abstract: '' }, { topicWords, requiredTerms }).pass);
      const citedSet = new Set(citedUrls.map(normalizeUrl));
      if (isCompanySite(site.host)) {
        // A company home site (point 2/3): the topic rule, however few pages, and only
        // under a research/blog/news/index/papers path — but a page the graph's papers
        // cite is never dropped by the path rule.
        toOpen = toOpen.filter((w) => citedSet.has(normalizeUrl(w.url)) || (companyPathAllowed(w.url) && addrOrTitleHasTopic(w, topicWords)));
      } else if (!isSpecial(site.host) && kept.length > 300) {
        // A very large non-special site (point 3): open only the cited pages and the ones
        // with a topic word in their address or title.
        toOpen = toOpen.filter((w) => citedSet.has(normalizeUrl(w.url)) || addrOrTitleHasTopic(w, topicWords));
      }
      const opened = await openPages(toOpen, { requester, cacheDir, known, limit: pageLimitFor(site.host, limits), logger });
      for (const w of kept) {
        delete w._lw_open;
        delete w._lw_missing;
      }
      rec.pages_found = kept.length;
      rec.pages_listed = kept.length;
      rec.pages_to_open = toOpen.length;
      rec.pages_opened = opened.opened;
      rec.pages_left_out = kept.length - toOpen.length;
      works.push(...kept);
    } catch (err) {
      rec.listed_by = 'by_hand';
      rec.incomplete = true;
      rec.reason = `could not be read: ${err.message}`;
    }
    siteRecords.push(rec);
  }

  for (const e of byHand || []) {
    works.push({ title: e.title, url: e.url, published: e.published || null, authors: e.authors || [], venue: e.venue || null, routes: ['sites'], found_by: [{ route: 'sites', via: 'by-hand' }] });
  }

  // A site that could not be read this run keeps what the last run found (point 2).
  const prev = readRouteCache(dir, 'sites', paths);
  writeRouteCache(dir, 'sites', { works: unionRouteWorks(prev && prev.works, works, { refresh }), generated: now().toISOString() }, paths);
  return { siteRecords, single };
}
