import { openReviewVenueNotes, venueIdFor } from '../openreview.js';
import { aclEventPapers, aclVenueYears } from '../acl-anthology.js';
import { parseWorkshopIndex, parseWorkshopPapers, isMechInterpName } from '../conferences.js';
import { openAlexSearchTerm } from '../openalex.js';
import { linksFromIndex } from '../sites.js';
import { parseAcceptedList, parseTmlrList, parseMechInterpWorkshop } from '../venues.js';
import { s2BulkSearch, isCircuitOpen } from '../semantic-scholar.js';
import { worthFetching, matchesVenueKeyword, yearsFrom, unionRouteWorks } from './works.js';
import { topicDecision } from './merge.js';
import { openPages } from './open-pages.js';
import { discoveryPaths, writeRouteCache, readRouteCache } from './settings.js';

// Read a venue whose list is its own HTML page, for the venues OpenReview refuses and
// that had no second source (Section 1). Returns [{ status, works }] — one status per
// list/page group, each `{ venue, read, listed, count, reason, failure }`; a group that
// yields nothing is a failure. No page is opened here (the caller opens CVF pages).
async function readHtmlVenue(v, { requester, keywords, topicWords, requiredTerms, logger }) {
  const groups = [];
  const get = async (url, headers) => {
    const res = await requester.getText(url, headers ? { headers } : undefined);
    if (res && res.text) return { text: res.text };
    return { error: res && res.notOk ? `HTTP ${res.status}` : (res && res.error) || 'unreadable' };
  };

  if (v.source === 'accepted_list') {
    for (const { year, url } of v.lists || []) {
      const label = `${v.id} ${year}`;
      const r = await get(url);
      if (r.error) {
        groups.push({ status: { venue: label, read: false, listed: 0, count: 0, reason: `${url}: ${r.error}`, failure: true }, works: [] });
        continue;
      }
      const all = parseAcceptedList(r.text, { year, venueLabel: label });
      const kept = all.filter((w) => matchesVenueKeyword(w.title, keywords));
      for (const w of kept) {
        w.routes = ['venues'];
        w.found_by = [{ route: 'venues', via: label }];
      }
      groups.push({ status: { venue: label, read: all.length > 0, listed: all.length, count: kept.length, reason: all.length ? null : 'empty — the accepted-paper reader found no papers (a failure; the page may have changed)', failure: all.length === 0 }, works: kept });
    }
    return groups;
  }

  if (v.source === 'tmlr') {
    const label = v.id;
    const r = await get(v.url);
    if (r.error) return [{ status: { venue: label, read: false, listed: 0, count: 0, reason: `${v.url}: ${r.error}`, failure: true }, works: [] }];
    const all = parseTmlrList(r.text, { fromYear: v.from_year || 2025 });
    const kept = all.filter((w) => matchesVenueKeyword(w.title, keywords));
    for (const w of kept) {
      w.routes = ['venues'];
      w.found_by = [{ route: 'venues', via: label }];
    }
    return [{ status: { venue: label, read: all.length > 0, listed: all.length, count: kept.length, reason: all.length ? null : 'empty — the TMLR reader found no papers (a failure; the page may have changed)', failure: all.length === 0 }, works: kept }];
  }

  if (v.source === 'mechinterp_workshop') {
    for (const url of v.pages || []) {
      const label = v.label || v.id;
      const r = await get(url);
      if (r.error) {
        groups.push({ status: { venue: `${label} (${url})`, read: false, listed: 0, count: 0, reason: `${url}: ${r.error}`, failure: true }, works: [] });
        continue;
      }
      const papers = parseMechInterpWorkshop(r.text, { venueLabel: label });
      for (const w of papers) {
        w.routes = ['venues'];
        w.found_by = [{ route: 'venues', via: label }];
      }
      groups.push({ status: { venue: `${label} (${url.replace(/^https?:\/\//, '')})`, read: papers.length > 0, listed: papers.length, count: papers.length, reason: papers.length ? null : 'empty — the workshop reader found no papers (a failure; the page may have changed)', failure: papers.length === 0 }, works: papers });
    }
    return groups;
  }

  return [];
}

const HTML_VENUE_SOURCES = new Set(['accepted_list', 'tmlr', 'mechinterp_workshop']);

// The computer-vision conferences through Semantic Scholar's bulk search (CVF's own site
// refuses the tool's User-Agent, so it is left alone). Returns { status, works }. A
// refusal is a failure that counts among what is asked again (the 429 is not cached, so
// the next run re-asks). `s2Refused` is set so the orchestrator records it.
async function readS2BulkVenue(v, { clients, settings, logger }) {
  const label = `${(v.venues || []).join('/')} (via Semantic Scholar, not a full list)`;
  const query = (settings.topic_words || []).map((w) => (/\s/.test(w) ? `"${w}"` : w)).join(' | ');
  try {
    const found = await s2BulkSearch(clients.s2Client, { query, venues: v.venues, yearFrom: v.from_year || 2025 });
    for (const w of found) {
      w.routes = ['venues'];
      w.found_by = [{ route: 'venues', via: `Semantic Scholar: ${(v.venues || []).join('/')}` }];
      w.s2_bulk = true;
    }
    return { status: { venue: label, read: found.length > 0, listed: found.length, count: found.length, reason: found.length ? null : 'no matches (or the venue names differ)', failure: found.length === 0, s2_bulk: true }, works: found, s2Refused: false };
  } catch (err) {
    const refused = isCircuitOpen(err) || err.rateLimited || /HTTP 429/.test(err.message || '');
    logger.log(`discover: Semantic Scholar bulk search for ${(v.venues || []).join('/')} unavailable (${err.message}).`);
    return {
      status: { venue: label, read: false, listed: 0, count: 0, reason: `Semantic Scholar refused (${err.message}); counts among what is asked again — re-run to ask again.`, failure: true, s2_bulk: true, s2_refused: refused },
      works: [],
      s2Refused: refused
    };
  }
}

// Phase V (docs/MISSING_SOURCES.md) route 2: conferences, workshops and OpenAlex
// without the arXiv restriction. Each list step produces works (with inline abstracts
// where the API gives them); the pages that still need text are opened by openPages,
// with the per-route limits the search passes in.

// A getText that reports non-ok statuses rather than throwing, for the conference
// virtual sites — all through the requester.
function reporter(requester) {
  return async (url) => {
    const res = await requester.getText(url);
    if (res.error) return { error: res.error };
    if (res.notOk) return { notOk: true, status: res.status };
    return { text: res.text };
  };
}

// Read a conference's interpretability/mechanistic workshops and their paper lists
// from its own virtual site. Returns { works, byHand, reason } — no page is opened
// here (openPages fills the abstracts the schedule rows did not embed).
async function fetchConferenceWorkshops(host, year, { getText }) {
  const idx = await getText(`https://${host}/virtual/${year}/events/workshop`);
  if (!idx.text) return { works: [], byHand: [], reason: `workshop index: ${idx.notOk ? 'HTTP ' + idx.status : idx.error || 'unreadable'}` };
  const workshops = parseWorkshopIndex(idx.text, host, year);
  const works = [];
  const byHand = [];
  for (const ws of workshops) {
    const page = await getText(ws.url);
    if (!page.text) {
      byHand.push({ title: ws.name, url: ws.url, reason: `page ${page.notOk ? 'HTTP ' + page.status : page.error || 'unreadable'}`, workshop: true });
      continue;
    }
    const papers = parseWorkshopPapers(page.text, { host, year, venueLabel: ws.name, allPapersOnTopic: isMechInterpName(ws.name) });
    if (!papers.length) {
      byHand.push({ title: ws.name, url: ws.url, reason: 'no paper rows (sessions only, or a human check on the page)', workshop: true });
      continue;
    }
    for (const p of papers) {
      p.routes = ['venues'];
      p.found_by = [{ route: 'venues', via: ws.name }];
      p._open = 'workshop';
    }
    works.push(...papers);
  }
  return { works, byHand, reason: null };
}

// A conference's own published list: <host>/virtual/<year>/papers.html links every
// paper to its page. Keep keyword titles; the pages are opened later by openPages.
async function listConferenceVirtual(host, year, { requester, keywords, logger }) {
  const base = `https://${host}/virtual/${year}`;
  const res = await requester.getText(`${base}/papers.html`);
  if (!res || !res.text) return { works: [], incomplete: true, reason: `${host} virtual list returned ${res && res.notOk ? 'HTTP ' + res.status : 'an error'}` };
  const paperPath = new RegExp(`/virtual/${year}/(poster|oral|spotlight|paper)/\\d+`, 'i');
  const links = linksFromIndex(res.text, `${base}/papers.html`).filter((l) => paperPath.test(l.url) && l.title && l.title.length > 8);
  const byUrl = new Map();
  for (const l of links) if (!byUrl.has(l.url)) byUrl.set(l.url, l);
  const kept = [...byUrl.values()].filter((l) => matchesVenueKeyword(l.title, keywords));
  const works = kept.map((l) => ({ title: l.title, url: l.url, published: `${year}-01-01`, _open: 'main' }));
  return { works, incomplete: false, reason: null };
}

// One OpenReview-sourced conference and year: OpenReview /notes when it answers (those
// carry abstracts), else the conference's own virtual list; plus its interpretability
// workshops.
async function listOpenReviewVenue(v, year, { clients, requester, keywords, logger }) {
  const out = [];
  const byHand = [];
  let incomplete = false;
  const reasons = [];
  const getText = reporter(requester);

  const venueId = venueIdFor(v.id, year);
  let main = [];
  if (venueId && !v.openreview_track) {
    try {
      main = await openReviewVenueNotes(clients.openReviewClient, venueId, { venueLabel: `${v.id} ${year}` });
    } catch (err) {
      reasons.push(`OpenReview /notes refused (${err.message})`);
    }
  }
  if (!main.length && v.virtual_host) {
    const r = await listConferenceVirtual(v.virtual_host, year, { requester, keywords, logger });
    main = r.works;
    if (r.incomplete) {
      incomplete = true;
      reasons.push(r.reason);
    }
  } else {
    main = main.filter((w) => matchesVenueKeyword(w.title, keywords));
  }
  out.push(...main);

  if (v.virtual_host && !v.openreview_track) {
    const ws = await fetchConferenceWorkshops(v.virtual_host, year, { getText });
    out.push(...ws.works);
    byHand.push(...ws.byHand);
    if (ws.reason) reasons.push(ws.reason);
  }
  return { works: out, byHand, incomplete, reason: reasons.join('; ') || null };
}

// Every config search term against OpenAlex WITHOUT the arXiv restriction (V3). Uses
// the OpenAlex client's own searchPage (not a banned direct request call).
async function route2OpenAlexNoRestriction({ config, clients }) {
  const status = { read: false, reason: null, count: 0 };
  const works = [];
  if (!clients.openAlexClient) {
    status.reason = 'OPENALEX_API_KEY not set; the no-restriction search was skipped';
    return { works, status };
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
  return { works, status };
}

// Run route 2. Writes the `venues` route cache; returns { venueStatus, openAlexStatus,
// byHand, coverage }. `limits.conferences` (a list of {id, year} or null=all),
// `limits.conferencePages`, `limits.workshopPages` gate a small run.
export async function runVenues(dir, { clients, requester, config, settings, paths, known, limits = {}, refresh = false, now = () => new Date(), logger }) {
  const works = [];
  const venueStatus = [];
  const byHand = [];
  const keywords = settings.venue_title_keywords || [];
  const confLimit = limits.conferences || null;
  const topicWords = settings.topic_words || [];
  const requiredTerms = config.search.required_terms || [];
  const cacheDir = discoveryPaths(dir, paths).cache;
  // The page caps apply to EACH conference and EACH set of workshop pages (step 8), so
  // a venue's pages are opened here, in the venue's own turn.
  const confPageCap = limits.conferencePages != null ? limits.conferencePages : Infinity;
  const wsPageCap = limits.workshopPages != null ? limits.workshopPages : Infinity;

  const tmlrDone = new Set();
  const aclYearsByVenue = {}; // v.id -> Set of years the Anthology lists (point 4), or null
  let s2BulkRefused = false;
  for (const v of settings.venues || []) {
    // Venues read from their own HTML page (Section 1): handled whole, outside the
    // per-year OpenReview/ACL loop. The caller's confLimit does not narrow these.
    if (HTML_VENUE_SOURCES.has(v.source)) {
      const groups = await readHtmlVenue(v, { requester, keywords, topicWords, requiredTerms, logger });
      for (const g of groups) {
        works.push(...g.works);
        venueStatus.push(g.status);
      }
      continue;
    }
    // Computer-vision conferences through Semantic Scholar's bulk search (no page opened,
    // no browser User-Agent).
    if (v.source === 's2_bulk') {
      const r = await readS2BulkVenue(v, { clients, settings, logger });
      works.push(...r.works);
      venueStatus.push(r.status);
      if (r.s2Refused) s2BulkRefused = true;
      continue;
    }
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
        let listed = null;
        if (v.source === 'openreview') {
          const r = await listOpenReviewVenue(v, year, { clients, requester, keywords, logger });
          found = r.works;
          incomplete = r.incomplete;
          reason = r.reason;
          byHand.push(...(r.byHand || []));
        } else if (v.source === 'acl') {
          // Check the Anthology's own event list first: a year it did not hold (not linked
          // on the venue page) is taken out, not reported as a failure (point 4 — e.g.
          // NAACL 2026, EACL 2025, which never took place).
          if (!(v.id in aclYearsByVenue)) {
            try {
              aclYearsByVenue[v.id] = await aclVenueYears(clients.aclClient, v.id);
            } catch {
              aclYearsByVenue[v.id] = null;
            }
          }
          const heldYears = aclYearsByVenue[v.id];
          if (heldYears && !heldYears.has(year)) {
            venueStatus.push({ venue: label, read: false, listed: 0, count: 0, reason: 'not on the ACL Anthology’s event list (did not take place); taken out', failure: false, absent: true });
            continue;
          }
          const all = await aclEventPapers(clients.aclClient, { venue: v.id, year });
          listed = all.length;
          // BlackboxNLP is an interpretability venue — keep every paper. The other ACL
          // venues carry abstracts for free, so filter them with the ordinary topic
          // filter on title AND abstract (step 9), not the title keywords alone.
          if (/blackbox/i.test(v.id)) {
            found = all;
            for (const f of found) f.from_interp_workshop = true;
          } else {
            found = all.filter((f) => topicDecision(f, { title: f.title || '', abstract: f.abstract || '' }, { topicWords, requiredTerms }).pass);
          }
        }
        for (const f of found) {
          f.routes = ['venues'];
          if (!f.found_by || !f.found_by.length) f.found_by = [{ route: 'venues', via: label }];
        }
        // Open this venue's pages now, with the per-venue caps.
        const mainToOpen = found.filter((w) => w._open === 'main' && !w.abstract && worthFetching(w.title));
        const wsToOpen = found.filter((w) => w._open === 'workshop' && !w.abstract);
        if (mainToOpen.length) await openPages(mainToOpen, { requester, cacheDir, known, limit: confPageCap, logger });
        if (wsToOpen.length) await openPages(wsToOpen, { requester, cacheDir, known, limit: wsPageCap, logger });
        for (const w of found) delete w._open;
        works.push(...found);
        const empty = found.length === 0;
        venueStatus.push({ venue: label, read: found.length > 0 && !incomplete, incomplete, listed, count: found.length, reason: reason || (empty ? 'empty — the configured reader found no papers (a failure; the source may have changed or is not public)' : null), failure: empty || Boolean(incomplete) });
      } catch (err) {
        venueStatus.push({ venue: label, read: false, incomplete: true, reason: `could not be read: ${err.message}`, failure: true });
      }
    }
  }

  const oa = await route2OpenAlexNoRestriction({ config, clients });
  works.push(...oa.works);

  // A venue (or the no-restriction OpenAlex search) that could not be read this run keeps
  // what the last run found (point 2); an empty run never overwrites a full one.
  const prev = readRouteCache(dir, 'venues', paths);
  writeRouteCache(dir, 'venues', { works: unionRouteWorks(prev && prev.works, works, { refresh }), generated: now().toISOString() }, paths);
  return { venueStatus, openAlexStatus: oa.status, byHand, s2BulkRefused };
}
