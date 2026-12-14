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

test('sourcing uses keyword search over OpenAlex and logs per-query counts', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      config: { budgets: { max_sourcing_searches: 20 }, search: { source: 'openalex' } },
      // Give o3 a stated gap so only o2 is underfilled, hence one query.
      build: (g) => g.nodes.push({ id: 'og-o3', kind: 'open', question: 'stated gap under o3', parent_ids: ['o3'], origin: 'stated_in_paper', rationale: 'from a paper', status: 'active', review: { verdict: 'machine_accepted', tests: [], reason: 'r' } })
    });
    const work = (id) => ({
      primary_location: { landing_page_url: `https://arxiv.org/abs/${id}` },
      title: `Work ${id}`,
      publication_date: '2025-06-01',
      abstract_inverted_index: { Word: [0] },
      authorships: []
    });
    const calls = [];
    const client = {
      searchPage: async (filter, opts) => {
        calls.push({ filter, opts });
        // next_cursor present, but keyword mode must not follow it.
        return { results: [work('2501.11111'), work('2501.22222')], meta: { next_cursor: 'DO_NOT_FOLLOW' } };
      }
    };
    const logs = [];
    const res = await sourceRun({
      dir,
      env: ENV,
      client,
      callModelImpl: cannedModel({ queries: () => ({ queries: ['crosscoder feature alignment'] }) }),
      now: at,
      logger: { log: (m) => logs.push(m), error: () => {} }
    });
    // A single keyword page: unquoted filter, relevance sort, page paging.
    assert.equal(calls.length, 1);
    assert.equal(calls[0].opts.page, 1);
    assert.equal(calls[0].opts.sort, 'relevance_score:desc');
    assert.ok(calls[0].filter.includes('title_and_abstract.search:crosscoder feature alignment'));
    assert.equal(calls[0].filter.includes('"'), false);
    // One line per query: query, found, new, pre-filtered.
    assert.ok(logs.some((l) => l === 'Query "crosscoder feature alignment": 2 found, 2 new, 0 pre-filtered.'));
    assert.equal(res.added, 2);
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
