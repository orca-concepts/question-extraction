// Choosing which papers an update places (Phase R4). Pure functions over
// papers.json, the graph's papers and the prior update records; no I/O.

// A hand-listed source (from sources.json), which is offered before searched
// candidates.
function isHandListed(paper) {
  return paper.found_via === 'manual' || paper.found_via === 'manual_arxiv';
}

// Choose the in-scope papers an update places, and defer the rest (Phase R4):
//
// - candidates are in-scope papers not yet in the graph and not given up;
// - order: hand-listed first, then papers the previous update deferred, then the
//   rest, each oldest-first (ties broken by id);
// - the first `maxPapers` are chosen, the rest are deferred and offered first
//   next time.
//
// A paper is not chosen without a title and a valid YYYY-MM-DD date, which it
// needs to place and to export (R12#2).
function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

// Returns { chosen: [id], deferred: [id], skipped: [{id, reason}] } in that order.
export function choosePapers({ papers, graphPaperIds = [], maxPapers, previouslyDeferred = [], givenUp = [] }) {
  const inGraph = new Set(graphPaperIds);
  const deferredSet = new Set(previouslyDeferred);
  const givenUpSet = new Set(givenUp);

  const inScope = papers.filter(
    (p) => p.screen === 'in_scope' && !inGraph.has(p.id) && !givenUpSet.has(p.id)
  );

  // Never spend on a paper missing a title or a valid date; list it with a reason.
  const candidates = [];
  const skipped = [];
  for (const p of inScope) {
    if (!p.title || !String(p.title).trim()) skipped.push({ id: p.id, reason: 'no title' });
    else if (!validDate(p.published)) skipped.push({ id: p.id, reason: `invalid or missing publication date (${JSON.stringify(p.published)})` });
    else candidates.push(p);
  }

  const rank = (p) => (isHandListed(p) ? 0 : deferredSet.has(p.id) ? 1 : 2);
  candidates.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      String(a.published || '').localeCompare(String(b.published || '')) ||
      String(a.id).localeCompare(String(b.id))
  );

  const limit = Number.isInteger(maxPapers) && maxPapers >= 0 ? maxPapers : candidates.length;
  return {
    chosen: candidates.slice(0, limit).map((p) => p.id),
    deferred: candidates.slice(limit).map((p) => p.id),
    skipped
  };
}

// The paper ids that have failed in at least `limit` (default 3) distinct prior
// updates, so they are given up and not tried again (Phase R4). `updates` is the
// list of prior update records (each with a `failed_papers` array of { id, … }).
export function givenUpPaperIds(updates, limit = 3) {
  const counts = new Map();
  for (const u of updates || []) {
    const ids = new Set((u.failed_papers || []).map((f) => f.id));
    for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const out = [];
  for (const [id, n] of counts) if (n >= limit) out.push(id);
  return out;
}
