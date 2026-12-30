import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from './atomic.js';
import { readConfig, readGraph, readPapers, runPaths } from './runs.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, readUsageLines } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { createArxivClient, arxivMetaByIds, ARXIV_HTML_BASE } from './arxiv.js';
import { createOpenAlexClient, getOpenAlexApiKey, openAlexSearchTerm, openAlexTitleMatch } from './openalex.js';
import { createS2Client, getS2ApiKey, s2References, s2Batch, s2PaperIdFor } from './semantic-scholar.js';
import { createOpenReviewClient, openReviewInterpretabilityWorkshops, venueIdFor } from './openreview.js';
import { createAclClient, aclEventPapers } from './acl-anthology.js';
import { createLessWrongClient, lessWrongPostsByTag } from './lesswrong.js';
import { createSiteClient, parseTransformerCircuitsIndex, linksFromIndex } from './sites.js';
import { parseArxivHtmlBibliography } from './discovery/bibliography.js';
import { hostOf, collectHostCitations, classifySites } from './discovery/hosts.js';
import { buildKnownIndex, workStatus, topicDecision, flagPossibleDuplicatesIndexed, mergeWorks, mergePrefixTitles, cleanTitle, matchTitle } from './discovery/merge.js';
import { captureRecapture, routeOverlaps, routeCounts } from './discovery/estimate.js';
import {
  discoveryPaths,
  readOrInitSettings,
  readCandidates,
  writeCandidates,
  writeSites,
  readByHand,
  readRouteCache,
  writeRouteCache,
  readScreened,
  writeScreened,
  writeSetAside,
  readSites,
  readSettings,
  readCacheFile,
  cacheFileExists
} from './discovery/settings.js';
import { createRequester, adaptClients } from './discovery/requests.js';
import { openPages } from './discovery/open-pages.js';
import { runCitations, fetchHeldOutList, fetchReferenceList } from './discovery/route-citations.js';
import { runVenues } from './discovery/route-venues.js';
import { runSites } from './discovery/route-sites.js';
import { runWords } from './discovery/route-words.js';
import { heldOutWorks, measureHeldOut, computeSuggestions, buildCoverage } from './discovery/measure.js';
import {
  graphPaperArxivId,
  workKeys,
  workKey,
  workFields,
  cacheAbstract,
  resolvePublished,
  backwardCandidates,
  openReviewIdFrom,
  worthFetching
} from './discovery/works.js';
import { writeDiscoveryReport } from './discover-report.js';

// Phase V (docs/MISSING_SOURCES.md): `qx discover`. One search, no second program:
// four routes that fail for different reasons find what the configured search missed,
// then V6 puts the list together. `limits` narrows a small live run and `outDir`
// points it at its own folder; without them the full search runs over everything into
// runs/<run>/discovery. Every request (except arXiv) flows through the requester,
// which caches, counts and tracks failures. Nothing here changes the graph.

// Re-exports used by the tests and the other discovery modules.
export { backwardCandidates, resolvePublished, openReviewIdFrom, worthFetching, workKeys, workFields };
export { abstractAfterHeading, articleOpening } from './discovery/open-pages.js';

const ROUTE_FILES = ['backward', 'forward', 'venues', 'sites', 'words', 'held-out'];

// Build the raw rate-limited clients from the environment (tests inject their own).
function buildClients({ env, fetchImpl, now, logger, injected, s2Opts = {}, openAlexCacheDir = null, refresh = false }) {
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
      clients.openAlexClient = createOpenAlexClient({ fetchImpl, now: nowMs, apiKey: getOpenAlexApiKey(env), cacheDir: openAlexCacheDir, refresh, logger });
    } catch {
      clients.openAlexClient = null;
    }
  }
  return clients;
}

// --- Fill missing abstracts in batches (B2) ---------------------------------

async function fillMissingAbstracts(dir, { clients, paths, logger }) {
  const need = [];
  const caches = {};
  for (const route of ['backward', 'forward', 'venues', 'words', 'held-out']) {
    const c = readRouteCache(dir, route, paths);
    if (!c) continue;
    caches[route] = c;
    for (const w of c.works) {
      if (w.abstract_cache || w.page_cache || w.abstract) continue;
      if (w.arxiv_id || w.doi) need.push(w);
    }
  }
  if (!need.length) return;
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
    if (hit && hit.abstract) cacheAbstract(dir, w, hit.abstract, paths);
    else if (w.arxiv_id) stillArxiv.push(w);
  }
  if (stillArxiv.length) {
    try {
      const metas = await arxivMetaByIds(clients.arxivClient, stillArxiv.map((w) => w.arxiv_id));
      const byId = new Map(metas.map((m) => [m.arxiv_id, m]));
      for (const w of stillArxiv) {
        const m = byId.get(String(w.arxiv_id).replace(/v\d+$/i, ''));
        if (m && m.abstract) cacheAbstract(dir, w, m.abstract, paths);
      }
    } catch (err) {
      logger.log(`discover: arXiv batch abstracts unavailable (${err.message}).`);
    }
  }
  // OpenAlex fallback for a work that still has no abstract — the journal papers
  // Semantic Scholar does not carry — looked up by title (Part 4). Only with a key.
  if (clients.openAlexClient) {
    for (const w of need) {
      if (w.abstract_cache || w.page_cache || !w.title) continue;
      try {
        const oa = await openAlexTitleMatch(clients.openAlexClient, w.title);
        if (oa && oa.abstract && matchTitle(oa.title) === matchTitle(w.title)) cacheAbstract(dir, w, oa.abstract, paths);
      } catch {
        /* no abstract from OpenAlex */
      }
    }
  }
  for (const route of Object.keys(caches)) writeRouteCache(dir, route, caches[route], paths);
}

// --- assembly ---------------------------------------------------------------

async function assembleAndWrite(dir, { config, settings, graphPapers, round, routeMeta, siteResult, heldOutStats, requester, paths, s2StillMissing = 0, citedOpenLimit = Infinity, logger }) {
  const windowFrom = config.window.from;
  const all = [];
  for (const route of ROUTE_FILES) {
    const cache = readRouteCache(dir, route, paths);
    if (cache) all.push(...cache.works);
  }

  const merged = mergePrefixTitles(mergeWorks(all));
  const known = buildKnownIndex({ papers: readPapers(dir).papers, graphPapers });
  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];
  const screened = readScreened(dir, paths);

  for (const w of merged) {
    w.published = resolvePublished(w);
    // Clean every work's display title (step 5): venue/workshop titles can carry a
    // leading arrow or year that the per-source cleaning did not see.
    if (w.title) w.title = cleanTitle(w.title);
    w.key = workKey(w);
    if (w.abstract) cacheAbstract(dir, w, w.abstract, paths);
    delete w.abstract;
    const heldOnly = (w.found_by || []).every((f) => f.route === 'held_out_list');
    w.status = workStatus(w, known, windowFrom);
    if (w.status === 'new' && heldOnly && (w.routes || []).length === 0) w.held_out_only = true;
    if (w.status === 'new') {
      const decision = topicDecision(w, workFields(dir, w, paths), { topicWords, requiredTerms });
      w.topic_pass = decision.pass;
      w.topic_reason = decision.reason;
    }
    for (const k of workKeys(w)) {
      if (screened[k]) {
        w.screen = screened[k].in_scope ? 'in_scope' : 'out_of_scope';
        w.screen_reason = screened[k].reason;
        break;
      }
    }
    if (w.status === 'new' && !w.screen) w.screen = w.topic_pass ? 'pending' : 'set_aside';
  }

  // Step 6: now that every route has merged, open a page for each `new` work that
  // still has no text, has an address that may be opened, and either passes the topic
  // filter by title or has no title (a cited blog post on an unlisted site, say). Then
  // re-judge the ones that gained text.
  const needText = merged.filter(
    (w) => w.status === 'new' && !w.abstract_cache && !w.page_cache && (w.url || (w.urls || []).length) && (w.topic_pass || !w.title)
  );
  if (needText.length) {
    await openPages(needText, { requester, cacheDir: discoveryPaths(dir, paths).cache, known, limit: citedOpenLimit, logger });
    for (const w of needText) {
      if (w.abstract_cache || w.page_cache) {
        // A page that turns out to be from before the window is held_out_of_date (3.4).
        w.published = resolvePublished(w);
        w.status = workStatus(w, known, windowFrom);
        if (w.status === 'new') {
          const d = topicDecision(w, workFields(dir, w, paths), { topicWords, requiredTerms });
          w.topic_pass = d.pass;
          w.topic_reason = d.reason;
          if (w.topic_pass && (!w.screen || w.screen === 'set_aside')) w.screen = 'pending';
          else if (!w.topic_pass && w.screen === 'pending') w.screen = 'set_aside';
        }
      }
    }
  }
  // Topic-passing works that still have no text but DO have an id got no abstract from
  // any service (not "never opened") — mark them so the coverage table is honest (Part 4).
  for (const w of merged) {
    if (w.status === 'new' && w.topic_pass && !w.abstract_cache && !w.page_cache && !w.text_skipped && (w.arxiv_id || w.doi)) {
      w.text_skipped = 'no abstract given by any service';
    }
  }

  const papersTitles = readPapers(dir).papers.map((p) => p.title).filter(Boolean);
  flagPossibleDuplicatesIndexed(merged, { papersTitles });

  const measurement = measureHeldOut(merged, { windowFrom, heldOutStats });
  const overlaps = routeOverlaps(merged);
  const perRoute = routeCounts(merged);
  const chapman = captureRecapture(merged);
  const coverage = buildCoverage(merged, dir, paths);
  const suggestions = computeSuggestions(dir, merged, { config, settings, paths });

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
  writeSetAside(dir, setAside, paths);

  const inScopeCount = keep.filter((w) => w.screen === 'in_scope').length;
  const prior = existsSync(discoveryPaths(dir, paths).candidates) ? (readCandidates(dir, paths).rounds || []) : [];
  const rounds = [...prior.filter((r) => r.round < round), { round, in_scope_screened: inScopeCount }];

  const candidates = {
    round,
    rounds,
    s2_still_missing: s2StillMissing,
    works: keep,
    set_aside_counts: setAsideCounts,
    per_route: perRoute,
    overlaps,
    chapman,
    measurement,
    coverage,
    suggestions,
    request_stats: requester ? requester.summary() : [],
    request_failures: requester ? requester.failures : [],
    venues: routeMeta.venueStatus || [],
    openalex_no_restriction: routeMeta.openAlexStatus || { read: false, reason: 'not run' },
    route4: routeMeta.route4 || { read: false, reason: 'not run' },
    route1: routeMeta.route1 || { usable: 0, unusable: [] }
  };
  writeCandidates(dir, candidates, paths);
  writeSites(dir, { sites: siteResult.siteRecords, single_cited: siteResult.single }, paths);
  writeDiscoveryReport({ dir, config, paths });
  return candidates;
}

function reportHead(candidates) {
  const works = candidates.works || [];
  const missing = works.filter((w) => w.status === 'new');
  const inScopeTopic = missing.filter((w) => w.topic_pass);
  const screenedIn = missing.filter((w) => w.screen === 'in_scope');
  const m = candidates.measurement || {};
  return (
    `discover: ${missing.length} new work(s) the search missed (${inScopeTopic.length} pass the topic filter, ${screenedIn.length} screened in scope). ` +
    (m.inscope_share != null ? `Held-out in-scope recall so far: ${Math.round(m.inscope_share * 100)}%. ` : '') +
    `Capture–recapture estimate still missed: about ${candidates.chapman.missedEstimate}. Run "qx discover screen" next.`
  );
}

// --- the search command -----------------------------------------------------

export async function discoverSearch({
  dir,
  env = process.env,
  round = 1,
  only = null,
  refresh = false,
  limits = {},
  outDir = null,
  cacheDir = null,
  skipProbe = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  now = () => new Date(),
  logger = console,
  ...injected
} = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new Error('This run has no graph.json; `qx discover` works on a finished graph.');
  const paths = outDir || cacheDir ? { outDir: outDir || cacheDir, cacheDir: cacheDir || outDir } : {};
  // A small run reads the real settings but never writes into the committed discovery/
  // folder; the full search initialises discovery/settings.json the first time.
  const settings = paths.outDir ? readSettings(dir, config) : readOrInitSettings(dir, config);
  settings.__windowFrom = config.window.from;
  mkdirSync(discoveryPaths(dir, paths).dir, { recursive: true });
  mkdirSync(discoveryPaths(dir, paths).cache, { recursive: true });
  // Keyless, Semantic Scholar shares a hard rate limit; cap its per-request backoff so
  // one work cannot stall the search for a quarter of an hour (step 4). A small run may
  // ask for a shorter cap still (limits.s2).
  const s2Opts = limits.s2 || (getS2ApiKey(env) ? {} : { maxBackoffMs: 300000, maxRetries: 4, breakerFails: 5, maxTotalWaitMs: 3600000 });
  const rawClients = buildClients({ env, fetchImpl, now, logger, injected, s2Opts, openAlexCacheDir: discoveryPaths(dir, paths).cache, refresh });
  const requester = createRequester({ cacheDir: discoveryPaths(dir, paths).cache, refresh, clients: rawClients, logger, now });
  const clients = adaptClients(requester, rawClients);

  if (!skipProbe) {
    logger.log('discover: probing services first...');
    const probe = await discoverProbe({ dir, env, fetchImpl, now, logger, ...injected });
    // Only arXiv is required (1.4). Semantic Scholar refusing the probe is an ordinary
    // keyless evening — the search runs, pausing and retrying it (1.1/1.2).
    if (!probe.critical.arxiv) {
      logger.log('discover: arXiv could not be read; it is required. Stopping.');
      return { stopped: true, reason: 'probe-critical-failed', probe: probe.results };
    }
    if (!probe.critical.s2) logger.log('discover: Semantic Scholar did not answer the probe; going on, and coming back to it at the end.');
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
  const heldOut = new Set(settings.held_out_lists || []);
  const run = (name) => !only || only === name;

  let graphPapers = (graph.papers || []).filter((p) => p.processed !== false);
  let route1Papers = graphPapers.filter((p) => !heldOut.has(graphPaperArxivId(p)));
  if (limits.graphPaperIds) route1Papers = route1Papers.filter((p) => limits.graphPaperIds.has(p.id));
  const knownIndex = buildKnownIndex({ papers: readPapers(dir).papers, graphPapers });

  const routeMeta = {};

  let round2Seeds = null;
  if (round >= 2) {
    const prev = existsSync(discoveryPaths(dir, paths).candidates) ? readCandidates(dir, paths) : { works: [] };
    // Round 2 follows citations only, of works newly in scope (incl. DOI-only works
    // with no arXiv id, step 4).
    round2Seeds = (prev.works || []).filter((w) => w.status === 'new' && w.topic_pass && w.screen === 'in_scope' && (w.arxiv_id || w.doi));
    logger.log(`discover: round ${round} follows ${round2Seeds.length} newly in-scope work(s).`);
  }

  // ---- Route 1: citations ----
  let refsByPaper = {};
  if (run('citations')) {
    const r = await runCitations(dir, {
      clients, requester, config, settings, paths, refresh, round, round2Seeds, route1Papers,
      forwardSeedCap: limits.forwardSeeds != null ? limits.forwardSeeds : Infinity, windowFrom, logger
    });
    refsByPaper = r.refsByPaper;
    if (r.route1) routeMeta.route1 = r.route1;
  }
  if (!Object.keys(refsByPaper).length) refsByPaper = loadRefsForRoute3(dir, route1Papers, paths);

  // ---- Route 2: venues ----
  if (round < 2 && run('venues')) {
    logger.log('discover: route 2 (conferences, workshops, OpenAlex no-restriction)...');
    const useClients = limits.skipOpenAlex ? { ...clients, openAlexClient: null } : clients;
    const r = await runVenues(dir, { clients: useClients, requester, config, settings, paths, known: knownIndex, limits, logger });
    routeMeta.venueStatus = r.venueStatus;
    routeMeta.openAlexStatus = r.openAlexStatus;
  } else if (round < 2) {
    const prev = readCandidates(dir, paths);
    routeMeta.venueStatus = prev.venues || [];
    routeMeta.openAlexStatus = prev.openalex_no_restriction || { read: false, reason: 'not run' };
  }

  // ---- Route 3: sites ----
  let siteResult = { siteRecords: [], single: [] };
  if (round < 2 && run('sites')) {
    logger.log('discover: route 3 (sites found from what the graph cites)...');
    const graphHosts = [...new Set(graphPapers.map((p) => (p.link ? hostOf(p.link) : null)).filter(Boolean).filter((h) => !/arxiv\.org$/.test(h)))];
    const r = await runSites(dir, { settings, requiredTerms: config.search.required_terms || [], refsByPaper, graphHosts, clients, requester, byHand: readByHand(dir), limits, paths, known: knownIndex, logger });
    siteResult = { siteRecords: r.siteRecords, single: r.single };
  } else {
    const prev = readSites(dir, paths);
    siteResult = { siteRecords: prev.sites || [], single: prev.single_cited || [] };
  }

  // ---- Route 4: words ----
  if (round < 2 && run('words') && !limits.skipOpenAlex) {
    logger.log('discover: route 4 (wider words against OpenAlex)...');
    routeMeta.route4 = await runWords(dir, { config, settings, clients, paths, logger });
  } else if (round < 2) {
    routeMeta.route4 = readCandidates(dir, paths).route4 || { read: false, reason: limits.skipOpenAlex ? 'skipped (no OpenAlex in this run)' : 'not run' };
  }

  // ---- held-out lists ----
  const heldOutLists = (settings.held_out_lists || []).filter((id) => !limits.heldOut || limits.heldOut.includes(id));
  let heldOutStats = [];
  const forwardSeedCap = limits.forwardSeeds != null ? limits.forwardSeeds : Infinity;
  const fetchHeldOut = async () => {
    const stats = [];
    const all = [];
    let missing = 0;
    for (const id of heldOutLists) {
      const refs = await fetchHeldOutList(dir, id, { clients, refresh, paths, logger });
      if (refs.s2_ok === false) missing += 1;
      const { works, readable, total } = heldOutWorks(refs.entries, refs.s2refs, id);
      stats.push({ id, works, readable, total });
      all.push(...works);
    }
    writeRouteCache(dir, 'held-out', { works: all }, paths);
    return { stats, missing };
  };
  let heldOutMissing = 0;
  ({ stats: heldOutStats, missing: heldOutMissing } = await fetchHeldOut());

  if (run('citations') || run('venues') || run('words')) await fillMissingAbstracts(dir, { clients, paths, logger });

  // End-of-search retry (1.2): once every route is done, ask once more for anything
  // Semantic Scholar did not answer (whether the breaker opened or a few scattered
  // calls failed). Answers already given come straight from the cache, so only the
  // previously refused calls hit the network.
  const preMiss = (routeMeta.route1 && routeMeta.route1.s2_missing) || {};
  const preMissing = (preMiss.backward || 0) + (preMiss.forward || 0) + (preMiss.titles || 0) + heldOutMissing;
  const circuitEverOpened = clients.s2Client.circuitState && clients.s2Client.circuitState().everOpened;
  if (!refresh && round < 2 && run('citations') && (circuitEverOpened || preMissing > 0)) {
    if (clients.s2Client.resetCircuit) clients.s2Client.resetCircuit();
    logger.log(`discover: asking Semantic Scholar once more, now that the other routes are done, for ${preMissing} work(s)/list(s) it did not answer...`);
    const r2 = await runCitations(dir, { clients, requester, config, settings, paths, refresh, round, round2Seeds, route1Papers, forwardSeedCap, windowFrom, logger });
    if (r2.route1) routeMeta.route1 = r2.route1;
    ({ stats: heldOutStats, missing: heldOutMissing } = await fetchHeldOut());
    await fillMissingAbstracts(dir, { clients, paths, logger });
  }

  if (!routeMeta.route1) routeMeta.route1 = readCandidates(dir, paths).route1 || { usable: 0, unusable: [] };
  if (!routeMeta.venueStatus) {
    const prev = readCandidates(dir, paths);
    routeMeta.venueStatus = prev.venues || [];
    routeMeta.openAlexStatus = prev.openalex_no_restriction || { read: false, reason: 'not run' };
    routeMeta.route4 = prev.route4 || { read: false, reason: 'not run' };
  }
  // How many works Semantic Scholar still owes, saved to candidates.json and the report
  // (point 4). The next run asks only for those (each saved reference list records
  // whether it answered).
  const sm = (routeMeta.route1 && routeMeta.route1.s2_missing) || {};
  const s2StillMissing = (sm.backward || 0) + (sm.forward || 0) + (sm.titles || 0) + heldOutMissing;
  const candidates = await assembleAndWrite(dir, { config, settings, graphPapers, round, routeMeta, siteResult, heldOutStats, requester, paths, s2StillMissing, citedOpenLimit: limits.citedOpen != null ? limits.citedOpen : Infinity, logger });
  logger.log(reportHead(candidates));
  if (s2StillMissing > 0) logger.log(`discover: Semantic Scholar still did not answer for ${s2StillMissing} work(s)/list(s); run the same command again and only those will be asked for.`);
  return candidates;
}

function loadRefsForRoute3(dir, papers, paths) {
  const out = {};
  for (const p of papers) {
    const name = `refs/${p.id}.json`;
    if (cacheFileExists(dir, name, paths)) {
      try {
        const rec = JSON.parse(readCacheFile(dir, name, paths));
        if (rec.shared) continue; // a shared bibliography is not counted for hosts (point 1)
        out[p.id] = rec.entries || [];
      } catch {
        /* skip */
      }
    }
  }
  return out;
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
    if (workKeys(w).some((k) => screened[k])) continue;
    if (w.screen && w.screen !== 'pending') continue;
    const { abstract } = workFields(dir, w);
    if (!abstract && !w.title) {
      w.screen = 'not_screened';
      w.screen_reason = 'neither an abstract, page text, nor a title to screen on';
      notScreened.push(w);
      continue;
    }
    // With no abstract from any service, judge on the title alone, marked so (Part 4).
    toScreen.push({ w, text: abstract || '', screenedOn: abstract ? 'abstract' : 'title' });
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
    for (const { w, text, screenedOn } of toScreen) {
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
      w.screened_on = screenedOn; // 'abstract' or 'title' (Part 4)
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

// --- sites (point 3) --------------------------------------------------------

// `qx discover sites`: from the reference lists already saved (no requests), print and
// write discovery/hosts.md — every host that would be listed as a site, with how many
// graph papers cite it and up to three cited addresses, then the hosts cited once.
// Shared bibliographies (point 1) and skip_hosts are left out; their cited pages stay
// candidates.
export function discoverSites({ dir, logger = console } = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new Error('This run has no graph.json.');
  const settings = readSettings(dir, config);
  const ignore = settings.ignore_hosts || [];
  const skip = new Set((settings.skip_hosts || []).map((h) => String(h).toLowerCase().replace(/^www\./, '')));

  const graphPapers = (graph.papers || []).filter((p) => p.processed !== false);
  const refsByPaper = {};
  let sharedSkipped = 0;
  for (const p of graphPapers) {
    const name = `refs/${p.id}.json`;
    if (!cacheFileExists(dir, name)) continue;
    try {
      const rec = JSON.parse(readCacheFile(dir, name));
      if (rec.shared) {
        sharedSkipped += 1;
        continue; // a shared bibliography is not counted for hosts (point 1)
      }
      refsByPaper[p.id] = rec.entries || [];
    } catch {
      /* skip unreadable */
    }
  }

  const hostMap = collectHostCitations(refsByPaper, ignore);
  const graphHosts = [...new Set(graphPapers.map((p) => (p.link ? hostOf(p.link) : null)).filter(Boolean).filter((h) => !/arxiv\.org$/.test(h)))];
  const { sites, single } = classifySites(hostMap, { ignoreHosts: ignore, graphHosts });
  const listed = sites.filter((s) => !skip.has(s.host));
  const skipped = sites.filter((s) => skip.has(s.host));
  const citedOf = (host) => [...new Set((hostMap.get(host) || { entries: [] }).entries.flatMap((e) => e.urls || []).filter((u) => hostOf(u) === host))].slice(0, 3);

  const lines = ['# Hosts the site search would list', ''];
  lines.push(`From ${Object.keys(refsByPaper).length} saved reference list(s)${sharedSkipped ? ` (${sharedSkipped} shared bibliography/-ies not counted)` : ''}.`, '');
  lines.push(`## Sites (${listed.length}) — cited by two or more graph papers, or already in the graph`);
  for (const s of listed) lines.push(`- ${s.host}: cited by ${s.paper_count} paper(s)${citedOf(s.host).length ? `; e.g. ${citedOf(s.host).join(', ')}` : ''}`);
  if (skipped.length) {
    lines.push('', `## Skipped by skip_hosts (${skipped.length}) — not listed; their cited pages stay candidates`);
    for (const s of skipped) lines.push(`- ${s.host}: cited by ${s.paper_count} paper(s)`);
  }
  lines.push('', `## Hosts cited by only one paper (${single.length}) — for a person to look through`);
  for (const s of single) lines.push(`- ${s.host}${s.entry ? ` — cited by ${s.entry.paperId}: ${String(s.entry.text || '').slice(0, 120)}` : ''}`);
  const out = lines.join('\n') + '\n';

  mkdirSync(discoveryPaths(dir).dir, { recursive: true });
  writeFileAtomic(join(discoveryPaths(dir).dir, 'hosts.md'), out);
  logger.log(lines.slice(0, 3 + listed.length + 1).join('\n'));
  logger.log(`Wrote ${join(discoveryPaths(dir).dir, 'hosts.md')} (${listed.length} site(s), ${single.length} cited once).`);
  return { sites: listed.length, skipped: skipped.length, single: single.length, shared_skipped: sharedSkipped };
}

// --- probe (H) --------------------------------------------------------------

export async function discoverProbe({ dir, env = process.env, fetchImpl, now = () => new Date(), logger = console, ...injected } = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  const settings = readSettings(dir, config);
  const rawClients = buildClients({ env, fetchImpl, now, logger, injected });
  // The probe always asks and stores nothing (step 8), so it truly checks each service.
  const requester = createRequester({ cacheDir: discoveryPaths(dir).cache, noStore: true, clients: rawClients, logger, now });
  const clients = adaptClients(requester, rawClients);
  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
    logger.log(`  ${ok ? 'ok    ' : 'FAILED'} ${name}: ${detail}`);
  };

  const probePaper = ((graph && graph.papers) || []).find((p) => p.processed && graphPaperArxivId(p));
  const probeArxiv = probePaper ? graphPaperArxivId(probePaper) : null;

  let arxivOk = false;
  let s2Ok = false;

  if (!probeArxiv) {
    record('arXiv HTML', false, 'no arXiv graph paper to probe with');
  } else {
    try {
      const html = await clients.arxivClient.request(`${ARXIV_HTML_BASE}/${probeArxiv}`);
      const parsed = parseArxivHtmlBibliography(html);
      const titled = parsed.entries.filter((e) => e.title).length;
      const noId = parsed.entries.filter((e) => !(e.arxiv_ids || []).length && !(e.dois || []).length).length;
      arxivOk = parsed.usable;
      record('arXiv HTML', parsed.usable, `${parsed.entries.length} refs read, ${titled} with a title, ${noId} with no arXiv id`);
    } catch (err) {
      record('arXiv HTML', false, err.message);
    }
  }

  if (!probeArxiv) {
    record('Semantic Scholar', false, 'no arXiv graph paper to probe with');
  } else {
    // Two tries before declaring it down (1.4) — it is not required, so the search goes
    // on either way.
    let lastErr = null;
    for (let attempt = 1; attempt <= 2 && !s2Ok; attempt++) {
      try {
        const refs = await s2References(clients.s2Client, `ARXIV:${probeArxiv}`, { pageLimit: 10 });
        s2Ok = true;
        const ex = refs.find((r) => r.title);
        record('Semantic Scholar', true, `${refs.length} references; e.g. "${(ex && ex.title) || '(none)'}" (${(ex && ex.year) || '?'})`);
      } catch (err) {
        lastErr = err;
      }
    }
    if (!s2Ok) record('Semantic Scholar', false, `${(lastErr && lastErr.message) || 'no answer'} (not required; the search will go on)`);
  }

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

  try {
    const confId = (venueIdFor('ICML', 2026) || '').replace(/\/Conference$/, '');
    const ws = await openReviewInterpretabilityWorkshops(clients.openReviewClient, confId);
    if (ws.failed) record('OpenReview', false, ws.reason);
    else record('OpenReview', true, `${ws.workshops.length} interpretability workshop(s) under ${confId}; e.g. ${(ws.workshops[0] && ws.workshops[0].title) || '(none)'}`);
  } catch (err) {
    record('OpenReview', false, err.message);
  }

  for (const v of (settings.venues || []).filter((x) => x.virtual_host)) {
    const year = (v.years || [2026])[v.years ? v.years.length - 1 : 0];
    const url = `https://${v.virtual_host}/virtual/${year}/papers.html`;
    try {
      const res = await requester.getText(url);
      if (!res.text) record(`conference ${v.virtual_host}`, false, `${res.notOk ? 'HTTP ' + res.status : res.error} for ${url}`);
      else {
        const links = linksFromIndex(res.text, url).filter((l) => /\/(poster|paper)\//.test(l.url) && l.title);
        record(`conference ${v.virtual_host}`, links.length > 0, `${links.length} paper link(s); e.g. "${(links[0] && links[0].title) || '(none)'}"`);
      }
    } catch (err) {
      record(`conference ${v.virtual_host}`, false, err.message);
    }
  }

  try {
    const papers = await aclEventPapers(clients.aclClient, { venue: 'BlackboxNLP', year: 2025 });
    record('ACL Anthology', papers.length > 0, `${papers.length} paper(s) at blackboxnlp-2025; e.g. "${(papers[0] && papers[0].title) || '(none)'}"`);
  } catch (err) {
    record('ACL Anthology', false, err.message);
  }

  try {
    const r = await lessWrongPostsByTag(clients.lessWrongClient, (settings.lesswrong_tags || ['sparse-autoencoders-saes'])[0], { pageSize: 10 });
    const ex = r.posts[0];
    record('LessWrong', r.posts.length > 0, `${r.posts.length}+ post(s)${r.total != null ? ` of ${r.total}` : ''}; e.g. "${(ex && ex.title) || '(none)'}" (${(ex && ex.published) || '?'})`);
  } catch (err) {
    record('LessWrong', false, err.message);
  }

  try {
    const res = await requester.getText('https://transformer-circuits.pub/');
    if (!res.text) record('Transformer Circuits', false, `${res.notOk ? 'HTTP ' + res.status : res.error}`);
    else {
      const entries = parseTransformerCircuitsIndex(res.text, 'https://transformer-circuits.pub/');
      record('Transformer Circuits', entries.length > 0, `${entries.length} item(s); e.g. "${(entries[0] && entries[0].title) || '(none)'}"`);
    }
  } catch (err) {
    record('Transformer Circuits', false, err.message);
  }

  return { results, critical: { arxiv: arxivOk, s2: s2Ok } };
}
