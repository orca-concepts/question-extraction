import { createRateLimitedClient } from './discovery/http.js';
import { extractArxivId } from './openalex.js';

// Phase V (docs/MISSING_SOURCES.md) V3, route 2: the full accepted-paper list of a
// venue from OpenReview's API (not a search result). The modern API (api2) lists a
// venue's accepted submissions by `content.venueid`. We page through every note and
// map each to a work record. A venue whose list is not public yet returns nothing;
// the caller reports it rather than skipping it silently.
//
// API reference (docs.openreview.net, API v2, Dec 2026):
//   GET https://api2.openreview.net/notes?content.venueid=<venueid>&offset=&limit=
//   notes carry content.{title,authors,...} as { value: ... }; limit is at most
//   1000. Group listing: GET /groups?parent=<id> to find a conference's workshops.
export const OPENREVIEW_API2_BASE = 'https://api2.openreview.net';
export const OPENREVIEW_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

const PAGE_LIMIT = 1000;

export function createOpenReviewClient({ fetchImpl, now, sleep, minIntervalMs = 1000, base = OPENREVIEW_API2_BASE, logger = console } = {}) {
  const client = createRateLimitedClient({
    fetchImpl,
    now,
    sleep,
    minIntervalMs,
    headers: { 'User-Agent': OPENREVIEW_USER_AGENT },
    label: 'OpenReview',
    logger
  });
  return { ...client, base };
}

// Read a v2 content field, which is wrapped as { value: ... }; tolerate a plain
// value too (older notes).
function fieldValue(field) {
  if (field == null) return null;
  return typeof field === 'object' && 'value' in field ? field.value : field;
}

// Map one OpenReview note to a work record.
function noteToWork(note, { venueLabel } = {}) {
  const content = note.content || {};
  const title = fieldValue(content.title);
  const authorsRaw = fieldValue(content.authors);
  const authors = Array.isArray(authorsRaw) ? authorsRaw : authorsRaw ? [authorsRaw] : [];
  const forum = note.forum || note.id;
  // Some notes carry an arXiv or code link in content; keep an arXiv id if present.
  const links = []
    .concat(fieldValue(content.pdf) || [], fieldValue(content.code) || [], fieldValue(content._bibtex) || [])
    .filter((x) => typeof x === 'string');
  let arxivId = null;
  for (const l of links) {
    const id = extractArxivId(l);
    if (id) {
      arxivId = id;
      break;
    }
  }
  // Keep the abstract and the date (item 3): the abstract lives in content.abstract;
  // the date is the note's cdate/pdate (ms since epoch) or content.year.
  const abstract = fieldValue(content.abstract) || null;
  const ms = note.pdate || note.cdate || null;
  let published = null;
  if (ms) published = new Date(ms).toISOString().slice(0, 10);
  else if (fieldValue(content.year)) published = `${fieldValue(content.year)}-01-01`;
  return {
    openreview_id: forum,
    arxiv_id: arxivId,
    title,
    abstract,
    authors,
    published,
    venue: venueLabel || null,
    url: `https://openreview.net/forum?id=${forum}`,
    found_via: 'openreview'
  };
}

// Page through every accepted note for a venue id. Returns the mapped work records.
export async function openReviewVenueNotes(client, venueId, { venueLabel, pageLimit = PAGE_LIMIT } = {}) {
  const works = [];
  let offset = 0;
  for (;;) {
    const params = new URLSearchParams({ 'content.venueid': venueId, offset: String(offset), limit: String(pageLimit) });
    const data = await client.requestJson(`${client.base}/notes?${params.toString()}`);
    const notes = (data && data.notes) || [];
    for (const n of notes) works.push(noteToWork(n, { venueLabel }));
    if (notes.length < pageLimit) break;
    offset += notes.length;
  }
  return works;
}

const WORKSHOP_RE = /interpretab|mechanistic/i;

// The readable name of an OpenReview group (content.title.value), when present.
function groupTitle(g) {
  const t = g && g.content && g.content.title;
  if (t && typeof t === 'object' && 'value' in t) return t.value;
  return typeof t === 'string' ? t : null;
}

// List the interpretability/mechanistic workshops at a conference (V3, C3).
// Confirmed December 28, 2026: `GET /groups?parent=<conf>` lists a few groups, one
// ending in "/Workshop"; `GET /groups?parent=<conf>/Workshop` lists the workshops,
// whose readable name is in `content.title.value`. The interpretability workshop's
// **id** need not contain "interpretab" (ICML 2026's is `.../Workshop/Mech_Interp`),
// so we match the id OR the readable title. Returns
// { workshops: [{ id, venueId, title }], failed, reason } — a failure is reported,
// never returned as an empty list. `conferenceId` is e.g. "ICML.cc/2026".
export async function openReviewInterpretabilityWorkshops(client, conferenceId) {
  const fetchGroups = async (parent) => {
    try {
      const data = await client.requestJson(`${client.base}/groups?${new URLSearchParams({ parent }).toString()}`);
      return { groups: (data && data.groups) || [], ok: true };
    } catch (err) {
      return { groups: [], ok: false, reason: err.message };
    }
  };
  // Find the "/Workshop" parent group under the conference.
  const top = await fetchGroups(conferenceId);
  if (!top.ok) return { workshops: [], failed: true, reason: `OpenReview groups under ${conferenceId}: ${top.reason}` };
  const workshopParent =
    top.groups.map((g) => g.id).find((id) => typeof id === 'string' && /\/Workshop$/.test(id)) || `${conferenceId}/Workshop`;
  const ws = await fetchGroups(workshopParent);
  if (!ws.ok) return { workshops: [], failed: true, reason: `OpenReview workshops under ${workshopParent}: ${ws.reason}` };
  const workshops = ws.groups
    .filter((g) => typeof g.id === 'string' && (WORKSHOP_RE.test(g.id) || WORKSHOP_RE.test(groupTitle(g) || '')))
    .map((g) => ({ id: g.id, venueId: g.id, title: groupTitle(g) || g.id }));
  return { workshops, failed: false, reason: null };
}

// The default OpenReview venue id for a well-known conference and year. Returns
// null for a venue whose id we do not know how to build (then the caller reports it
// as "could not be read").
export function venueIdFor(id, year) {
  switch (String(id).toUpperCase()) {
    case 'NEURIPS':
      return `NeurIPS.cc/${year}/Conference`;
    case 'ICLR':
      return `ICLR.cc/${year}/Conference`;
    case 'ICML':
      return `ICML.cc/${year}/Conference`;
    case 'COLM':
      return `colmweb.org/COLM/${year}/Conference`;
    case 'TMLR':
      return 'TMLR';
    default:
      return null;
  }
}
