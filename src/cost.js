import { runPaths, readPapers } from './runs.js';
import { summarizeUsage, readUsageLines } from './usage.js';

function fmt(n) {
  return `$${n.toFixed(4)}`;
}

function mean(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

// Estimate the cost of processing the remaining in-scope papers, from the run's
// per-paper averages for extract, place and review over the most recent 10
// processed papers. Review is logged per parent node, not per paper, so its
// per-paper average is the total review cost over the papers placed so far.
export function projectCost(dir) {
  const lines = readUsageLines(runPaths(dir).usage);
  const remaining = readPapers(dir).papers.filter((p) => p.screen === 'in_scope' && !p.processed).length;

  // Processed papers, most recent last, identified by their extract usage lines.
  const order = [];
  const seen = new Set();
  for (const l of lines) {
    if (l.step === 'extract' && l.id && !seen.has(l.id)) {
      seen.add(l.id);
      order.push(l.id);
    }
  }
  const recent = order.slice(-10);
  const recentSet = new Set(recent);

  const perPaperStep = {}; // `${id}|${step}` -> summed cost
  for (const l of lines) {
    if ((l.step === 'extract' || l.step === 'place') && recentSet.has(l.id)) {
      const key = `${l.id}|${l.step}`;
      perPaperStep[key] = (perPaperStep[key] || 0) + (l.cost || 0);
    }
  }
  const avgExtract = mean(recent.map((id) => perPaperStep[`${id}|extract`] || 0));
  const avgPlace = mean(recent.map((id) => perPaperStep[`${id}|place`] || 0));

  const placedPapers = new Set(lines.filter((l) => l.step === 'place' && l.id).map((l) => l.id));
  const reviewTotal = lines.filter((l) => l.step === 'review').reduce((a, l) => a + (l.cost || 0), 0);
  const avgReview = placedPapers.size ? reviewTotal / placedPapers.size : 0;

  const perPaper = avgExtract + avgPlace + avgReview;
  return {
    remaining,
    sampleSize: recent.length,
    avgExtract,
    avgPlace,
    avgReview,
    perPaper,
    projected: remaining * perPaper
  };
}

// qx cost: print recorded totals by step and by model from usage.jsonl. With
// `project`, also estimate the cost of the remaining in-scope papers.
export function reportCost({ dir, project = false, logger = console }) {
  const { usage } = runPaths(dir);
  const summary = summarizeUsage(usage);

  logger.log(`Total: ${fmt(summary.total)} over ${summary.calls} model call(s).`);

  logger.log('By step:');
  for (const [step, s] of Object.entries(summary.byStep)) {
    logger.log(`  ${step}: ${fmt(s.cost)} (${s.calls} call(s), ${s.input} in / ${s.output} out tokens)`);
  }

  logger.log('By model:');
  for (const [model, s] of Object.entries(summary.byModel)) {
    logger.log(`  ${model}: ${fmt(s.cost)} (${s.calls} call(s), ${s.input} in / ${s.output} out tokens)`);
  }

  let projection = null;
  if (project) {
    projection = projectCost(dir);
    logger.log('');
    logger.log(`Projection for ${projection.remaining} remaining in-scope paper(s):`);
    logger.log(
      `  per-paper averages (last ${projection.sampleSize} processed): ` +
        `extract ${fmt(projection.avgExtract)}, place ${fmt(projection.avgPlace)}, review ${fmt(projection.avgReview)}`
    );
    logger.log(`  estimated per paper: ${fmt(projection.perPaper)}`);
    logger.log(`  estimated for the ${projection.remaining} remaining: ${fmt(projection.projected)}`);
    logger.log('  Note: placement and review grow as the graph grows, so later papers cost more than this estimate.');
  }

  return { ...summary, projection };
}
