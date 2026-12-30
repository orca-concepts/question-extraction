import { extractArxivId } from '../openalex.js';
import { plausibleArxivId } from '../arxiv.js';

// Phase V (docs/MISSING_SOURCES.md) V2, route 1 "backwards": read a paper's full
// reference list. The cached paper texts have their references stripped, so this
// fetches the paper again and reads the bibliography. For an arXiv paper the HTML
// rendering's `ltx_bibliography` is read entry by entry; where there is no HTML the
// PDF's text from the last references heading to the end is used instead. For every
// entry we keep the whole entry as text, plus every URL, arXiv id and DOI in it,
// and its year when it can be read reliably.
//
// A small regex reader is enough for arXiv's stable LaTeXML HTML, as elsewhere in
// this repo (text.js), and avoids an HTML-parser dependency.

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

function stripTags(s) {
  return decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function classOf(attrs) {
  const m = attrs.match(/class\s*=\s*"([^"]*)"/i) || attrs.match(/class\s*=\s*'([^']*)'/i);
  return m ? m[1] : '';
}

// Normalize a title for substring matching (lower case, alphanumerics and single
// spaces). Same shape as merge.normalizeTitle, kept local to avoid a cycle.
export function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The balanced inner HTML of every <tag> whose class contains `classToken`,
// handling nesting (a span's content ends at the close that returns to its open
// depth). Enough for arXiv's LaTeXML without an HTML-parser dependency.
function balancedByClass(html, tagName, classToken) {
  const tokenRe = new RegExp(`<(/?)${tagName}\\b([^>]*?)(/?)>`, 'gi');
  const results = [];
  const active = [];
  let depth = 0;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const closing = m[1] === '/';
    const selfClose = m[3] === '/';
    if (selfClose) continue;
    if (!closing) {
      depth += 1;
      if (classOf(m[2]).split(/\s+/).includes(classToken)) active.push({ start: tokenRe.lastIndex, depthAtOpen: depth });
    } else {
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].depthAtOpen === depth) {
          results.push(html.slice(active[i].start, m.index));
          active.splice(i, 1);
          break;
        }
      }
      depth -= 1;
    }
  }
  return results;
}

// Clean a display title (review item 4): drop a leading year ("2025.", "2026a.")
// and leading punctuation, so the proper title is shown. Null stays null.
function cleanDisplayTitle(t) {
  if (!t) return t;
  const c = String(t)
    .replace(/^[→➤»]\s*/, '')
    .replace(/^\s*(?:19|20)\d{2}[a-z]?\.?\s+/i, '')
    .replace(/^[.\s]+/, '')
    .trim();
  return c || t;
}

// The title of one LaTeXML bibitem chunk (A1): `ltx_bib_title` when present, else
// the second `ltx_bibblock` (authors are the first), with a trailing period
// dropped. Null when neither can be read (a numbered layout with no blocks); the
// title is then filled from Semantic Scholar.
function titleFromBibitem(chunk) {
  const titled = balancedByClass(chunk, 'span', 'ltx_bib_title');
  if (titled.length) {
    const t = stripTags(titled[0]).replace(/\.\s*$/, '').trim();
    if (t) return t;
  }
  const blocks = balancedByClass(chunk, 'span', 'ltx_bibblock');
  if (blocks.length >= 2) {
    const t = stripTags(blocks[1]).replace(/\.\s*$/, '').trim();
    if (t) return t;
  }
  return null;
}

// The href values inside a chunk of HTML.
function hrefsIn(html) {
  const out = [];
  const re = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = decodeEntities(m[1] ?? m[2]);
    // Drop within-page anchors (e.g. "#S2.SS0.SSS0.Px1.p1.1"): they are links inside
    // the arXiv page, not a work's address (step 9).
    if (!href || href.startsWith('#')) continue;
    out.push(href);
  }
  return out;
}

// Every bare URL in a string of plain text (http/https), trailing punctuation
// trimmed.
function bareUrls(text) {
  const out = [];
  const re = /https?:\/\/[^\s)<>"']+/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    let url = m[0];
    // Repair an address split across a space or line break after a hyphen, e.g.
    // "https://transformer-\ncircuits.pub/..." — rejoin the following domain-like token
    // (point 2). Otherwise "transformer-" alone is a broken host and is dropped later.
    if (/-$/.test(url)) {
      const after = text.slice(re.lastIndex).match(/^\s+([a-z0-9][a-z0-9./_-]+)/i);
      if (after) {
        url += after[1];
        re.lastIndex += after[0].length;
      }
    }
    out.push(url.replace(/[.,;:)\]]+$/, ''));
  }
  return out;
}

// Every arXiv id mentioned in free text: "arXiv:2501.16496", a bare new-style id,
// or an old-style id (hep-th/9901001). Version suffixes dropped. Case-insensitive.
function arxivIdsInText(text) {
  const ids = new Set();
  const newStyle = /\b(?:arxiv[:\s]*)?(\d{4}\.\d{4,5})(?:v\d+)?\b/gi;
  let m;
  // Keep only ids that can really exist (point 1): "9868.2011" is a page range, not an id.
  while ((m = newStyle.exec(text)) !== null) {
    const id = plausibleArxivId(m[1]);
    if (id) ids.add(id);
  }
  const oldStyle = /\b(?:arxiv[:\s]*)?([a-z-]+(?:\.[A-Za-z-]+)?\/\d{7})(?:v\d+)?\b/gi;
  while ((m = oldStyle.exec(text)) !== null) {
    const id = plausibleArxivId(m[1]);
    if (id) ids.add(id.toLowerCase());
  }
  return [...ids];
}

// Every DOI in a string, trailing punctuation trimmed, de-duplicated. Lower-cased
// for comparison (DOIs are case-insensitive).
function doisInText(text) {
  const out = new Set();
  const re = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    out.add(m[0].replace(/[.,;:)\]]+$/, '').toLowerCase());
  }
  return [...out];
}

// A four-digit publication year (1950–2099) in the entry text, if one can be read.
// Picks the last such year, which in a reference usually follows the venue.
function yearIn(text) {
  const matches = [...text.matchAll(/\b(19[5-9]\d|20\d\d)\b/g)].map((m) => Number(m[1]));
  return matches.length ? matches[matches.length - 1] : null;
}

// Collect the URLs, arXiv ids and DOIs of one entry from its HTML (hrefs) and its
// plain text (bare mentions).
function entryLinks(html, text) {
  const urls = new Set();
  for (const h of hrefsIn(html)) urls.add(h);
  for (const u of bareUrls(text)) urls.add(u);

  const arxivIds = new Set();
  for (const u of urls) {
    const id = extractArxivId(u);
    if (id) arxivIds.add(id);
  }
  for (const id of arxivIdsInText(text)) arxivIds.add(id);

  const dois = new Set(doisInText(text));
  for (const u of urls) {
    const id = extractArxivId(u);
    const d = doisInText(u);
    for (const x of d) dois.add(x);
    void id;
  }
  return { urls: [...urls], arxiv_ids: [...arxivIds], dois: [...dois] };
}

// Cut the HTML to the first `ltx_bibliography` element and return the slice from
// there to the end (the references, and any trailing appendices, which are
// harmless here). Returns null when there is no bibliography.
export function sliceBibliography(html) {
  const tagRe = /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)\/?>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    if (classOf(m[2]).includes('ltx_bibliography')) return html.slice(m.index);
  }
  return null;
}

// Split a bibliography's HTML into one chunk per `ltx_bibitem`. Works for the two
// common LaTeXML layouts: <li class="ltx_bibitem"> items, and items that also
// carry an `ltx_tag` number span. Each chunk runs from one bibitem opening tag to
// the next (or the end).
export function splitBibitems(biblioHtml) {
  const starts = [];
  const tagRe = /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)\/?>/g;
  let m;
  while ((m = tagRe.exec(biblioHtml)) !== null) {
    if (classOf(m[2]).split(/\s+/).includes('ltx_bibitem')) starts.push(m.index);
  }
  const chunks = [];
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : biblioHtml.length;
    chunks.push(biblioHtml.slice(starts[i], end));
  }
  return chunks;
}

// Parse an arXiv HTML rendering's bibliography into reference entries. Returns
// { usable, entries: [{ text, urls, arxiv_ids, dois, year }] }. `usable` is true
// when at least one entry was read.
export function parseArxivHtmlBibliography(html) {
  const biblio = sliceBibliography(html);
  if (!biblio) return { usable: false, entries: [] };
  const entries = [];
  for (const chunk of splitBibitems(biblio)) {
    const text = stripTags(chunk);
    if (!text) continue;
    entries.push({ text, title: cleanDisplayTitle(titleFromBibitem(chunk)), ...entryLinks(chunk, text), year: yearIn(text) });
  }
  return { usable: entries.length > 0, entries };
}

// Find the LAST references/bibliography heading in plain text and return the text
// from there to the end (PDF fallback). A heading is a short line reading
// "References" or "Bibliography", optionally numbered. Returns null when none.
export function sliceReferencesFromText(text) {
  const re = /^(#{1,6}\s*)?(\d+\.?\s*)?(references|bibliography)\s*$/i;
  const lines = text.split('\n');
  let cutLine = -1;
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i].trim())) cutLine = i;
  }
  if (cutLine === -1) return null;
  return lines.slice(cutLine + 1).join('\n').trim() || null;
}

// Split a references block (plain text) into entries. References are numbered
// ("[12]" or "12.") or separated by blank lines; try the numbered split first,
// then fall back to blank-line grouping.
function splitTextReferences(refsText) {
  // Numbered: "[12] ..." or "12. ..." at a line start.
  const numbered = refsText.split(/\n(?=\s*(?:\[\d+\]|\d+\.)\s)/);
  if (numbered.length >= 2) return numbered.map((s) => s.trim()).filter(Boolean);
  // Else group by blank lines.
  return refsText
    .split(/\n\s*\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 10);
}

// Parse a PDF's text into reference entries from the last references heading to the
// end (V2). Returns { usable, entries }.
export function parsePdfReferences(text) {
  const refs = sliceReferencesFromText(text);
  if (!refs) return { usable: false, entries: [] };
  const entries = [];
  for (const chunk of splitTextReferences(refs)) {
    const plain = chunk.replace(/\s+/g, ' ').trim();
    if (!plain) continue;
    // A PDF reference has no reliable title pattern, so leave it empty; Semantic
    // Scholar fills it by matching ids or the title substring (A1/A2).
    entries.push({ text: plain, title: null, ...entryLinks('', plain), year: yearIn(plain) });
  }
  return { usable: entries.length > 0, entries };
}

// Fill in a reference entry's title from a Semantic Scholar reference list, which
// is already split into title/year/venue/ids (V2). Matching is by shared arXiv id
// or DOI first, then by a strong year match plus overlap is left to the caller;
// here we only merge when an id matches, which is safe. `s2refs` is a list of
// { title, year, arxivId, doi }. The raw entry stays the source of URLs. Mutates
// and returns `entries`.
export function fillTitlesFromS2(entries, s2refs) {
  const byArxiv = new Map();
  const byDoi = new Map();
  const titled = [];
  for (const r of s2refs || []) {
    if (r.arxivId) byArxiv.set(String(r.arxivId).replace(/v\d+$/i, ''), r);
    if (r.doi) byDoi.set(String(r.doi).toLowerCase(), r);
    if (r.title && normTitle(r.title).length >= 12) titled.push({ ...r, nt: normTitle(r.title) });
  }
  for (const e of entries) {
    let hit = null;
    for (const id of e.arxiv_ids || []) {
      if (byArxiv.has(id)) {
        hit = byArxiv.get(id);
        break;
      }
    }
    if (!hit) {
      for (const d of e.dois || []) {
        if (byDoi.has(d)) {
          hit = byDoi.get(d);
          break;
        }
      }
    }
    // A2: match by title — the Semantic Scholar title appears inside the entry's
    // text. Only used to fill a missing title (and to attach the ref's ids), never
    // to override a title already read from the entry.
    if (!hit && !e.title) {
      const et = normTitle(e.text);
      hit = titled.find((r) => et.includes(r.nt)) || null;
    }
    if (hit) {
      if (!e.title) e.title = hit.title || null;
      if (e.year == null && hit.year != null) e.year = hit.year;
      if (hit.venue && !e.venue) e.venue = hit.venue;
      // Attach the matched work's ids so an entry that had only a URL or a title
      // becomes identifiable (A).
      if (hit.arxivId && !(e.arxiv_ids || []).includes(hit.arxivId.replace(/v\d+$/i, ''))) {
        e.arxiv_ids = [...(e.arxiv_ids || []), hit.arxivId.replace(/v\d+$/i, '')];
      }
      if (hit.doi && !(e.dois || []).includes(String(hit.doi).toLowerCase())) {
        e.dois = [...(e.dois || []), String(hit.doi).toLowerCase()];
      }
    }
  }
  return entries;
}
