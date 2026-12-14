import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { sourceRun } from '../src/source.js';
import { createArxivClient } from '../src/arxiv.js';
import { readPapers, runPaths } from '../src/runs.js';
import { writeFileAtomic } from '../src/atomic.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, 'fixtures');

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

// An arXiv client serving the fixture pages (same as the corpus tests).
function searchClient() {
  return createArxivClient({
    fetchImpl: async (url) => {
      const start = new URL(url).searchParams.get('start');
      const xml = readFileSync(join(fixtures, start === '0' ? 'arxiv-page1.xml' : 'arxiv-page2.xml'), 'utf8');
      return { ok: true, text: async () => xml };
    },
    now: () => 0,
    sleep: async () => {}
  });
}

function temp() {
  const base = mkdtempSync(join(tmpdir(), 'qx-source-'));
  return { base, dir: join(base, 'run') };
}

test('sourcing searches under an underfilled goal and tags new candidates with found_by', async () => {
  const { base, dir } = temp();
  try {
    // o2 has no children, so it is below the fan-out minimum of 2.
    makeRun(dir, { config: { budgets: { max_sourcing_searches: 20 } } });
    const res = await sourceRun({
      dir,
      env: ENV,
      client: searchClient(),
      callModelImpl: cannedModel({ queries: () => ({ queries: ['sparse autoencoder'] }) }),
      now: at,
      logger: silent
    });
    assert.ok(res.added >= 1, 'at least one candidate found');
    const papers = readPapers(dir).papers;
    const sourced = papers.filter((p) => p.found_by === 'o2');
    assert.ok(sourced.length >= 1, 'new candidates carry found_by: o2');
    assert.ok(sourced.every((p) => p.found_by_term === 'sparse autoencoder'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('sourcing stops at the max_sourcing_searches budget', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { config: { budgets: { max_sourcing_searches: 2 } } });
    // Three queries proposed, but only two searches are allowed.
    const res = await sourceRun({
      dir,
      env: ENV,
      client: searchClient(),
      callModelImpl: cannedModel({ queries: () => ({ queries: ['q one', 'q two', 'q three'] }) }),
      now: at,
      logger: silent
    });
    assert.equal(res.searches, 2, 'capped at the budget');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a goal that already has a stated gap is not sourced', async () => {
  const { base, dir } = temp();
  try {
    let calls = 0;
    makeRun(dir, {
      config: { budgets: { max_sourcing_searches: 20 } },
      build: (g) => {
        // Give both goals a stated gap so none are underfilled by the "no stated gap" rule.
        for (const parent of ['o2', 'o3']) {
          g.nodes.push({ id: `og-${parent}`, kind: 'open', question: `stated gap under ${parent}`, parent_ids: [parent], origin: 'stated_in_paper', rationale: 'from a paper', status: 'active', review: { verdict: 'machine_accepted', tests: [], reason: 'r' } });
        }
      }
    });
    const res = await sourceRun({
      dir,
      env: ENV,
      client: searchClient(),
      callModelImpl: cannedModel({ onCall: () => { calls += 1; }, queries: () => ({ queries: ['x'] }) }),
      now: at,
      logger: silent
    });
    assert.equal(res.searches, 0, 'no sourcing when every goal has a stated gap');
    assert.equal(calls, 0, 'no model call made');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
