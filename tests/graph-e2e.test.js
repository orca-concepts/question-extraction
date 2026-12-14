import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { seedRun } from '../src/seed.js';
import { placeRun } from '../src/place.js';
import { writeReport } from '../src/report.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { PAPERS, STAGE1_P1, STAGE1_P2, mockModel } from './fixtures/graph-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

// Seed, place two fixture papers, and write the report — all with one mocked
// model and no network.
export async function runEndToEnd(dir) {
  initRun({ dir, name: 'run' });
  writeJsonAtomic(runPaths(dir).papers, PAPERS);
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00010.stage1.json'), JSON.stringify(STAGE1_P1));
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00020.stage1.json'), JSON.stringify(STAGE1_P2));
  const model = mockModel();
  await seedRun({ dir, env: ENV, callModelImpl: model, seedText: 'review section text', now: at, logger: silent });
  await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
  return writeReport({ dir, logger: silent });
}

test('end to end: seed, place two papers, and write a report', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-e2e-'));
  const dir = join(base, 'run');
  try {
    const data = await runEndToEnd(dir);

    // report.json metrics.
    assert.equal(data.totals.placed, 2);
    assert.equal(data.totals.in_scope, 2);
    assert.equal(data.metrics.shared_questions.length, 1);
    assert.deepEqual(data.metrics.shared_questions[0].answer_types.sort(), ['direct', 'replication']);
    assert.equal(data.metrics.rejections_by_test.gap_gain, 1);
    // Rejection rates are reported per kind. One goal proposed and rejected
    // ("probing"), one goal accepted ("quality") → 1 of 2; one stated gap
    // accepted, none rejected; no generated gaps.
    assert.deepEqual(data.metrics.rejection_rates.goal, { proposed: 2, rejected: 1, rate: 0.5 });
    assert.equal(data.metrics.rejection_rates.stated_gap.proposed, 1);
    assert.equal(data.metrics.rejection_rates.stated_gap.rejected, 0);
    assert.equal(data.metrics.rejection_rates.generated_gap.proposed, 0);
    // One stated gap, from a paper → full support.
    assert.equal(data.metrics.gap_support, 1);
    assert.equal(data.metrics.stated_open_questions.by_kind.future_work, 1);
    assert.ok(data.totals.cost_total > 0);

    // report.md is present and readable.
    const md = readFileSync(runPaths(dir).reportMd, 'utf8');
    assert.ok(md.startsWith('# Question graph report: run'));
    assert.ok(md.includes('## The question graph'));
    assert.ok(md.includes('## Papers'));
    assert.ok(md.includes('## Proposed goals the reviewer turned down'));
    // A goal rendered in bold, a gap tagged, and a paper link present.
    assert.ok(/\*\*How can a model's activations be decomposed/.test(md));
    assert.ok(md.includes('[gap, stated]'));
    assert.ok(md.includes('https://arxiv.org/abs/2501.00010'));
    // The unplaced question is reported.
    assert.ok(md.includes('feature splitting'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
