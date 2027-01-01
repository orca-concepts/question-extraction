import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { callModel, providerGone } from './provider.js';
import { QxError } from './errors.js';

// Thrown when a run reaches its cost budget. The CLI catches it and stops
// cleanly, leaving every state file consistent.
export class BudgetReachedError extends QxError {
  constructor(total, limit) {
    super(
      `Cost budget reached: recorded $${total.toFixed(4)} is at or above the ` +
        `max_cost_usd of $${limit}. Stopping cleanly; state is consistent.`
    );
    this.name = 'BudgetReachedError';
    this.total = total;
    this.limit = limit;
  }
}

// Thrown when no further call can succeed (no credit left, a refused key, no
// internet). Without it, each remaining paper would be tried and recorded as failed.
// It is caught wherever the limit is, so a run stops as cleanly and can go on later.
export class ProviderGoneError extends BudgetReachedError {
  constructor(reason) {
    super(0, 0);
    this.name = 'ProviderGoneError';
    this.message = reason;
  }
}

// What stopped an update or a tidy-up, for its closing line.
export function stoppedBy(usagePath, updateNumber, maxCostUsd) {
  return readUpdateTotal(usagePath, updateNumber) >= maxCostUsd ? 'at its spending limit' : 'early, for the reason above';
}

// Cost in USD for one call, or null when the model has no configured price.
// Cached-prompt tokens are priced separately (Phase R6): Anthropic's input_tokens
// excludes them, so the cache-write and cache-read tokens are charged on top. When
// a price omits `cache_write`/`cache_read`, the usual multiples apply: 1.25× the
// input price to write the cache, 0.1× to read it.
export function costFor(prices, model, inputTokens, outputTokens, cacheWriteTokens = 0, cacheReadTokens = 0) {
  const price = prices && prices[model];
  if (!price) return null;
  const inputPrice = price.input ?? 0;
  const writePrice = price.cache_write ?? inputPrice * 1.25;
  const readPrice = price.cache_read ?? inputPrice * 0.1;
  const input = ((inputTokens ?? 0) / 1_000_000) * inputPrice;
  const output = ((outputTokens ?? 0) / 1_000_000) * (price.output ?? 0);
  const cacheWrite = ((cacheWriteTokens ?? 0) / 1_000_000) * writePrice;
  const cacheRead = ((cacheReadTokens ?? 0) / 1_000_000) * readPrice;
  return input + output + cacheWrite + cacheRead;
}

// Read every line of a usage.jsonl file. Missing file means no calls yet.
export function readUsageLines(usagePath) {
  if (!existsSync(usagePath)) return [];
  return readFileSync(usagePath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

// Total recorded cost so far; a null cost (unpriced model) counts as 0.
export function readUsageTotal(usagePath) {
  return readUsageLines(usagePath).reduce((sum, e) => sum + (e.cost ?? 0), 0);
}

// Total recorded cost for one update: the sum over usage lines stamped with that
// update number (Phase R3). Lifetime spending outside the update does not count.
export function readUpdateTotal(usagePath, updateNumber) {
  return readUsageLines(usagePath)
    .filter((e) => e.update === updateNumber)
    .reduce((sum, e) => sum + (e.cost ?? 0), 0);
}

// Resolve the cost budget for a step's model calls. During an update (a `budget`
// carrying an `updateNumber`), the limit is that update's own max_cost and only
// that update's usage lines count (Phase R3); outside one, the run's lifetime
// `budgets.max_cost_usd` applies, as before. Returns the { maxCostUsd, updateNumber }
// pair to pass straight into createRunModel.
export function resolveBudget(config, budget) {
  if (budget && budget.updateNumber != null) {
    return { maxCostUsd: budget.maxCostUsd == null ? null : budget.maxCostUsd, updateNumber: budget.updateNumber };
  }
  const lifetime = config && config.budgets ? config.budgets.max_cost_usd : null;
  return { maxCostUsd: lifetime == null ? null : lifetime, updateNumber: null };
}

// Append one usage line atomically (append is atomic for small writes).
export function appendUsage(usagePath, entry) {
  appendFileSync(usagePath, JSON.stringify(entry) + '\n');
}

// Totals grouped by step and by model, for `qx cost`.
export function summarizeUsage(usagePath) {
  const lines = readUsageLines(usagePath);
  const byStep = {};
  const byModel = {};
  let total = 0;
  let calls = 0;
  for (const e of lines) {
    const cost = e.cost ?? 0;
    total += cost;
    calls += 1;
    const step = byStep[e.step] || (byStep[e.step] = { calls: 0, input: 0, output: 0, cost: 0 });
    step.calls += 1;
    step.input += e.input_tokens ?? 0;
    step.output += e.output_tokens ?? 0;
    step.cost += cost;
    const model = byModel[e.model] || (byModel[e.model] = { calls: 0, input: 0, output: 0, cost: 0 });
    model.calls += 1;
    model.input += e.input_tokens ?? 0;
    model.output += e.output_tokens ?? 0;
    model.cost += cost;
  }
  return { total, calls, byStep, byModel };
}

// Wrap callModel so every call for a run is checked against the budget first,
// then logged to usage.jsonl. The returned function matches callModel's shape,
// so it can be passed to runWithRetry as callModelImpl.
export function createRunModel({
  usagePath,
  prices = {},
  step,
  id = null,
  maxCostUsd = null,
  updateNumber = null,
  now = () => new Date(),
  callModelImpl = callModel
}) {
  return async (config, prompt, opts = {}) => {
    if (maxCostUsd != null) {
      // During an update the limit counts only that update's lines (Phase R3);
      // otherwise the lifetime total applies.
      const total = updateNumber != null ? readUpdateTotal(usagePath, updateNumber) : readUsageTotal(usagePath);
      if (total >= maxCostUsd) {
        throw new BudgetReachedError(total, maxCostUsd);
      }
    }
    // Forward all call options (fetchImpl, cachePrefix, …) unchanged.
    let answer;
    try {
      answer = await callModelImpl(config, prompt, opts);
    } catch (err) {
      const gone = providerGone(err);
      if (gone) throw new ProviderGoneError(gone);
      throw err;
    }
    const { text, usage } = answer;
    const cost = costFor(prices, config.model, usage.inputTokens, usage.outputTokens, usage.cacheWriteTokens, usage.cacheReadTokens);
    const entry = {
      timestamp: now().toISOString(),
      step,
      id,
      model: config.model,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      cost
    };
    // Record cached-prompt tokens when the provider reports them (Phase R6).
    if (usage.cacheWriteTokens != null) entry.cache_write_tokens = usage.cacheWriteTokens;
    if (usage.cacheReadTokens != null) entry.cache_read_tokens = usage.cacheReadTokens;
    // Stamp every line written during an update, so the limit and the report can
    // tell one update's cost from the run's lifetime cost (Phase R3).
    if (updateNumber != null) entry.update = updateNumber;
    appendUsage(usagePath, entry);
    return { text, usage };
  };
}
