// Phase V (docs/MISSING_SOURCES.md), venues that OpenReview refuses and that had no
// second source. Each reader turns a conference's own page into work records, read
// against the live pages (December 2026) and tested on a saved excerpt of each:
//
//   - accepted-paper list (COLM colm.cc / colmweb.org): a flat list of
//     <a href="…openreview.net/forum?id=ID">Title</a> followed by <em>authors</em>.
//     Title-only works (OpenReview is never opened; abstracts come from arXiv /
//     Semantic Scholar / OpenAlex by id or title).
//   - TMLR (jmlr.org/tmlr/papers): one <li class="item"> per paper, the title in an
//     <h4><a><b>, the authors and "Month Year" in the following <p><i>. Keep from a
//     year on.
//   - the Mechanistic Interpretability Workshop (mechinterpworkshop.com): poster items
//     with the title, authors and the abstract all on the page — kept whole, no page
//     opened.
//
// Computer-vision conference papers (CVPR/ICCV/WACV) are NOT read from
// openaccess.thecvf.com: that site refuses the tool's own User-Agent, and a refusal is
// reported and left alone, never worked around with a browser User-Agent. They come
// instead through Semantic Scholar's bulk search (see s2BulkSearch).
//
// Small regex readers, as elsewhere in this repo (no HTML-parser dependency).

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitAuthors(s) {
  return stripTags(s)
    .split(/[·•,]|\s{2,}/)
    .map((a) => a.trim())
    .filter(Boolean)
    .slice(0, 40);
}

// COLM-style accepted-paper list (colm.cc/Conferences/<year>/AcceptedPapers and
// colmweb.org/<year>/AcceptedPapers.html). Each paper is an <a> to its OpenReview
// forum, its title the link text, the authors in an <em> just after. Returns
// [{ title, openreview_id, authors, published }].
export function parseAcceptedList(html, { year, venueLabel } = {}) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]*href="[^"]*openreview\.net\/forum\?id=([A-Za-z0-9_-]+)"[^>]*>([\s\S]*?)<\/a>\s*(?:<br\s*\/?>)?\s*(?:<em>([\s\S]*?)<\/em>)?/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const openreview_id = m[1];
    const title = stripTags(m[2]);
    if (!title || title.length < 4 || seen.has(openreview_id)) continue;
    seen.add(openreview_id);
    out.push({
      title,
      openreview_id,
      authors: m[3] ? splitAuthors(m[3]) : [],
      published: year ? `${year}-01-01` : null,
      venue: venueLabel || null
    });
  }
  return out;
}

const MONTHS = { january: '01', february: '02', march: '03', april: '04', may: '05', june: '06', july: '07', august: '08', september: '09', october: '10', november: '11', december: '12' };

// TMLR listing (jmlr.org/tmlr/papers). One <li class="item …"> per paper: the title in
// <h4><a …><b>…</b></a>, the authors and "Month Year" in the next <p><i>…</i>, Month
// Year. Keeps papers published in `fromYear` or later. Returns
// [{ title, openreview_id, authors, published }].
export function parseTmlrList(html, { fromYear = 2025 } = {}) {
  const out = [];
  const items = html.split(/(?=<li class="item)/i).slice(1);
  for (const li of items) {
    const titleM = li.match(/<h4[^>]*>[\s\S]*?<b>([\s\S]*?)<\/b>[\s\S]*?<\/h4>/i) || li.match(/<h4[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i);
    const title = titleM ? stripTags(titleM[1]) : null;
    if (!title || title.length < 4) continue;
    const idM = li.match(/openreview\.net\/(?:forum|pdf)\?id=([A-Za-z0-9_-]+)/i);
    const dateM = li.match(/<\/i>\s*,\s*([A-Za-z]+)\s+(\d{4})/);
    const authorsM = li.match(/<p>\s*<i>([\s\S]*?)<\/i>/i);
    let published = null;
    let year = null;
    if (dateM) {
      year = Number(dateM[2]);
      const mm = MONTHS[dateM[1].toLowerCase()] || '01';
      published = `${year}-${mm}-01`;
    }
    if (year != null && year < fromYear) continue; // keep from `fromYear` on
    out.push({ title, openreview_id: idM ? idM[1] : null, authors: authorsM ? splitAuthors(authorsM[1]) : [], published });
  }
  return out;
}

// The Mechanistic Interpretability Workshop posters page (mechinterpworkshop.com). Each
// poster item carries the title (a .poster-title link to OpenReview), the authors, and
// the abstract (in .abstract-content) all inline — so nothing need be opened. Every
// paper is on topic. Returns [{ title, openreview_id, authors, abstract,
// from_interp_workshop }].
export function parseMechInterpWorkshop(html, { venueLabel } = {}) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]*href="[^"]*openreview\.net\/forum\?id=([A-Za-z0-9_-]+)"[^>]*class=["']?poster-title["']?[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const openreview_id = m[1];
    const title = stripTags(m[2]);
    if (!title || title.length < 4 || seen.has(openreview_id)) continue;
    seen.add(openreview_id);
    const rest = html.slice(re.lastIndex, re.lastIndex + 6000);
    const authorsM = rest.match(/class=["']?authors["']?[^>]*>([\s\S]*?)<\/span>/i);
    const absM = rest.match(/class=["']?abstract-content["']?[^>]*>([\s\S]*?)<\/div>/i);
    out.push({
      title,
      openreview_id,
      authors: authorsM ? splitAuthors(authorsM[1]) : [],
      abstract: absM ? stripTags(absM[1]) : null,
      from_interp_workshop: true,
      venue: venueLabel || null
    });
  }
  return out;
}

export { stripTags as _stripTagsForTest };
