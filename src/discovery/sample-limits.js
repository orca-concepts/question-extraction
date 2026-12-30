import { join } from 'node:path';
import { readConfig, readGraph } from '../runs.js';
import { graphPaperArxivId } from './works.js';

// Phase V (docs/MISSING_SOURCES.md) step 3: the one function that sets the limits for
// a small live run. `qx discover search --sample` calls this to get `{ limits, outDir
// }`; the search itself knows nothing of a "sample" — it only honours `limits` and
// `outDir`. Everything a small run writes goes under cache/discovery-sample, so it
// never touches the full search's folder.
//
// The limits, from docs/MISSING_SOURCES.md step 3's table:
//   graph papers       8 (spread by date, incl. one Transformer Circuits, one LessWrong)
//   forward seeds      5
//   conferences        NeurIPS 2025, ICML 2026
//   conference pages   15 each
//   workshop pages     15
//   LessWrong posts    15
//   other sites        3, with 10 pages each
//   held-out lists     2610.20139
export const SAMPLE_CACHE_SUBDIR = 'discovery-sample';

export function sampleLimitsFor(dir) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  const placed = ((graph && graph.papers) || []).filter((p) => p.processed !== false);
  const byDate = [...placed].sort((a, b) => String(a.published).localeCompare(String(b.published)));

  const pick = [];
  const tc = byDate.find((p) => p.link && /transformer-circuits\.pub/.test(p.link));
  const lw = byDate.find((p) => p.link && /lesswrong\.com|alignmentforum\.org/.test(p.link));
  if (tc) pick.push(tc);
  if (lw) pick.push(lw);
  const step = Math.max(1, Math.floor(byDate.length / 8));
  for (let i = 0; i < byDate.length && pick.length < 8; i += step) if (!pick.includes(byDate[i])) pick.push(byDate[i]);

  const graphPaperIds = new Set(pick.map((p) => p.id));
  const limits = {
    graphPaperIds,
    forwardSeeds: 5,
    conferences: [{ id: 'NeurIPS', year: 2025 }, { id: 'ICML', year: 2026 }],
    conferencePages: 15,
    workshopPages: 15,
    lwPosts: 15,
    sites: 3,
    sitePages: 10,
    citedOpen: 15,
    heldOut: ['2610.20139'],
    skipOpenAlex: true,
    // A small run should not wait out the keyless Semantic Scholar backoff: fail a
    // throttled request fast and let the route carry on (the full search, which runs
    // overnight, keeps the long waits).
    s2: { maxRetries: 1, maxBackoffMs: 10000, breakerFails: 5, maxTotalWaitMs: 600000 }
  };
  const outDir = join(dir, 'cache', SAMPLE_CACHE_SUBDIR);
  void config;
  return { limits, outDir, cacheDir: outDir };
}
