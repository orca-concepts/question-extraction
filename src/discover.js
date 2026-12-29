import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { readConfig, readGraph, readPapers, runPaths } from './runs.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, readUsageLines } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { createArxivClient, arxivMetaByIds, ARXIV_HTML_BASE, ARXIV_PDF_BASE } from './arxiv.js';
import { createOpenAlexClient, getOpenAlexApiKey, openAlexSearchTerm } from './openalex.js';
import { createS2Client, getS2ApiKey, s2References, s2Citations, s2Batch, s2PaperIdFor } from './semantic-scholar.js';
import { createOpenReviewClient, openReviewVenueNotes, openReviewInterpretabilityWorkshops, venueIdFor } from './openreview.js';
import { createAclClient, aclEventPapers } from './acl-anthology.js';
import { createLessWrongClient, lessWrongPostsByTag, lessWrongPostsBySearch, lessWrongPostText, dedupePosts } from './lesswrong.js';
import { createSiteClient, fetchRobots, linksFromIndex, sitemapLocs, isSitemapIndex, parseTransformerCircuitsIndex, yearFromUrl } from './sites.js';
import { parseWorkshopIndex, parseWorkshopPapers, abstractFromPaperPage, isMechInterpName } from './conferences.js';
import { pdfToText } from './pdf.js';
import { parseArxivHtmlBibliography, parsePdfReferences, fillTitlesFromS2 } from './discovery/bibliography.js';
import { collectHostCitations, classifySites, hostOf, normalizeUrl } from './discovery/hosts.js';
import { mergeWorks, flagPossibleDuplicatesIndexed, buildKnownIndex, workStatus, topicDecision, normalizeTitle, matchTitle } from './discovery/merge.js';
import { captureRecapture, routeOverlaps, routeCounts } from './discovery/estimate.js';
import { suggestWords } from './discovery/words.js';
import { htmlToText } from './text.js';
import {
  discoveryPaths,
  readOrInitSettings,
  readCandidates,
  writeCandidates,
  writeSites,
  readByHand,
  writeCacheFile,
  readCacheFile,
  cacheFileExists,
  readRouteCache,
  writeRouteCache,
  readScreened,
  writeScreened,
  writeSetAside,
  readSites,
  readSettings
} from './discovery/settings.js';
import { writeDiscoveryReport } from './discover-report.js';

// Phase V (docs/MISSING_SOURCES.md): `qx discover`. Four routes that fail for
// different reasons find what the configured search misses, then V6 puts the list
// together. Nothing here changes the graph. Clients are injectable so tests drive
// the whole flow with no network; real clients are built from the environment.
//
// The committed list is always re-assembled from each route's own cache file, so a
// `--only` rerun or an interrupted route never loses the others' results, and paid
// screening verdicts live in their own committed file keyed by every id/title, so a
// work is never paid for twice (D).

const ROUTE_FILES = ['backward', 'forward', 'venues', 'sites', 'words', 'held-out'];

function graphPaperArxivId(p) {
  if (p.id && /^arxiv-/.test(p.id)) return p.id.replace(/^arxiv-/, '');
  return null;
}

// Every key a work can be matched by (A/D1): arXiv id, DOI, OpenReview id, and the
// normalized title. Used for screened.json and held-out matching with the SAME
// matching as the merge.
function workKeys(w) {
  const keys = [];
  if (w.arxiv_id) keys.push(`arxiv:${String(w.arxiv_id).replace(/v\d+$/i, '')}`);
  if (w.doi) keys.push(`doi:${String(w.doi).toLowerCase()}`);
  if (w.openreview_id) keys.push(`or:${w.openreview_id}`);
  const nt = matchTitle(w.title);
  if (nt) keys.push(`title:${nt}`);
  return keys;
}
function workKey(w) {
  return workKeys(w)[0] || `title:${matchTitle(w.title)}`;
}

// The month an arXiv id encodes (YYMM -> YYYY-MM-01). The arXiv id's month wins over
// a later conference date, everywhere (B4).
function monthFromArxivId(arxivId) {
  const m = /^(\d{2})(\d{2})\./.exec(String(arxivId || '').replace(/v\d+$/i, ''));
  return m ? `${2000 + Number(m[1])}-${m[2]}-01` : null;
}
function resolvePublished(w) {
  const idMonth = w.arxiv_id ? monthFromArxivId(w.arxiv_id) : null;
  if (idMonth) return idMonth;
  return w.published || null;
}

function buildClients({ env, fetchImpl, now, logger, injected, s2Opts = {} }) {
  const nowMs = () => now().getTime();
  const clients = { ...injected };
  if (!clients.arxivClient) clients.arxivClient = createArxivClient({ fetchImpl, now: nowMs, logger });
  if (!clients.s2Client) clients.s2Client = createS2Client({ fetchImpl, now: nowMs, apiKey: getS2ApiKey(env), logger, ...s2Opts });
  if (!clients.openReviewClient) clients.openReviewClient = createOpenReviewClient({ fetchImpl, now: nowMs, logger });
  if (!clients.aclClient) clients.aclClient = createAclClient({ fetchImpl, now: nowMs, logger });
  if (!clients.lessWrongClient) clients.lessWrongClient = createLessWrongClient({ fetchImpl, now: nowMs, logger });
  if (!clients.siteClient) clients.siteClient = createSiteClient({ fetchImpl, now: nowMs, logger });
  if (!clients.openAlexClient && !('openAlexClient' in injected)) {
    try {
      clients.openAlexClient = createOpenAlexClient({ fetchImpl, now: nowMs, apiKey: getOpenAlexApiKey(env), logger });
    } catch {
      clients.openAlexClient = null;
    }
  }
  return clients;
}

// --- abstracts / page text in the cache (never committed, B) ----------------

function abstractKey(work) {
  const raw = work.arxiv_id || work.doi || work.openreview_id || normalizeTitle(work.title) || 'unknown';
  return raw.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
}
function cacheAbstract(dir, work, text) {
  const abstract = text != null ? text : work.abstract;
  if (!abstract) return;
  const name = `abstracts/${abstractKey(work)}.txt`;
  writeCacheFile(dir, name, abstract);
  work.abstract_cache = name;
}
function cachePage(dir, work, text) {
  if (!text) return;
  const name = `pages/${abstractKey(work)}.txt`;
  writeCacheFile(dir, name, String(text).slice(0, 2000));
  work.page_cache = name;
}
// The title and abstract text a work is judged by: its title plus the cached
// abstract or page opening (B).
function workFields(dir, work) {
  let abstract = '';
  if (work.abstract_cache) abstract = readCacheFile(dir, work.abstract_cache) || '';
  else if (work.page_cache) abstract = readCacheFile(dir, work.page_cache) || '';
  return { title: work.title || '', abstract };
}

// The abstract on a conference/paper page (item 1): `htmlToText` keeps the article
// body and drops nav/header/footer, and renders headings as "# Heading". The
// abstract follows an "Abstract" heading; return the text after it (not the menu
// before). Returns null when there is no such heading, so menu text is never stored.
function abstractAfterHeading(html) {
  const text = htmlToText(html);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^#{0,6}\s*abstract\s*:?\s*$/i.test(t)) {
      const after = lines.slice(i + 1).join('\n').replace(/\n{2,}/g, '\n').trim();
      return after ? after.slice(0, 2000) : null;
    }
    // Some pages put "Abstract: <text>" on one line.
    const inline = t.match(/^#{0,6}\s*abstract\s*:\s*(.+)$/i);
    if (inline && inline[1].length > 40) return (inline[1] + '\n' + lines.slice(i + 1).join('\n')).trim().slice(0, 2000);
  }
  return null;
}

// The OpenReview forum id named in a page, if any (item 1/3).
function openReviewIdFrom(html) {
  const m = /openreview\.net\/forum\?id=([A-Za-z0-9_-]+)/.exec(String(html || ''));
  return m ? m[1] : null;
}

// Strong and weak topic words for deciding which conference titles are worth a page
// fetch (item 3): a strong word, or two different weak words. Keeps the ~34,000
// titles from costing hours at two seconds each.
const STRONG_WORDS = ['interpretab', 'mechanistic', 'sparse autoencoder', 'sae', 'superposition', 'monosemantic', 'polysemantic', 'transcoder', 'crosscoder', 'dictionary', 'circuit', 'neuron', 'disentangl', 'steering', 'decompos'];
const WEAK_WORDS = ['feature', 'concept', 'latent', 'activation', 'probing', 'representation'];
function titleStrength(title) {
  const t = String(title || '').toLowerCase();
  const strong = STRONG_WORDS.some((w) => (w === 'sae' ? /\bsaes?\b/.test(t) : t.includes(w)));
  const weak = WEAK_WORDS.filter((w) => t.includes(w)).length;
  return { strong, weak };
}
function worthFetching(title) {
  const { strong, weak } = titleStrength(title);
  return strong || weak >= 2;
}

// Read a conference's interpretability/mechanistic workshops from its own virtual
// site (review item 3), shared by the full search and the sample. `getText(url)`
// returns { text } | { notOk, status } | { error } (and may cache). Opens paper
// pages for abstracts, bounded by `openCap`, gated by `worth(title)` unless the
// workshop is a mechanistic-interpretability one (then every paper is on topic).
// Returns { works, byHand, reason }.
async function fetchConferenceWorkshops(host, year, { getText, worth = worthFetching, openCap = Infinity, logger = console }) {
  const idx = await getText(`https://${host}/virtual/${year}/events/workshop`);
  if (!idx.text) return { works: [], byHand: [], reason: `workshop index: ${idx.notOk ? 'HTTP ' + idx.status : idx.error || 'unreadable'}` };
  const workshops = parseWorkshopIndex(idx.text, host, year);
  const works = [];
  const byHand = [];
  let opened = 0;
  for (const ws of workshops) {
    const page = await getText(ws.url);
    if (!page.text) {
      byHand.push({ title: ws.name, url: ws.url, reason: `page ${page.notOk ? 'HTTP ' + page.status : page.error || 'unreadable'}`, workshop: true });
      continue;
    }
    const papers = parseWorkshopPapers(page.text, { host, year, venueLabel: ws.name, allPapersOnTopic: isMechInterpName(ws.name) });
    if (!papers.length) {
      // Sessions only, or a human check (e.g. NeurIPS 2025 #109547) — list by hand.
      byHand.push({ title: ws.name, url: ws.url, reason: 'no paper rows (sessions only, or a human check on the page)', workshop: true });
      continue;
    }
    for (const p of papers) {
      p.routes = ['venues'];
      p.found_by = [{ route: 'venues', via: ws.name }];
      const needsText = !p.abstract && (p.from_interp_workshop || worth(p.title));
      if (needsText && opened < openCap) {
        const pp = await getText(p.url);
        if (pp.text) {
          const ab = abstractFromPaperPage(pp.text, abstractAfterHeading);
          if (ab) p.abstract = ab;
          opened += 1;
        }
      }
    }
    works.push(...papers);
  }
  return { works, byHand, reason: null };
}

// The first 2,000 characters of a page's ARTICLE (item 1): `htmlToText` keeps the
// article and drops menus. Returns null when nothing substantial remains.
function articleOpening(html) {
  const text = htmlToText(html).trim();
  return text.length > 40 ? text.slice(0, 2000) : null;
}

// --- Route 1: citations -----------------------------------------------------

const refsCacheName = (paperId) => `refs/${paperId}.json`;

// One graph paper's reference list (A/B/C7). Fetch the bibliography (arXiv HTML,
// else PDF; or the page for a non-arXiv paper), fill titles/ids/abstracts from
// Semantic Scholar's references, and return { usable, entries, s2refs }. A failed
// fetch is NOT cached as finished (C7): only a usable list is cached.
async function fetchReferenceList(dir, paper, { clients, refresh, logger }) {
  const name = refsCacheName(paper.id);
  if (!refresh && cacheFileExists(dir, name)) {
    try {
      const cached = JSON.parse(readCacheFile(dir, name));
      if (cached.usable) return cached;
    } catch {
      /* refetch */
    }
  }
  const arxivId = graphPaperArxivId(paper);
  let result = { usable: false, entries: [] };
  let s2refs = [];
  try {
    if (arxivId) {
      let html = null;
      try {
        html = await clients.arxivClient.request(`${ARXIV_HTML_BASE}/${arxivId}`);
      } catch (err) {
        logger.log(`discover: no HTML for ${paper.id} (${err.message}); trying the PDF.`);
      }
      if (html) result = parseArxivHtmlBibliography(html);
      if (!result.usable) {
        try {
          const bytes = await clients.arxivClient.requestBytes(`${ARXIV_PDF_BASE}/${arxivId}`);
          result = parsePdfReferences(await pdfToText(bytes));
        } catch (err) {
          logger.log(`discover: no PDF references for ${paper.id} (${err.message}).`);
        }
      }
    } else if (paper.link) {
      const res = await clients.siteClient.requestText(paper.link, { allowStatuses: [401, 403, 404] });
      if (res && !res.notOk) {
        const links = linksFromIndex(res, paper.link).map((l) => ({ text: l.title, title: l.title || null, urls: [l.url], arxiv_ids: [], dois: [], year: null }));
        result = { usable: links.length > 0, entries: links };
      }
    }
    const s2id = s2PaperIdFor({ arxiv_id: arxivId, doi: paper.doi });
    if (s2id) {
      try {
        s2refs = await s2References(clients.s2Client, s2id);
        if (result.entries.length) {
          fillTitlesFromS2(result.entries, s2refs.map((r) => ({ title: r.title, year: r.year, arxivId: r.arxiv_id, doi: r.doi, venue: r.venue })));
        }
      } catch (err) {
        logger.log(`discover: Semantic Scholar references unavailable for ${paper.id} (${err.message}).`);
      }
    }
  } catch (err) {
    logger.log(`discover: reference list failed for ${paper.id} (${err.message}).`);
  }
  const out = { usable: result.usable, entries: result.entries, s2refs };
  if (out.usable) writeCacheFile(dir, name, JSON.stringify(out)); // C7: do not cache a failed fetch
  return out;
}

// Turn one paper's reference entries + Semantic Scholar references into candidate
// works (A): one candidate per arXiv id and per DOI in an entry; a URL-only entry is
// a candidate keyed by its URL; EVERY Semantic Scholar reference is a candidate too.
// Entries with no title, id or URL are counted (A5).
function backwardCandidates(paperId, entries, s2refs) {
  const works = [];
  let untitledUnusable = 0;
  for (const e of entries) {
    const ids = e.arxiv_ids || [];
    const dois = e.dois || [];
    const abstract = e.abstract || null;
    if (ids.length || dois.length) {
      // A6: one candidate per id / per DOI. But when an entry holds SEVERAL ids the
      // title cannot be assigned to any one of them, so give a title (and abstract)
      // only when there is a single id/DOI (item 4) — otherwise the merge would
      // wrongly join different works by a shared title.
      const single = ids.length + dois.length === 1;
      for (const id of ids) works.push(mkBackward({ arxiv_id: id, title: single ? e.title : null, year: e.year, venue: e.venue, abstract: single ? abstract : null }, paperId));
      for (const d of dois) works.push(mkBackward({ doi: d, title: single ? e.title : null, year: e.year, venue: e.venue, abstract: single ? abstract : null }, paperId));
    } else if (e.title) {
      works.push(mkBackward({ title: e.title, year: e.year, venue: e.venue, abstract, url: (e.urls || [])[0] || null, urls: e.urls }, paperId));
    } else if ((e.urls || []).length) {
      // A4: a URL-only entry is a candidate, stored by its URL.
      works.push(mkBackward({ title: null, url: e.urls[0], urls: e.urls }, paperId));
    } else {
      untitledUnusable += 1; // A5
    }
  }
  // A3: every Semantic Scholar reference is a candidate, matched or not.
  for (const r of s2refs || []) {
    if (!r.arxiv_id && !r.doi && !r.title) continue;
    works.push(mkBackward({ arxiv_id: r.arxiv_id, doi: r.doi, title: r.title, year: r.year, venue: r.venue, abstract: r.abstract, published: r.published }, paperId));
  }
  return { works, untitledUnusable };
}
function mkBackward(fields, paperId) {
  return {
    arxiv_id: fields.arxiv_id || null,
    doi: fields.doi || null,
    title: fields.title || null,
    url: fields.url || null,
    urls: fields.urls || (fields.url ? [fields.url] : []),
    venue: fields.venue || null,
    abstract: fields.abstract || null,
    published: fields.published || (fields.year ? `${fields.year}-01-01` : null),
    routes: ['citations'],
    found_by: [{ route: 'citations', via: `${paperId} (bibliography)` }]
  };
}

// The most-cited pre-window works, keyed by id or title, with a representative
// title/abstract so the topic filter can judge them (F1). Returns records.
function preWindowCitedWorks(refsByPaper, windowFromYear) {
  const counts = new Map();
  for (const entries of Object.values(refsByPaper)) {
    const seen = new Set();
    for (const e of entries) {
      const id = (e.arxiv_ids || [])[0];
      const bare = id ? id.replace(/v\d+$/i, '') : null;
      const month = bare ? monthFromArxivId(bare) : null;
      const year = month ? Number(month.slice(0, 4)) : e.year;
      if (year == null || year >= windowFromYear) continue;
      const key = (bare && `arxiv:${bare}`) || ((e.dois || [])[0] && `doi:${(e.dois || [])[0]}`) || (e.title && `title:${matchTitle(e.title)}`);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!counts.has(key)) counts.set(key, { key, arxiv_id: bare, doi: (e.dois || [])[0] || null, title: e.title || null, abstract: e.abstract || null, cites_count: 0 });
      counts.get(key).cites_count += 1;
    }
  }
  return [...counts.values()];
}

function citingToWork(c, via) {
  return {
    arxiv_id: c.arxiv_id,
    doi: c.doi,
    title: c.title,
    abstract: c.abstract || null,
    published: c.published,
    routes: ['citations'],
    found_by: [{ route: 'citations', via }],
    cites_count: 1
  };
}

// Route 1 forwards: works published since the window that cite a seed paper,
// counting how many seeds each cites (V2).
async function route1Forwards(dir, seeds, { clients, windowFrom, logger }) {
  const byKey = new Map();
  for (const seed of seeds) {
    const s2id = s2PaperIdFor(seed);
    if (!s2id) continue;
    let citing;
    try {
      citing = await s2Citations(clients.s2Client, s2id);
    } catch (err) {
      logger.log(`discover: forward citations unavailable for ${s2id} (${err.message}).`);
      continue;
    }
    for (const c of citing) {
      if (!c.published || (windowFrom && c.published < windowFrom)) continue;
      const key = (c.arxiv_id && `arxiv:${c.arxiv_id}`) || (c.doi && `doi:${c.doi}`) || (c.title && `title:${matchTitle(c.title)}`);
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, citingToWork(c, s2id));
      else byKey.get(key).cites_count += 1;
      const w = byKey.get(key);
      if (c.abstract && !w.abstract) w.abstract = c.abstract;
    }
  }
  return [...byKey.values()];
}

// --- Route 2: venues --------------------------------------------------------

function matchesVenueKeyword(title, keywords) {
  const t = String(title || '');
  return keywords.some((k) => {
    const kw = String(k);
    if (kw === 'SAE') return /\bSAEs?\b/.test(t);
    return new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(t);
  });
}

function yearsFrom(fromYear, windowTo) {
  const end = Number(String(windowTo).slice(0, 4));
  const out = [];
  for (let y = fromYear; y <= end; y++) out.push(y);
  return out;
}

async function route2Venues(dir, { config, settings, clients, known, limits = {}, logger }) {
  const works = [];
  const venueStatus = [];
  const byHand = [];
  const keywords = settings.venue_title_keywords || [];
  // Open a conference paper page only when the title is worth it AND is not already
  // in the graph (item 1); the cross-route "already has text" is handled by the merge.
  const shouldFetch = (title) => worthFetching(title) && !known.inGraph({ title });

  // Which conferences the sample limits to (and how many pages each).
  const confLimit = limits.conferences || null; // list of {id, year} or null = all
  const pageCap = limits.conferencePages != null ? limits.conferencePages : Infinity;

  const tmlrDone = new Set();
  for (const v of settings.venues || []) {
    const years = v.years || (v.from_year ? yearsFrom(v.from_year, config.window.to) : []);
    for (const year of years) {
      if (confLimit && !confLimit.some((c) => c.id === v.id && c.year === year)) continue;
      const label = v.years || v.from_year ? `${v.id} ${year}` : v.id;
      if (v.id === 'TMLR') {
        if (tmlrDone.size) continue;
        tmlrDone.add('done');
      }
      try {
        let found = [];
        let incomplete = false;
        let reason = null;
        if (v.source === 'openreview') {
          const r = await listOpenReviewVenue(v, year, { clients, keywords, config, known, shouldFetch, pageCap, logger });
          found = r.works;
          incomplete = r.incomplete;
          reason = r.reason;
          byHand.push(...(r.byHand || []));
        } else if (v.source === 'acl') {
          found = await aclEventPapers(clients.aclClient, { venue: v.id, year });
          if (/blackbox/i.test(v.id)) for (const f of found) f.from_interp_workshop = true;
        }
        for (const f of found) {
          f.routes = ['venues'];
          // Keep a workshop's own via; only label plain conference papers.
          if (!f.found_by || !f.found_by.length) f.found_by = [{ route: 'venues', via: label }];
        }
        works.push(...found);
        venueStatus.push({ venue: label, read: found.length > 0 && !incomplete, incomplete, count: found.length, reason: reason || (found.length ? null : 'not public yet, or could not be read') });
      } catch (err) {
        venueStatus.push({ venue: label, read: false, incomplete: true, reason: `could not be read: ${err.message}` });
      }
    }
  }

  const openAlexStatus = await route2OpenAlexNoRestriction(dir, { config, clients, works });
  return { works, venueStatus, openAlexStatus, byHand };
}

// One OpenReview-sourced conference and year (C2/C3/C4): prefer OpenReview /notes
// when it answers; else the conference's own virtual list; keyword-prefilter the
// main conference's titles before fetching abstracts; keep every paper of an
// interpretability workshop; report incomplete rather than silent empty.
async function listOpenReviewVenue(v, year, { clients, keywords, config, known, shouldFetch, pageCap = Infinity, logger }) {
  const out = [];
  const byHand = [];
  let incomplete = false;
  const reasons = [];
  // A getText that reports (not throws) non-ok statuses, for the conference site.
  const getText = async (url) => {
    try {
      const res = await clients.siteClient.requestText(url, { allowStatuses: [401, 403, 404] });
      return res && res.notOk ? { notOk: true, status: res.status } : { text: res };
    } catch (err) {
      return { error: err.message };
    }
  };

  // Main conference list: OpenReview /notes when it answers, else the conference's
  // own virtual list, with the strong/weak page-fetch gate (item 1).
  const venueId = venueIdFor(v.id, year) || (v.openreview_track ? `${venueIdFor(v.id.replace(/ .*/, ''), year) || ''}` : null);
  let main = [];
  if (venueId && !v.openreview_track) {
    try {
      main = await openReviewVenueNotes(clients.openReviewClient, venueId, { venueLabel: `${v.id} ${year}` });
    } catch (err) {
      reasons.push(`OpenReview /notes refused (${err.message})`);
    }
  }
  if (!main.length && v.virtual_host) {
    const r = await listConferenceVirtual(v.virtual_host, year, { clients, keywords, shouldFetch, pageCap, logger });
    main = r.works;
    if (r.incomplete) {
      incomplete = true;
      reasons.push(r.reason);
    }
  } else {
    main = main.filter((w) => matchesVenueKeyword(w.title, keywords));
  }
  out.push(...main);

  // Interpretability/mechanistic workshops — read from the conference's OWN virtual
  // site (review item 3; OpenReview /notes for workshops is refused). Only the main
  // conference entry does this (not the extra tracks), and only once per host/year.
  if (v.virtual_host && !v.openreview_track) {
    const ws = await fetchConferenceWorkshops(v.virtual_host, year, { getText, worth: shouldFetch || worthFetching, openCap: pageCap, logger });
    out.push(...ws.works);
    byHand.push(...ws.byHand);
    if (ws.reason) reasons.push(ws.reason);
  }
  return { works: out, byHand, incomplete, reason: reasons.join('; ') || null };
}

// A conference's own published list (C2/C4): <host>/virtual/<year>/papers.html lists
// every paper with a link to its own page, which holds the abstract. Keyword-filter
// titles, then fetch abstracts for the kept ones.
async function listConferenceVirtual(host, year, { clients, keywords, shouldFetch, pageCap = Infinity, logger }) {
  const base = `https://${host}/virtual/${year}`;
  const res = await clients.siteClient.requestText(`${base}/papers.html`, { allowStatuses: [401, 403, 404] });
  if (!res || res.notOk) return { works: [], incomplete: true, reason: `${host} virtual list returned HTTP ${(res && res.status) || 'error'}` };
  // Keep only real paper pages: /virtual/<year>/poster|oral|spotlight|paper/<number>
  // (item 3) — menu links ("Login", schedules) are dropped.
  const paperPath = new RegExp(`/virtual/${year}/(poster|oral|spotlight|paper)/\\d+`, 'i');
  const links = linksFromIndex(res, `${base}/papers.html`).filter((l) => paperPath.test(l.url) && l.title && l.title.length > 8);
  const byUrl = new Map();
  for (const l of links) if (!byUrl.has(l.url)) byUrl.set(l.url, l);
  const kept = [...byUrl.values()].filter((l) => matchesVenueKeyword(l.title, keywords));
  const works = [];
  let opened = 0;
  for (const l of kept) {
    const w = { title: l.title, url: l.url, published: `${year}-01-01` };
    // Fetch the paper page for its abstract and an OpenReview link, but only when the
    // title clears the strong/weak gate and is not already covered (item 1/3), and
    // within the page cap (used by --sample).
    if ((shouldFetch ? shouldFetch(l.title) : true) && opened < pageCap) {
      opened += 1;
      try {
        const page = await clients.siteClient.requestText(l.url, { allowStatuses: [401, 403, 404] });
        if (page && !page.notOk) {
          const ab = abstractAfterHeading(page);
          if (ab) w.abstract = ab;
          else w.no_abstract = 'no "Abstract" heading on the page';
          const orId = openReviewIdFrom(page);
          if (orId) w.openreview_id = orId;
        }
      } catch (err) {
        logger.log(`discover: ${host} paper page ${l.url} unavailable (${err.message}).`);
      }
    }
    works.push(w);
  }
  return { works, incomplete: false, reason: null };
}

async function route2OpenAlexNoRestriction(dir, { config, clients, works }) {
  const status = { read: false, reason: null, count: 0 };
  if (!clients.openAlexClient) {
    status.reason = 'OPENALEX_API_KEY not set; the no-restriction search was skipped';
    return status;
  }
  const fields = config.search.openalex_fields || [];
  const requiredTerms = config.search.required_terms || [];
  for (const term of config.search.terms) {
    try {
      const { entries } = await openAlexSearchTerm(clients.openAlexClient, { term, from: config.window.from, to: config.window.to, fields, arxivOnly: false });
      for (const e of entries) {
        const text = `${e.title || ''} ${e.abstract || ''}`.toLowerCase();
        if (requiredTerms.length && !requiredTerms.some((t) => text.includes(String(t).toLowerCase()))) continue;
        e.routes = ['venues'];
        e.found_by = [{ route: 'venues', via: `openalex-no-restriction:${term}` }];
        works.push(e);
        status.count += 1;
      }
    } catch (err) {
      status.reason = `could not be read: ${err.message}`;
    }
  }
  status.read = status.count > 0 || !status.reason;
  return status;
}

// --- Route 3: sites ---------------------------------------------------------

async function route3Sites(dir, { settings, refsByPaper, graphHosts, clients, byHand, logger }) {
  const ignore = settings.ignore_hosts || [];
  const hostMap = collectHostCitations(refsByPaper, ignore);
  const { sites, single } = classifySites(hostMap, { ignoreHosts: ignore, graphHosts });

  const siteRecords = [];
  const works = [];
  for (const site of sites) {
    const rec = { host: site.host, papers_citing: site.paper_count, listed_by: null, pages_found: 0, new_pages: 0, incomplete: false, reason: null };
    // The pages the graph's papers cite on this host — used to check the listing is
    // not silently incomplete (C6).
    const citedUrls = (hostMap.get(site.host) || { entries: [] }).entries.flatMap((e) => (e.urls ? e.urls : [])).filter((u) => hostOf(u) === site.host);
    try {
      const listed = await listSite(dir, site.host, { settings, clients, logger });
      rec.listed_by = listed.listedBy;
      rec.reason = listed.reason;
      // Compare normalized (item 4): the same page cited differently must match.
      const listedUrls = new Set(listed.works.map((w) => normalizeUrl(w.url)));
      const missing = citedUrls.filter((u) => !listedUrls.has(normalizeUrl(u)));
      if (listed.listedBy !== 'by_hand' && missing.length) {
        rec.incomplete = true;
        rec.reason = `${(rec.reason ? rec.reason + '; ' : '')}listing missed ${missing.length} cited page(s), e.g. ${missing[0]}`;
      }
      // Keep in-window pages only once dated (C5).
      const kept = listed.works.filter((w) => !w.published || w.published >= settings.__windowFrom);
      rec.pages_found = kept.length;
      for (const w of kept) {
        w.routes = ['sites'];
        w.found_by = [{ route: 'sites', via: site.host }];
        works.push(w);
      }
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
  return { works, siteRecords, single };
}

// List a site's pages (C5): LessWrong via its documented API; Transformer Circuits
// via its index; any other site via its sitemap (all children), else its index and
// cited pages. Never works around a block. Fetches a page's opening for text.
async function listSite(dir, host, { settings, clients, logger }) {
  if (/lesswrong\.com$|alignmentforum\.org$/.test(host)) {
    const tags = settings.lesswrong_tags || ['sparse-autoencoders-saes', 'interpretability-ml-and-ai'];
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
    try {
      const r = await lessWrongPostsBySearch(clients.lessWrongClient, 'sparse autoencoder interpretability');
      lists.push(r.posts);
    } catch {
      /* search unavailable */
    }
    const posts = dedupePosts(lists);
    for (const p of posts) {
      if (p.abstract) cacheAbstract(dir, p);
    }
    return { works: posts, listedBy: 'lesswrong_api', reason: short ? 'fewer posts than the page reported; incomplete' : null };
  }

  const origin = `https://${host}`;
  const robots = await fetchRobots(clients.siteClient, origin);

  if (/transformer-circuits\.pub$/.test(host)) {
    if (!robots.allowed('/')) return { works: [], listedBy: 'by_hand', reason: 'robots.txt disallows listing' };
    const res = await clients.siteClient.requestText(origin + '/', { allowStatuses: [401, 403] });
    if (res && res.notOk) return { works: [], listedBy: 'by_hand', reason: `index returned HTTP ${res.status} (login or bot check); list by hand` };
    const entries = parseTransformerCircuitsIndex(res, origin + '/');
    const works = entries.map((e) => ({ title: e.title, url: e.url, published: e.date || (yearFromUrl(e.url) ? `${yearFromUrl(e.url)}-01-01` : null) }));
    return { works, listedBy: 'index', reason: null };
  }

  // Generic site: sitemap (all children), else index links + cited pages.
  if (robots.allowed('/sitemap.xml')) {
    const sm = await clients.siteClient.requestText(origin + '/sitemap.xml', { allowStatuses: [401, 403, 404] });
    if (sm && !sm.notOk) {
      let locs = sitemapLocs(sm);
      if (isSitemapIndex(sm) && locs.length) {
        const all = [];
        for (const child of locs) {
          const c = await clients.siteClient.requestText(child, { allowStatuses: [401, 403, 404] });
          if (c && !c.notOk) all.push(...sitemapLocs(c));
        }
        locs = all;
      }
      locs = locs.filter((u) => robots.allowed(new URL(u).pathname));
      if (locs.length) return { works: locs.map((u) => ({ url: u, title: null, published: yearFromUrl(u) ? `${yearFromUrl(u)}-01-01` : null })), listedBy: 'sitemap', reason: null };
    }
  }
  if (!robots.allowed('/')) return { works: [], listedBy: 'by_hand', reason: 'robots.txt disallows listing' };
  const res = await clients.siteClient.requestText(origin + '/', { allowStatuses: [401, 403] });
  if (res && res.notOk) return { works: [], listedBy: 'by_hand', reason: `index returned HTTP ${res.status} (login or bot check); list by hand` };
  const links = linksFromIndex(res, origin + '/').filter((l) => robots.allowed(new URL(l.url).pathname));
  if (!links.length) return { works: [], listedBy: 'by_hand', reason: 'no listable links (page may need a browser); list by hand' };
  return { works: links.map((l) => ({ url: l.url, title: l.title, published: yearFromUrl(l.url) ? `${yearFromUrl(l.url)}-01-01` : null })), listedBy: 'index', reason: null };
}

// --- Route 4: wider words ---------------------------------------------------

async function route4Words(dir, { config, settings, clients, logger }) {
  const works = [];
  if (!clients.openAlexClient) return { works, read: false, reason: 'OPENALEX_API_KEY not set; route 4 was skipped' };
  const fields = config.search.openalex_fields || [];
  const requiredTerms = config.search.required_terms || [];
  for (const term of settings.extra_words || []) {
    try {
      const { entries } = await openAlexSearchTerm(clients.openAlexClient, { term, from: config.window.from, to: config.window.to, fields, arxivOnly: true });
      for (const e of entries) {
        const text = `${e.title || ''} ${e.abstract || ''}`.toLowerCase();
        if (requiredTerms.length && !requiredTerms.some((t) => text.includes(String(t).toLowerCase()))) continue;
        e.routes = ['words'];
        e.found_by = [{ route: 'words', via: term }];
        works.push(e);
      }
    } catch (err) {
      logger.log(`discover: OpenAlex word "${term}" unavailable (${err.message}).`);
    }
  }
  return { works, read: true, reason: null };
}

// --- held-out lists ---------------------------------------------------------

async function fetchHeldOutList(dir, arxivId, { clients, refresh, logger }) {
  const name = `held-out/${arxivId}.json`;
  if (!refresh && cacheFileExists(dir, name)) {
    try {
      const cached = JSON.parse(readCacheFile(dir, name));
      if (cached.usable) return cached;
    } catch {
      /* refetch */
    }
  }
  let result = { usable: false, entries: [] };
  let s2refs = [];
  try {
    let html = null;
    try {
      html = await clients.arxivClient.request(`${ARXIV_HTML_BASE}/${arxivId}`);
    } catch {
      /* PDF */
    }
    if (html) result = parseArxivHtmlBibliography(html);
    if (!result.usable) {
      const bytes = await clients.arxivClient.requestBytes(`${ARXIV_PDF_BASE}/${arxivId}`);
      result = parsePdfReferences(await pdfToText(bytes));
    }
    try {
      s2refs = await s2References(clients.s2Client, `ARXIV:${arxivId}`);
      if (result.entries.length) fillTitlesFromS2(result.entries, s2refs.map((r) => ({ title: r.title, year: r.year, arxivId: r.arxiv_id, doi: r.doi, venue: r.venue })));
    } catch {
      /* ignore */
    }
  } catch (err) {
    logger.log(`discover: held-out list ${arxivId} could not be read (${err.message}).`);
  }
  const out = { usable: result.usable, entries: result.entries, s2refs };
  if (out.usable) writeCacheFile(dir, name, JSON.stringify(out));
  return out;
}

// Held-out reference entries + their S2 refs as work records (A matching), and the
// read stats (how many entries had a title or id, out of how many).
function heldOutWorks(entries, s2refs, listId) {
  const works = [];
  let readable = 0;
  for (const e of entries) {
    const id = (e.arxiv_ids || [])[0] || null;
    const doi = (e.dois || [])[0] || null;
    const hasText = Boolean(id || doi || e.title);
    if (hasText) readable += 1;
    if (!hasText) continue;
    works.push(mkHeldOut({ arxiv_id: id, doi, title: e.title, year: e.year, abstract: e.abstract }, listId));
  }
  for (const r of s2refs || []) {
    if (!r.arxiv_id && !r.doi && !r.title) continue;
    works.push(mkHeldOut({ arxiv_id: r.arxiv_id, doi: r.doi, title: r.title, year: r.year, abstract: r.abstract, published: r.published }, listId));
  }
  // Merge the two lists first, so a work that is both a parsed entry and a Semantic
  // Scholar reference counts once (item 4) — this is why ~100 distinct works, not ~200.
  return { works: mergeWorks(works), readable, total: entries.length };
}
function mkHeldOut(f, listId) {
  return {
    arxiv_id: f.arxiv_id || null,
    doi: f.doi || null,
    title: f.title || null,
    abstract: f.abstract || null,
    published: f.published || (f.year ? `${f.year}-01-01` : null),
    routes: [],
    found_by: [{ route: 'held_out_list', via: listId }]
  };
}

// --- assembly ---------------------------------------------------------------

// Load every route's cached works, merge, date, status, topic-filter, apply
// screening verdicts, flag duplicates, split set-aside to the cache, measure, and
// write candidates.json / sites.json / report.md.
function assembleAndWrite(dir, { config, settings, graph, graphPapers, round, routeMeta, siteResult, heldOutStats, logger }) {
  const windowFrom = config.window.from;
  const all = [];
  for (const route of ROUTE_FILES) {
    const cache = readRouteCache(dir, route);
    if (cache) all.push(...cache.works);
  }

  let merged = mergeWorks(all);
  const known = buildKnownIndex({ papers: readPapers(dir).papers, graphPapers });
  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];
  const screened = readScreened(dir);

  for (const w of merged) {
    w.published = resolvePublished(w); // B4: arXiv id month wins
    w.key = workKey(w);
    // Abstracts never go into the committed candidates.json — cache them and drop
    // the field (the repository is public).
    if (w.abstract) cacheAbstract(dir, w, w.abstract);
    delete w.abstract;
    const heldOnly = (w.found_by || []).every((f) => f.route === 'held_out_list');
    w.status = workStatus(w, known, windowFrom);
    if (w.status === 'new' && heldOnly && (w.routes || []).length === 0) {
      // Found only by a held-out list: still screened like the rest, marked so (E4).
      w.held_out_only = true;
    }
    if (w.status === 'new') {
      const decision = topicDecision(w, workFields(dir, w), { topicWords, requiredTerms });
      w.topic_pass = decision.pass;
      w.topic_reason = decision.reason;
    }
    // Apply an existing screening verdict by ANY of the work's keys (D1).
    for (const k of workKeys(w)) {
      if (screened[k]) {
        w.screen = screened[k].in_scope ? 'in_scope' : 'out_of_scope';
        w.screen_reason = screened[k].reason;
        break;
      }
    }
    if (w.status === 'new' && !w.screen) w.screen = w.topic_pass ? 'pending' : 'set_aside';
  }

  // Duplicate flagging (fast; D4), topic-passing works + papers.json titles.
  const papersTitles = readPapers(dir).papers.map((p) => p.title).filter(Boolean);
  flagPossibleDuplicatesIndexed(merged, { papersTitles });

  // Measurement, overlaps, estimate (over the merged list).
  const measurement = measureHeldOut(merged, { windowFrom, heldOutStats });
  const overlaps = routeOverlaps(merged);
  const perRoute = routeCounts(merged);
  const chapman = captureRecapture(merged);

  // Suggested words (V5).
  const suggestions = computeSuggestions(dir, merged, { config, settings });

  // Split set-aside works to the cache; keep only counts in the committed file (D5).
  const keep = [];
  const setAside = [];
  const setAsideCounts = {};
  for (const w of merged) {
    if (w.status === 'new' && w.topic_pass === false && w.screen === 'set_aside') {
      setAside.push(w);
      const r = w.topic_reason || 'set aside';
      setAsideCounts[r] = (setAsideCounts[r] || 0) + 1;
    } else {
      keep.push(w);
    }
  }
  writeSetAside(dir, setAside);

  const inScopeCount = keep.filter((w) => w.screen === 'in_scope').length;
  const prior = existsSync(discoveryPaths(dir).candidates) ? (readCandidates(dir).rounds || []) : [];
  const rounds = [...prior.filter((r) => r.round < round), { round, in_scope_screened: inScopeCount }];

  const candidates = {
    round,
    rounds,
    works: keep,
    set_aside_counts: setAsideCounts,
    per_route: perRoute,
    overlaps,
    chapman,
    measurement,
    suggestions,
    venues: routeMeta.venueStatus || [],
    openalex_no_restriction: routeMeta.openAlexStatus || { read: false, reason: 'not run' },
    route4: routeMeta.route4 || { read: false, reason: 'not run' },
    route1: routeMeta.route1 || { usable: 0, unusable: [] }
  };
  writeCandidates(dir, candidates);
  writeSites(dir, { sites: siteResult.siteRecords, single_cited: siteResult.single });
  writeDiscoveryReport({ dir, config });
  return candidates;
}

// Measure each held-out list against the merged works (E1/E2): the found share
// overall, per route, for topic-passing works, and (after screening) for in-scope
// works. Matching is by any shared key (same as the merge).
function measureHeldOut(merged, { windowFrom, heldOutStats }) {
  // Index every merged work by each of its keys, with its routes/topic/screen.
  const byKey = new Map();
  for (const w of merged) for (const k of workKeys(w)) byKey.set(k, w);

  const lists = [];
  const ROUTES = ['citations', 'venues', 'sites', 'words'];
  for (const stat of heldOutStats) {
    const inWindow = stat.works.filter((w) => !resolvePublished(w) || resolvePublished(w) >= windowFrom);
    let found = 0;
    const byRoute = Object.fromEntries(ROUTES.map((r) => [r, 0]));
    let topicInWindow = 0;
    let topicFound = 0;
    let inscopeInWindow = 0; // new works screened in scope
    let inscopeFound = 0;
    let inclGraphInWindow = 0; // the same, but also counting works already in the graph
    let inclGraphFound = 0;
    const notFound = [];
    for (const w of inWindow) {
      const hit = workKeys(w).map((k) => byKey.get(k)).find(Boolean);
      const routesOfHit = hit ? (hit.routes || []).filter((r) => ROUTES.includes(r)) : [];
      const wasFound = routesOfHit.length > 0;
      if (wasFound) {
        found += 1;
        for (const r of routesOfHit) byRoute[r] += 1;
      } else {
        notFound.push({ title: w.title, arxiv_id: w.arxiv_id, reason: w.title || w.arxiv_id ? null : 'no title or id to match on' });
      }
      if (hit && hit.topic_pass) {
        topicInWindow += 1;
        if (wasFound) topicFound += 1;
      }
      const inScopeNew = hit && hit.screen === 'in_scope';
      const inGraph = hit && hit.status === 'in_graph';
      if (inScopeNew) {
        inscopeInWindow += 1;
        if (wasFound) inscopeFound += 1;
      }
      if (inScopeNew || inGraph) {
        inclGraphInWindow += 1;
        if (wasFound || inGraph) inclGraphFound += 1; // an in-graph work is "found" by definition
      }
    }
    lists.push({
      id: stat.id,
      references_read: stat.readable,
      references_total: stat.total,
      in_window: inWindow.length,
      found,
      share: inWindow.length ? found / inWindow.length : null,
      by_route: byRoute,
      topic_share: topicInWindow ? topicFound / topicInWindow : null,
      inscope_found: inscopeFound,
      inscope_in_window: inscopeInWindow,
      inscope_share: inscopeInWindow ? inscopeFound / inscopeInWindow : null,
      inscope_incl_graph_found: inclGraphFound,
      inscope_incl_graph_in_window: inclGraphInWindow,
      inscope_incl_graph_share: inclGraphInWindow ? inclGraphFound / inclGraphInWindow : null,
      not_found: notFound
    });
  }
  // The headline in-scope share across all held-out lists (E2).
  const totIn = lists.reduce((a, l) => a + l.inscope_in_window, 0);
  const totFound = lists.reduce((a, l) => a + l.inscope_found, 0);
  return { lists, inscope_share: totIn ? totFound / totIn : null, inscope_found: totFound, inscope_in_window: totIn };
}

function computeSuggestions(dir, works, { config, settings }) {
  const texts = works
    .filter((w) => w.arxiv_id && w.status === 'new' && w.topic_pass && !(w.found_by || []).some((f) => /openalex-no-restriction/.test(f.via || '') || f.route === 'words'))
    .map((w) => {
      const { title, abstract } = workFields(dir, w);
      return `${title} ${abstract}`;
    });
  return suggestWords(texts, { searchTerms: config.search.terms || [], extraWords: settings.extra_words || [] });
}

// --- the search command -----------------------------------------------------

export async function discoverSearch({
  dir,
  env = process.env,
  round = 1,
  only = null,
  refresh = false,
  sample = false,
  skipProbe = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  now = () => new Date(),
  logger = console,
  ...injected
} = {}) {
  if (sample) return discoverSample({ dir, env, fetchImpl, now, logger, ...injected });
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new Error('This run has no graph.json; `qx discover` works on a finished graph.');
  const settings = readOrInitSettings(dir, config);
  settings.__windowFrom = config.window.from;
  mkdirSync(discoveryPaths(dir).dir, { recursive: true });
  const clients = buildClients({ env, fetchImpl, now, logger, injected });

  // Probe every service first (H): stop if arXiv or Semantic Scholar fails; for the
  // others, say what will be missing and (interactively) ask whether to continue.
  if (!skipProbe) {
    logger.log('discover: probing services first...');
    const probe = await discoverProbe({ dir, env, fetchImpl, now, logger, ...injected });
    if (!probe.critical.arxiv || !probe.critical.s2) {
      logger.log('discover: arXiv or Semantic Scholar could not be read; these are required. Stopping.');
      return { stopped: true, reason: 'probe-critical-failed', probe: probe.results };
    }
    const failed = probe.results.filter((r) => !r.ok && !/arXiv|Semantic Scholar/.test(r.name));
    if (failed.length) {
      logger.log(`discover: ${failed.length} non-critical service(s) could not be read; those sources will be missing: ${failed.map((f) => f.name).join(', ')}.`);
      if (interactive && !yes) {
        const answer = await ask();
        if (!/^y(es)?$/i.test(String(answer).trim())) {
          logger.log('Stopped.');
          return { stopped: true, reason: 'declined-after-probe', probe: probe.results };
        }
      }
    }
  }
  const windowFrom = config.window.from;
  const windowFromYear = Number(String(windowFrom).slice(0, 4));
  const heldOut = new Set(settings.held_out_lists || []);
  const run = (name) => !only || only === name;

  const graphPapers = (graph.papers || []).filter((p) => p.processed !== false);
  const route1Papers = graphPapers.filter((p) => !heldOut.has(graphPaperArxivId(p)));
  // Known index (papers.json + graph), so routes can skip pages already in the graph.
  const knownIndex = buildKnownIndex({ papers: readPapers(dir).papers, graphPapers });

  const routeMeta = {};

  // Round 2 (D3): follow references/citations of works newly found IN SCOPE.
  let round2Seeds = null;
  if (round >= 2) {
    const prev = existsSync(discoveryPaths(dir).candidates) ? readCandidates(dir) : { works: [] };
    round2Seeds = (prev.works || []).filter((w) => w.status === 'new' && w.topic_pass && w.screen === 'in_scope' && w.arxiv_id);
    logger.log(`discover: round ${round} follows ${round2Seeds.length} newly in-scope work(s).`);
  }

  // ---- Route 1: citations ----
  const refsByPaper = {};
  const unusablePapers = [];
  if (run('citations')) {
    if (round >= 2 && round2Seeds) {
      // Backward + forward for the newly in-scope works, appended to the caches.
      const prevBackward = readRouteCache(dir, 'backward') || { works: [] };
      const prevForward = readRouteCache(dir, 'forward') || { works: [] };
      const newBackward = [];
      for (const seed of round2Seeds) {
        const paperId = `arxiv-${seed.arxiv_id}`;
        const refs = await fetchReferenceList(dir, { id: paperId, link: null }, { clients, refresh, logger });
        const bc = backwardCandidates(paperId, refs.entries, refs.s2refs);
        newBackward.push(...bc.works);
      }
      const newForward = await route1Forwards(dir, round2Seeds.map((s) => ({ arxiv_id: s.arxiv_id, doi: s.doi })), { clients, windowFrom, logger });
      writeRouteCache(dir, 'backward', { works: [...prevBackward.works, ...newBackward] });
      writeRouteCache(dir, 'forward', { works: [...prevForward.works, ...newForward] });
    } else {
      logger.log(`discover: route 1 (citations) over ${route1Papers.length} graph paper(s)...`);
      const backwardWorks = [];
      let untitled = 0;
      for (const p of route1Papers) {
        const refs = await fetchReferenceList(dir, p, { clients, refresh, logger });
        refsByPaper[p.id] = refs.entries;
        if (!refs.usable) unusablePapers.push(p.id);
        const bc = backwardCandidates(p.id, refs.entries, refs.s2refs);
        backwardWorks.push(...bc.works);
        untitled += bc.untitledUnusable;
      }
      // Forward: graph papers + the most-cited pre-window works that pass the topic
      // filter (F1).
      const topicWords = settings.topic_words || [];
      const requiredTerms = config.search.required_terms || [];
      const preCited = preWindowCitedWorks(refsByPaper, windowFromYear)
        .filter((w) => topicDecision(w, { title: w.title || '', abstract: w.abstract || '' }, { topicWords, requiredTerms }).pass)
        .sort((a, b) => b.cites_count - a.cites_count)
        .slice(0, settings.top_cited_before_window || 15);
      const seeds = [
        ...route1Papers.map((p) => ({ arxiv_id: graphPaperArxivId(p), doi: p.doi || null })).filter((s) => s.arxiv_id || s.doi),
        ...preCited
      ];
      const forwardWorks = await route1Forwards(dir, seeds, { clients, windowFrom, logger });
      writeRouteCache(dir, 'backward', { works: backwardWorks });
      writeRouteCache(dir, 'forward', { works: forwardWorks });
      routeMeta.route1 = { usable: route1Papers.length - unusablePapers.length, unusable: unusablePapers, untitled_unmatched: untitled };
    }
  }

  // refsByPaper may be empty when --only another route; load cached refs for route 3.
  if (!Object.keys(refsByPaper).length) {
    const cached = loadRefsForRoute3(dir, route1Papers);
    Object.assign(refsByPaper, cached);
  }

  // ---- Route 2: venues ----
  if (run('venues')) {
    logger.log('discover: route 2 (conferences, workshops, OpenAlex no-restriction)...');
    const r = await route2Venues(dir, { config, settings, clients, known: knownIndex, limits: {}, logger });
    for (const w of r.works) if (w.abstract) { cacheAbstract(dir, w); delete w.abstract; }
    writeRouteCache(dir, 'venues', { works: r.works });
    routeMeta.venueStatus = r.venueStatus;
    routeMeta.openAlexStatus = r.openAlexStatus;
    routeMeta.venueByHand = r.byHand || [];
  } else {
    const prev = readCandidates(dir);
    routeMeta.venueStatus = prev.venues || [];
    routeMeta.openAlexStatus = prev.openalex_no_restriction || { read: false, reason: 'not run' };
  }

  // ---- Route 3: sites ----
  let siteResult = { siteRecords: [], single: [] };
  if (run('sites')) {
    logger.log('discover: route 3 (sites found from what the graph cites)...');
    const graphHosts = [...new Set(graphPapers.map((p) => (p.link ? hostOf(p.link) : null)).filter(Boolean).filter((h) => !/arxiv\.org$/.test(h)))];
    const r = await route3Sites(dir, { settings, refsByPaper, graphHosts, clients, byHand: readByHand(dir), logger });
    for (const w of r.works) if (w.abstract) { cacheAbstract(dir, w); delete w.abstract; }
    writeRouteCache(dir, 'sites', { works: r.works });
    siteResult = { siteRecords: r.siteRecords, single: r.single };
  } else {
    const prev = readSites(dir);
    siteResult = { siteRecords: prev.sites || [], single: prev.single_cited || [] };
  }

  // ---- Route 4: words ----
  if (run('words')) {
    logger.log('discover: route 4 (wider words against OpenAlex)...');
    const r = await route4Words(dir, { config, settings, clients, logger });
    for (const w of r.works) if (w.abstract) { cacheAbstract(dir, w); delete w.abstract; }
    writeRouteCache(dir, 'words', { works: r.works });
    routeMeta.route4 = { read: r.read, reason: r.reason };
  } else {
    routeMeta.route4 = readCandidates(dir).route4 || { read: false, reason: 'not run' };
  }

  // ---- held-out lists ----
  const heldOutStats = [];
  const heldOutWorksAll = [];
  for (const id of settings.held_out_lists || []) {
    const refs = await fetchHeldOutList(dir, id, { clients, refresh, logger });
    const { works, readable, total } = heldOutWorks(refs.entries, refs.s2refs, id);
    heldOutStats.push({ id, works, readable, total });
    heldOutWorksAll.push(...works);
  }
  writeRouteCache(dir, 'held-out', { works: heldOutWorksAll });

  // ---- B: fill abstracts where still missing, in batches ----
  if (run('citations') || run('venues') || run('words')) {
    await fillMissingAbstracts(dir, { clients, logger });
  }

  // ---- assemble + write ----
  if (!routeMeta.route1) routeMeta.route1 = readCandidates(dir).route1 || { usable: 0, unusable: [] };
  const candidates = assembleAndWrite(dir, { config, settings, graph, graphPapers, round, routeMeta, siteResult, heldOutStats, logger });
  logger.log(reportHead(candidates));
  return candidates;
}

// Fill missing abstracts for merged works that have an arXiv id or DOI, via the
// batch endpoints, caching each (B2). Reads the route caches, looks up works lacking
// an abstract_cache/page_cache, and writes abstracts back into the route caches.
async function fillMissingAbstracts(dir, { clients, logger }) {
  // Collect works needing an abstract across route caches.
  const need = [];
  const caches = {};
  for (const route of ['backward', 'forward', 'venues', 'words', 'held-out']) {
    const c = readRouteCache(dir, route);
    if (!c) continue;
    caches[route] = c;
    for (const w of c.works) {
      if (w.abstract_cache || w.page_cache) continue;
      if (w.arxiv_id || w.doi) need.push(w);
    }
  }
  if (!need.length) return;
  // Batch via Semantic Scholar, then arXiv for any still missing.
  const ids = [...new Set(need.map((w) => s2PaperIdFor(w)).filter(Boolean))];
  const byKey = new Map();
  try {
    const found = await s2Batch(clients.s2Client, ids);
    for (const p of found) for (const k of workKeys(p)) byKey.set(k, p);
  } catch (err) {
    logger.log(`discover: Semantic Scholar batch abstracts unavailable (${err.message}).`);
  }
  const stillArxiv = [];
  for (const w of need) {
    const hit = workKeys(w).map((k) => byKey.get(k)).find(Boolean);
    if (hit && hit.abstract) cacheAbstract(dir, w, hit.abstract);
    else if (w.arxiv_id) stillArxiv.push(w);
  }
  if (stillArxiv.length) {
    try {
      const metas = await arxivMetaByIds(clients.arxivClient, stillArxiv.map((w) => w.arxiv_id));
      const byId = new Map(metas.map((m) => [m.arxiv_id, m]));
      for (const w of stillArxiv) {
        const m = byId.get(String(w.arxiv_id).replace(/v\d+$/i, ''));
        if (m && m.abstract) cacheAbstract(dir, w, m.abstract);
      }
    } catch (err) {
      logger.log(`discover: arXiv batch abstracts unavailable (${err.message}).`);
    }
  }
  // Persist the abstract_cache pointers back into the route caches.
  for (const route of Object.keys(caches)) writeRouteCache(dir, route, caches[route]);
}

function loadRefsForRoute3(dir, papers) {
  const out = {};
  for (const p of papers) {
    if (cacheFileExists(dir, refsCacheName(p.id))) {
      try {
        out[p.id] = JSON.parse(readCacheFile(dir, refsCacheName(p.id))).entries || [];
      } catch {
        /* skip */
      }
    }
  }
  return out;
}

function reportHead(candidates) {
  const works = candidates.works || [];
  const missing = works.filter((w) => w.status === 'new');
  const inScopeTopic = missing.filter((w) => w.topic_pass);
  const screenedIn = missing.filter((w) => w.screen === 'in_scope');
  const m = candidates.measurement || {};
  const head =
    `discover: ${missing.length} new work(s) the search missed (${inScopeTopic.length} pass the topic filter, ${screenedIn.length} screened in scope). ` +
    (m.inscope_share != null ? `Held-out in-scope recall so far: ${Math.round(m.inscope_share * 100)}%. ` : '') +
    `Capture–recapture estimate still missed: about ${candidates.chapman.missedEstimate}. Run "qx discover screen" next.`;
  return head;
}

// --- screen -----------------------------------------------------------------

export async function discoverScreen({
  dir,
  env = process.env,
  maxCost = 15,
  yes = false,
  dryRun = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
} = {}) {
  const config = readConfig(dir);
  const { candidates: candidatesPath } = discoveryPaths(dir);
  if (!existsSync(candidatesPath)) {
    logger.log('No discovery/candidates.json yet. Run "qx discover search" first.');
    return { stopped: true, reason: 'no-search' };
  }
  const candidates = readCandidates(dir);
  const providerConfig = dryRun ? null : getRunProviderConfig(env, config.models.screen);
  const { text: template } = loadPromptByName('screen');
  const usagePath = discoveryPaths(dir).usage;
  const screened = readScreened(dir);

  const toScreen = [];
  const notScreened = [];
  for (const w of candidates.works) {
    if (w.status !== 'new' || !w.topic_pass) continue;
    // Never re-pay for a work already judged under ANY of its keys (D1).
    if (workKeys(w).some((k) => screened[k])) continue;
    if (w.screen && w.screen !== 'pending') continue;
    const { abstract } = workFields(dir, w);
    if (!abstract) {
      w.screen = 'not_screened';
      w.screen_reason = 'neither an abstract nor page text to screen on';
      notScreened.push(w);
      continue;
    }
    toScreen.push({ w, text: abstract });
  }

  const avg = averageScreenCost(runPaths(dir).usage);
  const estimate = avg * toScreen.length;
  logger.log(`discover screen: ${toScreen.length} work(s) to screen, ${notScreened.length} with no text. Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`);

  if (dryRun) {
    writeCandidates(dir, candidates);
    writeDiscoveryReport({ dir, config });
    logger.log('--dry-run: no model call made.');
    return { dryRun: true, toScreen: toScreen.length, notScreened: notScreened.length, estimate };
  }
  if (!toScreen.length) {
    writeCandidates(dir, candidates);
    writeDiscoveryReport({ dir, config });
    logger.log('Nothing to screen.');
    return { screened: 0 };
  }
  if (!yes) {
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping with nothing screened.');
      return { stopped: true, reason: 'non-interactive' };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      logger.log('Stopped; nothing screened.');
      return { stopped: true, reason: 'declined' };
    }
  }

  let count = 0;
  try {
    for (const { w, text } of toScreen) {
      const prompt = fillPlaceholders(template, {
        SCOPE: config.scope,
        FIELD: config.field,
        SEED_TITLE: config.seed_review.title,
        SEED_SECTION: config.seed_review.section,
        PAPER_TITLE: w.title || '',
        PAPER_ABSTRACT: text
      });
      const runModel = createRunModel({ usagePath, prices: config.prices_usd_per_mtok, step: 'screen', id: w.key, maxCostUsd: maxCost, now, callModelImpl });
      const result = await runWithRetry({ config: providerConfig, basePrompt: prompt, mergeFields: (p) => p, validate: (r) => validateNamed(r, 'screen'), fetchImpl, callModelImpl: runModel });
      if (!result.ok) {
        logger.log(`discover screen: failed for ${w.key} (${result.errors.join('; ')}).`);
        continue;
      }
      w.screen = result.record.in_scope ? 'in_scope' : 'out_of_scope';
      w.screen_reason = result.record.reason;
      // Record the verdict under EVERY key, so a later id-gain never re-pays (D1).
      for (const k of workKeys(w)) screened[k] = { in_scope: result.record.in_scope, reason: result.record.reason };
      writeScreened(dir, screened);
      writeCandidates(dir, candidates);
      count += 1;
    }
  } catch (err) {
    writeScreened(dir, screened);
    writeCandidates(dir, candidates);
    if (err instanceof BudgetReachedError) {
      logger.log(err.message);
      writeDiscoveryReport({ dir, config });
      return { stopped: true, screened: count };
    }
    throw err;
  }
  writeScreened(dir, screened);
  writeCandidates(dir, candidates);
  writeDiscoveryReport({ dir, config });
  logger.log(`discover screen: ${count} screened.`);
  return { screened: count };
}

async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

function averageScreenCost(usagePath) {
  const lines = readUsageLines(usagePath).filter((l) => l.step === 'screen' && typeof l.cost === 'number');
  if (!lines.length) return 0;
  return lines.reduce((a, l) => a + (l.cost || 0), 0) / lines.length;
}

export function discoverReport({ dir, logger = console }) {
  const config = readConfig(dir);
  writeDiscoveryReport({ dir, config });
  logger.log(`Wrote ${discoveryPaths(dir).report}.`);
}

// --- probe (H) --------------------------------------------------------------

// qx discover probe: send the fewest small requests to every service and site type,
// read each with the REAL parsing code, and print one line each — "ok" with an
// example and a count, or "failed" with the exact reason. Writes nothing but the
// cache. Returns { results: [{ name, ok, detail }], critical: { arxiv, s2 } }.
export async function discoverProbe({ dir, env = process.env, fetchImpl, now = () => new Date(), logger = console, ...injected } = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  const settings = readSettings(dir, config); // read-only: probe writes nothing but the cache (H)
  const clients = buildClients({ env, fetchImpl, now, logger, injected });
  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
    logger.log(`  ${ok ? 'ok    ' : 'FAILED'} ${name}: ${detail}`);
  };

  // A graph paper to probe references with.
  const samplePaper = (graph && graph.papers || []).find((p) => p.processed && graphPaperArxivId(p));
  const sampleArxiv = samplePaper ? graphPaperArxivId(samplePaper) : null;

  let arxivOk = false;
  let s2Ok = false;

  // arXiv HTML + its bibliography.
  if (!sampleArxiv) {
    record('arXiv HTML', false, 'no arXiv graph paper to probe with');
  } else {
    try {
      const html = await clients.arxivClient.request(`${ARXIV_HTML_BASE}/${sampleArxiv}`);
      const parsed = parseArxivHtmlBibliography(html);
      const titled = parsed.entries.filter((e) => e.title).length;
      const noId = parsed.entries.filter((e) => !(e.arxiv_ids || []).length && !(e.dois || []).length).length;
      arxivOk = parsed.usable;
      record('arXiv HTML', parsed.usable, `${parsed.entries.length} refs read, ${titled} with a title, ${noId} with no arXiv id`);
    } catch (err) {
      record('arXiv HTML', false, err.message);
    }
  }

  // Semantic Scholar references.
  if (!sampleArxiv) {
    record('Semantic Scholar', false, 'no arXiv graph paper to probe with');
  } else {
    try {
      const refs = await s2References(clients.s2Client, `ARXIV:${sampleArxiv}`, { pageLimit: 10 });
      s2Ok = true;
      const ex = refs.find((r) => r.title);
      record('Semantic Scholar', true, `${refs.length} references; e.g. "${(ex && ex.title) || '(none)'}" (${(ex && ex.year) || '?'})`);
    } catch (err) {
      record('Semantic Scholar', false, err.message);
    }
  }

  // OpenAlex (only if a key is set).
  if (clients.openAlexClient) {
    try {
      const { entries } = await openAlexSearchTerm(clients.openAlexClient, { term: (config.search.terms || ['interpretability'])[0], from: config.window.from, to: config.window.to, mode: 'keyword', fields: config.search.openalex_fields || [] });
      const ex = entries[0];
      record('OpenAlex', true, `${entries.length} works on the first page; e.g. "${(ex && ex.title) || '(none)'}"`);
    } catch (err) {
      record('OpenAlex', false, err.message);
    }
  } else {
    record('OpenAlex', false, 'OPENALEX_API_KEY not set (OpenAlex routes will be skipped)');
  }

  // OpenReview.
  try {
    const confId = (venueIdFor('ICML', 2026) || '').replace(/\/Conference$/, '');
    const ws = await openReviewInterpretabilityWorkshops(clients.openReviewClient, confId);
    if (ws.failed) record('OpenReview', false, ws.reason);
    else record('OpenReview', true, `${ws.workshops.length} interpretability workshop(s) under ${confId}; e.g. ${(ws.workshops[0] && ws.workshops[0].title) || '(none)'}`);
  } catch (err) {
    record('OpenReview', false, err.message);
  }

  // Conference virtual sites.
  for (const v of (settings.venues || []).filter((x) => x.virtual_host)) {
    const year = (v.years || [2026])[v.years ? v.years.length - 1 : 0];
    const url = `https://${v.virtual_host}/virtual/${year}/papers.html`;
    try {
      const res = await clients.siteClient.requestText(url, { allowStatuses: [401, 403, 404] });
      if (res && res.notOk) record(`conference ${v.virtual_host}`, false, `HTTP ${res.status} for ${url}`);
      else {
        const links = linksFromIndex(res, url).filter((l) => /\/(poster|paper)\//.test(l.url) && l.title);
        record(`conference ${v.virtual_host}`, links.length > 0, `${links.length} paper link(s); e.g. "${(links[0] && links[0].title) || '(none)'}"`);
      }
    } catch (err) {
      record(`conference ${v.virtual_host}`, false, err.message);
    }
  }

  // ACL Anthology.
  try {
    const papers = await aclEventPapers(clients.aclClient, { venue: 'BlackboxNLP', year: 2025 });
    record('ACL Anthology', papers.length > 0, `${papers.length} paper(s) at blackboxnlp-2025; e.g. "${(papers[0] && papers[0].title) || '(none)'}"`);
  } catch (err) {
    record('ACL Anthology', false, err.message);
  }

  // LessWrong (one tag, one page).
  try {
    const r = await lessWrongPostsByTag(clients.lessWrongClient, (settings.lesswrong_tags || ['sparse-autoencoders-saes'])[0], { pageSize: 10 });
    const ex = r.posts[0];
    record('LessWrong', r.posts.length > 0, `${r.posts.length}+ post(s)${r.total != null ? ` of ${r.total}` : ''}; e.g. "${(ex && ex.title) || '(none)'}" (${(ex && ex.published) || '?'})`);
  } catch (err) {
    record('LessWrong', false, err.message);
  }

  // Transformer Circuits index.
  try {
    const res = await clients.siteClient.requestText('https://transformer-circuits.pub/', { allowStatuses: [401, 403, 404] });
    if (res && res.notOk) record('Transformer Circuits', false, `HTTP ${res.status}`);
    else {
      const entries = parseTransformerCircuitsIndex(res, 'https://transformer-circuits.pub/');
      record('Transformer Circuits', entries.length > 0, `${entries.length} item(s); e.g. "${(entries[0] && entries[0].title) || '(none)'}"`);
    }
  } catch (err) {
    record('Transformer Circuits', false, err.message);
  }

  return { results, critical: { arxiv: arxivOk, s2: s2Ok } };
}

// --- a small live sample (item 6) -------------------------------------------

// `qx discover search --sample`: the real services and the real parsing code on a
// small part of the run. Writes only to runs/<run>/cache/discovery-sample/, prints
// its own report, and resumes without repeating a finished request.
export async function discoverSample({ dir, env = process.env, fetchImpl, now = () => new Date(), logger = console, ...injected } = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new Error('This run has no graph.json.');
  const settings = readSettings(dir, config);
  // Fail fast on Semantic Scholar's shared-rate 429s so one route cannot eat the whole
  // sample budget; the other routes still complete and the report names the failure.
  const clients = buildClients({ env, fetchImpl, now, logger, injected, s2Opts: { maxRetries: 2, minIntervalMs: 2000 } });
  const windowFrom = config.window.from;
  const sampleDir = join(dir, 'cache', 'discovery-sample');
  mkdirSync(sampleDir, { recursive: true });

  // Tiny file cache in the sample dir, so a second run repeats no finished request.
  const cacheGet = (name) => {
    const p = join(sampleDir, name);
    if (!existsSync(p)) return null;
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  };
  const cachePut = (name, value) => {
    const p = join(sampleDir, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(value));
  };
  const textKey = (url) => `pages/${createHash('sha1').update(url).digest('hex')}.json`;
  // Fetch a URL's text once, caching it; returns { text } or { notOk }.
  const cachedText = async (client, url, opts) => {
    const name = textKey(url);
    const hit = cacheGet(name);
    if (hit) return hit;
    let out;
    try {
      // The site/LessWrong clients expose requestText (with allowStatuses); the arXiv
      // client exposes request (text, throws on failure).
      const res = client.requestText ? await client.requestText(url, opts) : await client.request(url);
      out = res && res.notOk ? { notOk: true, status: res.status } : { text: res };
    } catch (err) {
      out = { error: err.message };
    }
    if (!out.error) cachePut(name, out); // a failed request is not cached (item 4)
    return out;
  };

  const known = buildKnownIndex({ papers: readPapers(dir).papers, graphPapers: graph.papers || [] });
  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];
  const failures = [];
  const allWorks = [];
  // Semantic Scholar's shared rate limit 429s heavily without a key; after a few
  // failures stop calling it so the other routes still finish (the report says so).
  let s2Fails = 0;
  const s2ok = () => s2Fails < 3;

  // 8 graph papers spread over the run's dates, including one Transformer Circuits
  // and one LessWrong paper if the graph holds any.
  const placed = (graph.papers || []).filter((p) => p.processed);
  const byDate = [...placed].sort((a, b) => String(a.published).localeCompare(String(b.published)));
  const pick = [];
  const tc = byDate.find((p) => p.link && /transformer-circuits\.pub/.test(p.link));
  const lw = byDate.find((p) => p.link && /lesswrong\.com|alignmentforum\.org/.test(p.link));
  if (tc) pick.push(tc);
  if (lw) pick.push(lw);
  const step = Math.max(1, Math.floor(byDate.length / 8));
  for (let i = 0; i < byDate.length && pick.length < 8; i += step) if (!pick.includes(byDate[i])) pick.push(byDate[i]);
  logger.log(`sample: route 1 backward over ${pick.length} graph paper(s)...`);

  // Route 1 backward on the 8 (cached per paper).
  for (const p of pick) {
    const arxivId = graphPaperArxivId(p);
    const name = `refs/${p.id}.json`;
    let refs = cacheGet(name);
    if (!refs) {
      let result = { usable: false, entries: [] };
      let s2refs = [];
      if (arxivId) {
        const html = await cachedText(clients.arxivClient, `${ARXIV_HTML_BASE}/${arxivId}`);
        if (html.text) result = parseArxivHtmlBibliography(html.text);
      } else if (p.link) {
        const page = await cachedText(clients.siteClient, p.link, { allowStatuses: [401, 403, 404] });
        if (page.text) result = { usable: true, entries: linksFromIndex(page.text, p.link).map((l) => ({ text: l.title, title: l.title, urls: [l.url], arxiv_ids: [], dois: [], year: null })) };
      }
      try {
        const s2id = s2PaperIdFor({ arxiv_id: arxivId, doi: p.doi });
        if (s2id && s2ok()) {
          s2refs = await s2References(clients.s2Client, s2id);
          if (result.entries.length) fillTitlesFromS2(result.entries, s2refs.map((r) => ({ title: r.title, year: r.year, arxivId: r.arxiv_id, doi: r.doi })));
        }
      } catch (err) {
        s2Fails += 1;
        failures.push(`S2 references for ${p.id}: ${err.message}`);
      }
      refs = { entries: result.entries, s2refs };
      cachePut(name, refs);
    }
    const bc = backwardCandidates(p.id, refs.entries, refs.s2refs);
    allWorks.push(...bc.works);
  }

  // Route 1 forward on 5 seeds (cached per seed).
  const seeds = pick.filter((p) => graphPaperArxivId(p)).slice(0, 5);
  logger.log(`sample: route 1 forward over ${seeds.length} seed(s)...`);
  for (const p of seeds) {
    const name = `forward/${p.id}.json`;
    let citing = cacheGet(name);
    if (!citing) {
      if (!s2ok()) {
        failures.push(`S2 citations for ${p.id}: skipped (Semantic Scholar unavailable)`);
        citing = [];
      } else {
        try {
          citing = await s2Citations(clients.s2Client, `ARXIV:${graphPaperArxivId(p)}`);
          cachePut(name, citing);
        } catch (err) {
          s2Fails += 1;
          failures.push(`S2 citations for ${p.id}: ${err.message}`);
          citing = [];
        }
      }
    }
    for (const c of citing) {
      if (!c.published || c.published < windowFrom) continue;
      allWorks.push(citingToWork(c, p.id));
    }
  }

  // Route 2: two conferences + the ICML 2026 interpretability workshop.
  const inPapers = (title) => known.inGraph({ title });
  const shouldFetch = (title) => worthFetching(title) && !inPapers(title);
  for (const [host, year, cap] of [['neurips.cc', 2025, 15], ['icml.cc', 2026, 15]]) {
    logger.log(`sample: ${host} ${year} (<=${cap} pages)...`);
    try {
      const r = await sampleConference(host, year, cap, { clients, keywords: settings.venue_title_keywords || [], shouldFetch, cachedText, logger });
      allWorks.push(...r.works);
      if (r.reason) failures.push(`${host} ${year}: ${r.reason}`);
    } catch (err) {
      failures.push(`${host} ${year}: ${err.message}`);
    }
  }
  // ICML 2026 interpretability workshop list (whole list; item 6 check 3).
  logger.log('sample: ICML 2026 interpretability workshop list...');
  try {
    const ws = await sampleWorkshop('icml.cc', 2026, { clients, cachedText, openCap: 15, logger });
    allWorks.push(...ws.works);
    logger.log(`sample: workshop list -> ${ws.works.length} paper(s)${ws.reason ? ` (${ws.reason})` : ''}`);
    for (const bh of ws.byHand || []) failures.push(`ICML 2026 workshop by-hand: ${bh.title} — ${bh.reason}`);
    if (ws.reason) failures.push(`ICML 2026 workshop: ${ws.reason}`);
  } catch (err) {
    failures.push(`ICML 2026 workshop: ${err.message}`);
  }

  // Route 3: LessWrong (one tag + one search, <=15 posts opened), Transformer
  // Circuits (all items), up to 3 other cited sites (<=10 pages each).
  logger.log('sample: LessWrong (1 tag + 1 search, <=15 posts)...');
  try {
    // Cache the listing results so a resume repeats no finished request (item 6/7).
    const tagSlug = (settings.lesswrong_tags || ['sparse-autoencoders-saes'])[0];
    let lwLists = cacheGet('lw/listing.json');
    if (!lwLists) {
      const tagPosts = (await lessWrongPostsByTag(clients.lessWrongClient, tagSlug)).posts;
      const searchPosts = (await lessWrongPostsBySearch(clients.lessWrongClient, 'sparse autoencoder', { maxPages: 2 })).posts;
      lwLists = [tagPosts, searchPosts];
      cachePut('lw/listing.json', lwLists);
    }
    const posts = dedupePosts(lwLists);
    let opened = 0;
    const openArticle = async (post) => {
      const name = textKey(post.url + '#article');
      let art = cacheGet(name);
      if (!art) {
        const text = await lessWrongPostText(clients.lessWrongClient, post.url);
        art = { text: text || null };
        if (text) cachePut(name, art);
      }
      if (art.text) {
        post.sample_article = String(art.text).slice(0, 2000);
        return true;
      }
      return false;
    };
    for (const post of posts) {
      post.routes = ['sites'];
      post.found_by = [{ route: 'sites', via: 'lesswrong.com' }];
      // Open the article FIRST (up to 15 not-in-graph posts), then judge by its text
      // (item 1): a post is not screened out on its title alone.
      if (opened < 15 && !known.inGraph(post)) {
        if (await openArticle(post)) opened += 1;
      }
      allWorks.push(post);
    }
    // Check 2: open the named "[Linkpost] Interpreting Language Model Parameters" even
    // if it is beyond the first 15, so its text is in the sample.
    const named = posts.find((p) => /Interpreting Language Model Parameters/i.test(p.title || '') && !p.sample_article);
    if (named) await openArticle(named);
    logger.log(`sample: LessWrong -> ${posts.length} post(s), ${opened} article(s) opened${named ? ' (+ the named linkpost)' : ''}.`);
  } catch (err) {
    failures.push(`LessWrong: ${err.message}`);
  }

  logger.log('sample: Transformer Circuits (all items)...');
  try {
    const idx = await cachedText(clients.siteClient, 'https://transformer-circuits.pub/', { allowStatuses: [401, 403, 404] });
    if (idx.text) {
      const entries = parseTransformerCircuitsIndex(idx.text, 'https://transformer-circuits.pub/');
      let opened = 0;
      for (const e of entries) {
        const w = { title: e.title, url: e.url, published: e.date || null, routes: ['sites'], found_by: [{ route: 'sites', via: 'transformer-circuits.pub' }] };
        if (opened < 15 && !known.inGraph(w) && (!w.published || w.published >= windowFrom)) {
          const page = await cachedText(clients.siteClient, e.url, { allowStatuses: [401, 403, 404] });
          if (page.text) {
            w.sample_article = articleOpening(page.text);
            opened += 1;
          }
        }
        allWorks.push(w);
      }
      logger.log(`sample: Transformer Circuits -> ${entries.length} item(s), ${opened} article(s) opened.`);
    } else failures.push('Transformer Circuits index could not be read');
  } catch (err) {
    failures.push(`Transformer Circuits: ${err.message}`);
  }

  // Held-out list 2610.20139 (cached).
  logger.log('sample: held-out list 2610.20139...');
  let heldOutStat = null;
  try {
    const name = 'held-out/2610.20139.json';
    let ho = cacheGet(name);
    if (!ho) {
      let result = { usable: false, entries: [] };
      const html = await cachedText(clients.arxivClient, `${ARXIV_HTML_BASE}/2610.20139`);
      if (html.text) result = parseArxivHtmlBibliography(html.text);
      let s2refs = [];
      if (s2ok()) {
        try {
          s2refs = await s2References(clients.s2Client, 'ARXIV:2610.20139');
          if (result.entries.length) fillTitlesFromS2(result.entries, s2refs.map((r) => ({ title: r.title, year: r.year, arxivId: r.arxiv_id, doi: r.doi })));
        } catch (err) {
          s2Fails += 1;
          failures.push(`S2 references for held-out list: ${err.message}`);
        }
      }
      ho = { entries: result.entries, s2refs };
      cachePut(name, ho);
    }
    const { works, readable, total } = heldOutWorks(ho.entries, ho.s2refs, '2610.20139');
    heldOutStat = { id: '2610.20139', works, readable, total };
    allWorks.push(...works);
  } catch (err) {
    failures.push(`held-out list: ${err.message}`);
  }

  // Assemble: merge, date, status, topic, pull cached abstracts/articles.
  let merged = mergeWorks(allWorks);
  for (const w of merged) {
    w.published = resolvePublished(w);
    w.key = workKey(w);
    const abstract = w.abstract || w.sample_article || '';
    if (abstract) {
      const nm = `abstracts/${abstractKey(w)}.txt`;
      cachePut(nm, { text: String(abstract).slice(0, 2000) });
      w.sample_text = String(abstract).slice(0, 2000);
    }
    delete w.abstract;
    delete w.sample_article;
    w.status = workStatus(w, known, windowFrom);
    if (w.status === 'new') {
      const d = topicDecision(w, { title: w.title || '', abstract: w.sample_text || '' }, { topicWords, requiredTerms });
      w.topic_pass = d.pass;
      w.topic_reason = d.reason;
    }
  }
  // Fill abstracts for topic-passing arXiv/DOI works still missing text (batch).
  const need = merged.filter((w) => w.status === 'new' && w.topic_pass && !w.sample_text && (w.arxiv_id || w.doi));
  if (need.length && s2ok()) {
    try {
      const found = await s2Batch(clients.s2Client, [...new Set(need.map((w) => s2PaperIdFor(w)).filter(Boolean))]);
      const idx = new Map();
      for (const p of found) for (const k of workKeys(p)) idx.set(k, p);
      for (const w of need) {
        const hit = workKeys(w).map((k) => idx.get(k)).find(Boolean);
        if (hit && hit.abstract) w.sample_text = String(hit.abstract).slice(0, 2000);
      }
    } catch (err) {
      failures.push(`S2 batch abstracts: ${err.message}`);
    }
  }
  // arXiv batch metadata fills abstracts for arXiv works without needing Semantic
  // Scholar (robust when S2 is rate-limited).
  const stillArxiv = need.filter((w) => !w.sample_text && w.arxiv_id);
  if (stillArxiv.length) {
    try {
      const metas = await arxivMetaByIds(clients.arxivClient, stillArxiv.map((w) => w.arxiv_id));
      const byId = new Map(metas.map((m) => [m.arxiv_id, m]));
      for (const w of stillArxiv) {
        const m = byId.get(String(w.arxiv_id).replace(/v\d+$/i, ''));
        if (m && m.abstract) w.sample_text = String(m.abstract).slice(0, 2000);
      }
    } catch (err) {
      failures.push(`arXiv batch abstracts: ${err.message}`);
    }
  }

  const report = sampleReport(merged, { heldOutStat, windowFrom, failures });
  writeFileSync(join(sampleDir, 'report.md'), report.text);
  cachePut('candidates.json', { works: merged.map((w) => ({ ...w, sample_text: undefined })) });
  logger.log('\n' + report.text);
  return { works: merged, report: report.text, coverage: report.coverage, failures };
}

// Fetch a conference's paper list for the sample, capped to `cap` fetched pages.
async function sampleConference(host, year, cap, { clients, keywords, shouldFetch, cachedText, logger }) {
  const base = `https://${host}/virtual/${year}`;
  const res = await cachedText(clients.siteClient, `${base}/papers.html`, { allowStatuses: [401, 403, 404] });
  if (!res.text) return { works: [], reason: `papers.html ${res.notOk ? 'HTTP ' + res.status : res.error}` };
  const paperPath = new RegExp(`/virtual/${year}/(poster|oral|spotlight|paper)/\\d+`, 'i');
  const links = linksFromIndex(res.text, `${base}/papers.html`).filter((l) => paperPath.test(l.url) && l.title && l.title.length > 8);
  const byUrl = new Map();
  for (const l of links) if (!byUrl.has(l.url)) byUrl.set(l.url, l);
  const kept = [...byUrl.values()].filter((l) => matchesVenueKeyword(l.title, keywords));
  const toFetch = kept.filter((l) => shouldFetch(l.title)).slice(0, cap);
  const fetchSet = new Set(toFetch.map((l) => l.url));
  logger.log(`sample: ${host} ${year} -> ${kept.length} keyword title(s), fetching ${toFetch.length} page(s).`);
  const works = [];
  for (const l of kept) {
    const w = { title: l.title, url: l.url, published: `${year}-01-01`, routes: ['venues'], found_by: [{ route: 'venues', via: `${host} ${year}` }] };
    if (fetchSet.has(l.url)) {
      const page = await cachedText(clients.siteClient, l.url, { allowStatuses: [401, 403, 404] });
      if (page.text) {
        const ab = abstractAfterHeading(page.text);
        if (ab) w.abstract = ab;
        const orId = openReviewIdFrom(page.text);
        if (orId) w.openreview_id = orId;
      }
    }
    works.push(w);
  }
  return { works, reason: null };
}

// Find and read a conference's interpretability workshop paper list for the sample.
// Prefers OpenReview (its group id is found by name); the conference's own virtual
// workshop page is a fallback. Confirmed December 2026: OpenReview /notes for the
// ICML 2026 Mech_Interp workshop returns 403, and the icml.cc workshop page renders
// its list with JavaScript (its data is under /static/virtual/data/, which robots.txt
// disallows). We do NOT work around that — we report it, to be listed by hand.
// The sample reads the workshop list with the SAME shared parser the full search
// uses (fetchConferenceWorkshops), through the sample's caching getText. `openCap`
// bounds how many paper pages are opened for abstracts.
async function sampleWorkshop(host, year, { clients, cachedText, openCap = 15, worth, logger }) {
  const getText = (url) => cachedText(clients.siteClient, url, { allowStatuses: [401, 403, 404] });
  const r = await fetchConferenceWorkshops(host, year, { getText, worth: worth || worthFetching, openCap, logger });
  return { works: r.works, byHand: r.byHand, reason: r.reason };
}

// Build the sample's plain report, including per-route abstract/article coverage.
function sampleReport(merged, { heldOutStat, windowFrom, failures }) {
  const ROUTES = ['citations', 'venues', 'sites'];
  const lines = ['# Discovery sample', ''];
  const coverage = {};
  // "Attempted" = a work we tried to get text for: it has text, or it has an id we
  // batch-look-up. Title-only listing works beyond the sample's page cap are counted
  // separately, not against coverage (the full run fetches a page for each).
  const hasText = (w) => w.sample_text && w.sample_text.length > 40;
  const attempted = (w) => hasText(w) || w.arxiv_id || w.doi;
  // Coverage table (review item 6), four columns per route: topic-passing; with
  // text; none because of a sample limit; none for any OTHER reason (the last must be
  // near zero — a work the sample tried to get text for but could not).
  lines.push('## Coverage (topic-passing | with text | no text: limit | no text: other)');
  for (const route of ROUTES) {
    const topicPassing = merged.filter((w) => w.status === 'new' && w.topic_pass && (w.routes || []).includes(route));
    const att = topicPassing.filter(attempted);
    const withText = att.filter(hasText);
    const noneLimit = topicPassing.length - att.length; // listed but not fetched (cap)
    const noneOther = att.length - withText.length; // tried but got nothing
    coverage[route] = { topic_passing: topicPassing.length, with_text: withText.length, none_limit: noneLimit, none_other: noneOther };
    lines.push(`- ${route}: ${topicPassing.length} | ${withText.length} | ${noneLimit} | ${noneOther}`);
  }
  lines.push('');
  // Held-out distinct-works count.
  if (heldOutStat) {
    const inWindow = heldOutStat.works.filter((w) => !resolvePublished(w) || resolvePublished(w) >= windowFrom);
    lines.push(`## Held-out list 2610.20139: ${heldOutStat.works.length} distinct works, ${inWindow.length} in the window.`);
    lines.push('');
  }
  // A few example titles+texts per route for a human to check.
  for (const route of ROUTES) {
    const ex = merged.filter((w) => w.status === 'new' && w.topic_pass && (w.routes || []).includes(route) && w.sample_text).slice(0, 3);
    if (ex.length) {
      lines.push(`## ${route}: example works with text`);
      for (const w of ex) {
        lines.push(`- **${w.title}** (${w.published || '?'}) ${w.url || w.arxiv_id || ''}`);
        lines.push(`  text: ${w.sample_text.slice(0, 200).replace(/\s+/g, ' ')}…`);
      }
      lines.push('');
    }
  }
  if (failures.length) {
    lines.push('## Failures (requests that could not be read)');
    for (const f of failures) lines.push(`- ${f}`);
    lines.push('');
  }
  return { text: lines.join('\n'), coverage };
}

export { workKeys, workFields, resolvePublished, backwardCandidates, abstractAfterHeading, articleOpening, openReviewIdFrom, worthFetching };
