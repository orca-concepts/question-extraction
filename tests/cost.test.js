import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { appendUsage } from '../src/usage.js';
import { reportCost, projectCost } from '../src/cost.js';

const silent = { log: () => {}, error: () => {} };

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'qx-cost-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  // Two papers processed, one in-scope paper still to do, one out of scope.
  writeJsonAtomic(runPaths(dir).papers, {
    papers: [
      { id: 'p1', screen: 'in_scope', processed: true },
      { id: 'p2', screen: 'in_scope', processed: true },
      { id: 'p3', screen: 'in_scope', processed: false },
      { id: 'p4', screen: 'out_of_scope', processed: false }
    ]
  });
  const u = runPaths(dir).usage;
  const line = (step, id, cost) => appendUsage(u, { step, id, model: 'm', input_tokens: 1000, output_tokens: 500, cost });
  line('extract', 'p1', 0.1);
  line('place', 'p1', 0.05);
  line('review', 'o1', 0.04);
  line('extract', 'p2', 0.2);
  line('place', 'p2', 0.15);
  line('review', 'o2', 0.04);
  return { base, dir };
}

test('projectCost estimates the remaining in-scope papers from per-paper averages', () => {
  const { base, dir } = setup();
  try {
    const p = projectCost(dir);
    assert.equal(p.remaining, 1); // only p3 is in scope and unprocessed
    assert.equal(p.sampleSize, 2);
    assert.ok(Math.abs(p.avgExtract - 0.15) < 1e-9); // mean(0.1, 0.2)
    assert.ok(Math.abs(p.avgPlace - 0.1) < 1e-9); // mean(0.05, 0.15)
    assert.ok(Math.abs(p.avgReview - 0.04) < 1e-9); // 0.08 total over 2 placed papers
    assert.ok(Math.abs(p.perPaper - 0.29) < 1e-9);
    assert.ok(Math.abs(p.projected - 0.29) < 1e-9); // 1 remaining × 0.29
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('qx cost --project prints the projection block', () => {
  const { base, dir } = setup();
  try {
    const logs = [];
    reportCost({ dir, project: true, logger: { log: (m) => logs.push(m) } });
    const out = logs.join('\n');
    assert.ok(/Projection for 1 remaining in-scope paper/.test(out));
    assert.ok(/estimated per paper: \$0\.2900/.test(out));
    assert.ok(/estimated for the 1 remaining: \$0\.2900/.test(out));
    assert.ok(/grow as the graph grows/.test(out));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('qx cost without --project prints no projection', () => {
  const { base, dir } = setup();
  try {
    const logs = [];
    reportCost({ dir, logger: { log: (m) => logs.push(m) } });
    assert.equal(logs.join('\n').includes('Projection'), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
