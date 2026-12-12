import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  costFor,
  createRunModel,
  readUsageTotal,
  readUsageLines,
  summarizeUsage,
  appendUsage,
  BudgetReachedError
} from '../src/usage.js';

const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10 }
};

function tempUsage() {
  const dir = mkdtempSync(join(tmpdir(), 'qx-usage-'));
  return { dir, path: join(dir, 'usage.jsonl') };
}

test('costFor computes input+output cost per million tokens, null when unpriced', () => {
  // 1,000,000 input @ $2 + 500,000 output @ $10 = $2 + $5 = $7
  assert.equal(costFor(PRICES, 'claude-sonnet-5-5', 1_000_000, 500_000), 7);
  assert.equal(costFor(PRICES, 'unknown-model', 1000, 1000), null);
});

test('createRunModel logs one usage line per call', async () => {
  const { dir, path } = tempUsage();
  try {
    const fakeCall = async () => ({ text: '{}', usage: { inputTokens: 1_000_000, outputTokens: 0 } });
    const runModel = createRunModel({
      usagePath: path,
      prices: PRICES,
      step: 'extract',
      id: 'arxiv-2501.00001',
      maxCostUsd: 60,
      now: () => new Date('2026-12-05T00:00:00Z'),
      callModelImpl: fakeCall
    });
    await runModel({ model: 'claude-sonnet-5-5' }, 'prompt', {});
    const lines = readUsageLines(path);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].step, 'extract');
    assert.equal(lines[0].id, 'arxiv-2501.00001');
    assert.equal(lines[0].model, 'claude-sonnet-5-5');
    assert.equal(lines[0].input_tokens, 1_000_000);
    assert.equal(lines[0].cost, 2);
    assert.equal(readUsageTotal(path), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createRunModel stops at the budget before making the call', async () => {
  const { dir, path } = tempUsage();
  try {
    // Pre-seed usage so the recorded total is already at the limit.
    appendUsage(path, { step: 'extract', model: 'm', input_tokens: 0, output_tokens: 0, cost: 5 });
    let called = false;
    const runModel = createRunModel({
      usagePath: path,
      prices: PRICES,
      step: 'extract',
      maxCostUsd: 5,
      callModelImpl: async () => {
        called = true;
        return { text: '{}', usage: { inputTokens: 0, outputTokens: 0 } };
      }
    });
    await assert.rejects(() => runModel({ model: 'claude-sonnet-5-5' }, 'p', {}), BudgetReachedError);
    assert.equal(called, false, 'the model is never called once the budget is reached');
    // No new line was appended.
    assert.equal(readUsageLines(path).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('summarizeUsage totals by step and by model', async () => {
  const { dir, path } = tempUsage();
  try {
    appendUsage(path, { step: 'screen', model: 'a', input_tokens: 10, output_tokens: 2, cost: 1 });
    appendUsage(path, { step: 'extract', model: 'b', input_tokens: 20, output_tokens: 4, cost: 3 });
    appendUsage(path, { step: 'extract', model: 'b', input_tokens: 5, output_tokens: 1, cost: 2 });
    const s = summarizeUsage(path);
    assert.equal(s.total, 6);
    assert.equal(s.calls, 3);
    assert.equal(s.byStep.extract.cost, 5);
    assert.equal(s.byStep.extract.calls, 2);
    assert.equal(s.byModel.b.input, 25);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
