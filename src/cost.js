import { runPaths } from './runs.js';
import { summarizeUsage } from './usage.js';

function fmt(n) {
  return `$${n.toFixed(4)}`;
}

// qx cost: print recorded totals by step and by model from usage.jsonl.
export function reportCost({ dir, logger = console }) {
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

  return summary;
}
