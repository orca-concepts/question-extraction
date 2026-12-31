import { matchTitle, mergeWorks } from './merge.js';
import { writeCacheFile, readCacheFile, cacheFileExists } from './settings.js';
import { plausibleArxivId } from '../arxiv.js';

// Phase V, point 2 ("a worse result never replaces a better one"): union this run's
// works for a route with what an earlier run saved, deduped by the same keys the
// assembly uses, keeping the higher cites_count. An EMPTY (or absent) result this run
// never overwrites what was found before — so a refused Semantic Scholar pass or a
// used-up OpenAlex allowance cannot wipe a route cache. `--refresh` starts fresh.
export function unionRouteWorks(prevWorks, nextWorks, { refresh = false } = {}) {
  const next = Array.isArray(nextWorks) ? nextWorks : [];
  if (refresh || !Array.isArray(prevWorks) || !prevWorks.length) return next;
  if (!next.length) return prevWorks;
  return mergeWorks([...prevWorks, ...next]);
}

// Phase V (docs/MISSING_SOURCES.md): the small helpers the routes and the assembly
// share — work keys, dates, the cache of abstracts/page text, the backward/forward
// candidate builders, and the conference title gate. Kept out of discover.js so the
// route modules can use them without a cycle.

export function graphPaperArxivId(p) {
  if (p.id && /^arxiv-/.test(p.id)) return p.id.replace(/^arxiv-/, '');
  return null;
}

// Every key a work can be matched by: arXiv id, DOI, OpenReview id, normalized title.
export function workKeys(w) {
  const keys = [];
  if (w.arxiv_id) keys.push(`arxiv:${String(w.arxiv_id).replace(/v\d+$/i, '')}`);
  if (w.doi) keys.push(`doi:${String(w.doi).toLowerCase()}`);
  if (w.openreview_id) keys.push(`or:${w.openreview_id}`);
  const nt = matchTitle(w.title);
  if (nt) keys.push(`title:${nt}`);
  return keys;
}
export function workKey(w) {
  return workKeys(w)[0] || `title:${matchTitle(w.title)}`;
}

// The month an arXiv id encodes (YYMM -> YYYY-MM-01). The id's month wins over a later
// conference date, everywhere (B4).
export function monthFromArxivId(arxivId) {
  // Only a possible id encodes a month; "2023.00039" must not become "2020-23-01".
  if (!plausibleArxivId(arxivId)) return null;
  const m = /^(\d{2})(\d{2})\./.exec(String(arxivId).replace(/v\d+$/i, ''));
  return m ? `${2000 + Number(m[1])}-${m[2]}-01` : null;
}

// Drop an impossible arXiv id while keeping the work's place (point 1). Used when
// reading records that were saved before this check existed.
export function scrubArxivId(work) {
  if (work && work.arxiv_id && !plausibleArxivId(work.arxiv_id)) work.arxiv_id = null;
  return work;
}

// If a work has no text on its record but its abstract or page opening is already in
// the cache (keyed by abstractKey), point the record at it (point 4: "look for the
// file, not only for abstract_cache on the record"). Mutates and returns the work.
export function attachCachedText(dir, work, opts = {}) {
  if (work.abstract_cache || work.page_cache) return work;
  const absName = `abstracts/${abstractKey(work)}.txt`;
  if (cacheFileExists(dir, absName, opts)) {
    work.abstract_cache = absName;
    return work;
  }
  const pageName = `pages/${abstractKey(work)}.txt`;
  if (cacheFileExists(dir, pageName, opts)) work.page_cache = pageName;
  return work;
}
export function resolvePublished(w) {
  const idMonth = w.arxiv_id ? monthFromArxivId(w.arxiv_id) : null;
  if (idMonth) return idMonth;
  return w.published || null;
}

// --- the abstract / page cache (never committed; B) --------------------------

export function abstractKey(work) {
  const raw = work.arxiv_id || work.doi || work.openreview_id || matchTitle(work.title) || work.url || 'unknown';
  return String(raw).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
}
export function cacheAbstract(dir, work, text, opts = {}) {
  const abstract = text != null ? text : work.abstract;
  if (!abstract) return;
  const name = `abstracts/${abstractKey(work)}.txt`;
  writeCacheFile(dir, name, String(abstract).slice(0, 2000), opts);
  work.abstract_cache = name;
}
export function cachePage(dir, work, text, opts = {}) {
  if (!text) return;
  const name = `pages/${abstractKey(work)}.txt`;
  writeCacheFile(dir, name, String(text).slice(0, 2000), opts);
  work.page_cache = name;
}
// The title and abstract a work is judged by: its title plus the cached abstract or
// page opening (read from the cache, never a committed file).
export function workFields(dir, work, opts = {}) {
  let abstract = '';
  if (work.abstract_cache) abstract = readCacheFile(dir, work.abstract_cache, opts) || '';
  else if (work.page_cache) abstract = readCacheFile(dir, work.page_cache, opts) || '';
  return { title: work.title || '', abstract };
}

// The OpenReview forum id named in a page, if any.
export function openReviewIdFrom(html) {
  const m = /openreview\.net\/forum\?id=([A-Za-z0-9_-]+)/.exec(String(html || ''));
  return m ? m[1] : null;
}

// Strong/weak topic words for deciding which conference titles are worth a page fetch:
// a strong word, or two different weak words.
const STRONG_WORDS = ['interpretab', 'mechanistic', 'sparse autoencoder', 'sae', 'superposition', 'monosemantic', 'polysemantic', 'transcoder', 'crosscoder', 'dictionary', 'circuit', 'neuron', 'disentangl', 'steering', 'decompos'];
const WEAK_WORDS = ['feature', 'concept', 'latent', 'activation', 'probing', 'representation'];
function titleStrength(title) {
  const t = String(title || '').toLowerCase();
  const strong = STRONG_WORDS.some((w) => (w === 'sae' ? /\bsaes?\b/.test(t) : t.includes(w)));
  const weak = WEAK_WORDS.filter((w) => t.includes(w)).length;
  return { strong, weak };
}
export function worthFetching(title) {
  const { strong, weak } = titleStrength(title);
  return strong || weak >= 2;
}

export function matchesVenueKeyword(title, keywords) {
  const t = String(title || '');
  return keywords.some((k) => {
    const kw = String(k);
    if (kw === 'SAE') return /\bSAEs?\b/.test(t);
    return new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(t);
  });
}

export function yearsFrom(fromYear, windowTo) {
  const end = Number(String(windowTo).slice(0, 4));
  const out = [];
  for (let y = fromYear; y <= end; y++) out.push(y);
  return out;
}

// --- route 1 candidate builders ----------------------------------------------

import { hostOf } from './hosts.js';

// A reference "title" that is really a sentence fragment (starts with a small letter
// and runs past 12 words) or a bare one-word token ("Models", "SAELens") is not a
// title (step 5 / step 9). Returns the title, or null.
export function cleanRefTitle(title) {
  const t = String(title || '').trim();
  if (!t) return null;
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length < 2) return null; // one word is not a title
  if (/^[a-z]/.test(t) && words.length > 12) return null; // a fragment of a sentence
  return t;
}

// The first address with a real host (http/https), dropping within-page anchors.
function firstRealUrl(urls) {
  for (const u of urls || []) if (hostOf(u)) return u;
  return null;
}

export function mkBackward(fields, paperId) {
  const urls = (fields.urls || (fields.url ? [fields.url] : [])).filter((u) => hostOf(u));
  return {
    arxiv_id: fields.arxiv_id || null,
    doi: fields.doi || null,
    title: fields.title || null,
    link_text: fields.link_text || null,
    url: fields.url && hostOf(fields.url) ? fields.url : firstRealUrl(urls),
    urls,
    venue: fields.venue || null,
    abstract: fields.abstract || null,
    published: fields.published || (fields.year ? `${fields.year}-01-01` : null),
    routes: ['citations'],
    found_by: [{ route: 'citations', via: `${paperId} (bibliography)` }]
  };
}

// Turn one paper's reference entries + Semantic Scholar references into candidate
// works (A): one candidate per arXiv id and per DOI; a URL-only entry is a candidate
// keyed by its URL; every Semantic Scholar reference is a candidate too. Entries with
// no title, id or URL are counted (A5).
export function backwardCandidates(paperId, entries, s2refs) {
  const works = [];
  let untitledUnusable = 0;
  for (const e of entries) {
    const ids = e.arxiv_ids || [];
    const dois = e.dois || [];
    const abstract = e.abstract || null;
    if (ids.length || dois.length) {
      const single = ids.length + dois.length === 1;
      const t = single ? cleanRefTitle(e.title) : null;
      for (const id of ids) works.push(mkBackward({ arxiv_id: id, title: t, year: e.year, venue: e.venue, abstract: single ? abstract : null }, paperId));
      for (const d of dois) works.push(mkBackward({ doi: d, title: t, year: e.year, venue: e.venue, abstract: single ? abstract : null }, paperId));
    } else if (cleanRefTitle(e.title)) {
      works.push(mkBackward({ title: cleanRefTitle(e.title), year: e.year, venue: e.venue, abstract, url: (e.urls || [])[0] || null, urls: e.urls, link_text: e.link_text }, paperId));
    } else if ((e.urls || []).length) {
      works.push(mkBackward({ title: null, url: e.urls[0], urls: e.urls, link_text: e.link_text || e.title || null }, paperId));
    } else {
      untitledUnusable += 1;
    }
  }
  for (const r of s2refs || []) {
    if (!r.arxiv_id && !r.doi && !r.title) continue;
    works.push(mkBackward({ arxiv_id: r.arxiv_id, doi: r.doi, title: r.title, year: r.year, venue: r.venue, abstract: r.abstract, published: r.published }, paperId));
  }
  return { works, untitledUnusable };
}

export function citingToWork(c, via) {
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

// The most-cited pre-window works, keyed by id or title, with a representative
// title/abstract so the topic filter can judge them (F1).
export function preWindowCitedWorks(refsByPaper, windowFromYear) {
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

// Whether a work is worth paying to screen: it needs an id or an address (a sentence cut
// from a reference list has neither), and one sign that the field knows it: a graph paper
// cites it, a conference or workshop accepted it, it is on a site read in full (labs and
// authors; LessWrong and the Alignment Forum only when a graph paper cites the post), or it
// is on arXiv. Returns null when it is, else the reason it is left out.
export function whyNotScreen(w) {
  const by = w.found_by || [];
  const via = (f) => String((f && f.via) || '');
  const accepted = by.some((f) => f.route === 'venues' && !via(f).startsWith('openalex-no-restriction'));
  const hasAddress = Boolean(w.arxiv_id || w.doi || w.openreview_id || w.url || (w.urls || []).length);
  if (!hasAddress && !accepted) return 'no id or address: probably a fragment of a reference list';
  if (/^comment on\b/i.test(w.title || '')) return 'a comment on a post, not a work';
  const cited = by.some((f) => f.route === 'citations' && via(f).includes('(bibliography)'));
  const site = by.some((f) => f.route === 'sites' && !/lesswrong\.com|alignmentforum\.org/.test(via(f)));
  if (cited || accepted || site || w.arxiv_id) return null;
  return 'not cited by a graph paper, not accepted at a listed venue, not on a site read in full, not on arXiv';
}
