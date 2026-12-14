import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { seedRun } from '../src/seed.js';
import { readConfig, readGraph } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths } from '../src/runs.js';
import { PAPERS, mockModel } from './fixtures/graph-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'qx-seed-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  writeJsonAtomic(runPaths(dir).papers, PAPERS);
  return { base, dir };
}

test('seed creates roots and open questions and writes the shape into config', async () => {
  const { base, dir } = setup();
  try {
    const result = await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 'review section text', now: at, logger: silent });
    assert.equal(result.rootCount, 1);
    assert.equal(result.openCount, 2);

    const graph = readGraph(dir);
    assert.ok(graph);
    const roots = graph.nodes.filter((n) => n.parent_ids.length === 0);
    assert.equal(roots.length, 1);
    assert.equal(roots[0].origin, 'seed_review');
    assert.equal(roots[0].review.verdict, 'machine_accepted');
    assert.equal(graph.nodes.filter((n) => n.kind === 'open').length, 3);

    // Shape: median cited [6,4] = 5 → band 3–8; N=2 in-scope, R=1, F=5 → depth 3.
    const config = readConfig(dir);
    assert.deepEqual(config.shape, { fan_out_min: 3, fan_out_max: 8, max_depth: 3 });
    assert.deepEqual(graph.run.shape, config.shape);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('seed refuses to overwrite an existing graph unless forced', async () => {
  const { base, dir } = setup();
  try {
    await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 't', now: at, logger: silent });
    await assert.rejects(
      () => seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 't', now: at, logger: silent }),
      /already has a graph/
    );
    // With force it succeeds.
    const forced = await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 't', force: true, now: at, logger: silent });
    assert.equal(forced.rootCount, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('seed logs a usage line under the seed step', async () => {
  const { base, dir } = setup();
  try {
    await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 't', now: at, logger: silent });
    const { readUsageLines } = await import('../src/usage.js');
    const lines = readUsageLines(runPaths(dir).usage);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].step, 'seed');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('seed --force re-fetches the seed review text instead of reusing cache/seed.txt', async () => {
  const { base, dir } = setup();
  try {
    const bigBody = 'lorem '.repeat(2000); // keeps the converted text over 8,000 chars
    const makeClient = (marker) => ({
      request: async () =>
        `<html><body><article><section><h2>Seed</h2><p>${marker} ${bigBody}</p></section></article></body></html>`,
      requestBytes: async () => {
        throw new Error('no pdf');
      }
    });
    const seedCache = join(runPaths(dir).cacheDir, 'seed.txt');

    // First seed (no --force) fetches and caches the first version.
    await seedRun({ dir, env: ENV, callModelImpl: mockModel(), client: makeClient('FIRSTVERSION'), now: at, logger: silent });
    assert.ok(readFileSync(seedCache, 'utf8').includes('FIRSTVERSION'));

    // Re-seed with --force and a changed page: the cache must be re-fetched.
    await seedRun({
      dir,
      env: ENV,
      callModelImpl: mockModel(),
      client: makeClient('SECONDVERSION'),
      force: true,
      now: at,
      logger: silent
    });
    const cached = readFileSync(seedCache, 'utf8');
    assert.ok(cached.includes('SECONDVERSION'));
    assert.equal(cached.includes('FIRSTVERSION'), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
