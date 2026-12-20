// Resolve the earlier work a replication or dispute names (the stage 1
// `replicates` / `disputes` string) to papers in the run's corpus, so placement
// and `qx link-named` can offer those papers' own closed questions as
// same-question candidates (SPEC.md "Definition of a closed question", "Building a
// graph" step 4.1).
//
// Matching, in order of precision: an arXiv id in the text; a DOI (including the
// arXiv DataCite DOI `10.48550/arXiv.<id>`); a close title match (one paper's
// title contained in the named text, or either way); a first-author surname and
// year parsed from a citation ("Wu et al. (2025)", "Gorton and Lewis (2025)",
// "Chanin et al., 2026"); then a fuzzy title-word overlap. The first strategy that
// matches decides, and returns **every** paper it matches (author–year commonly
// matches several), so the caller can disambiguate. A paper never resolves to
// itself (`namingPaperId` is excluded first). Returns an array of paper ids
// (possibly empty).

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const bareArxiv = (id) => String(id || '').replace(/v\d+$/, '');

// Lower-cased, accent-stripped surname tokens, for matching an author's name
// case- and accent-insensitively.
const stripAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const normName = (s) =>
  stripAccents(s)
    .toLowerCase()
    .replace(/[^a-z \-']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// The surname of a full author name ("Yixiong Hao" -> "hao", "A. Researcher" ->
// "researcher"): the last word of the normalized name.
export function surnameOf(fullName) {
  const parts = normName(fullName).split(' ').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

// Parse a first-author surname and year from a citation string, or null. Handles
// "Surname et al. (YYYY)", "Surname and Other (YYYY)", "Surname & Other YYYY",
// "Surname et al., YYYY" and "Surname (YYYY)". The surname may carry accents or a
// hyphen; the year is 1900–2099.
export function parseAuthorYear(text) {
  const re = /([A-ZÀ-ÖØ-Þ][\p{L}'’.\-]+)\s*(?:et al\.?|and\s+[A-ZÀ-ÖØ-Þ][\p{L}'’.\-]+|&\s+[A-ZÀ-ÖØ-Þ][\p{L}'’.\-]+)?\s*,?\s*\(?\s*((?:19|20)\d{2})\)?/u;
  const m = re.exec(String(text || ''));
  if (!m) return null;
  const surname = normName(m[1]).replace(/\.$/, '').trim();
  if (!surname) return null;
  return { surname, year: m[2] };
}

export function resolveNamedWork(name, papers, namingPaperId = null) {
  if (!name || !Array.isArray(papers) || papers.length === 0) return [];
  const pool = namingPaperId ? papers.filter((p) => p.id !== namingPaperId) : papers;
  if (pool.length === 0) return [];
  const text = String(name);
  const dedupe = (list) => [...new Set(list.map((p) => p.id))];

  // 1. arXiv id.
  const ax = text.match(/(\d{4}\.\d{4,5})(v\d+)?/);
  if (ax) {
    const id = ax[1];
    const hits = pool.filter((p) => (p.arxiv_id && bareArxiv(p.arxiv_id) === id) || p.id === `arxiv-${id}`);
    if (hits.length) return dedupe(hits);
  }

  // 2. DOI (including the arXiv DataCite DOI).
  const doiMatch = text.match(/10\.\d{4,9}\/[^\s"'<>]+/i);
  if (doiMatch) {
    const doi = doiMatch[0].toLowerCase().replace(/[.,;)]+$/, '');
    const hits = pool.filter((p) => {
      if (p.doi && String(p.doi).toLowerCase() === doi) return true;
      if (p.arxiv_id && `10.48550/arxiv.${bareArxiv(p.arxiv_id)}`.toLowerCase() === doi) return true;
      return false;
    });
    if (hits.length) return dedupe(hits);
  }

  // 3. Close title containment.
  const n = norm(text);
  if (n.length >= 10) {
    const contains = pool.filter((p) => {
      const t = norm(p.title);
      return t.length >= 10 && (n.includes(t) || t.includes(n));
    });
    if (contains.length) return dedupe(contains);
  }

  // 4. First author and year.
  const ay = parseAuthorYear(text);
  if (ay) {
    const hits = pool.filter(
      (p) => String(p.published || '').slice(0, 4) === String(ay.year) && surnameOf((p.authors || [])[0]) === ay.surname
    );
    if (hits.length) return dedupe(hits);
  }

  // 5. Fuzzy title-word overlap (at least 80% of a title's content words).
  if (n.length >= 10) {
    const nTokens = new Set(n.split(' ').filter((w) => w.length >= 4));
    let best = null;
    let bestScore = 0;
    for (const p of pool) {
      const t = norm(p.title);
      if (t.length < 10) continue;
      const tTokens = t.split(' ').filter((w) => w.length >= 4);
      if (!tTokens.length) continue;
      let shared = 0;
      for (const w of tTokens) if (nTokens.has(w)) shared += 1;
      const score = shared / tTokens.length;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best && bestScore >= 0.8) return [best.id];
  }

  return [];
}
