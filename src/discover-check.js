import { readConfig, readGraph } from './runs.js';
import { createArxivClient } from './arxiv.js';
import { createOpenReviewClient } from './openreview.js';
import { createAclClient } from './acl-anthology.js';
import { createLessWrongClient } from './lesswrong.js';
import { createSiteClient, linksFromIndex } from './sites.js';
import { createRequester, adaptClients } from './discovery/requests.js';
import { readSettings, discoveryPaths, cacheFileExists, readCacheFile } from './discovery/settings.js';
import { parseAcceptedList, parseTmlrList, parseMechInterpWorkshop } from './venues.js';
import { collectHostCitations, classifySites, hostOf, normalizeUrl } from './discovery/hosts.js';
import { listSite, addrOrTitleHasTopic, isCompanySite, companyPathAllowed } from './discovery/route-sites.js';
import { topicDecision } from './discovery/merge.js';
import { matchesVenueKeyword, worthFetching } from './discovery/works.js';

// Phase V, Section 4: a live but LIGHT check of the venues and sites added in Sections
// 1–2. It lists each one WITHOUT opening any single paper or page, and WITHOUT asking
// Semantic Scholar or OpenAlex, and reports one row per source: the name, how many were
// listed, how many would be opened for text in a full run, and what went wrong. Then the
// total pages a full run would open, and the time at ~2 s a page.

const SECONDS_PER_PAGE = 2;
const LW_FAMILY = /lesswrong\.com$|alignmentforum\.org$/;

function problemOf(res) {
  if (!res) return 'no response';
  if (res.text) return null;
  return res.notOk ? `HTTP ${res.status}` : res.error || 'unreadable';
}

// Which of a site's listed, in-window works would be opened in a full run (the same
// rule as runSites, minus the per-run page cap, in-graph and has-text skips — an
// upper bound, noted in the report).
function siteWouldOpen(host, kept, { topicWords, requiredTerms, citedUrls }) {
  const citedSet = new Set((citedUrls || []).map(normalizeUrl));
  let toOpen = kept.filter((w) => w._lw_open !== 'topic' || topicDecision(w, { title: w.title || '', abstract: '' }, { topicWords, requiredTerms }).pass);
  if (isCompanySite(host)) {
    toOpen = toOpen.filter((w) => citedSet.has(normalizeUrl(w.url)) || (companyPathAllowed(w.url) && addrOrTitleHasTopic(w, topicWords)));
  } else if (!LW_FAMILY.test(host) && !/transformer-circuits\.pub$/.test(host) && kept.length > 300) {
    toOpen = toOpen.filter((w) => citedSet.has(normalizeUrl(w.url)) || addrOrTitleHasTopic(w, topicWords));
  }
  // Works with inline text (a workshop abstract) or an arXiv id are never opened.
  return toOpen.filter((w) => !w.abstract && !w.arxiv_id).length;
}

export async function discoverCheck({ dir, env = process.env, cacheDir = null, fetchImpl, now = () => new Date(), logger = console, ...injected } = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new Error('This run has no graph.json.');
  const settings = readSettings(dir, config);
  settings.__windowFrom = config.window.from;
  const windowFrom = config.window.from;
  const keywords = settings.venue_title_keywords || [];
  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];

  const nowMs = () => now().getTime();
  const rawClients = { ...injected };
  if (!rawClients.arxivClient) rawClients.arxivClient = createArxivClient({ fetchImpl, now: nowMs, logger });
  if (!rawClients.openReviewClient) rawClients.openReviewClient = createOpenReviewClient({ fetchImpl, now: nowMs, logger });
  if (!rawClients.aclClient) rawClients.aclClient = createAclClient({ fetchImpl, now: nowMs, logger });
  if (!rawClients.lessWrongClient) rawClients.lessWrongClient = createLessWrongClient({ fetchImpl, now: nowMs, logger });
  if (!rawClients.siteClient) rawClients.siteClient = createSiteClient({ fetchImpl, now: nowMs, logger });
  // The check writes its own small HTTP cache; a caller may point it at a scratch dir
  // so it never touches the committed/frozen cache.
  const requester = createRequester({ cacheDir: cacheDir || discoveryPaths(dir).cache, clients: rawClients, logger, now });
  const clients = adaptClients(requester, rawClients);

  const rows = [];
  const add = (name, listed, wouldOpen, problem) => rows.push({ name, listed, would_open: wouldOpen, problem: problem || null });

  // ---- venues added in Section 1 (no page opened here) ----
  for (const v of settings.venues || []) {
    if (v.source === 'accepted_list') {
      for (const { year, url } of v.lists || []) {
        const res = await requester.getText(url);
        const p = problemOf(res);
        if (p) { add(`${v.id} ${year} (accepted list)`, 0, 0, p); continue; }
        const all = parseAcceptedList(res.text, { year });
        const kept = all.filter((w) => matchesVenueKeyword(w.title, keywords));
        add(`${v.id} ${year} (accepted list)`, all.length, 0, all.length ? null : 'empty — reader found no papers');
      }
    } else if (v.source === 'tmlr') {
      const res = await requester.getText(v.url);
      const p = problemOf(res);
      if (p) { add('TMLR', 0, 0, p); continue; }
      const all = parseTmlrList(res.text, { fromYear: v.from_year || 2025 });
      add('TMLR (from ' + (v.from_year || 2025) + ')', all.length, 0, all.length ? null : 'empty — reader found no papers');
    } else if (v.source === 'mechinterp_workshop') {
      for (const url of v.pages || []) {
        const res = await requester.getText(url);
        const p = problemOf(res);
        if (p) { add(`${v.label || v.id} (${url.replace(/^https?:\/\//, '')})`, 0, 0, p); continue; }
        const all = parseMechInterpWorkshop(res.text);
        add(`${v.label || v.id} (${url.replace(/^https?:\/\//, '')})`, all.length, 0, all.length ? null : 'empty — reader found no papers');
      }
    } else if (v.source === 's2_bulk') {
      // Through Semantic Scholar's bulk search, which this check does not call (no S2 /
      // OpenAlex here). Reported as a note, not fetched.
      add(`${(v.venues || []).join('/')} (via Semantic Scholar, not a full list)`, 0, 0, 'not fetched in the check (no Semantic Scholar / OpenAlex)');
    } else if (v.source === 'openreview' && v.virtual_host && v.id === 'COLM') {
      // COLM is the Section-1 OpenReview venue that refuses its group; the others use
      // OpenReview as their primary source and are not re-checked here.
      for (const year of v.years || []) {
        const url = `https://${v.virtual_host}/virtual/${year}/papers.html`;
        const res = await requester.getText(url);
        const p = problemOf(res);
        if (p) { add(`${v.id} ${year} (virtual)`, 0, 0, p); continue; }
        const paperPath = new RegExp(`/virtual/${year}/(poster|oral|spotlight|paper)/\\d+`, 'i');
        const links = linksFromIndex(res.text, url).filter((l) => paperPath.test(l.url) && l.title && l.title.length > 8);
        const kept = [...new Map(links.map((l) => [l.url, l])).values()].filter((l) => matchesVenueKeyword(l.title, keywords));
        add(`${v.id} ${year} (virtual)`, links.length, kept.filter((l) => worthFetching(l.title)).length, links.length ? null : 'empty — no paper links');
      }
    }
  }

  // ---- sites on the read list (Section 2) ----
  const ignore = settings.ignore_hosts || [];
  const refsByPaper = {};
  for (const pp of (graph.papers || []).filter((p) => p.processed !== false)) {
    const name = `refs/${pp.id}.json`;
    if (!cacheFileExists(dir, name)) continue;
    try {
      const rec = JSON.parse(readCacheFile(dir, name));
      if (!rec.shared) refsByPaper[pp.id] = rec.entries || [];
    } catch {
      /* skip */
    }
  }
  const hostMap = collectHostCitations(refsByPaper, ignore);
  const readList = Array.isArray(settings.read_sites) ? [...new Set(settings.read_sites.map((h) => String(h).toLowerCase().replace(/^www\./, '')))] : [];
  const used = new Set();
  const groups = [];
  const group = (re, canon) => {
    const members = readList.filter((h) => re.test(h) && !used.has(h));
    if (members.length) { members.forEach((h) => used.add(h)); groups.push({ host: canon, hosts: members }); }
  };
  group(LW_FAMILY, 'lesswrong.com');
  group(/goodfire\.(ai|com)$/, 'goodfire.ai');
  for (const h of readList) if (!used.has(h)) groups.push({ host: h, hosts: [h] });

  for (const g of groups) {
    const citedUrls = g.hosts.flatMap((h) => (hostMap.get(h) || { entries: [] }).entries.flatMap((e) => e.urls || [])).filter((u) => g.hosts.includes(hostOf(u)));
    try {
      let listed;
      if (LW_FAMILY.test(g.host) || g.hosts.length === 1) {
        listed = await listSite(g.host, { settings, clients, requester, citedUrls, logger });
      } else {
        listed = { works: [], listedBy: 'multi', reason: null };
        for (const h of g.hosts) {
          const part = await listSite(h, { settings, clients, requester, citedUrls: citedUrls.filter((u) => hostOf(u) === h), logger });
          listed.works.push(...part.works);
          if (part.reason) listed.reason = (listed.reason ? listed.reason + '; ' : '') + part.reason;
        }
      }
      const kept = listed.works.filter((w) => !w.published || w.published >= windowFrom);
      const wouldOpen = siteWouldOpen(g.host, kept, { topicWords, requiredTerms, citedUrls });
      add(`site: ${g.host}`, kept.length, wouldOpen, listed.listedBy === 'by_hand' ? listed.reason || 'list by hand' : listed.reason);
    } catch (err) {
      add(`site: ${g.host}`, 0, 0, `could not be read: ${err.message}`);
    }
  }

  const totalOpen = rows.reduce((a, r) => a + (r.would_open || 0), 0);
  const minutes = Math.ceil((totalOpen * SECONDS_PER_PAGE) / 60);

  // Print the table.
  logger.log('discover check (light; no page opened, no Semantic Scholar / OpenAlex):');
  logger.log(`${'name'.padEnd(52)} ${'listed'.padStart(7)} ${'→open'.padStart(6)}  problem`);
  for (const r of rows) logger.log(`${String(r.name).padEnd(52)} ${String(r.listed).padStart(7)} ${String(r.would_open).padStart(6)}  ${r.problem || ''}`);
  logger.log(`\nTotal pages a full run would open from these sources: ${totalOpen} (~${minutes} min at ${SECONDS_PER_PAGE}s each).`);
  const failures = rows.filter((r) => r.problem && r.listed === 0);
  if (failures.length) logger.log(`Failures (listed nothing): ${failures.map((r) => r.name).join(', ')}.`);

  return { rows, total_open: totalOpen, minutes };
}
