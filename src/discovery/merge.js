// Phase V (docs/MISSING_SOURCES.md) V6: putting the list together. One record per
// work, matched on arXiv id, then DOI, then OpenReview id, then normalized title;
// a conference paper and its arXiv version become one record, keeping both links.
// Near-but-not-equal titles are flagged, not merged. Then each work gets a status
// against papers.json and the graph, and a free topic-filter decision.

export const ROUTES = ['citations', 'venues', 'sites', 'words'];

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
  into.found_by = [...(into.found_by || []), ...(from.found_by || [])];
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

// Merge a list of raw work records into one record per work (V6). Input records
// carry any of: arxiv_id, doi, openreview_id, title, published, authors, venue,
// url, urls, routes, found_by, cites_count, from_interp_workshop, abstract.
export function mergeWorks(works) {
  const merged = [];
  const byArxiv = new Map();
  const byDoi = new Map();
  const byOpenReview = new Map();
  const byTitle = new Map();

  const index = (rec) => {
    if (rec.arxiv_id) byArxiv.set(bareArxiv(rec.arxiv_id), rec);
    if (rec.doi) byDoi.set(lowerDoi(rec.doi), rec);
    if (rec.openreview_id) byOpenReview.set(rec.openreview_id, rec);
    const nt = matchTitle(rec.title);
    if (nt) byTitle.set(nt, rec);
  };

  for (const w of works) {
    const rec = { ...w };
    rec.urls = [...new Set([...(w.urls || []), ...(w.url ? [w.url] : [])])];
    rec.routes = [...new Set(w.routes || [])];
    rec.found_by = [...(w.found_by || [])];
    let target = null;
    if (rec.arxiv_id && byArxiv.has(bareArxiv(rec.arxiv_id))) target = byArxiv.get(bareArxiv(rec.arxiv_id));
    else if (rec.doi && byDoi.has(lowerDoi(rec.doi))) target = byDoi.get(lowerDoi(rec.doi));
    else if (rec.openreview_id && byOpenReview.has(rec.openreview_id)) target = byOpenReview.get(rec.openreview_id);
    else {
      const nt = matchTitle(rec.title);
      if (nt && byTitle.has(nt)) target = byTitle.get(nt);
    }
    // Never merge two records with DIFFERENT arXiv ids (item 4): a shared title does
    // not make them the same work.
    if (target && rec.arxiv_id && target.arxiv_id && bareArxiv(rec.arxiv_id) !== bareArxiv(target.arxiv_id)) target = null;
    if (target) {
      mergeInto(target, rec);
      index(target); // the merged record may now carry new keys
    } else {
      merged.push(rec);
      index(rec);
    }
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
