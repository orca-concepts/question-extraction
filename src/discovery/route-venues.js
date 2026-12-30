import { openReviewVenueNotes, venueIdFor } from '../openreview.js';
import { aclEventPapers } from '../acl-anthology.js';
import { parseWorkshopIndex, parseWorkshopPapers, isMechInterpName } from '../conferences.js';
import { openAlexSearchTerm } from '../openalex.js';
import { linksFromIndex } from '../sites.js';
import { worthFetching, matchesVenueKeyword, yearsFrom } from './works.js';
import { topicDecision } from './merge.js';
import { openPages } from './open-pages.js';
import { discoveryPaths, writeRouteCache } from './settings.js';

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
export async function runVenues(dir, { clients, requester, config, settings, paths, known, limits = {}, logger }) {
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
        let listed = null;
        if (v.source === 'openreview') {
          const r = await listOpenReviewVenue(v, year, { clients, requester, keywords, logger });
          found = r.works;
          incomplete = r.incomplete;
          reason = r.reason;
          byHand.push(...(r.byHand || []));
        } else if (v.source === 'acl') {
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
        venueStatus.push({ venue: label, read: found.length > 0 && !incomplete, incomplete, listed, count: found.length, reason: reason || (found.length ? null : 'not public yet, or could not be read') });
      } catch (err) {
        venueStatus.push({ venue: label, read: false, incomplete: true, reason: `could not be read: ${err.message}` });
      }
    }
  }

  const oa = await route2OpenAlexNoRestriction({ config, clients });
  works.push(...oa.works);

  writeRouteCache(dir, 'venues', { works }, paths);
  return { venueStatus, openAlexStatus: oa.status, byHand };
}
