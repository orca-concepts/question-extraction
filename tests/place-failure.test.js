import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { seedRun } from '../src/seed.js';
import { placeRun } from '../src/place.js';
import { writeReport } from '../src/report.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { PAPERS, STAGE1_P1, STAGE1_P2, mockModel } from './fixtures/graph-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

async function seeded() {
  const base = mkdtempSync(join(tmpdir(), 'qx-fail-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  writeJsonAtomic(runPaths(dir).papers, PAPERS);
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00010.stage1.json'), JSON.stringify(STAGE1_P1));
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00020.stage1.json'), JSON.stringify(STAGE1_P2));
  await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 't', now: at, logger: silent });
  return { base, dir };
}

test("one paper's place call failing twice does not stop the run; the next paper is still placed and the report lists the failure", async () => {
  const { base, dir } = await seeded();
  try {
    // Paper 1's place call returns invalid JSON (so it fails after its retry).
    const failing = mockModel({ failPlaceFor: ['arxiv-2501.00010'] });
    const result = await placeRun({ dir, env: ENV, callModelImpl: failing, now: at, logger: silent });

    assert.equal(result.placed, 1, 'the second paper was still placed');
    assert.equal(result.failed, 1, 'the first paper was recorded as a failure');

    const graph = readGraph(dir);
    const p1 = graph.papers.find((p) => p.id === 'arxiv-2501.00010');
    const p2 = graph.papers.find((p) => p.id === 'arxiv-2501.00020');
    assert.equal(p1.processed, false);
    assert.ok(p1.place_error, 'the failed paper carries a place_error');
    assert.equal(p2.processed, true);

    // Two place attempts (the retry) were logged for the failed paper.
    const usage = readFileSync(runPaths(dir).usage, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(usage.filter((u) => u.step === 'place' && u.id === 'arxiv-2501.00010').length, 2);

    // The report lists the failure.
    const data = writeReport({ dir, logger: silent });
    assert.equal(data.totals.place_failed, 1);
    assert.equal(data.totals.placed, 1);
    const md = readFileSync(runPaths(dir).reportMd, 'utf8');
    assert.ok(md.includes('## Papers that could not be placed'));
    assert.ok(md.includes('Sparse autoencoders recover monosemantic features'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a paper with a place_error is retried and placed on the next invocation', async () => {
  const { base, dir } = await seeded();
  try {
    await placeRun({ dir, env: ENV, callModelImpl: mockModel({ failPlaceFor: ['arxiv-2501.00010'] }), now: at, logger: silent });
    // Next invocation: the model no longer fails, so the retried paper is placed.
    const second = await placeRun({ dir, env: ENV, callModelImpl: mockModel(), now: at, logger: silent });
    assert.equal(second.placed, 1);
    assert.equal(second.failed, 0);

    const graph = readGraph(dir);
    const p1 = graph.papers.find((p) => p.id === 'arxiv-2501.00010');
    assert.equal(p1.processed, true);
    assert.equal(p1.place_error, undefined);
    // No duplicate record for the retried paper.
    assert.equal(graph.papers.filter((p) => p.id === 'arxiv-2501.00010').length, 1);

    const data = writeReport({ dir, logger: silent });
    assert.equal(data.totals.place_failed, 0);
    assert.equal(data.totals.placed, 2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
