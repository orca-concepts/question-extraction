import { ROUTES } from './merge.js';

// Phase V (docs/MISSING_SOURCES.md) V6: measuring what is still missing. Pairwise
// route overlaps among topic-passing works, and a Chapman capture–recapture
// estimate of the number missed, from route 1 (citations) against routes 2–4.

// The works that pass the topic filter (the relevant set the estimate is over).
export function topicPassing(works) {
  return works.filter((w) => w.topic_pass === true);
}

// For each unordered pair of routes, how many topic-passing works were found by
// both. Returns a list of { a, b, count } for the six route pairs.
export function routeOverlaps(works) {
  const passing = topicPassing(works);
  const out = [];
  for (let i = 0; i < ROUTES.length; i++) {
    for (let j = i + 1; j < ROUTES.length; j++) {
      const a = ROUTES[i];
      const b = ROUTES[j];
      const count = passing.filter((w) => (w.routes || []).includes(a) && (w.routes || []).includes(b)).length;
      out.push({ a, b, count });
    }
  }
  return out;
}

// How many topic-passing works each route found.
export function routeCounts(works) {
  const passing = topicPassing(works);
  const counts = {};
  for (const r of ROUTES) counts[r] = passing.filter((w) => (w.routes || []).includes(r)).length;
  return counts;
}

// The Chapman estimator of the total population size from two captures: n1 and n2
// are the two captures' sizes and m the number seen in both. Returns a finite
// estimate (the +1 terms keep it defined even when m is 0).
//   N̂ = ((n1+1)(n2+1) / (m+1)) − 1
export function chapman(n1, n2, m) {
  return ((n1 + 1) * (n2 + 1)) / (m + 1) - 1;
}

// A Chapman capture–recapture estimate from route 1 (citations) against the union
// of routes 2–4, over topic-passing works (V6). Returns the two capture sizes, the
// overlap, the total estimate, the observed union and the estimated number missed.
// The routes are not fully independent, so the true number is probably higher —
// the report must say so.
export function captureRecapture(works) {
  const passing = topicPassing(works);
  const inRoute1 = (w) => (w.routes || []).includes('citations');
  const inRoute234 = (w) => ['venues', 'sites', 'words'].some((r) => (w.routes || []).includes(r));

  const capture1 = passing.filter(inRoute1);
  const capture2 = passing.filter(inRoute234);
  const both = passing.filter((w) => inRoute1(w) && inRoute234(w));
  const union = passing.filter((w) => inRoute1(w) || inRoute234(w));

  const n1 = capture1.length;
  const n2 = capture2.length;
  const m = both.length;
  const total = chapman(n1, n2, m);
  const observed = union.length;
  return {
    n1,
    n2,
    m,
    total: Math.round(total),
    observed,
    missedEstimate: Math.max(0, Math.round(total) - observed)
  };
}
