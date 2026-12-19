// Resolve the earlier work a replication or dispute names (the stage 1
// `replicates` / `disputes` string) to a paper in the run's corpus, so placement
// can offer that paper's own closed questions first as same-question candidates
// (SPEC.md v0.10 "Definition of a closed question", "Building a graph" step 4.1).
//
// Matching, in order: an arXiv id in the text; a DOI in the text (including the
// arXiv DataCite DOI `10.48550/arXiv.<id>`); then a close title match — one
// paper's title contained in the named text (or vice versa), or a title sharing
// at least 80% of its content words with the text. An unresolved name returns
// null and is left as recorded.

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const bareArxiv = (id) => String(id || '').replace(/v\d+$/, '');

// `namingPaperId` is the id of the paper whose record states this named work; it
// is never returned (a paper that names an earlier study — even by citing its own
// identifier — does not resolve to itself).
export function resolveNamedWork(name, papers, namingPaperId = null) {
  if (!name || !Array.isArray(papers) || papers.length === 0) return null;
  if (namingPaperId) papers = papers.filter((p) => p.id !== namingPaperId);
  if (papers.length === 0) return null;
  const text = String(name);

  // arXiv id (new-style NNNN.NNNNN, optional version).
  const ax = text.match(/(\d{4}\.\d{4,5})(v\d+)?/);
  if (ax) {
    const id = ax[1];
    const hit = papers.find(
      (p) => (p.arxiv_id && bareArxiv(p.arxiv_id) === id) || p.id === `arxiv-${id}`
    );
    if (hit) return hit.id;
  }

  // DOI (including the arXiv DataCite DOI for a paper).
  const doiMatch = text.match(/10\.\d{4,9}\/[^\s"'<>]+/i);
  if (doiMatch) {
    const doi = doiMatch[0].toLowerCase().replace(/[.,;)]+$/, '');
    const hit = papers.find((p) => {
      if (p.doi && String(p.doi).toLowerCase() === doi) return true;
      if (p.arxiv_id && `10.48550/arxiv.${bareArxiv(p.arxiv_id)}`.toLowerCase() === doi) return true;
      return false;
    });
    if (hit) return hit.id;
  }

  // Close title match.
  const n = norm(text);
  if (n.length >= 10) {
    for (const p of papers) {
      const t = norm(p.title);
      if (t.length >= 10 && (n.includes(t) || t.includes(n))) return p.id;
    }
    const nTokens = new Set(n.split(' ').filter((w) => w.length >= 4));
    let best = null;
    let bestScore = 0;
    for (const p of papers) {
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
    if (best && bestScore >= 0.8) return best.id;
  }

  return null;
}
