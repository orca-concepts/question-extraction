import { runPaths, readSplitExamined } from './runs.js';
import { readUsageLines } from './usage.js';
import { listUpdateNumbers, readUpdate, recordType } from './update-runs.js';
import { projectCost } from './cost.js';
import { childrenOf, isGap } from './graph.js';

// Phase Z2 — a better estimate of what a `go` run costs and how long it takes, from
// the graph's own finished records in updates/. Today's estimate counts only reading
// and placing; this one also counts the groups an update will split (which were much
// of the January 1 cost) and uses the real per-paper cost the graph has already seen,
// separately for updates and for tidy-ups. `qx update` and `qx consolidate` use the
// same numbers. Without a finished record, it falls back to today's estimate.

// The active open goals an update would split: over-full now (more children than
// fan-out max) and grown by at least `splitAfter` children since they were last
// examined (goals not yet recorded count from zero). Mirrors split.js exactly, so
// the number is known before the question (R7).
export function groupsDueForSplit(graph, examined = {}, fanOutMax = null, splitAfter = 3) {
  const max = fanOutMax == null ? (graph.run && graph.run.shape && graph.run.shape.fan_out_max) : fanOutMax;
  if (max == null) return 0;
  let due = 0;
  for (const n of graph.nodes) {
    if (n.status !== 'active' || n.kind !== 'open' || isGap(graph, n)) continue;
    const count = childrenOf(graph, n.id).length;
    if (count <= max) continue;
    const base = examined[n.id] ?? 0;
    if (count - base >= splitAfter) due += 1;
  }
  return due;
}

// Whether a paper would be late (SPEC.md, "Late papers"): the graph already holds one
// from a later calendar month. The same rule as place.js, known before placing.
export function wouldBeLate(graph, published) {
  const month = (d) => (d ? String(d).slice(0, 7) : null);
  const latest = (graph.papers || []).filter((p) => p.processed).map((p) => month(p.published)).filter(Boolean).sort().slice(-1)[0];
  return Boolean(month(published) && latest && month(published) < latest);
}

// What a paper and what a group cost, from finished updates: the two numbers that
// explain all their totals best (least squares). An update of two papers can cost more
// for the groups that were due than for its papers, so neither may be read off alone.
// Null when the records cannot tell the two apart.
function perPaperAndGroup(rows) {
  let pp = 0; let pg = 0; let gg = 0; let pt = 0; let gt = 0;
  for (const { papers, groups, total } of rows) {
    pp += papers * papers; pg += papers * groups; gg += groups * groups;
    pt += papers * total; gt += groups * total;
  }
  const det = pp * gg - pg * pg;
  if (rows.length < 2 || det < 1e-6 * pp * gg || !det) return null;
  const perPaper = (pt * gg - gt * pg) / det;
  const perGroup = (pp * gt - pg * pt) / det;
  return perPaper > 0 && perGroup > 0 ? { perPaper, perGroup } : null;
}

function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

// The finished records of one type, with a cost_by_step and a positive paper count.
function finishedRecords(dir, type) {
  const out = [];
  for (const n of listUpdateNumbers(dir)) {
    const u = readUpdate(dir, n);
    if (u && u.status === 'complete' && recordType(u) === type) out.push(u);
  }
  return out;
}

function totalCost(cbs) {
  return Object.values(cbs || {}).reduce((a, b) => a + (b || 0), 0);
}

// How many papers a finished record handled (an update's `added`, a consolidation's
// `late_papers`).
function papersOf(record) {
  if (recordType(record) === 'consolidation') {
    return (record.counts && record.counts.late_papers) || (record.late_paper_ids || []).length || 0;
  }
  return (record.counts && record.counts.added) || 0;
}

// Minutes between start and finish of a record, or null when either is missing.
function minutesOf(record) {
  if (!record.started || !record.finished) return null;
  const a = Date.parse(record.started);
  const b = Date.parse(record.finished);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return (b - a) / 60000;
}

// Estimate an update of `paperCount` papers. `orcaGroups` is how many groups people
// changed in Orca (Phase AA): each gets a new note. Returns
// { dollars, paperDollars, splitDollars, orcaGroups, orcaDollars, minutes, perPaper, perSplit, groupsDue, fromRecords }.
export function estimateUpdate(dir, { graph, config, paperCount, orcaGroups = 0 }) {
  const lines = readUsageLines(runPaths(dir).usage);
  const examined = readSplitExamined(dir);
  const fanOutMax = graph && graph.run && graph.run.shape ? graph.run.shape.fan_out_max : null;
  const splitAfter = (config && config.update && config.update.split_after_new_children) || 3;
  const groupsDue = graph ? groupsDueForSplit(graph, examined, fanOutMax, splitAfter) : 0;

  const records = finishedRecords(dir, 'update').filter((u) => papersOf(u) > 0);
  const splitMean = mean(lines.filter((l) => l.step === 'split').map((l) => l.cost || 0));
  let perPaper;
  let perSplit = splitMean;
  const fromRecords = records.length > 0;
  if (fromRecords) {
    const rows = records.map((u) => ({
      papers: papersOf(u),
      groups: lines.filter((l) => l.step === 'split' && l.update === u.number).length,
      total: totalCost(u.cost_by_step)
    }));
    const both = perPaperAndGroup(rows);
    if (both) {
      perPaper = both.perPaper;
      perSplit = both.perGroup;
    } else {
      // Everything over all papers; only the splitting calls are known apart.
      const papers = rows.reduce((n, r) => n + r.papers, 0);
      const splits = records.reduce((n, u) => n + ((u.cost_by_step && u.cost_by_step.split) || 0), 0);
      perPaper = (rows.reduce((n, r) => n + r.total, 0) - splits) / papers;
    }
  } else {
    // No finished update yet: reading and placing only, as before.
    try {
      perPaper = projectCost(dir).perPaper || 0;
    } catch {
      perPaper = 0;
    }
  }

  // The mean cost of one note in the finished updates, or in the whole run before one.
  const finished = new Set(records.map((u) => u.number));
  const notes = lines.filter((l) => l.step === 'notes');
  const inUpdates = notes.filter((l) => finished.has(l.update));
  const orcaDollars = orcaGroups ? orcaGroups * mean((inUpdates.length ? inUpdates : notes).map((l) => l.cost || 0)) : 0;

  const splitDollars = perSplit * groupsDue;
  const paperDollars = perPaper * paperCount;

  // Time: all finished updates together; a rough 5 minutes a paper otherwise.
  const timed = records.map((u) => ({ m: minutesOf(u), p: papersOf(u) })).filter((x) => x.m != null);
  const perPaperMin = timed.length ? timed.reduce((n, x) => n + x.m, 0) / timed.reduce((n, x) => n + x.p, 0) : 5;
  const minutes = Math.max(1, Math.round(perPaperMin * paperCount + groupsDue * 0.5));

  return { dollars: paperDollars + splitDollars + orcaDollars, paperDollars, splitDollars, orcaGroups, orcaDollars, minutes, perPaper, perSplit, groupsDue, fromRecords };
}

// Estimate a tidy-up (consolidation). `paperCount` is the late papers waiting;
// `goalsCount` the goals it would examine (for the fallback). Returns
// { dollars, minutes, perPaper, fromRecords }.
export function estimateConsolidate(dir, { paperCount = 0, goalsCount = 0 } = {}) {
  const lines = readUsageLines(runPaths(dir).usage);
  const records = finishedRecords(dir, 'consolidation').filter((u) => papersOf(u) > 0);
  if (records.length) {
    const papers = records.reduce((n, u) => n + papersOf(u), 0);
    const perPaper = records.reduce((n, u) => n + totalCost(u.cost_by_step), 0) / papers;
    const timed = records.map((u) => ({ m: minutesOf(u), p: papersOf(u) })).filter((x) => x.m != null);
    const perPaperMin = timed.length ? timed.reduce((n, x) => n + x.m, 0) / timed.reduce((n, x) => n + x.p, 0) : 5;
    return {
      dollars: perPaper * paperCount,
      minutes: Math.max(1, Math.round(perPaperMin * paperCount)),
      perPaper,
      fromRecords: true
    };
  }
  // Fallback: the per-goal estimate from usage means (notes + split + review + tidy),
  // as `qx consolidate --dry-run` has always used.
  const meanStep = (step) => mean(lines.filter((l) => l.step === step).map((l) => l.cost || 0));
  const tidyMean = lines.some((l) => l.step === 'tidy') ? meanStep('tidy') : meanStep('split');
  const perGoal = meanStep('notes') + meanStep('split') + meanStep('review') + tidyMean;
  return { dollars: perGoal * goalsCount, minutes: Math.max(1, Math.round(goalsCount * 0.5)), perPaper: 0, fromRecords: false };
}
