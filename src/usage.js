import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { callModel } from './provider.js';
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

// Cost in USD for one call, or null when the model has no configured price.
export function costFor(prices, model, inputTokens, outputTokens) {
  const price = prices && prices[model];
  if (!price) return null;
  const input = ((inputTokens ?? 0) / 1_000_000) * (price.input ?? 0);
  const output = ((outputTokens ?? 0) / 1_000_000) * (price.output ?? 0);
  return input + output;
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
  now = () => new Date(),
  callModelImpl = callModel
}) {
  return async (config, prompt, { fetchImpl } = {}) => {
    if (maxCostUsd != null) {
      const total = readUsageTotal(usagePath);
      if (total >= maxCostUsd) {
        throw new BudgetReachedError(total, maxCostUsd);
      }
    }
    const { text, usage } = await callModelImpl(config, prompt, { fetchImpl });
    const cost = costFor(prices, config.model, usage.inputTokens, usage.outputTokens);
    appendUsage(usagePath, {
      timestamp: now().toISOString(),
      step,
      id,
      model: config.model,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      cost
    });
    return { text, usage };
  };
}
