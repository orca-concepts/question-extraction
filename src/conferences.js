// Phase V (docs/MISSING_SOURCES.md) V3 / review item 3: read a conference's own
// workshop pages. Confirmed against the live icml.cc / neurips.cc / iclr.cc virtual
// sites, December 2026 — the pages are plain HTML (no JavaScript needed):
//   - <host>/virtual/<year>/events/workshop lists a year's workshops as
//     /virtual/<year>/workshop/<id> links with their names.
//   - A workshop page (…/workshop/<id>) holds one tr.schedule-row per item, the
//     title in .schedule-event-name a (href /virtual/<year>/<n>, no word in between),
//     the authors in .schedule-authors, and usually an OpenReview link. Rows with no
//     OpenReview link (Socializing, Coffee break, …) are session rows, not papers.
//   - A paper page (/virtual/<year>/<n>) has its abstract in .abstract-text-inner.
// robots.txt disallows /static, /admin, /search and ?page=, but not /virtual/.

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// A workshop's name tells us whether every paper is on topic. Only a name that
// literally contains "mechanistic interpretability" lets all its papers through the
// topic filter; a broadly named workshop ("...Interpretability, Robustness and
// Safety...") does not, so its papers are judged one by one.
const INTERP_NAME = /interpretab|mechanistic/i;
export function isMechInterpName(name) {
  return /mechanistic\s+interpretability/i.test(String(name || ''));
}

// Parse a year's workshop index into { id, name, url } entries whose name matches
// "interpretab" or "mechanistic". ("mechanis" alone would also catch "Mechanism
// Design", so the whole word is required.)
export function parseWorkshopIndex(html, host, year) {
  const base = `https://${host}`;
  const re = new RegExp(`href="((?:https?://[^"]*)?/virtual/${year}/workshop/(\\d+))"[^>]*>([\\s\\S]*?)</a>`, 'gi');
  const byId = new Map();
  let m;
  while ((m = re.exec(html)) !== null) {
    const id = m[2];
    const name = stripTags(m[3]);
    if (!name || !INTERP_NAME.test(name)) continue;
    const url = m[1].startsWith('http') ? m[1] : base + m[1];
    if (!byId.has(id)) byId.set(id, { id, name, url });
  }
  return [...byId.values()];
}

// Parse a workshop page into paper records. Each is a tr.schedule-row with a title
// link to /virtual/<year>/<n> and (for real papers) an OpenReview link; session
// rows without an OpenReview link are dropped. `allPapersOnTopic` marks every paper
// as from a mechanistic-interpretability workshop.
export function parseWorkshopPapers(html, { host, year, venueLabel, allPapersOnTopic = false } = {}) {
  const base = `https://${host}`;
  const rows = html.split(/(?=<tr\b[^>]*schedule-row)/i).slice(1);
  const papers = [];
  const seen = new Set();
  for (const row of rows) {
    const name = row.match(/schedule-event-name[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!name) continue;
    const href = name[1];
    const title = stripTags(name[2]);
    if (!title || title.length < 4) continue;
    const or = row.match(/openreview\.net\/forum\?id=([A-Za-z0-9_-]+)/i);
    const abstractInline = row.match(/abstract-text-inner[^>]*>([\s\S]*?)<\/div>/i);
    // A row with no OpenReview link and no abstract is a session (break, social), not
    // a paper — leave it out.
    if (!or && !abstractInline) continue;
    const paperPath = new RegExp(`/virtual/${year}/\\d+`, 'i');
    const url = href.startsWith('http') ? href : base + href;
    if (!paperPath.test(href) && !or) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const authorsM = row.match(/schedule-authors[^>]*>([\s\S]*?)<\/(?:div|span|td)>/i);
    const authors = authorsM ? stripTags(authorsM[1]).split(/[·•,]|\s{2,}/).map((a) => a.trim()).filter(Boolean).slice(0, 25) : [];
    papers.push({
      title,
      url,
      openreview_id: or ? or[1] : null,
      authors,
      abstract: abstractInline ? stripTags(abstractInline[1]) : null,
      venue: venueLabel || null,
      from_interp_workshop: allPapersOnTopic,
      routes: ['venues'],
      found_by: [{ route: 'venues', via: venueLabel || 'workshop' }],
      found_via: 'venues'
    });
  }
  return papers;
}

// The abstract on a conference/workshop paper page: .abstract-text-inner first, then
// the general "text after an Abstract heading" way (supplied by the caller).
export function abstractFromPaperPage(html, fallbackAfterHeading) {
  const m = html.match(/abstract-text-inner[^>]*>([\s\S]*?)<\/div>/i);
  if (m) {
    const t = stripTags(m[1]);
    if (t && t.length > 30) return t;
  }
  return typeof fallbackAfterHeading === 'function' ? fallbackAfterHeading(html) : null;
}

export { stripTags as _stripTagsForTest };
