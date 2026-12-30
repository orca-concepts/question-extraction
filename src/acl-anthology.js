import { createRateLimitedClient } from './discovery/http.js';

// Phase V (docs/MISSING_SOURCES.md) V3, route 2: the ACL Anthology's published
// data. The Anthology's event pages list every accepted paper of a venue and year,
// each a link to the paper's Anthology page whose text is the title. We read those
// pages and map each paper to a work record. A venue whose page cannot be read is
// reported by the caller rather than skipped.
//
// Anthology event URLs look like https://aclanthology.org/events/acl-2025/ and link
// to paper pages like /2025.acl-long.1/. A small regex reader is enough, as
// elsewhere in this repo.
export const ACL_BASE = 'https://aclanthology.org';
export const ACL_USER_AGENT =
  'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)';

export function createAclClient({ fetchImpl, now, sleep, minIntervalMs = 2000, base = ACL_BASE, logger = console } = {}) {
  const client = createRateLimitedClient({
    fetchImpl,
    now,
    sleep,
    minIntervalMs,
    headers: { 'User-Agent': ACL_USER_AGENT },
    label: 'ACL Anthology',
    logger
  });
  return { ...client, base };
}

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

// Parse an Anthology event page's HTML into work records (confirmed against the live
// page, December 2026). The title link is an anchor to the paper page, whose href
// ends with a trailing slash (`/2025.blackboxnlp-1.1/`), to distinguish it from the
// `.pdf`/`.bib` badge links beside it. Anthology attributes are often UNQUOTED and
// the href may be relative or absolute. The title may contain nested spans (e.g.
// fixed-case). Volume front matter (".0") is dropped. An abstract, when the page
// carries one near the paper, is read too. De-duplicated by anthology id.
export function parseAclEventHtml(html, { venueLabel, year } = {}) {
  // Title anchors only: href to the paper page, ending in a trailing slash.
  const re = /<a\b[^>]*?href=["']?(?:https?:\/\/aclanthology\.org)?\/(\d{4}\.[a-z0-9-]+\.\d+)\/["']?[^>]*>([\s\S]*?)<\/a>/gi;
  const matches = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const id = m[1];
    if (/\.0$/.test(id)) continue;
    const title = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!title || title.toLowerCase() === 'pdf' || title.toLowerCase() === 'bib') continue;
    matches.push({ id, title, index: m.index });
  }
  const byId = new Map();
  for (let i = 0; i < matches.length; i++) {
    const { id, title, index } = matches[i];
    if (byId.has(id)) continue;
    // Best-effort abstract: a card-body block between this title and the next.
    const slice = html.slice(index, i + 1 < matches.length ? matches[i + 1].index : html.length);
    const ab = slice.match(/<div[^>]*class=["']?[^">]*card-body[^">]*["']?[^>]*>([\s\S]*?)<\/div>/i);
    const abstract = ab ? decodeEntities(ab[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() : null;
    byId.set(id, {
      acl_id: id,
      title,
      abstract: abstract && abstract.length > 20 ? abstract : null,
      venue: venueLabel || null,
      published: year ? `${year}-01-01` : null,
      url: `${ACL_BASE}/${id}/`,
      found_via: 'acl'
    });
  }
  return [...byId.values()];
}

// The event slug for a venue and year (e.g. "acl-2025"). Lower-cased venue id.
export function aclEventSlug(venue, year) {
  return `${String(venue).toLowerCase()}-${year}`;
}

// Fetch and parse one venue+year event page. Returns the work records (possibly
// empty when the page is not public yet).
export async function aclEventPapers(client, { venue, year }) {
  const slug = aclEventSlug(venue, year);
  const res = await client.requestText(`${client.base}/events/${slug}/`, { allowStatuses: [404] });
  if (res && res.notOk) return [];
  return parseAclEventHtml(res, { venueLabel: `${venue} ${year}`, year });
}

// The slug the Anthology uses for a venue's own page (e.g. "naacl", "blackboxnlp").
export function aclVenueSlug(venue) {
  return String(venue).toLowerCase().trim();
}

// The years a venue actually held, from its Anthology venue page (point 4). The page
// links to each event it ran, "/events/<slug>-<year>/", so a year NOT linked (e.g.
// NAACL 2026, EACL 2025) did not take place and must not be reported as a failure.
export function parseAclVenueYears(html, slug) {
  const years = new Set();
  const re = new RegExp(`/events/${slug.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}-(\\d{4})\\b`, 'gi');
  let m;
  while ((m = re.exec(String(html || '')))) years.add(Number(m[1]));
  return years;
}

// Fetch a venue's page and read the set of years it held. Returns null when the page
// itself cannot be read (then the caller cannot tell "did not take place" from "the page
// changed", so it keeps treating an empty year as a possible failure).
export async function aclVenueYears(client, venue) {
  const slug = aclVenueSlug(venue);
  const res = await client.requestText(`${client.base}/venues/${slug}/`, { allowStatuses: [404] });
  if (!res || res.notOk) return null;
  const years = parseAclVenueYears(res, slug);
  return years.size ? years : null;
}
