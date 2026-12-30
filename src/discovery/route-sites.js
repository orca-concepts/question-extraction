import { lessWrongPostsByTag, lessWrongPostsBySearch, lessWrongPostTags, dedupePosts } from '../lesswrong.js';
import { parseRobots, linksFromIndex, sitemapLocs, isSitemapIndex, feedLinks, firstPathSegment, parseTransformerCircuitsIndex, yearFromUrl } from '../sites.js';
import { collectHostCitations, classifySites, hostOf, normalizeUrl } from './hosts.js';
import { openPages } from './open-pages.js';
import { discoveryPaths, writeRouteCache } from './settings.js';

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
async function listSite(host, { settings, clients, requester, citedUrls = [], logger }) {
  if (/lesswrong\.com$|alignmentforum\.org$/.test(host)) {
    const tags = new Set(settings.lesswrong_tags || ['sparse-autoencoders-saes', 'interpretability-ml-and-ai']);
    // Add the tags carried by the cited LessWrong / Alignment Forum posts (step 4).
    for (const u of citedUrls.slice(0, 25)) {
      for (const slug of await lessWrongPostTags(clients.lessWrongClient, u)) tags.add(slug);
    }
    const lists = [];
    let short = false;
    for (const tag of tags) {
      try {
        const r = await lessWrongPostsByTag(clients.lessWrongClient, tag);
        lists.push(r.posts);
        if (r.short) short = true;
      } catch (err) {
        logger.log(`discover: LessWrong tag ${tag} unavailable (${err.message}).`);
        short = true;
      }
    }
    for (const q of settings.lesswrong_searches || []) {
      try {
        const r = await lessWrongPostsBySearch(clients.lessWrongClient, q);
        lists.push(r.posts);
        if (r.short) short = true;
      } catch {
        /* search unavailable */
      }
    }
    const posts = dedupePosts(lists);
    return { works: posts, listedBy: 'lesswrong_api', reason: short ? 'a list ended early (a 400 or fewer posts than reported); incomplete' : null };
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
  const asWork = (u, title = null) => ({ url: u, title, published: yearFromUrl(u) ? `${yearFromUrl(u)}-01-01` : null });

  // Generic site, in order (step 4): the feed, then the sitemap with all its children,
  // then the index and the pages the citations point to (e.g. /research).

  // 1. Feed.
  for (const path of ['/feed', '/rss', '/feed.xml', '/rss.xml', '/atom.xml', '/index.xml']) {
    if (!robots.allowed(path)) continue;
    const f = await requester.getText(origin + path);
    if (f && f.text && /<(rss|feed|rdf)\b/i.test(f.text)) {
      const locs = feedLinks(f.text).filter(allowedPath);
      if (locs.length) return { works: locs.map((u) => asWork(u)), listedBy: 'feed', reason: null };
    }
  }

  // 2. Sitemap (all children). A very large site is narrowed to the path segments the
  // graph's papers cite (step 4).
  if (robots.allowed('/sitemap.xml')) {
    const sm = await requester.getText(origin + '/sitemap.xml');
    if (sm && sm.text) {
      let locs = sitemapLocs(sm.text);
      if (isSitemapIndex(sm.text) && locs.length) {
        const all = [];
        for (const child of locs) {
          const c = await requester.getText(child);
          if (c && c.text) all.push(...sitemapLocs(c.text));
        }
        locs = all;
      }
      locs = locs.filter(allowedPath);
      let reason = null;
      if (locs.length > 300 && citedUrls.length) {
        const segs = new Set(citedUrls.map(firstPathSegment).filter(Boolean));
        const before = locs.length;
        if (segs.size) locs = locs.filter((u) => segs.has(firstPathSegment(u)));
        reason = `sitemap had ${before} pages; kept ${locs.length} sharing a cited first path segment (${[...segs].join(', ')})`;
      }
      if (locs.length) return { works: locs.map((u) => asWork(u)), listedBy: 'sitemap', reason };
    }
  }

  // 3. Index + the cited pages (e.g. /research).
  if (!robots.allowed('/')) return { works: [], listedBy: 'by_hand', reason: 'robots.txt disallows listing' };
  const res = await requester.getText(origin + '/');
  if (!res || !res.text) return { works: [], listedBy: 'by_hand', reason: `index returned ${res && res.notOk ? 'HTTP ' + res.status : 'an error'} (login or bot check); list by hand` };
  const byUrl = new Map();
  for (const l of linksFromIndex(res.text, origin + '/').filter((l) => allowedPath(l.url))) if (!byUrl.has(l.url)) byUrl.set(l.url, asWork(l.url, l.title));
  // Follow the cited pages themselves (e.g. a /research index) for more links.
  for (const cu of citedUrls.filter(allowedPath)) {
    if (!byUrl.has(cu)) byUrl.set(cu, asWork(cu));
    const sub = await requester.getText(cu);
    if (sub && sub.text) for (const l of linksFromIndex(sub.text, cu).filter((l) => allowedPath(l.url))) if (!byUrl.has(l.url)) byUrl.set(l.url, asWork(l.url, l.title));
  }
  const works = [...byUrl.values()];
  if (!works.length) return { works: [], listedBy: 'by_hand', reason: 'no listable links (page may need a browser); list by hand' };
  return { works, listedBy: 'index', reason: null };
}

// How many pages openPages may open for a site of this host, given the limits.
function pageLimitFor(host, limits) {
  if (/lesswrong\.com$|alignmentforum\.org$/.test(host)) return limits.lwPosts != null ? limits.lwPosts : Infinity;
  return limits.sitePages != null ? limits.sitePages : Infinity;
}

const LW_FAMILY = /lesswrong\.com$|alignmentforum\.org$/;

export async function runSites(dir, { settings, refsByPaper, graphHosts, clients, requester, byHand, limits = {}, paths, known, logger }) {
  const ignore = settings.ignore_hosts || [];
  const hostMap = collectHostCitations(refsByPaper, ignore);
  const classified = classifySites(hostMap, { ignoreHosts: ignore, graphHosts });
  const single = classified.single;
  const cacheDir = discoveryPaths(dir, paths).cache;

  // LessWrong and the Alignment Forum share one set of posts and one API, so list them
  // once, as a single site, with their cited pages and citing papers combined (V4).
  const lwFamily = classified.sites.filter((s) => LW_FAMILY.test(s.host));
  let sites = classified.sites;
  if (lwFamily.length > 1) {
    const papers = new Set();
    for (const s of lwFamily) for (const p of (hostMap.get(s.host) || { papers: [] }).papers) papers.add(p);
    const merged = { host: 'lesswrong.com', paper_count: papers.size, _hosts: lwFamily.map((s) => s.host) };
    sites = [merged, ...classified.sites.filter((s) => !LW_FAMILY.test(s.host))];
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
      const listed = await listSite(site.host, { settings, clients, requester, citedUrls, logger });
      rec.listed_by = listed.listedBy;
      rec.reason = listed.reason;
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
      // Open the pages that need text, with the per-site cap.
      await openPages(kept, { requester, cacheDir, known, limit: pageLimitFor(site.host, limits), logger });
      rec.pages_found = kept.length;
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

  writeRouteCache(dir, 'sites', { works }, paths);
  return { siteRecords, single };
}
