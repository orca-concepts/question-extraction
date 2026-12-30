import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph } from '../src/graph.js';
import { discoverSites } from '../src/discover.js';
import { tcBibliography } from '../src/discovery/transformer-circuits.js';
import { addrOrTitleHasTopic } from '../src/discovery/route-sites.js';
import { isIndexPath } from '../src/sites.js';

test('point 1: a Transformer Circuits article with no <d-cite> is marked shared and keeps all entries', async () => {
  const requester = {
    getText: async (url) => {
      if (url.endsWith('/a/')) return { text: '<d-bibliography src="b.bib"></d-bibliography><p>no d-cite anywhere</p>' };
      if (url.endsWith('/b.bib')) return { text: '@article{x,title={One},year={2024}}\n@article{y,title={Two},year={2024}}' };
      return { notOk: true, status: 404 };
    }
  };
  const r = await tcBibliography('https://transformer-circuits.pub/a/', { requester });
  assert.equal(r.shared, true);
  assert.equal(r.entries.length, 2); // the whole shared file kept as candidates
});

test('point 2: addrOrTitleHasTopic matches topic words in the address or title', () => {
  const tw = ['sparse autoencoder'];
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/blog/sparse-autoencoder-scaling' }, tw), true);
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/x', title: 'On monosemantic neurons' }, tw), true);
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/2025/our-new-funding-round', title: 'Company news' }, tw), false);
});

test('point 4: isIndexPath drops front/wiki/tag/section-index pages, keeps articles', () => {
  assert.equal(isIndexPath('https://lab.org/'), true);
  assert.equal(isIndexPath('https://lab.org/about'), true);
  assert.equal(isIndexPath('https://lab.org/blog'), true);
  assert.equal(isIndexPath('https://lab.org/research/'), true);
  assert.equal(isIndexPath('https://www.lesswrong.com/w/superposition'), true);
  assert.equal(isIndexPath('https://lab.org/blog/a-real-post'), false);
  assert.equal(isIndexPath('https://lab.org/2025/some-article'), false);
});

// A run folder with a few saved reference lists in the discovery cache.
function setup() {
  const parent = mkdtempSync(join(tmpdir(), 'qx-sites-'));
  const dir = join(parent, 'run');
  initRun({ dir, name: 'd' });
  const paths = runPaths(dir);
  const graph = createGraph({ name: 'd', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  graph.papers = [
    { id: 'arxiv-2501.00001', title: 'P1', processed: true },
    { id: 'arxiv-2501.00002', title: 'P2', processed: true },
    { id: 'tc-2025-shared', title: 'TC shared', link: 'https://transformer-circuits.pub/2025/x/', processed: true }
  ];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  // settings with a skip_hosts entry
  const discDir = join(dir, 'discovery');
  mkdirSync(discDir, { recursive: true });
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  writeJsonAtomic(join(discDir, 'settings.json'), { ignore_hosts: [], skip_hosts: ['skip-me.org'], topic_words: config.search.terms || [] });
  // refs cache
  const refsDir = join(dir, 'cache', 'discovery', 'refs');
  mkdirSync(refsDir, { recursive: true });
  const w = (host, path) => ({ text: host, title: null, urls: [`https://${host}${path}`], arxiv_ids: [], dois: [] });
  writeFileSync(join(refsDir, 'arxiv-2501.00001.json'), JSON.stringify({ usable: true, s2_ok: true, entries: [w('lab-a.org', '/p1'), w('skip-me.org', '/s1')] }));
  writeFileSync(join(refsDir, 'arxiv-2501.00002.json'), JSON.stringify({ usable: true, s2_ok: true, entries: [w('lab-a.org', '/p2'), w('skip-me.org', '/s2'), w('once.org', '/o1')] }));
  // a SHARED Transformer Circuits list — its hosts must NOT be counted
  writeFileSync(join(refsDir, 'tc-2025-shared.json'), JSON.stringify({ usable: true, s2_ok: true, shared: true, entries: [w('lab-a.org', '/x'), w('microsoft.com', '/y'), w('once.org', '/o1')] }));
  return dir;
}

test('point 3: discover sites lists sites from saved refs, excludes shared and skip_hosts, no requests', () => {
  const dir = setup();
  const out = [];
  const r = discoverSites({ dir, logger: { log: (m) => out.push(String(m)) } });
  const md = readFileSync(join(dir, 'discovery', 'hosts.md'), 'utf8');
  // lab-a.org is cited by 2 real papers -> a site. (The shared TC list is not counted,
  // so microsoft.com does not become a site and lab-a.org's count stays 2.)
  assert.ok(/lab-a\.org: cited by 2/.test(md), md);
  assert.ok(!/microsoft\.com/.test(md), 'shared-list host not counted');
  // skip-me.org is cited by 2 but listed under skip_hosts, not as a site.
  assert.ok(/Skipped by skip_hosts[\s\S]*skip-me\.org/.test(md), md);
  assert.ok(!/## Sites[\s\S]*skip-me\.org[\s\S]*Skipped/.test(md));
  // once.org cited by exactly one (real) paper -> single list.
  assert.ok(/cited by only one paper[\s\S]*once\.org/.test(md), md);
  assert.equal(r.shared_skipped, 1);
});
