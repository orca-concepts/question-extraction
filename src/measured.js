import { readConfig, readGraph, readCompareTags } from './runs.js';
import { ensureTags } from './conflicts.js';
import { BudgetReachedError, costFor } from './usage.js';
import { callModel } from './provider.js';
import { hashQuestion } from './export-fields.js';
import { QxError } from './errors.js';

// qx measured <run> (Phase Y5): tag every answered (closed, with an answer)
// question that has no up-to-date comparison tag with what it measured, using
// `ensureTags` — the same step `qx conflicts` uses — behind its own `--max-cost`.
// The "What was measured" tag group is built from compare_tags.json at export time
// (src/export-fields.js). This is also what `qx update`/`qx consolidate` run as
// their step 2, but there it is given the update's budget directly (see update.js).

const TAG_BATCH = 20; // matches conflicts.js: 20 questions per call.

async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// The closed, answered questions that still need a comparison tag (no entry, or a
// stale hash).
function needing(graph, cache) {
  const closed = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0);
  return closed.filter((n) => {
    const c = cache[n.id];
    return !c || c.hash !== hashQuestion(n.question);
  });
}

// A rough cost estimate for tagging `needCount` questions at a price.
function estimateTagCost(needCount, price) {
  if (!price || needCount === 0) return 0;
  const batches = Math.ceil(needCount / TAG_BATCH);
  const inputTokens = batches * 400 + needCount * 60;
  const outputTokens = needCount * 40;
  return (inputTokens / 1e6) * (price.input ?? 0) + (outputTokens / 1e6) * (price.output ?? 0);
}

export async function measuredRun({
  dir,
  env = process.env,
  maxCost = 5,
  dryRun = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  callModelImpl = callModel,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Build a graph before "qx measured".');
  const cache = readCompareTags(dir);
  const need = needing(graph, cache);
  const prices = config.prices_usd_per_mtok || {};
  const price = prices[config.models.verify || config.models.place] || null;
  const estimate = estimateTagCost(need.length, price);

  if (dryRun) {
    logger.log(`Measured (dry run) for "${graph.run.name}": ${need.length} answered question(s) still need a "what was measured" tag.`);
    logger.log(`Estimated cost: about $${estimate.toFixed(4)}${price ? '' : ' (no price for the verify model, so the cost is unknown)'}; limit $${maxCost}.`);
    return { dryRun: true, need: need.length, estimate };
  }

  if (!need.length) {
    logger.log('Measured: nothing to do; every answered question already has an up-to-date tag.');
    return { tagged: 0, need: 0 };
  }

  if (!yes) {
    logger.log(`Measured for "${graph.run.name}": ${need.length} question(s) to tag. Estimated cost about $${estimate.toFixed(4)}; limit $${maxCost}.`);
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping. Nothing was tagged.');
      return { stopped: true, reason: 'non-interactive' };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      logger.log('Stopped; nothing was tagged.');
      return { stopped: true, reason: 'declined' };
    }
  }

  // Self-limiting: wrap the model call so this command's own spend is capped at
  // --max-cost, and tell ensureTags to impose no internal limit (the run may long
  // have passed its lifetime budget). compare_tags.json is written per batch, so a
  // limit stop keeps progress and a rerun repeats nothing (Y5).
  let spent = 0;
  const limited = async (cfg, prompt, opts) => {
    if (maxCost != null && spent >= maxCost) throw new BudgetReachedError(spent, maxCost);
    const r = await callModelImpl(cfg, prompt, opts);
    spent += costFor(prices, cfg.model, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheWriteTokens, r.usage.cacheReadTokens) || 0;
    return r;
  };

  let stopped = false;
  try {
    await ensureTags({ graph, config, dir, env, fetchImpl, callModelImpl: limited, now, logger, budget: null, step: 'measured' });
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      stopped = true;
      logger.log(`Measured stopped at its spending limit ($${maxCost}). Re-run "qx measured" to finish, or raise --max-cost.`);
    } else {
      throw err;
    }
  }

  const remaining = needing(readGraph(dir), readCompareTags(dir)).length;
  logger.log(`Measured: ${need.length - remaining} newly tagged; ${remaining} still to do${stopped ? ' (stopped at the limit)' : ''}.`);
  return { tagged: need.length - remaining, need: need.length, remaining, stopped };
}
