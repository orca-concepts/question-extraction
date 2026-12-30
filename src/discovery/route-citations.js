import { ARXIV_HTML_BASE, ARXIV_PDF_BASE } from '../arxiv.js';
import { s2References, s2Citations, s2PaperIdFor } from '../semantic-scholar.js';
import { openAlexForwardCites } from '../openalex.js';
import { parseArxivHtmlBibliography, parsePdfReferences, fillTitlesFromS2 } from './bibliography.js';
import { articleReferenceLinks } from '../sites.js';
import { extractArxivId } from '../openalex.js';
import { pdfToText } from '../pdf.js';
import { matchTitle } from './merge.js';
import { cacheFileExists, readCacheFile, writeCacheFile, writeRouteCache, readRouteCache } from './settings.js';
import { graphPaperArxivId, backwardCandidates, citingToWork, preWindowCitedWorks } from './works.js';
import { topicDecision } from './merge.js';

// Phase V (docs/MISSING_SOURCES.md) route 1: citations, backwards and forwards. arXiv
// pages go through the raw arXiv client (never the requester); everything else — the
// page of a non-arXiv paper, Semantic Scholar — goes through the requester-backed
// clients the search passes in.

const refsCacheName = (paperId) => `refs/${paperId}.json`;

// One paper's reference list (A/B/C7). A failed fetch is NOT cached as finished.
export async function fetchReferenceList(dir, paper, { clients, requester, refresh, paths, logger }) {
  const name = refsCacheName(paper.id);
  if (!refresh && cacheFileExists(dir, name, paths)) {
    try {
      const cached = JSON.parse(readCacheFile(dir, name, paths));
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
      const res = await requester.getText(paper.link);
      if (res && res.text) {
        const links = articleReferenceLinks(res.text, paper.link).map((l) => {
          const aid = extractArxivId(l.url);
          return { text: l.title, title: l.title || null, urls: [l.url], arxiv_ids: aid ? [aid] : [], dois: [], year: null };
        });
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
  if (out.usable) writeCacheFile(dir, name, JSON.stringify(out), paths);
  return out;
}

// Route 1 forwards: works published since the window that cite a seed, counting how
// many seeds each cites (V2). A later page that fails leaves the work incomplete but
// keeps the pages already read (step 4).
export async function route1Forwards(dir, seeds, { clients, windowFrom, windowTo, logger, forwardMeta = {} }) {
  const byKey = new Map();
  const absorb = (citing, s2id) => {
    for (const c of citing) {
      if (!c.published || (windowFrom && c.published < windowFrom)) continue;
      const key = (c.arxiv_id && `arxiv:${c.arxiv_id}`) || (c.doi && `doi:${c.doi}`) || (c.title && `title:${matchTitle(c.title)}`);
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, citingToWork(c, s2id));
      else byKey.get(key).cites_count += 1;
      const w = byKey.get(key);
      if (c.abstract && !w.abstract) w.abstract = c.abstract;
    }
  };
  const once = async (seed) => {
    const s2id = s2PaperIdFor(seed);
    if (!s2id) return true;
    try {
      absorb(await s2Citations(clients.s2Client, s2id), s2id);
      return true;
    } catch (err) {
      logger.log(`discover: forward citations unavailable for ${s2id} (${err.message}).`);
      return false;
    }
  };
  // Never stop the search for Semantic Scholar: a seed that fails is set aside and
  // tried once more at the end (step 4).
  const failed = [];
  for (const seed of seeds) if (!(await once(seed))) failed.push(seed);
  const stillFailed = [];
  if (failed.length) {
    logger.log(`discover: retrying ${failed.length} seed(s) whose forward citations failed, once more.`);
    for (const seed of failed) if (!(await once(seed))) stillFailed.push(seed);
  }

  // OpenAlex as a second source for the seeds Semantic Scholar never answered (step 4).
  let openAlexRecovered = 0;
  let neither = 0;
  if (clients.openAlexClient) {
    for (const seed of stillFailed) {
      if (!seed.arxiv_id) {
        neither += 1;
        continue;
      }
      try {
        const r = await openAlexForwardCites(clients.openAlexClient, { arxivId: seed.arxiv_id, from: windowFrom, to: windowTo });
        if (r.found) {
          for (const w of r.works) {
            w.routes = ['citations'];
            w.found_by = [{ route: 'citations', via: `openalex-cites:${seed.arxiv_id}` }];
            w.cites_count = 1;
          }
          absorb(r.works.map((w) => ({ ...w, cites_count: 1 })), `openalex:${seed.arxiv_id}`);
          openAlexRecovered += 1;
        } else {
          neither += 1;
        }
      } catch (err) {
        logger.log(`discover: OpenAlex forward citations unavailable for ${seed.arxiv_id} (${err.message}).`);
        neither += 1;
      }
    }
  } else {
    neither += stillFailed.length;
  }
  forwardMeta.s2_seeds = seeds.length;
  forwardMeta.s2_failed = stillFailed.length;
  forwardMeta.openalex_recovered = openAlexRecovered;
  forwardMeta.neither = neither;
  return [...byKey.values()];
}

// Held-out survey list: the references of an arXiv survey, read like a graph paper's.
export async function fetchHeldOutList(dir, arxivId, { clients, refresh, paths, logger }) {
  const name = `held-out/${arxivId}.json`;
  if (!refresh && cacheFileExists(dir, name, paths)) {
    try {
      const cached = JSON.parse(readCacheFile(dir, name, paths));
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
  if (out.usable) writeCacheFile(dir, name, JSON.stringify(out), paths);
  return out;
}

// The whole of route 1 for one round. Writes the `backward` and `forward` route
// caches and returns { refsByPaper, route1 } (route1: usable/unusable/untitled meta).
export async function runCitations(dir, { clients, requester, config, settings, paths, refresh, round, round2Seeds, route1Papers, forwardSeedCap = Infinity, windowFrom, logger }) {
  const windowFromYear = Number(String(windowFrom).slice(0, 4));
  const refsByPaper = {};

  if (round >= 2 && round2Seeds) {
    const prevBackward = readRouteCache(dir, 'backward', paths) || { works: [] };
    const prevForward = readRouteCache(dir, 'forward', paths) || { works: [] };
    const newBackward = [];
    for (const seed of round2Seeds) {
      const paperId = seed.arxiv_id ? `arxiv-${seed.arxiv_id}` : `doi-${seed.doi}`;
      const refs = await fetchReferenceList(dir, { id: paperId, link: null, doi: seed.doi }, { clients, requester, refresh, paths, logger });
      newBackward.push(...backwardCandidates(paperId, refs.entries, refs.s2refs).works);
    }
    const newForward = await route1Forwards(dir, round2Seeds.map((s) => ({ arxiv_id: s.arxiv_id, doi: s.doi })), { clients, windowFrom, windowTo: config.window.to, logger });
    writeRouteCache(dir, 'backward', { works: [...prevBackward.works, ...newBackward] }, paths);
    writeRouteCache(dir, 'forward', { works: [...prevForward.works, ...newForward] }, paths);
    return { refsByPaper, route1: null };
  }

  logger.log(`discover: route 1 (citations) over ${route1Papers.length} graph paper(s)...`);
  const backwardWorks = [];
  const unusablePapers = [];
  let untitled = 0;
  for (const p of route1Papers) {
    const refs = await fetchReferenceList(dir, p, { clients, requester, refresh, paths, logger });
    refsByPaper[p.id] = refs.entries;
    if (!refs.usable) unusablePapers.push(p.id);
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
  const seeds = [
    ...route1Papers.slice(0, forwardSeedCap).map((p) => ({ arxiv_id: graphPaperArxivId(p), doi: p.doi || null })).filter((s) => s.arxiv_id || s.doi),
    ...preCited
  ];
  const forwardMeta = {};
  const forwardWorks = await route1Forwards(dir, seeds, { clients, windowFrom, windowTo: config.window.to, logger, forwardMeta });
  writeRouteCache(dir, 'backward', { works: backwardWorks }, paths);
  writeRouteCache(dir, 'forward', { works: forwardWorks }, paths);
  return { refsByPaper, route1: { usable: route1Papers.length - unusablePapers.length, unusable: unusablePapers, untitled_unmatched: untitled, forward_coverage: forwardMeta } };
}
