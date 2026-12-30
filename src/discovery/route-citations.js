import { ARXIV_HTML_BASE, ARXIV_PDF_BASE } from '../arxiv.js';
import { s2References, s2Citations, s2BatchEdges, s2SearchMatch, s2PaperIdFor, isCircuitOpen } from '../semantic-scholar.js';
import { openAlexForwardCites, openAlexTitleMatch, extractArxivId } from '../openalex.js';
import { parseArxivHtmlBibliography, parsePdfReferences, fillTitlesFromS2 } from './bibliography.js';
import { tcBibliography } from './transformer-circuits.js';
import { articleReferenceLinks } from '../sites.js';
import { pdfToText } from '../pdf.js';
import { matchTitle, topicDecision } from './merge.js';
import { cacheFileExists, readCacheFile, writeCacheFile, writeRouteCache, readRouteCache } from './settings.js';
import { graphPaperArxivId, backwardCandidates, citingToWork, preWindowCitedWorks, unionRouteWorks } from './works.js';

// Phase V (docs/MISSING_SOURCES.md) route 1: citations, backwards and forwards. arXiv
// pages go through the raw arXiv client (never the requester); everything else — the
// page of a non-arXiv paper, Transformer Circuits bibliographies, Semantic Scholar —
// goes through the requester-backed clients. Semantic Scholar is asked in nested
// batches first (step 1), with single-paper paging only for the few that come back
// short; a work's saved reference list records whether Semantic Scholar answered
// (`s2_ok`), so a list saved while it was refusing is asked for again next time.

const refsCacheName = (paperId) => `refs/${paperId}.json`;
const MIN_TC_REFS = 5; // a Transformer Circuits article with fewer references is not usable (step 2)

function readRefsCache(dir, name, paths) {
  if (!cacheFileExists(dir, name, paths)) return null;
  try {
    return JSON.parse(readCacheFile(dir, name, paths));
  } catch {
    return null;
  }
}

// Fetch a paper's bibliography (no Semantic Scholar): arXiv HTML, else the PDF; a
// Transformer Circuits article's d-bibliography; else the references on the page.
// Returns { usable, entries }.
async function fetchBibliography(paper, { clients, requester, logger }) {
  const arxivId = graphPaperArxivId(paper);
  if (arxivId) {
    let html = null;
    try {
      html = await clients.arxivClient.request(`${ARXIV_HTML_BASE}/${arxivId}`);
    } catch (err) {
      logger.log(`discover: no HTML for ${paper.id} (${err.message}); trying the PDF.`);
    }
    if (html) {
      const r = parseArxivHtmlBibliography(html);
      if (r.usable) return r;
    }
    try {
      const bytes = await clients.arxivClient.requestBytes(`${ARXIV_PDF_BASE}/${arxivId}`);
      return parsePdfReferences(await pdfToText(bytes));
    } catch (err) {
      logger.log(`discover: no PDF references for ${paper.id} (${err.message}).`);
      return { usable: false, entries: [] };
    }
  }
  if (paper.link && /transformer-circuits\.pub/.test(paper.link)) {
    const r = await tcBibliography(paper.link, { requester, logger });
    // A Transformer Circuits article with fewer than 5 references is not usable (step 2).
    return { usable: r.entries.length >= MIN_TC_REFS, entries: r.entries, tc_refs: r.entries.length, shared: Boolean(r.shared) };
  }
  if (paper.link) {
    const res = await requester.getText(paper.link);
    if (res && res.text) {
      const links = articleReferenceLinks(res.text, paper.link).map((l) => {
        const aid = extractArxivId(l.url);
        // The link's words are only a note, never a title (step 5); the title comes
        // from the arXiv id / Semantic Scholar / the page once opened.
        return { text: l.link_text, title: null, link_text: l.link_text || null, urls: [l.url], arxiv_ids: aid ? [aid] : [], dois: [], year: null };
      });
      return { usable: links.length > 0, entries: links };
    }
  }
  return { usable: false, entries: [] };
}

// Fill a paper's reference entries from Semantic Scholar references (from a batch when
// given, else a single-paper call), returning { s2refs, s2_ok, incomplete }. `provided`
// is the batch's references array, `null` (batch had no match), or `undefined` (no
// batch — ask per paper). s2_ok is false when Semantic Scholar refused, so a later
// pass asks again.
async function fillS2References(s2id, entries, { clients, provided, short, logger }) {
  if (!s2id) return { s2refs: [], s2_ok: true, incomplete: false }; // nothing to ask
  let s2refs = [];
  let s2_ok = false;
  const meta = {};
  if (provided !== undefined) {
    if (provided === null) {
      s2_ok = false; // batch returned no match → ask again later
    } else if (short) {
      // The nested array was capped; page this one paper in full.
      try {
        s2refs = await s2References(clients.s2Client, s2id, { meta });
        s2_ok = true;
      } catch (err) {
        s2refs = provided; // keep what the batch gave
        s2_ok = false;
        if (!isCircuitOpen(err)) meta.incomplete = true;
      }
    } else {
      s2refs = provided;
      s2_ok = true;
    }
  } else {
    try {
      s2refs = await s2References(clients.s2Client, s2id, { meta });
      s2_ok = true;
    } catch (err) {
      s2_ok = false;
      if (!isCircuitOpen(err)) logger.log(`discover: Semantic Scholar references unavailable for ${s2id} (${err.message}).`);
    }
  }
  if (s2refs.length && entries.length) {
    fillTitlesFromS2(entries, s2refs.map((r) => ({ title: r.title, year: r.year, arxivId: r.arxiv_id, doi: r.doi, venue: r.venue })));
  }
  return { s2refs, s2_ok, incomplete: Boolean(meta.incomplete) };
}

// One paper's reference list. Reuses a cached bibliography; (re)asks Semantic Scholar
// only when the cache has no `s2_ok`. A failed fetch is not cached as finished.
export async function fetchReferenceList(dir, paper, { clients, requester, refresh, paths, logger, provided, short }) {
  const name = refsCacheName(paper.id);
  const cached = refresh ? null : readRefsCache(dir, name, paths);
  if (cached && cached.usable && cached.s2_ok) return cached;

  const bib = cached && cached.usable ? { usable: true, entries: cached.entries } : await fetchBibliography(paper, { clients, requester, logger });
  const arxivId = graphPaperArxivId(paper);
  const s2id = s2PaperIdFor({ arxiv_id: arxivId, doi: paper.doi });
  const { s2refs, s2_ok, incomplete } = await fillS2References(s2id, bib.entries, { clients, provided, short, logger });
  const out = { usable: bib.usable, entries: bib.entries, s2refs, s2_ok, incomplete, tc_refs: bib.tc_refs, shared: Boolean(cached && cached.shared) || Boolean(bib.shared) };
  if (out.usable) writeCacheFile(dir, name, JSON.stringify(out), paths);
  return out;
}

// Route 1 forwards (step 1): batch the citations of every seed first (nested), page
// the few that come back short, fall back to single-paper calls for any the batch did
// not answer, and (when a key is set) union OpenAlex's citers for every seed. The
// end-of-search retry of the seeds Semantic Scholar refused is run once by the
// orchestrator, after every route. `cites_count` is the number of DISTINCT seeds a
// work cites (a set), so the same citation seen twice — by both services, or on a
// retry — is not double-counted (1.6). Fills `forwardMeta` with the per-source counts.
export async function route1Forwards(dir, seeds, { clients, windowFrom, windowTo, logger, forwardMeta = {}, skipOpenAlex = false }) {
  const byKey = new Map();
  // `seedKey` is the seed's canonical id, the same whichever service answered, so a
  // citation known to both services counts the seed once.
  const absorb = (citing, seedKey) => {
    for (const c of citing) {
      if (!c.published || (windowFrom && c.published < windowFrom)) continue;
      if (windowTo && c.published > `${windowTo}`) continue;
      const key = (c.arxiv_id && `arxiv:${c.arxiv_id}`) || (c.doi && `doi:${c.doi}`) || (c.title && `title:${matchTitle(c.title)}`);
      if (!key) continue;
      if (!byKey.has(key)) {
        const w = citingToWork(c, seedKey);
        w._citedSeeds = new Set();
        byKey.set(key, w);
      }
      const w = byKey.get(key);
      if (seedKey) w._citedSeeds.add(seedKey);
      if (c.abstract && !w.abstract) w.abstract = c.abstract;
    }
  };
  // The canonical key for a seed (arXiv id / DOI / S2 id), used for the cite set.
  const seedKeyOf = (seed) => (seed.arxiv_id ? `arxiv:${String(seed.arxiv_id).replace(/v\d+$/i, '')}` : seed.doi ? `doi:${String(seed.doi).toLowerCase()}` : seed.s2_id ? `s2:${seed.s2_id}` : s2PaperIdFor(seed));

  const withId = seeds.map((s) => ({ seed: s, s2id: s2PaperIdFor(s), key: seedKeyOf(s) })).filter((x) => x.s2id);
  const s2Answered = new Set();
  const openAlexAnswered = new Set();
  const incomplete = [];

  // 1. Batch citations for all seeds at once (nested).
  const batch = await s2BatchEdges(clients.s2Client, withId.map((x) => x.s2id), { want: 'citations' });

  // 2. Resolve each seed: use the batch, page the short ones, else a single call.
  const pending = [];
  for (const { seed, s2id, key } of withId) {
    const b = batch.get(s2id);
    if (b === undefined || b === null) {
      pending.push({ seed, s2id, key });
      continue;
    }
    if (b.citationsShort) {
      const meta = {};
      try {
        absorb(await s2Citations(clients.s2Client, s2id, { meta }), key);
        if (meta.incomplete) incomplete.push(s2id);
      } catch (err) {
        absorb(b.citations, key); // keep what the batch gave
        incomplete.push(s2id);
        if (isCircuitOpen(err)) continue; // the orchestrator retries at the end
      }
    } else {
      absorb(b.citations, key);
    }
    s2Answered.add(s2id);
  }

  // 3. Single-paper calls for the seeds the batch did not answer (no inline end-retry;
  //    the orchestrator resets the breaker and re-runs route 1 after every route, 1.2).
  for (const { s2id, key } of pending) {
    const meta = {};
    try {
      absorb(await s2Citations(clients.s2Client, s2id, { meta }), key);
      s2Answered.add(s2id);
      if (meta.incomplete) incomplete.push(s2id);
    } catch {
      /* left for the end-of-search retry */
    }
  }

  // 4. OpenAlex as a second source for EVERY seed when a key is set — the two services
  //    know different citers, so take the union. The end-of-search Semantic Scholar retry
  //    passes skipOpenAlex (point 2: the retry does not touch OpenAlex). A saved OpenAlex
  //    answer is still served from the cache even when the allowance is used up (point 1).
  if (clients.openAlexClient && !skipOpenAlex) {
    let oaFail = 0;
    let lastErr = null;
    for (const { seed, key } of withId) {
      if (!seed.arxiv_id) continue;
      try {
        const r = await openAlexForwardCites(clients.openAlexClient, { arxivId: seed.arxiv_id, from: windowFrom, to: windowTo });
        if (r.found) {
          absorb(r.works, key);
          openAlexAnswered.add(seed.arxiv_id);
        }
      } catch (err) {
        // One line for the skipped service, not one per seed (point 3; 590 lines last run).
        oaFail += 1;
        lastErr = err;
      }
    }
    if (oaFail) logger.log(`discover: OpenAlex gave no forward citations for ${oaFail} seed(s) (${(lastErr && lastErr.message) || 'unavailable'}); saved answers were still used.`);
  }

  // Finalize cites_count from the DISTINCT-seed set (1.6).
  const works = [...byKey.values()];
  for (const w of works) {
    w.cites_count = w._citedSeeds ? w._citedSeeds.size : w.cites_count || 1;
    delete w._citedSeeds;
  }

  forwardMeta.s2_seeds = withId.length;
  forwardMeta.s2_answered = s2Answered.size;
  forwardMeta.openalex_answered = openAlexAnswered.size;
  // Covered by neither: Semantic Scholar did not answer AND (no OpenAlex, or OpenAlex
  // was asked but did not know it) (1.7).
  forwardMeta.neither = withId.filter((x) => !s2Answered.has(x.s2id) && !(x.seed.arxiv_id && openAlexAnswered.has(x.seed.arxiv_id))).length;
  forwardMeta.unanswered = withId.filter((x) => !s2Answered.has(x.s2id)).length;
  forwardMeta.incomplete = [...new Set(incomplete)].length;
  return works;
}

// Find seeds for the graph's articles that are NOT on arXiv and have no DOI — the
// Transformer Circuits / Goodfire / LessWrong / Alignment Forum posts, and older
// landmarks like "Towards Monosemanticity" — by their title (step 3). Semantic Scholar
// first, then OpenAlex; a match is accepted only when the normalized titles are equal.
// Returns { seeds, found, notFound }.
export async function resolveTitleSeeds(papers, { clients, logger }) {
  const seeds = [];
  const found = [];
  const notFound = [];
  const notAsked = [];
  for (const p of papers) {
    if (!p.title) continue;
    let m = null;
    let s2Failed = false;
    try {
      m = await s2SearchMatch(clients.s2Client, p.title);
    } catch {
      s2Failed = true; // 429 / circuit open — "not asked", not "not found" (1.5)
    }
    let openAlexTried = false;
    if ((!m || matchTitle(m.title) !== matchTitle(p.title)) && clients.openAlexClient) {
      openAlexTried = true;
      try {
        const oa = await openAlexTitleMatch(clients.openAlexClient, p.title);
        if (oa) m = { title: oa.title, arxiv_id: oa.arxiv_id, doi: oa.doi, s2_id: null };
      } catch {
        openAlexTried = false;
      }
    }
    if (m && m.title && matchTitle(m.title) === matchTitle(p.title) && (m.arxiv_id || m.doi || m.s2_id)) {
      seeds.push({ arxiv_id: m.arxiv_id || null, doi: m.doi || null, s2_id: m.s2_id || null, title: p.title });
      found.push({ title: p.title, arxiv_id: m.arxiv_id || null, doi: m.doi || null });
    } else if (s2Failed && !openAlexTried) {
      notAsked.push({ title: p.title }); // retried by the orchestrator at the end
    } else {
      notFound.push({ title: p.title });
    }
  }
  return { seeds, found, notFound, notAsked };
}

// Held-out survey list: the references of an arXiv survey, read like a graph paper's.
export async function fetchHeldOutList(dir, arxivId, { clients, refresh, paths, logger }) {
  const name = `held-out/${arxivId}.json`;
  const cached = refresh ? null : readRefsCache(dir, name, paths);
  if (cached && cached.usable && cached.s2_ok) return cached;

  let result = cached && cached.usable ? { usable: true, entries: cached.entries } : { usable: false, entries: [] };
  if (!result.usable) {
    let html = null;
    try {
      html = await clients.arxivClient.request(`${ARXIV_HTML_BASE}/${arxivId}`);
    } catch {
      /* PDF */
    }
    if (html) result = parseArxivHtmlBibliography(html);
    if (!result.usable) {
      try {
        const bytes = await clients.arxivClient.requestBytes(`${ARXIV_PDF_BASE}/${arxivId}`);
        result = parsePdfReferences(await pdfToText(bytes));
      } catch (err) {
        logger.log(`discover: held-out list ${arxivId} could not be read (${err.message}).`);
      }
    }
  }
  const { s2refs, s2_ok, incomplete } = await fillS2References(`ARXIV:${arxivId}`, result.entries, { clients, logger });
  const out = { usable: result.usable, entries: result.entries, s2refs, s2_ok, incomplete };
  if (out.usable) writeCacheFile(dir, name, JSON.stringify(out), paths);
  return out;
}

// The whole of route 1 for one round. Writes the `backward` and `forward` route
// caches and returns { refsByPaper, route1 }.
export async function runCitations(dir, { clients, requester, config, settings, paths, refresh, round, round2Seeds, route1Papers, forwardSeedCap = Infinity, windowFrom, skipOpenAlex = false, now = () => new Date(), logger }) {
  const windowFromYear = Number(String(windowFrom).slice(0, 4));
  const refsByPaper = {};
  const dateIso = now().toISOString();

  if (round >= 2 && round2Seeds) {
    const prevBackward = readRouteCache(dir, 'backward', paths) || { works: [] };
    const prevForward = readRouteCache(dir, 'forward', paths) || { works: [] };
    const newBackward = [];
    for (const seed of round2Seeds) {
      const paperId = seed.arxiv_id ? `arxiv-${seed.arxiv_id}` : `doi-${seed.doi}`;
      const refs = await fetchReferenceList(dir, { id: paperId, link: null, doi: seed.doi }, { clients, requester, refresh, paths, logger });
      newBackward.push(...backwardCandidates(paperId, refs.entries, refs.s2refs).works);
    }
    const newForward = await route1Forwards(dir, round2Seeds.map((s) => ({ arxiv_id: s.arxiv_id, doi: s.doi })), { clients, windowFrom, windowTo: config.window.to, logger, skipOpenAlex });
    // Round 2 ADDS to what rounds before found; never replace (point 2).
    writeRouteCache(dir, 'backward', { works: unionRouteWorks(prevBackward.works, newBackward, {}), generated: dateIso }, paths);
    writeRouteCache(dir, 'forward', { works: unionRouteWorks(prevForward.works, newForward, {}), generated: dateIso }, paths);
    return { refsByPaper, route1: null };
  }

  logger.log(`discover: route 1 (citations) over ${route1Papers.length} graph paper(s)...`);

  // Which papers still need Semantic Scholar references (no usable+s2_ok cache), so we
  // can ask for them in one batch rather than one by one (step 1).
  const needBatch = [];
  for (const p of route1Papers) {
    const cached = refresh ? null : readRefsCache(dir, refsCacheName(p.id), paths);
    if (cached && cached.usable && cached.s2_ok) continue;
    const s2id = s2PaperIdFor({ arxiv_id: graphPaperArxivId(p), doi: p.doi });
    if (s2id) needBatch.push({ p, s2id });
  }
  let refBatch = new Map();
  if (needBatch.length) {
    try {
      refBatch = await s2BatchEdges(clients.s2Client, needBatch.map((x) => x.s2id), { want: 'references' });
    } catch (err) {
      logger.log(`discover: Semantic Scholar batch references unavailable (${err.message}).`);
    }
  }

  const backwardWorks = [];
  const unusablePapers = [];
  const incompletePapers = [];
  const sharedLists = [];
  let backwardS2Missing = 0;
  let untitled = 0;
  for (const p of route1Papers) {
    const s2id = s2PaperIdFor({ arxiv_id: graphPaperArxivId(p), doi: p.doi });
    const b = s2id ? refBatch.get(s2id) : undefined;
    const provided = b === undefined ? undefined : b === null ? null : b.references;
    const short = Boolean(b && b.referencesShort);
    const refs = await fetchReferenceList(dir, p, { clients, requester, refresh, paths, logger, provided, short });
    if (!refs.usable) unusablePapers.push(p.id);
    if (refs.incomplete) incompletePapers.push(p.id);
    if (refs.s2_ok === false) backwardS2Missing += 1; // Semantic Scholar refused this one
    // A shared bibliography (no <d-cite>) keeps its works as candidates but is NOT
    // counted for hosts, cites_count, or the 15 most-cited older works (point 1).
    if (refs.shared) sharedLists.push(p.id);
    else refsByPaper[p.id] = refs.entries;
    const bc = backwardCandidates(p.id, refs.entries, refs.s2refs);
    backwardWorks.push(...bc.works);
    untitled += bc.untitledUnusable;
  }

  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];
  const preCited = preWindowCitedWorks(refsByPaper, windowFromYear)
    .filter((w) => topicDecision(w, { title: w.title || '', abstract: w.abstract || '' }, { topicWords, requiredTerms }).pass)
    .sort((a, b) => b.cites_count - a.cites_count)
    .slice(0, settings.top_cited_before_window || 15);
  // The graph's non-arXiv, non-DOI articles have their citers followed too, by
  // resolving each one's id from its title (step 3). These are few, so they are not
  // subject to the forward-seed cap (which only trims the many arXiv seeds).
  const nonArxiv = route1Papers.filter((p) => !graphPaperArxivId(p) && !p.doi && p.title);
  const titleSeedResult = await resolveTitleSeeds(nonArxiv, { clients, logger });
  const seeds = [
    ...route1Papers.slice(0, forwardSeedCap).map((p) => ({ arxiv_id: graphPaperArxivId(p), doi: p.doi || null })).filter((s) => s.arxiv_id || s.doi),
    ...titleSeedResult.seeds,
    ...preCited
  ];
  const forwardMeta = {};
  const forwardWorks = await route1Forwards(dir, seeds, { clients, windowFrom, windowTo: config.window.to, logger, forwardMeta, skipOpenAlex });
  // Union with what an earlier run (or the first pass this run) saved, so a Semantic
  // Scholar refusal or a used-up OpenAlex allowance can never wipe the route (point 2:
  // "a worse result never replaces a better one"). An empty result keeps the old works.
  const prevBackward = readRouteCache(dir, 'backward', paths);
  const prevForward = readRouteCache(dir, 'forward', paths);
  writeRouteCache(dir, 'backward', { works: unionRouteWorks(prevBackward && prevBackward.works, backwardWorks, { refresh }), generated: dateIso }, paths);
  writeRouteCache(dir, 'forward', { works: unionRouteWorks(prevForward && prevForward.works, forwardWorks, { refresh }), generated: dateIso }, paths);
  return {
    refsByPaper,
    route1: {
      usable: route1Papers.length - unusablePapers.length,
      unusable: unusablePapers,
      incomplete: incompletePapers,
      untitled_unmatched: untitled,
      forward_coverage: forwardMeta,
      title_seeds: { found: titleSeedResult.found, not_found: titleSeedResult.notFound, not_asked: titleSeedResult.notAsked || [] },
      shared_lists: sharedLists,
      s2_missing: { backward: backwardS2Missing, forward: forwardMeta.unanswered || 0, titles: (titleSeedResult.notAsked || []).length }
    }
  };
}
