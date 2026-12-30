import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph } from '../src/graph.js';
import { discoverSites } from '../src/discover.js';
import { isValidHost } from '../src/discovery/hosts.js';
import { addrOrTitleHasTopic, isCompanySite, companyPathAllowed } from '../src/discovery/route-sites.js';
import { parseArxivHtmlBibliography } from '../src/discovery/bibliography.js';

// ---- Section 2: a host is valid only with a dot and a real ending ----------

test('Section 2: isValidHost rejects mis-split hosts, keeps real ones', () => {
  for (const bad of ['www', 'arxiv', 'openaipublic', 'transformer-', '{https:', '']) assert.equal(isValidHost(bad), false, bad);
  for (const good of ['goodfire.ai', 'colm.cc', 'lab-a.org', 'transformer-circuits.pub', 'alignment.anthropic.com']) assert.equal(isValidHost(good), true, good);
});

test('Section 2: a URL split after a hyphen across a space is repaired', () => {
  // "https://transformer- circuits.pub/2023/x" — the reference broke the host at the
  // hyphen; the reader rejoins it, so the host is transformer-circuits.pub, not "transformer-".
  const html = `<section class="ltx_bibliography"><ul><li class="ltx_bibitem"><span class="ltx_bibblock">Foo. A post. https://transformer- circuits.pub/2023/features/ , 2023.</span></li></ul></section>`;
  const { entries } = parseArxivHtmlBibliography(html);
  const urls = entries.flatMap((e) => e.urls);
  assert.ok(urls.some((u) => /^https:\/\/transformer-circuits\.pub\/2023\/features/.test(u)), urls.join(' | '));
});

// ---- Section 3: addrOrTitleHasTopic — whole phrases, listed single words ----

test('Section 3: a multi-word topic phrase matches only as a whole phrase', () => {
  const tw = ['replacement model', 'natural language autoencoder'];
  // A bare "model" page does NOT pass (the old word-splitting bug).
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/our-new-model', title: 'A new model' }, tw), false);
  // The whole phrase, with a hyphen between the words, passes.
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/the-replacement-model-paper' }, tw), true);
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/x', title: 'A natural language autoencoder' }, tw), true);
});

test('Section 3: "sae"/"saes" match only as whole words', () => {
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/sae-scaling' }, []), true);
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/saes-explained' }, []), true);
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/misael-notes' }, []), false); // "sae" inside a word
});

test('Section 3: a listed single stem word still matches', () => {
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/x', title: 'On monosemantic neurons' }, []), true);
  assert.equal(addrOrTitleHasTopic({ url: 'https://lab.org/interpretability-of-models' }, []), true);
});

test('Section 3: company sites and their allowed paths', () => {
  assert.equal(isCompanySite('anthropic.com'), true);
  assert.equal(isCompanySite('www.openai.com'), true);
  assert.equal(isCompanySite('deepmind.google'), true);
  assert.equal(isCompanySite('lab-a.org'), false);
  assert.equal(companyPathAllowed('https://anthropic.com/research/some-paper'), true);
  assert.equal(companyPathAllowed('https://anthropic.com/news/an-update'), true);
  assert.equal(companyPathAllowed('https://anthropic.com/careers'), false);
  assert.equal(companyPathAllowed('https://anthropic.com/'), false);
});

test('point 2: the alignment research blogs are NOT company sites (their articles are not dropped)', () => {
  // These are research blogs with dated article paths, not the company home site.
  assert.equal(isCompanySite('alignment.anthropic.com'), false);
  assert.equal(isCompanySite('alignment.openai.com'), false);
  // Their article addresses, which the company path rule would otherwise have dropped.
  assert.equal(companyPathAllowed('https://alignment.anthropic.com/2026/neuron-basis-theory/'), false);
  assert.equal(companyPathAllowed('https://alignment.openai.com/sae-latent-attribution/'), false);
  // Because they are not company sites, the path rule never runs on them — their pages
  // are opened like any other read site.
});

// ---- Section 2: `qx discover sites` honours read_sites ----------------------

function setupSites(readSites) {
  const parent = mkdtempSync(join(tmpdir(), 'qx-readsites-'));
  const dir = join(parent, 'run');
  initRun({ dir, name: 'd' });
  const paths = runPaths(dir);
  const graph = createGraph({ name: 'd', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  graph.papers = [
    { id: 'arxiv-2501.00001', title: 'P1', processed: true },
    { id: 'arxiv-2501.00002', title: 'P2', processed: true }
  ];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  const discDir = join(dir, 'discovery');
  mkdirSync(discDir, { recursive: true });
  writeJsonAtomic(join(discDir, 'settings.json'), { ignore_hosts: [], skip_hosts: [], topic_words: [], read_sites: readSites });
  const refsDir = join(dir, 'cache', 'discovery', 'refs');
  mkdirSync(refsDir, { recursive: true });
  const w = (host, path) => ({ text: host, title: null, urls: [`https://${host}${path}`], arxiv_ids: [], dois: [] });
  // lab-a.org cited by 2 (a site by the old rule, but NOT on the read list);
  // goodfire.ai cited by 1 (on the read list → still read).
  writeFileSync(join(refsDir, 'arxiv-2501.00001.json'), JSON.stringify({ usable: true, s2_ok: true, entries: [w('lab-a.org', '/p1'), w('goodfire.ai', '/g1')] }));
  writeFileSync(join(refsDir, 'arxiv-2501.00002.json'), JSON.stringify({ usable: true, s2_ok: true, entries: [w('lab-a.org', '/p2')] }));
  return dir;
}

test('Section 2: read_sites lists only those hosts (even cited once/none) and flags new 2+ hosts', () => {
  const dir = setupSites(['goodfire.ai', 'neelnanda.io']);
  const r = discoverSites({ dir, logger: { log: () => {} } });
  const md = readFileSync(join(dir, 'discovery', 'hosts.md'), 'utf8');
  // Both read_sites hosts appear, read, even though neelnanda.io is cited 0 times and goodfire.ai once.
  assert.ok(/## Sites to read \(2\)/.test(md), md);
  assert.ok(/goodfire\.ai: cited by 1 paper\(s\); read/.test(md), md);
  assert.ok(/neelnanda\.io: cited by 0 paper\(s\); read/.test(md), md);
  // lab-a.org is cited by 2 but not on the read list → flagged as new since the list was made.
  assert.ok(/not on the read list[\s\S]*lab-a\.org: cited by 2/.test(md), md);
  assert.equal(r.new_hosts, 1);
});
