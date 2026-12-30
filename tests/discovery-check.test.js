import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph } from '../src/graph.js';
import { discoverCheck } from '../src/discover-check.js';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name) => readFileSync(join(here, 'fixtures', name), 'utf8');

function setup(venues, readSites = []) {
  const parent = mkdtempSync(join(tmpdir(), 'qx-check-'));
  const dir = join(parent, 'run');
  initRun({ dir, name: 'd' });
  const paths = runPaths(dir);
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  config.window = { from: '2025-01-01', to: '2026-12-31' };
  config.search.required_terms = [];
  writeJsonAtomic(paths.config, config);
  const graph = createGraph({ name: 'd', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  graph.papers = [{ id: 'arxiv-2501.00001', title: 'P1', processed: true }];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  const discDir = join(dir, 'discovery');
  mkdirSync(discDir, { recursive: true });
  writeJsonAtomic(join(discDir, 'settings.json'), {
    venues,
    venue_title_keywords: ['interpretab', 'sparse autoencoder', 'SAE', 'monosemantic', 'feature'],
    topic_words: ['sparse autoencoder'],
    ignore_hosts: [],
    read_sites: readSites
  });
  return dir;
}

test('discover check lists venues without opening, counting would-open and failures', async () => {
  const venues = [
    { id: 'COLM', source: 'openreview', years: [2026], virtual_host: 'colm.cc' },
    { id: 'COLM', source: 'accepted_list', lists: [{ year: 2025, url: 'https://colmweb.org/2025/AcceptedPapers.html' }] },
    { id: 'CVF', source: 's2_bulk', venues: ['CVPR', 'ICCV', 'WACV'], from_year: 2025 },
    { id: 'TMLR', source: 'tmlr', url: 'https://jmlr.org/tmlr/papers/', from_year: 2100 } // fixture papers predate 2100 → empty = failure
  ];
  const dir = setup(venues, []);
  const siteClient = {
    requestText: async (url) => {
      if (url.includes('colmweb.org')) return fx('venue-colmweb-accepted.html');
      if (url.includes('/virtual/2026/papers.html')) return fx('venue-colm-virtual.html');
      if (url.includes('jmlr.org')) return fx('venue-tmlr.html');
      if (url.endsWith('/robots.txt')) return 'User-agent: *\nAllow: /';
      return { notOk: true, status: 404 };
    }
  };
  const logs = [];
  const result = await discoverCheck({ dir, logger: { log: (m) => logs.push(String(m)) }, siteClient });

  // COLM accepted list: titles are listed, none opened (title-only).
  const colm = result.rows.find((r) => /COLM 2025 \(accepted/.test(r.name));
  assert.ok(colm.listed >= 3 && colm.would_open === 0, JSON.stringify(colm));
  // COLM virtual: the two interpretability titles would be opened, the generic one not.
  const virt = result.rows.find((r) => /COLM 2026 \(virtual\)/.test(r.name));
  assert.ok(virt.listed === 3 && virt.would_open >= 2, JSON.stringify(virt));
  // CVF goes through Semantic Scholar, which the check does not call — a note, not fetched.
  const cvf = result.rows.find((r) => /Semantic Scholar/.test(r.name));
  assert.ok(cvf && /not fetched/.test(cvf.problem), JSON.stringify(cvf));
  // TMLR with from_year 2100 on earlier fixture papers → empty → a failure row.
  const tmlr = result.rows.find((r) => /TMLR/.test(r.name));
  assert.equal(tmlr.listed, 0);
  assert.ok(tmlr.problem && /empty/.test(tmlr.problem));
  // The total equals the sum of would-open, and the table was printed.
  assert.equal(result.total_open, result.rows.reduce((a, r) => a + r.would_open, 0));
  assert.ok(logs.some((l) => /Total pages a full run would open/.test(l)));
});
