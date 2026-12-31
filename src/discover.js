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
import { createOpenAlexClient, getOpenAlexApiKey, openAlexSearchTerm, openAlexTitleMatch, openAlexByDois } from './openalex.js';
import { createS2Client, getS2ApiKey, s2References, s2Batch, s2PaperIdFor, s2SearchMatch, isCircuitOpen } from './semantic-scholar.js';
import { QxError, isRateLimit } from './errors.js';
import { startProgress } from './discovery/progress.js';
import { createOpenReviewClient, openReviewInterpretabilityWorkshops, venueIdFor } from './openreview.js';
import { createAclClient, aclEventPapers } from './acl-anthology.js';
import { createLessWrongClient, lessWrongPostsByTag } from './lesswrong.js';
import { createSiteClient, parseTransformerCircuitsIndex, linksFromIndex } from './sites.js';
import { parseArxivHtmlBibliography } from './discovery/bibliography.js';
import { hostOf, collectHostCitations, classifySites } from './discovery/hosts.js';
import { buildKnownIndex, workStatus, topicDecision, flagPossibleDuplicatesIndexed, mergeWorks, mergePrefixTitles, dropNotWorks, cleanTitle, matchTitle } from './discovery/merge.js';
import { captureRecapture, routeOverlaps, routeCounts } from './discovery/estimate.js';
import {
  discoveryPaths,
  DEFAULT_NOT_WORKS,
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
  whyNotScreen,
  workKey,
  workFields,
  cacheAbstract,
  resolvePublished,
  backwardCandidates,
  openReviewIdFrom,
  worthFetching,
  scrubArxivId,
  attachCachedText,
  unionRouteWorks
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
function buildClients({ env, fetchImpl, now, logger, injected, s2Opts = {}, openAlexCacheDir = null, refresh = false, oaState = null }) {
  const nowMs = () => now().getTime();
  const clients = { ...injected };
  if (!clients.arxivClient) clients.arxivClient = createArxivClient({ fetchImpl, now: nowMs, logger });
  if (!clients.s2Client) clients.s2Client = createS2Client({ fetchImpl, now: nowMs, apiKey: getS2ApiKey(env), logger, ...s2Opts });
  if (!clients.openReviewClient) clients.openReviewClient = createOpenReviewClient({ fetchImpl, now: nowMs, logger });
  if (!clients.aclClient) clients.aclClient = createAclClient({ fetchImpl, now: nowMs, logger });
  if (!clients.lessWrongClient) clients.lessWrongClient = createLessWrongClient({ fetchImpl, now: nowMs, logger });
  if (!clients.siteClient) clients.siteClient = createSiteClient({ fetchImpl, now: nowMs, logger });
  if (!clients.openAlexClient && !('openAlexClient' in injected)) {
    let apiKey = null;
    try {
      apiKey = getOpenAlexApiKey(env);
    } catch {
      apiKey = null;
    }
    // With a key, a live client. With no key but a cache to read, a cache-only client,
    // so saved answers are still used (point 1). With neither (the probe), no client.
    clients.openAlexClient =
      apiKey || openAlexCacheDir
        ? createOpenAlexClient({ fetchImpl, now: nowMs, apiKey, cacheDir: openAlexCacheDir, refresh, oaState, logger })
        : null;
  }
  return clients;
}

// --- Fill missing abstracts in batches (B2) ---------------------------------

function lowerDoi(doi) {
  return doi ? String(doi).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') : null;
}

// Wrap the OpenAlex client so the first long rate-limit refusal (point 5) stops it for
// the whole run: once `oaState.exhausted` is set, every later call fails cheaply (the
// routes already treat that as "OpenAlex had no answer"), and the one allowance line is
// printed once. Routes and the abstract fill all share this one wrapped client.
function guardOpenAlex(client, oaState, logger) {
  if (!client) return client;
  const guard = (fn) => async (...args) => {
    if (oaState.exhausted) throw new QxError('OpenAlex skipped (today’s allowance was used up earlier this run).');
    try {
      return await fn(...args);
    } catch (err) {
      if (isRateLimit(err) && !oaState.exhausted) {
        oaState.exhausted = true;
        oaState.resetAtMs = err.resetAtMs || null;
        oaState.reason = err.message;
        logger.log(`discover: ${err.message} No more OpenAlex this run; the next run asks only for what is left.`);
      }
      throw err;
    }
  };
  const wrapped = Object.create(client);
  if (typeof client.searchPage === 'function') wrapped.searchPage = guard(client.searchPage.bind(client));
  if (typeof client.request === 'function') wrapped.request = guard(client.request.bind(client));
  return wrapped;
}

// Fill in abstracts for the works that still need one, in the order of point 4, asking
// each work of each service at most once. Point 3: abstracts are only for `new` works
// (not in the graph, not judged out, from window.from or later or undated), so the
// tens of thousands of old backward citations are never fetched. Merge first, so a work
// found by several routes is asked for once. Nothing is written back into the giant
// route caches; abstracts land in the cache keyed by the merged work, and the assembly
// picks them up from disk. Returns a stats record for the report.
async function fillMissingAbstracts(dir, { clients, paths, logger, config, settings, known, windowFrom, oaState, now = () => Date.now() }) {
  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];

  // 1. Merge, exactly as the assembly does, scrubbing impossible ids on the way (point 1).
  const all = [];
  for (const route of ROUTE_FILES) {
    const c = readRouteCache(dir, route, paths);
    if (c) for (const w of c.works) all.push(scrubArxivId(w));
  }
  const merged = dropNotWorks(mergePrefixTitles(mergeWorks(all)), settings.not_works || DEFAULT_NOT_WORKS).works;

  // 2. Keep only the `new` works (point 3), and only those with no text yet — looking
  //    for the cached file, not just a flag on the record (point 4).
  const need = [];
  for (const w of merged) {
    w.published = resolvePublished(w);
    if (workStatus(w, known, windowFrom) !== 'new') continue;
    if (w.abstract) continue; // an inline abstract is cached by the assembly
    attachCachedText(dir, w, paths);
    if (!w.abstract_cache && !w.page_cache) need.push(w);
  }
  const stats = { new_works: merged.filter((w) => workStatus(w, known, windowFrom) === 'new').length, needed: need.length, arxiv_asked: 0, s2_asked: 0, openalex_doi_asked: 0, s2_title_asked: 0, openalex_title_asked: 0, openalex_title_left: 0 };
  if (!need.length) {
    logger.log('discover: every new work already has text; no abstracts to fetch.');
    return stats;
  }
  const stillMissing = () => need.filter((w) => !w.abstract_cache && !w.page_cache);
  logger.log(`discover: filling abstracts for ${need.length} new work(s) (of ${stats.new_works} new).`);

  // A. arXiv, in batches, for works with an arXiv id.
  const arxivNeed = stillMissing().filter((w) => w.arxiv_id);
  if (arxivNeed.length) {
    const metas = await arxivMetaByIds(clients.arxivClient, arxivNeed.map((w) => w.arxiv_id), { logger, now });
    const byId = new Map(metas.map((m) => [m.arxiv_id, m]));
    for (const w of arxivNeed) {
      const m = byId.get(String(w.arxiv_id).replace(/v\d+$/i, ''));
      if (m && m.abstract) cacheAbstract(dir, w, m.abstract, paths);
    }
    stats.arxiv_asked = arxivNeed.length;
  }

  // B. Semantic Scholar, in batches, keeping the answers of the batches that worked.
  const s2Need = stillMissing();
  const s2ids = [...new Set(s2Need.map((w) => s2PaperIdFor(w)).filter(Boolean))];
  if (s2ids.length) {
    logger.log(`discover: asking Semantic Scholar for ${s2ids.length} abstract(s) in batches...`);
    const byKey = new Map();
    try {
      const found = await s2Batch(clients.s2Client, s2ids);
      for (const p of found) for (const k of workKeys(p)) byKey.set(k, p);
    } catch (err) {
      logger.log(`discover: Semantic Scholar batch abstracts unavailable (${err.message}).`);
    }
    for (const w of s2Need) {
      const hit = workKeys(w).map((k) => byKey.get(k)).find(Boolean);
      if (hit && hit.abstract) cacheAbstract(dir, w, hit.abstract, paths);
    }
    stats.s2_asked = s2ids.length;
  }

  // C. OpenAlex, in batches by DOI, for works with a DOI that still have no abstract.
  const OA_OR = 50; // OpenAlex allows up to 50 values in one OR filter
  const doiNeed = stillMissing().filter((w) => w.doi);
  if (clients.openAlexClient && doiNeed.length) {
    const prog = startProgress(logger, 'OpenAlex abstracts by DOI', doiNeed.length, { perItemMs: 200, now });
    let done = 0;
    for (let i = 0; i < doiNeed.length; i += OA_OR) {
      const group = doiNeed.slice(i, i + OA_OR);
      if (!oaState.exhausted) {
        try {
          const recs = await openAlexByDois(clients.openAlexClient, group.map((w) => w.doi));
          const byDoi = new Map(recs.map((r) => [lowerDoi(r.doi), r]).filter(([k]) => k));
          const byTitle = new Map(recs.filter((r) => r.title).map((r) => [matchTitle(r.title), r]));
          for (const w of group) {
            const r = byDoi.get(lowerDoi(w.doi)) || (w.title && byTitle.get(matchTitle(w.title)));
            if (r && r.abstract) cacheAbstract(dir, w, r.abstract, paths);
          }
          stats.openalex_doi_asked += group.length;
        } catch (err) {
          if (!isRateLimit(err)) logger.log(`discover: OpenAlex DOI batch failed (${err.message}); keeping the others.`);
        }
      }
      done += group.length;
      prog.tick(done);
    }
  }

  // D. Semantic Scholar by title, only while it is answering, for works with neither id
  //    nor DOI whose title passes the topic filter (point 3). COLM and TMLR give ~400
  //    such title-only works, so Semantic Scholar's own match clears many before OpenAlex.
  const titlePass = (w) => !w.arxiv_id && !w.doi && w.title && topicDecision(w, { title: w.title, abstract: '' }, { topicWords, requiredTerms }).pass;
  const titleNeed = stillMissing().filter(titlePass);
  if (titleNeed.length) {
    const prog = startProgress(logger, 'Semantic Scholar abstracts by title', titleNeed.length, { perItemMs: 1000, now });
    let done = 0;
    let s2Stopped = false;
    for (const w of titleNeed) {
      if (!s2Stopped) {
        try {
          const m = await s2SearchMatch(clients.s2Client, w.title);
          if (m && m.abstract && matchTitle(m.title) === matchTitle(w.title)) cacheAbstract(dir, w, m.abstract, paths);
          stats.s2_title_asked += 1;
        } catch (err) {
          // A refusal / open circuit: stop asking Semantic Scholar by title for the rest.
          if (isRateLimit(err) || isCircuitOpen(err) || /HTTP 429/.test(err.message || '')) s2Stopped = true;
        }
      }
      done += 1;
      prog.tick(done);
    }
  }

  // E. OpenAlex by title for the works Semantic Scholar did not answer, at most 700 in
  //    one run. OpenAlex's DOI work (C) is done before this, and it stops asking once the
  //    allowance runs out (point 3).
  const TITLE_CAP = 700;
  const stillTitle = stillMissing().filter(titlePass);
  const toAsk = stillTitle.slice(0, TITLE_CAP);
  stats.openalex_title_left = stillTitle.length - toAsk.length; // over the per-run cap
  if (clients.openAlexClient && toAsk.length) {
    const prog = startProgress(logger, 'OpenAlex abstracts by title', toAsk.length, { perItemMs: 200, now });
    let done = 0;
    for (const w of toAsk) {
      if (oaState.exhausted) {
        stats.openalex_title_left += 1;
      } else {
        try {
          const oa = await openAlexTitleMatch(clients.openAlexClient, w.title);
          if (oa && oa.abstract && matchTitle(oa.title) === matchTitle(w.title)) cacheAbstract(dir, w, oa.abstract, paths);
          stats.openalex_title_asked += 1;
        } catch (err) {
          if (isRateLimit(err)) stats.openalex_title_left += 1;
        }
      }
      done += 1;
      prog.tick(done);
    }
  } else if (!clients.openAlexClient) {
    stats.openalex_title_left += toAsk.length;
  }

  logger.log(
    `discover: abstracts done. arXiv ${stats.arxiv_asked}, Semantic Scholar batch ${stats.s2_asked} + by title ${stats.s2_title_asked}, OpenAlex by DOI ${stats.openalex_doi_asked}, by title ${stats.openalex_title_asked}` +
      (stats.openalex_title_left ? `; ${stats.openalex_title_left} title search(es) left for the next run` : '') + '.'
  );
  return stats;
}

// --- assembly ---------------------------------------------------------------

async function assembleAndWrite(dir, { config, settings, graphPapers, round, routeMeta, siteResult, heldOutStats, requester, paths, s2StillMissing = 0, citedOpenLimit = Infinity, skipOpenPages = false, oaState = null, fillStats = null, refresh = false, baselineNewWorks = null, logger }) {
  const windowFrom = config.window.from;
  const all = [];
  for (const route of ROUTE_FILES) {
    const cache = readRouteCache(dir, route, paths);
    if (cache) for (const w of cache.works) all.push(scrubArxivId(w)); // drop impossible ids (point 1)
  }

  // Code repos, model/dataset pages, notebooks and shops are not works (fix, point 3):
  // drop the ones with no other address, strip the address from the rest, count them.
  const notWorksResult = dropNotWorks(mergePrefixTitles(mergeWorks(all)), settings.not_works || DEFAULT_NOT_WORKS);
  const merged = notWorksResult.works;
  const notWorksDropped = notWorksResult.dropped;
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
    // Pick up an abstract/page the fill step saved to disk (point 4).
    attachCachedText(dir, w, paths);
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
  if (!skipOpenPages && needText.length) {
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

  // Point 2: warn when this run's new-work count has fallen by more than 10% against the
  // last saved report (unless --refresh), the tell-tale of a route cache that was wiped.
  const newWorksCount = merged.filter((w) => w.status === 'new').length;
  const dropWarning =
    !refresh && baselineNewWorks != null && baselineNewWorks > 0 && newWorksCount < baselineNewWorks * 0.9
      ? { previous: baselineNewWorks, current: newWorksCount, drop_pct: Math.round((1 - newWorksCount / baselineNewWorks) * 100) }
      : null;

  const candidates = {
    round,
    rounds,
    new_works_count: newWorksCount,
    drop_warning: dropWarning,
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
    dead_hosts: requester && requester.deadHosts ? [...requester.deadHosts] : [],
    not_works_dropped: notWorksDropped,
    abstract_fill: fillStats || null,
    openalex_exhausted:
      oaState && oaState.exhausted
        ? { reason: oaState.reason || 'daily allowance used up', reset_at: oaState.resetAtMs ? new Date(oaState.resetAtMs).toISOString() : null }
        : null,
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
  // Once OpenAlex's daily allowance is used up, stop asking it for the rest of this run
  // (point 5); the routes and the abstract fill share this one state. The real client
  // reads this state AFTER its own cache lookup, so a saved answer always counts (point 1).
  const oaState = { exhausted: false, resetAtMs: null, reason: null };
  const rawClients = buildClients({ env, fetchImpl, now, logger, injected, s2Opts, openAlexCacheDir: discoveryPaths(dir, paths).cache, refresh, oaState });
  const requester = createRequester({ cacheDir: discoveryPaths(dir, paths).cache, refresh, clients: rawClients, logger, now });
  const clients = adaptClients(requester, rawClients);
  // An INJECTED OpenAlex client (tests) has no oaState wired in; wrap it so a long
  // rate-limit still marks the run exhausted. The real client self-gates after its cache
  // read, so it is never wrapped (wrapping would gate before the cache — the old bug).
  if ('openAlexClient' in injected && clients.openAlexClient) {
    clients.openAlexClient = guardOpenAlex(clients.openAlexClient, oaState, logger);
  }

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

  // The last saved report's new-work count, captured BEFORE any write this run, so the
  // >10% drop warning (point 2) compares against the previous run, not this run's own
  // intermediate save.
  const baselineNewWorks = existsSync(discoveryPaths(dir, paths).candidates)
    ? (readCandidates(dir, paths).works || []).filter((w) => w.status === 'new').length
    : null;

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
      forwardSeedCap: limits.forwardSeeds != null ? limits.forwardSeeds : Infinity, windowFrom, now, logger
    });
    refsByPaper = r.refsByPaper;
    if (r.route1) routeMeta.route1 = r.route1;
  }
  if (!Object.keys(refsByPaper).length) refsByPaper = loadRefsForRoute3(dir, route1Papers, paths);

  // ---- Route 2: venues ----
  if (round < 2 && run('venues')) {
    logger.log('discover: route 2 (conferences, workshops, OpenAlex no-restriction)...');
    const useClients = limits.skipOpenAlex || !(clients.openAlexClient && clients.openAlexClient.hasKey) ? { ...clients, openAlexClient: null } : clients;
    const r = await runVenues(dir, { clients: useClients, requester, config, settings, paths, known: knownIndex, limits, refresh, now, logger });
    routeMeta.venueStatus = r.venueStatus;
    routeMeta.openAlexStatus = r.openAlexStatus;
    routeMeta.s2BulkRefused = r.s2BulkRefused;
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
    const r = await runSites(dir, { settings, requiredTerms: config.search.required_terms || [], refsByPaper, graphHosts, clients, requester, byHand: readByHand(dir), limits, paths, known: knownIndex, refresh, now, logger });
    siteResult = { siteRecords: r.siteRecords, single: r.single };
  } else {
    const prev = readSites(dir, paths);
    siteResult = { siteRecords: prev.sites || [], single: prev.single_cited || [] };
  }

  // ---- Route 4: words ----
  const wordsHaveOpenAlex = clients.openAlexClient && clients.openAlexClient.hasKey;
  if (round < 2 && run('words') && !limits.skipOpenAlex && wordsHaveOpenAlex) {
    logger.log('discover: route 4 (wider words against OpenAlex)...');
    routeMeta.route4 = await runWords(dir, { config, settings, clients, paths, refresh, now, logger });
  } else if (round < 2 && run('words')) {
    // No live OpenAlex: do not claim read: true (point 3). Any saved word results are kept.
    routeMeta.route4 = { read: false, reason: limits.skipOpenAlex ? 'skipped (no OpenAlex in this run)' : 'OPENALEX_API_KEY not set; route 4 was skipped' };
  } else if (round < 2) {
    routeMeta.route4 = readCandidates(dir, paths).route4 || { read: false, reason: 'not run' };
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
    // Keep last run's held-out works when this run could read none (point 2).
    const prevHeld = readRouteCache(dir, 'held-out', paths);
    writeRouteCache(dir, 'held-out', { works: unionRouteWorks(prevHeld && prevHeld.works, all, { refresh }), generated: now().toISOString() }, paths);
    return { stats, missing };
  };
  let heldOutMissing = 0;
  ({ stats: heldOutStats, missing: heldOutMissing } = await fetchHeldOut());

  // Fill in the routeMeta fallbacks before the first save, so the preliminary report is
  // complete.
  if (!routeMeta.route1) routeMeta.route1 = readCandidates(dir, paths).route1 || { usable: 0, unusable: [] };
  if (!routeMeta.venueStatus) {
    const prev = readCandidates(dir, paths);
    routeMeta.venueStatus = prev.venues || [];
    routeMeta.openAlexStatus = prev.openalex_no_restriction || { read: false, reason: 'not run' };
    routeMeta.route4 = prev.route4 || { read: false, reason: 'not run' };
  }

  const citedOpenLimit = limits.citedOpen != null ? limits.citedOpen : Infinity;
  const nowMs = () => now().getTime();

  // SAVE #1 (point 6): write a usable candidates.json / sites.json / report.md BEFORE the
  // slow abstract fill, with page-opening skipped so it is quick. If the fill is then
  // stopped (killed, or OpenAlex's allowance runs out), this report still stands.
  const premissSoFar = (routeMeta.route1 && routeMeta.route1.s2_missing) || {};
  const s2MissingSoFar = (premissSoFar.backward || 0) + (premissSoFar.forward || 0) + (premissSoFar.titles || 0) + heldOutMissing;
  await assembleAndWrite(dir, { config, settings, graphPapers, round, routeMeta, siteResult, heldOutStats, requester, paths, s2StillMissing: s2MissingSoFar, citedOpenLimit, skipOpenPages: true, oaState, refresh, baselineNewWorks, logger });

  let fillStats = null;
  if (run('citations') || run('venues') || run('words')) {
    fillStats = await fillMissingAbstracts(dir, { clients, paths, logger, config, settings, known: knownIndex, windowFrom, oaState, now: nowMs });
  }

  // End-of-search retry (1.2 / point 2): once every route is done, ask SEMANTIC SCHOLAR
  // ONCE MORE for anything it did not answer (whether the breaker opened or a few
  // scattered calls failed). It does not touch OpenAlex (skipOpenAlex), and because the
  // route caches are UNIONED (never replaced) a still-refusing Semantic Scholar cannot
  // wipe what was found: answers already given come from the cache, only the previously
  // refused calls hit the network, and whatever comes back is ADDED to what is there.
  const preMiss = (routeMeta.route1 && routeMeta.route1.s2_missing) || {};
  const preMissing = (preMiss.backward || 0) + (preMiss.forward || 0) + (preMiss.titles || 0) + heldOutMissing;
  const circuitEverOpened = clients.s2Client.circuitState && clients.s2Client.circuitState().everOpened;
  if (!refresh && round < 2 && run('citations') && (circuitEverOpened || preMissing > 0)) {
    if (clients.s2Client.resetCircuit) clients.s2Client.resetCircuit();
    logger.log(`discover: asking Semantic Scholar once more, now that the other routes are done, for ${preMissing} work(s)/list(s) it did not answer (OpenAlex is left alone)...`);
    const r2 = await runCitations(dir, { clients, requester, config, settings, paths, refresh, round, round2Seeds, route1Papers, forwardSeedCap, windowFrom, skipOpenAlex: true, now, logger });
    if (r2.route1) routeMeta.route1 = r2.route1;
    ({ stats: heldOutStats, missing: heldOutMissing } = await fetchHeldOut());
    fillStats = await fillMissingAbstracts(dir, { clients, paths, logger, config, settings, known: knownIndex, windowFrom, oaState, now: nowMs });
  }

  // How many works Semantic Scholar still owes, saved to candidates.json and the report
  // (point 4). The next run asks only for those (each saved reference list records
  // whether it answered).
  const sm = (routeMeta.route1 && routeMeta.route1.s2_missing) || {};
  // A refused bulk venue search counts among what Semantic Scholar still owes (it is not
  // cached, so a re-run asks it again).
  const s2StillMissing = (sm.backward || 0) + (sm.forward || 0) + (sm.titles || 0) + heldOutMissing + (routeMeta.s2BulkRefused ? 1 : 0);
  // SAVE #2 (point 6): the final report, now with abstracts filled in and pages opened.
  const candidates = await assembleAndWrite(dir, { config, settings, graphPapers, round, routeMeta, siteResult, heldOutStats, requester, paths, s2StillMissing, citedOpenLimit, oaState, fillStats, refresh, baselineNewWorks, logger });
  if (candidates.drop_warning) {
    const d = candidates.drop_warning;
    logger.log(`discover: ⚠ WARNING — new works fell ${d.drop_pct}% (from ${d.previous} to ${d.current}) against the last report. A route cache may have been wiped; re-run (or use --refresh only if this fall is intended).`);
  }
  logger.log(reportHead(candidates));
  if (oaState.exhausted) logger.log(`discover: OpenAlex's daily allowance was used up this run; re-run the same command once it is back and only the unanswered works will be asked for.`);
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
  let leftOutCount = 0; // too weak a match to pay for (whyNotScreen)
  for (const w of candidates.works) {
    if (w.status !== 'new' || !w.topic_pass) continue;
    if (workKeys(w).some((k) => screened[k])) continue;
    if (w.screen && w.screen !== 'pending') continue;
    const leftOut = whyNotScreen(w);
    if (leftOut) {
      w.screen = 'not_screened';
      w.screen_reason = leftOut;
      leftOutCount += 1;
      continue;
    }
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
  logger.log(`discover screen: ${toScreen.length} work(s) to screen, ${notScreened.length} with no text, ${leftOutCount} left out as weak matches. Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`);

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
  const normHost = (h) => String(h).toLowerCase().replace(/^www\./, '');
  const readList = Array.isArray(settings.read_sites) && settings.read_sites.length ? new Set(settings.read_sites.map(normHost)) : null;
  const isRead = (host) => (readList ? readList.has(normHost(host)) : true); // no read list: everything would be read (old behaviour)
  const listed = sites.filter((s) => !skip.has(s.host));
  const skipped = sites.filter((s) => skip.has(s.host));
  const citedOf = (host) => [...new Set((hostMap.get(host) || { entries: [] }).entries.flatMap((e) => e.urls || []).filter((u) => hostOf(u) === host))].slice(0, 3);

  const lines = ['# Hosts the site search would list', ''];
  lines.push(`From ${Object.keys(refsByPaper).length} saved reference list(s)${sharedSkipped ? ` (${sharedSkipped} shared bibliography/-ies not counted)` : ''}.`, '');

  if (readList) {
    // With an explicit read list (point 2), show every host on it — read even if cited
    // once or not at all — then the cited-by-two-or-more hosts that are NOT on it.
    const readHosts = [...readList].sort();
    lines.push(`## Sites to read (${readHosts.length}) — from read_sites`);
    for (const h of readHosts) {
      const rec = hostMap.get(h);
      const n = rec ? rec.papers.size : 0;
      lines.push(`- ${h}: cited by ${n} paper(s); read${citedOf(h).length ? `; e.g. ${citedOf(h).join(', ')}` : ''}`);
    }
    const newHosts = listed.filter((s) => !isRead(s.host));
    lines.push('', `## Cited by two or more, not on the read list (${newHosts.length}) — new since the list was made`);
    for (const s of newHosts) lines.push(`- ${s.host}: cited by ${s.paper_count} paper(s); not read${citedOf(s.host).length ? `; e.g. ${citedOf(s.host).join(', ')}` : ''}`);
  } else {
    lines.push(`## Sites (${listed.length}) — cited by two or more graph papers, or already in the graph`);
    for (const s of listed) lines.push(`- ${s.host}: cited by ${s.paper_count} paper(s); read${citedOf(s.host).length ? `; e.g. ${citedOf(s.host).join(', ')}` : ''}`);
  }
  if (skipped.length) {
    lines.push('', `## Skipped by skip_hosts (${skipped.length}) — not listed; their cited pages stay candidates`);
    for (const s of skipped) lines.push(`- ${s.host}: cited by ${s.paper_count} paper(s)`);
  }
  lines.push('', `## Hosts cited by only one paper (${single.length}) — for a person to look through`);
  for (const s of single) lines.push(`- ${s.host}${s.entry ? ` — cited by ${s.entry.paperId}: ${String(s.entry.text || '').slice(0, 120)}` : ''}`);
  const out = lines.join('\n') + '\n';

  const newCount = readList ? listed.filter((s) => !isRead(s.host)).length : 0;
  mkdirSync(discoveryPaths(dir).dir, { recursive: true });
  writeFileAtomic(join(discoveryPaths(dir).dir, 'hosts.md'), out);
  logger.log(lines.slice(0, 3 + (readList ? readList.size : listed.length) + 1).join('\n'));
  logger.log(`Wrote ${join(discoveryPaths(dir).dir, 'hosts.md')} (${readList ? readList.size + ' read site(s), ' + newCount + ' new 2+ host(s)' : listed.length + ' site(s)'}, ${single.length} cited once).`);
  return { sites: readList ? readList.size : listed.length, skipped: skipped.length, single: single.length, shared_skipped: sharedSkipped, new_hosts: newCount };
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
