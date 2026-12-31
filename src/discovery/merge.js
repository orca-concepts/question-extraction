// Phase V (docs/MISSING_SOURCES.md) V6: putting the list together. One record per
// work, matched on arXiv id, then DOI, then OpenReview id, then its own address, then
// normalized title; a conference paper and its arXiv version become one record, keeping
// both links. Near-but-not-equal titles are flagged, not merged. Then each work gets a
// status against papers.json and the graph, and a free topic-filter decision.
//
// Merging is STABLE (fix, point 2): mergeWorks(mergeWorks(x)) === mergeWorks(x), the
// record order never changes how many works there are, and a record that links two works
// that were separate until then (one by DOI, one by title) joins them all. It is done by
// union-find over every key, so no single incremental pass can miss a transitive match.

import { hostOf, normalizeUrl, isIgnoredHost } from './hosts.js';

export const ROUTES = ['citations', 'venues', 'sites', 'words'];

// Drop works whose only address is a code repository / model / dataset / notebook / shop
// page (fix, point 3): these are not works for the graph. A work that also has an arXiv
// id, a DOI, or a real article address keeps its place, with the not_works address
// stripped from its url/urls. Returns { works, dropped }. Mutates the kept records.
export function dropNotWorks(works, notWorksHosts = []) {
  if (!notWorksHosts || !notWorksHosts.length) return { works, dropped: 0 };
  const isNotWork = (u) => {
    const h = hostOf(u);
    return h ? isIgnoredHost(h, notWorksHosts) : false;
  };
  const kept = [];
  let dropped = 0;
  for (const w of works) {
    const realUrls = (w.urls || []).filter((u) => !isNotWork(u));
    // A work with NO address at all (a cited title, an OpenReview id) is not a code page:
    // only a work that has addresses, every one of them a not_works address, is dropped.
    const hadUrl = Boolean((w.urls && w.urls.length) || w.url);
    const hasReal = Boolean(!hadUrl || w.arxiv_id || w.doi || w.openreview_id || realUrls.length);
    if (!hasReal) {
      dropped += 1;
      continue;
    }
    w.urls = realUrls;
    if (!w.url || isNotWork(w.url)) w.url = realUrls[0] || null;
    kept.push(w);
  }
  return { works: kept, dropped };
}

// Normalize a title for matching: lower case, letters/digits/spaces only, runs of
// whitespace collapsed.
export function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Clean a DISPLAY title (step 5): drop a leading arrow ("→ Count Me If You Can"), a
// leading year ("2025. REVIVING YOUR"), and a leading full stop, so the proper title
// is shown. Null/empty stays as given.
export function cleanTitle(title) {
  if (!title) return title;
  let s = String(title).trim();
  s = s.replace(/^[→➤»]\s*/, ''); // leading arrow
  s = s.replace(/^\s*(?:19|20)\d{2}[a-z]?\.?\s+/i, ''); // leading year ("2025. ")
  s = s.replace(/^[.\s]+/, ''); // leading full stop / space
  return s.trim() || String(title).trim();
}

// A title's MATCHING key (review item 4): drop a leading arrow, year and punctuation,
// then keep only letters and digits (hyphens and spaces removed), so "2025. Measuring…",
// "Measuring…" and "Feature Su-\nperposition" all match their proper title.
export function matchTitle(title) {
  let t = String(title || '').trim();
  t = t.replace(/^[→➤»]\s*/, ''); // leading arrow
  t = t.replace(/^\s*(?:19|20)\d{2}[a-z]?\.?\s+/i, ''); // leading year
  t = t.replace(/^[.\s]+/, '');
  return t.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Whether a string is a usable title (step 5): more than one word. "Models" alone is
// not a title.
export function isUsableTitle(title) {
  const words = String(title || '').trim().split(/\s+/).filter(Boolean);
  return words.length >= 2;
}

// The set of content words of a normalized title (words of 1+ chars).
function titleWords(title) {
  return new Set(normalizeTitle(title).split(' ').filter(Boolean));
}

// Jaccard overlap of two titles' word sets (0..1). Empty titles overlap 0.
export function titleOverlap(a, b) {
  const sa = titleWords(a);
  const sb = titleWords(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter += 1;
  const union = sa.size + sb.size - inter;
  return union ? inter / union : 0;
}

function bareArxiv(id) {
  return id ? String(id).replace(/v\d+$/i, '') : null;
}
function lowerDoi(doi) {
  return doi ? String(doi).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '') : null;
}

// Merge two work records in place (into `into`), keeping both links and unioning
// their routes and found_by lists.
function mergeInto(into, from) {
  into.arxiv_id = into.arxiv_id || from.arxiv_id || null;
  into.doi = into.doi || from.doi || null;
  into.openreview_id = into.openreview_id || from.openreview_id || null;
  into.title = into.title || from.title || null;
  into.published = earliest(into.published, from.published);
  into.authors = (into.authors && into.authors.length ? into.authors : from.authors) || [];
  into.venue = into.venue || from.venue || null;
  into.url = into.url || from.url || null;
  const urls = new Set([...(into.urls || []), ...(from.urls || [])]);
  if (into.url) urls.add(into.url);
  if (from.url) urls.add(from.url);
  into.urls = [...urls];
  into.routes = [...new Set([...(into.routes || []), ...(from.routes || [])])];
  // Each (route, source) pair is kept once (fix, point 1), so found_by does not double
  // on every run (58,794 → 117,588 → … was the bug).
  into.found_by = dedupeFoundBy([...(into.found_by || []), ...(from.found_by || [])]);
  if (from.from_interp_workshop) into.from_interp_workshop = true;
  if (from.cites_count != null) into.cites_count = Math.max(into.cites_count || 0, from.cites_count);
  if (from.abstract && !into.abstract) into.abstract = from.abstract; // kept only in cache paths, not committed
  return into;
}

// The earlier of two YYYY-MM-DD dates (either may be null).
function earliest(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a < b ? a : b;
}

// Keep each (route, source) pair of a found_by list once.
function dedupeFoundBy(list) {
  const seen = new Set();
  const out = [];
  for (const fb of list || []) {
    const k = `${fb && fb.route}|${fb && fb.via}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(fb);
  }
  return out;
}

// The OpenReview id a record is keyed by: its own `openreview_id`, else the `id=` of an
// openreview.net address — compared by id, never by the `/forum` path (fix, point 1).
function openReviewKeyOf(rec) {
  if (rec.openreview_id) return String(rec.openreview_id);
  const m = /openreview\.net\/[^ ]*[?&]id=([A-Za-z0-9_-]+)/i.exec(rec.url || '');
  return m ? m[1] : null;
}

// A record's OWN address as a merge key (fix, point 1): its `url` only (never the `urls`
// list, so a general address one work happens to list does not join two different works).
// For LessWrong / the Alignment Forum it is the post id. A site's bare front page is NOT
// a key. OpenReview is handled by openReviewKeyOf, not here.
function addressKeyOf(rec) {
  const u = rec.url;
  if (!u) return null;
  const host = hostOf(u);
  if (!host) return null;
  if (/openreview\.net$/.test(host)) return null;
  if (/lesswrong\.com$|alignmentforum\.org$/.test(host)) {
    // A comment is not its post, and never a key.
    if (/\/comments?\/|[?&]commentId=/i.test(u)) return null;
    // The WHOLE id or slug: "/api/post/the-chain-lens" is "the-chain-lens", never "the"
    // (which joined every post whose title starts with the same word).
    const m = /\/(?:posts|api\/post)\/([A-Za-z0-9_-]+)/.exec(u);
    return m ? `lw:${m[1]}` : null; // a tag/front page is not a key
  }
  let path;
  try {
    path = new URL(u).pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
  if (!path) return null; // only the site's front page → not a key
  // The query is part of the address: "resolve?urn=…215" and "resolve?urn=…172" are two
  // pages. Tracking parameters and the order of the rest do not matter.
  let query = '';
  try {
    query = [...new URL(u).searchParams]
      .filter(([k]) => !/^(utm_|ref$|source$|fbclid$|gclid$)/i.test(k))
      .map(([k, v]) => `${k.toLowerCase()}=${v}`)
      .sort()
      .join('&');
  } catch {
    query = '';
  }
  return `url:${normalizeUrl(u)}${query ? `?${query}` : ''}`;
}

// Every key a record is identified by, in a deterministic shape. A record with no key at
// all still gets a stable signature so union(x, x) does not double it.
function keysOf(rec) {
  const keys = [];
  const ax = bareArxiv(rec.arxiv_id);
  if (ax) keys.push(`arxiv:${ax}`);
  const dj = lowerDoi(rec.doi);
  if (dj) keys.push(`doi:${dj}`);
  const or = openReviewKeyOf(rec);
  if (or) keys.push(`or:${or}`);
  const ad = addressKeyOf(rec);
  if (ad) keys.push(ad);
  const nt = matchTitle(rec.title);
  if (nt) keys.push(`title:${nt}`);
  if (!keys.length) keys.push(`sig:${normalizeUrl(rec.url || '')}|${rec.published || ''}`);
  return keys;
}

// Whether an address is shared by works that are certainly different: two different arXiv
// ids, or two different publisher DOIs (an arXiv DOI beside a publisher's is one work).
function isGeneralAddress(records) {
  const arxiv = new Set();
  const dois = new Set();
  for (const r of records) {
    const ax = bareArxiv(r.arxiv_id);
    if (ax) arxiv.add(ax);
    const d = lowerDoi(r.doi);
    if (d && !d.startsWith('10.48550/')) dois.add(d);
  }
  return arxiv.size > 1 || dois.size > 1;
}

// Merge a list of raw work records into one record per work (V6), stably (fix, point 2).
// Input records carry any of: arxiv_id, doi, openreview_id, title, published, authors,
// venue, url, urls, routes, found_by, cites_count, from_interp_workshop, abstract.
//
// Every record's keys are collected; records that share a key are the same work, found by
// union-find so a chain (DOI here, title there) joins all of them. A key that would bind
// records carrying two DIFFERENT arXiv ids does not bind them (never join two works with
// different arXiv ids); the decision uses only the records' own ids, so the input order
// never changes how many works come out.
export function mergeWorks(works) {
  const recs = works.map((w) => {
    const rec = { ...w };
    rec.urls = [...new Set([...(w.urls || []), ...(w.url ? [w.url] : [])])];
    rec.routes = [...new Set(w.routes || [])];
    rec.found_by = dedupeFoundBy(w.found_by || []);
    return rec;
  });

  const parent = recs.map((_, i) => i);
  const arxivSet = recs.map((rec) => {
    const s = new Set();
    const ax = bareArxiv(rec.arxiv_id);
    if (ax) s.add(ax);
    return s;
  });
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  // Union two components unless they hold DIFFERENT arXiv ids (never join two works with
  // different arXiv ids). The conflict is judged on the components' arXiv sets, carried
  // along, so the record count is the same whether the input is raw or already merged —
  // idempotent (fix, point 2). A title dropped when two differently-titled records merge
  // is kept as a match key through `alt_titles` below, so this never loses a held-out hit.
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    const sa = arxivSet[ra];
    const sb = arxivSet[rb];
    if (sa.size && sb.size) {
      let shared = false;
      for (const v of sa) if (sb.has(v)) { shared = true; break; }
      if (!shared) return; // different arXiv ids → do not join
    }
    const root = Math.min(ra, rb);
    const other = Math.max(ra, rb);
    parent[other] = root;
    for (const v of arxivSet[other]) arxivSet[root].add(v);
  };

  // Group record indices by key.
  const byKey = new Map();
  recs.forEach((rec, i) => {
    for (const k of keysOf(rec)) {
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(i);
    }
  });

  // Union records that share a key, strongest keys first (arXiv, DOI, OpenReview, then
  // address, then title, then the no-key signature) and keys of a kind in a fixed order,
  // so the arXiv components are settled before a weaker key is considered. Deterministic:
  // the record order never changes how many works come out.
  const rankOf = (k) => (k.startsWith('arxiv:') ? 0 : k.startsWith('doi:') ? 1 : k.startsWith('or:') ? 2 : k.startsWith('lw:') ? 2 : k.startsWith('url:') ? 3 : k.startsWith('title:') ? 4 : 5);
  const orderedKeys = [...byKey.keys()].sort((a, b) => rankOf(a) - rankOf(b) || (a < b ? -1 : a > b ? 1 : 0));
  for (const key of orderedKeys) {
    const idxs = byKey.get(key);
    if (idxs.length < 2) continue;
    // An address given for works with different ids (the LaTeXML link at the foot of every
    // arXiv page, a proceedings page) is a general address, not one work's own page.
    if (key.startsWith('url:') && isGeneralAddress(idxs.map((i) => recs[i]))) {
      // Records known by nothing but that address are one nameless record, so that
      // merging a list with itself still never grows it.
      const bare = idxs.filter((i) => keysOf(recs[i]).length === 1);
      for (let j = 1; j < bare.length; j++) union(bare[0], bare[j]);
      continue;
    }
    for (let j = 1; j < idxs.length; j++) union(idxs[0], idxs[j]);
  }

  // Fold each component into one record, lowest input index first (deterministic).
  const groups = new Map();
  recs.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  });
  const merged = [];
  for (const root of [...groups.keys()].sort((a, b) => a - b)) {
    const idxs = groups.get(root).sort((a, b) => a - b);
    let base = recs[idxs[0]];
    for (let j = 1; j < idxs.length; j++) base = mergeInto(base, recs[idxs[j]]);
    base.found_by = dedupeFoundBy(base.found_by);
    // Remember every distinct title the merged work absorbed, so a lookup by any of them
    // still finds this record even though only one title is shown (keeps held-out recall
    // honest after transitive merges). Carried forward through the route-cache unions, so
    // a title folded away in an earlier run is still a match key later.
    const titles = new Set();
    for (const j of idxs) {
      const t = matchTitle(recs[j].title);
      if (t) titles.add(t);
      for (const at of recs[j].alt_titles || []) titles.add(at);
    }
    const baseTitle = matchTitle(base.title);
    if (titles.size > 1 || (titles.size === 1 && !baseTitle)) base.alt_titles = [...titles];
    merged.push(base);
  }
  return merged;
}

function firstAuthor(w) {
  return w.authors && w.authors[0] ? String(w.authors[0]).toLowerCase().trim() : null;
}
function yearOf(w) {
  return w.published ? String(w.published).slice(0, 4) : null;
}
// Whether two records' year and first author agree where both are known (step 5).
function yearAndAuthorAgree(a, b) {
  const ya = yearOf(a);
  const yb = yearOf(b);
  if (ya && yb && ya !== yb) return false;
  const aa = firstAuthor(a);
  const ab = firstAuthor(b);
  if (aa && ab && !(aa.includes(ab) || ab.includes(aa))) return false;
  return true;
}

// Merge records where one title is the beginning of another (step 5): the shorter
// matching key has at least 12 letters, both titles are usable (more than one word),
// different arXiv ids / DOIs are never joined, and the year and first author agree
// where both are known. The longer title is kept. Sorting by matching key puts a
// prefix immediately before its extension, so one adjacent pass is enough (and fast).
export function mergePrefixTitles(works) {
  const entries = works
    .map((w) => ({ w, k: matchTitle(w.title) }))
    .filter((x) => x.k.length >= 12 && isUsableTitle(x.w.title));
  entries.sort((a, b) => a.k.localeCompare(b.k));
  const removed = new Set();
  for (let i = 0; i < entries.length - 1; i++) {
    const a = entries[i];
    const b = entries[i + 1];
    if (removed.has(a.w) || removed.has(b.w)) continue;
    if (a.k === b.k || !b.k.startsWith(a.k)) continue;
    if (a.w.arxiv_id && b.w.arxiv_id && bareArxiv(a.w.arxiv_id) !== bareArxiv(b.w.arxiv_id)) continue;
    if (a.w.doi && b.w.doi && lowerDoi(a.w.doi) !== lowerDoi(b.w.doi)) continue;
    if (!yearAndAuthorAgree(a.w, b.w)) continue;
    // b has the longer key (a is its prefix): fold a into b, keeping b's longer title.
    mergeInto(b.w, a.w);
    removed.add(a.w);
  }
  return works.filter((w) => !removed.has(w));
}

// Flag near-but-not-equal titles (word overlap in [0.6, 0.85]) as possible
// duplicates on both records (V6). Does not merge them. Mutates and returns the
// list.
export function flagPossibleDuplicates(works, { low = 0.6, high = 0.85 } = {}) {
  for (let i = 0; i < works.length; i++) {
    for (let j = i + 1; j < works.length; j++) {
      const ov = titleOverlap(works[i].title, works[j].title);
      if (ov >= low && ov <= high) {
        (works[i].possible_duplicate ||= []).push({ title: works[j].title, overlap: Number(ov.toFixed(2)) });
        (works[j].possible_duplicate ||= []).push({ title: works[i].title, overlap: Number(ov.toFixed(2)) });
      }
    }
  }
  return works;
}

// Flag near-duplicate titles the fast way (V, D4): only works that pass the topic
// filter are compared, with each other and with the titles in papers.json, using an
// inverted index of title words so the cost is near-linear rather than O(n²). A
// `new` work whose title is close to an existing paper's is flagged too, since
// papers are often renamed. Mutates and returns `works`.
export function flagPossibleDuplicatesIndexed(works, { papersTitles = [], low = 0.6, high = 0.85 } = {}) {
  const passing = works.filter((w) => w.topic_pass === true);
  // Inverted index: word -> indices into `passing`.
  const index = new Map();
  const wordSets = passing.map((w) => titleWords(w.title));
  wordSets.forEach((set, i) => {
    for (const word of set) {
      if (!index.has(word)) index.set(word, []);
      index.get(word).push(i);
    }
  });
  // Ignore non-discriminative words (those in a large share of titles, e.g. "model",
  // "the", "study"): they create huge candidate buckets without telling works apart,
  // and keeping them would make this quadratic. A pair must still share ≥2 of the
  // remaining, discriminative words to be compared.
  const commonCap = Math.max(50, Math.floor(0.02 * passing.length));
  for (let i = 0; i < passing.length; i++) {
    const shared = new Map(); // j -> shared-word count
    for (const word of wordSets[i]) {
      const bucket = index.get(word) || [];
      if (bucket.length > commonCap) continue; // skip non-discriminative words
      for (const j of bucket) {
        if (j <= i) continue;
        shared.set(j, (shared.get(j) || 0) + 1);
      }
    }
    for (const [j, n] of shared) {
      if (n < 2) continue;
      const ov = titleOverlap(passing[i].title, passing[j].title);
      if (ov >= low && ov <= high) {
        (passing[i].possible_duplicate ||= []).push({ title: passing[j].title, overlap: Number(ov.toFixed(2)) });
        (passing[j].possible_duplicate ||= []).push({ title: passing[i].title, overlap: Number(ov.toFixed(2)) });
      }
    }
  }
  // Compare each passing `new` work to the existing papers' titles (renames).
  const paperWordIndex = new Map();
  const paperSets = papersTitles.map((t) => titleWords(t));
  paperSets.forEach((set, pi) => {
    for (const word of set) {
      if (!paperWordIndex.has(word)) paperWordIndex.set(word, []);
      paperWordIndex.get(word).push(pi);
    }
  });
  for (let i = 0; i < passing.length; i++) {
    if (passing[i].status && passing[i].status !== 'new') continue;
    const shared = new Map();
    for (const word of wordSets[i]) for (const pi of paperWordIndex.get(word) || []) shared.set(pi, (shared.get(pi) || 0) + 1);
    for (const [pi, n] of shared) {
      if (n < 2) continue;
      const ov = titleOverlap(passing[i].title, papersTitles[pi]);
      if (ov >= low && ov <= high) {
        (passing[i].possible_duplicate ||= []).push({ title: papersTitles[pi], overlap: Number(ov.toFixed(2)), in_graph: true });
      }
    }
  }
  return works;
}

// Build matchers over papers.json and the graph so a work's status can be checked
// with the same matching as the merge (V6). Returns predicates and lookups.
export function buildKnownIndex({ papers = [], graphPapers = [] } = {}) {
  const graphArxiv = new Set();
  const graphTitle = new Set();
  const graphUrl = new Set();
  for (const p of graphPapers) {
    if (p.id && /^arxiv-/.test(p.id)) graphArxiv.add(p.id.replace(/^arxiv-/, ''));
    if (p.link) graphUrl.add(p.link);
    const nt = matchTitle(p.title);
    if (nt) graphTitle.add(nt);
  }
  const outArxiv = new Set();
  const outTitle = new Set();
  const knownArxiv = new Set();
  const knownTitle = new Set();
  for (const p of papers) {
    const aid = p.arxiv_id ? bareArxiv(p.arxiv_id) : p.id && /^arxiv-/.test(p.id) ? p.id.replace(/^arxiv-/, '') : null;
    const nt = matchTitle(p.title);
    if (aid) knownArxiv.add(aid);
    if (nt) knownTitle.add(nt);
    if (p.screen === 'out_of_scope') {
      if (aid) outArxiv.add(aid);
      if (nt) outTitle.add(nt);
    }
  }
  const inGraph = (w) => {
    const aid = bareArxiv(w.arxiv_id);
    if (aid && graphArxiv.has(aid)) return true;
    const nt = matchTitle(w.title);
    if (nt && graphTitle.has(nt)) return true;
    for (const u of w.urls || []) if (graphUrl.has(u)) return true;
    return false;
  };
  const judgedOut = (w) => {
    const aid = bareArxiv(w.arxiv_id);
    if (aid && outArxiv.has(aid)) return true;
    const nt = matchTitle(w.title);
    return Boolean(nt && outTitle.has(nt));
  };
  return { inGraph, judgedOut };
}

// The status of a merged work (V6): in_graph; judged_out; held_out_of_date (first
// published before the window, by the earliest date known); otherwise new.
export function workStatus(work, { inGraph, judgedOut }, windowFrom) {
  if (inGraph(work)) return 'in_graph';
  if (judgedOut(work)) return 'judged_out';
  const d = work.published || null;
  if (d && windowFrom && d < windowFrom) return 'held_out_of_date';
  return 'new';
}

// The bare topic words that, matched alone, also need one of required_terms (V6).
const BARE_TOPIC_WORDS = new Set(['superposition', 'dictionary learning']);

// The qualifier words "interpretab" needs when it appears only in an abstract (V6,
// F2), so an unrelated "interpretable" abstract does not pass.
const INTERP_ABSTRACT_QUALIFIERS = /\b(mechanistic|activation|neuron|latent|circuit)/i;

// Whether one topic word matches a work's title/abstract (V6, F2). "SAE" matches
// only as a whole word (optionally plural), never inside another word. "interpretab"
// counts anywhere in the title; in the abstract alone it also needs one of the
// qualifier words. Every other word is a plain case-insensitive substring match
// across title and abstract.
function topicWordMatches(word, title, abstract) {
  const lw = String(word).toLowerCase();
  const hay = `${title} ${abstract}`.toLowerCase();
  if (lw === 'sae') return /\bsaes?\b/i.test(`${title} ${abstract}`);
  if (lw === 'interpretab') {
    const inTitle = /interpretab/i.test(title);
    const inAbstract = /interpretab/i.test(abstract);
    return inTitle || (inAbstract && INTERP_ABSTRACT_QUALIFIERS.test(hay));
  }
  return hay.includes(lw);
}

// The free topic-filter decision for a `new` work (V6). `fields` is the work's
// title and its abstract when available (the abstract is read from the cache, never
// a committed file). Returns { pass, reason }. A work passes when its title or
// abstract contains a topic word (bare "superposition"/"dictionary learning" needing
// a required term), or it cites three or more of the works in V2 (only works in the
// graph and the 15 most-cited older works), or it comes from an interpretability
// workshop.
export function topicDecision(work, fields = {}, { topicWords = [], requiredTerms = [] } = {}) {
  const title = String(fields.title || '');
  const abstract = String(fields.abstract || '');
  const hay = `${title} ${abstract}`.toLowerCase();
  const matched = topicWords.filter((w) => topicWordMatches(w, title, abstract));
  const strong = matched.filter((w) => !BARE_TOPIC_WORDS.has(String(w).toLowerCase()));
  const hasRequired = requiredTerms.some((t) => hay.includes(String(t).toLowerCase()));

  if (strong.length) return { pass: true, reason: `title or abstract contains "${strong[0]}"` };
  if (matched.length && hasRequired) return { pass: true, reason: `title or abstract contains "${matched[0]}" with a machine-learning term` };
  if ((work.cites_count || 0) >= 3) return { pass: true, reason: `cites ${work.cites_count} of the works in the graph and the 15 most-cited older works` };
  if (work.from_interp_workshop) return { pass: true, reason: 'from an interpretability workshop' };

  if (matched.length && !hasRequired) {
    return { pass: false, reason: `only a bare "${matched[0]}" match, with no machine-learning term` };
  }
  return { pass: false, reason: 'no topic word in its title or abstract' };
}
