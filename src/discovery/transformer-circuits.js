import { extractArxivId } from '../openalex.js';

// Phase V (docs/MISSING_SOURCES.md) step 2: read a Transformer Circuits (Distill-style)
// article's references. These articles keep their references in a separate BibTeX file
// named by `<d-bibliography src="bibliography.bib">` and cite them with `<d-cite
// key="…">` in the text; some embed the bibliography inline in a
// `<script type="text/bibliography">` block instead. We fetch (or read inline) that
// BibTeX, resolve its address against the page, and read each entry's title, year,
// authors, url, arXiv id and DOI.

// The balanced `{…}` or "…" value of a BibTeX field, or a bare value to the next comma.
function bibField(entry, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*`, 'i');
  const m = re.exec(entry);
  if (!m) return null;
  let i = m.index + m[0].length;
  if (entry[i] === '{') {
    let depth = 0;
    let out = '';
    for (; i < entry.length; i++) {
      const ch = entry[i];
      if (ch === '{') {
        depth += 1;
        if (depth === 1) continue;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
      out += ch;
    }
    return out.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  }
  if (entry[i] === '"') {
    const j = entry.indexOf('"', i + 1);
    return j > i ? entry.slice(i + 1, j).replace(/\s+/g, ' ').trim() : null;
  }
  const m2 = entry.slice(i).match(/^([^,\n}]+)/);
  return m2 ? m2[1].trim() : null;
}

function doiIn(s) {
  const m = /10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/.exec(String(s || ''));
  return m ? m[0].replace(/[.,;:)\]]+$/, '').toLowerCase() : null;
}

// Parse BibTeX text into reference entries (step 2). Returns [{ text, title, year,
// authors, urls, arxiv_ids, dois }].
export function parseBibtex(text) {
  const src = String(text || '');
  const re = /@(\w+)\s*\{/g;
  const starts = [];
  let m;
  while ((m = re.exec(src)) !== null) if (!/^(string|comment|preamble)$/i.test(m[1])) starts.push(m.index);
  const entries = [];
  for (let i = 0; i < starts.length; i++) {
    const chunk = src.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : src.length);
    const keyM = /^@\w+\s*\{\s*([^,\s}]+)/.exec(chunk);
    const key = keyM ? keyM[1] : null;
    const title = bibField(chunk, 'title');
    const yearRaw = bibField(chunk, 'year');
    const authorRaw = bibField(chunk, 'author');
    const url = bibField(chunk, 'url') || bibField(chunk, 'howpublished');
    const eprint = bibField(chunk, 'eprint');
    const doiField = bibField(chunk, 'doi');
    const journal = bibField(chunk, 'journal') || bibField(chunk, 'booktitle');
    if (!title && !url && !eprint && !doiField) continue;
    const urls = [];
    if (url) urls.push(url.replace(/[{}]/g, '').trim());
    const arxivId = extractArxivId(eprint || '') || extractArxivId(url || '');
    const doi = (doiField && doiField.toLowerCase()) || doiIn(url);
    const authors = authorRaw ? authorRaw.split(/\s+and\s+/i).map((a) => a.replace(/[{}]/g, '').trim()).filter(Boolean) : [];
    const yearM = yearRaw && /(\d{4})/.exec(yearRaw);
    entries.push({
      key,
      text: [authorRaw, title, journal, yearRaw].filter(Boolean).join('. '),
      title: title || null,
      year: yearM ? Number(yearM[1]) : null,
      authors,
      urls,
      arxiv_ids: arxivId ? [arxivId] : [],
      dois: doi ? [doi] : []
    });
  }
  return entries;
}

// Read one Transformer Circuits article's references. Returns { entries, source } —
// source is 'bib-file', 'inline', or 'none'.
export async function tcBibliography(pageUrl, { requester, logger = console }) {
  const page = await requester.getText(pageUrl);
  if (!page || !page.text) {
    logger.log(`discover: Transformer Circuits page ${pageUrl} could not be read (${page && page.notOk ? 'HTTP ' + page.status : (page && page.error) || 'unreadable'}).`);
    return { entries: [], source: 'none' };
  }
  const html = page.text;

  // The keys the article actually cites (a <d-cite> may hold several, comma-separated).
  // The shared bibliography file lists hundreds of works; keep only the ones this
  // article cites (step 2). When no <d-cite> is found, fall back to every entry.
  const citedKeys = new Set();
  for (const m of html.matchAll(/<d-cite\b[^>]*\bkey\s*=\s*["']([^"']+)["']/gi)) {
    for (const k of m[1].split(',')) if (k.trim()) citedKeys.add(k.trim());
  }
  const keepCited = (entries) => (citedKeys.size ? entries.filter((e) => e.key && citedKeys.has(e.key)) : entries);

  // A separate BibTeX file named by <d-bibliography src="...">.
  const srcM = /<d-bibliography\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(html);
  if (srcM) {
    let bibUrl;
    try {
      bibUrl = new URL(srcM[1], pageUrl).toString();
    } catch {
      bibUrl = null;
    }
    if (bibUrl) {
      const bib = await requester.getText(bibUrl);
      if (bib && bib.text) {
        const all = parseBibtex(bib.text);
        const entries = keepCited(all);
        // No <d-cite> in the (static) page → the whole shared file was kept; mark it so
        // its hosts are not counted as if this one article cited them all (point 1).
        if (entries.length) return { entries, source: 'bib-file', cited: citedKeys.size, shared: citedKeys.size === 0 };
      }
    }
  }

  // Inline bibliography, either inside <d-bibliography>…</d-bibliography> or a
  // <script type="text/bibliography">…</script> block.
  const inline =
    /<d-bibliography\b[^>]*>([\s\S]*?)<\/d-bibliography>/i.exec(html) ||
    /<script[^>]*type\s*=\s*["']text\/bibliography["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (inline && /@\w+\s*\{/.test(inline[1])) {
    const entries = keepCited(parseBibtex(inline[1]));
    if (entries.length) return { entries, source: 'inline', cited: citedKeys.size, shared: citedKeys.size === 0 };
  }

  return { entries: [], source: 'none' };
}
