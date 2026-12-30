import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { discoverSearch } from '../src/discover.js';
import { ARXIV_HTML_BASE } from '../src/arxiv.js';

// A small committed-safe fixture run (same shape as discovery-e2e).
function setup() {
  const parent = mkdtempSync(join(tmpdir(), 'qx-unified-'));
  const dir = join(parent, 'run');
  initRun({ dir, name: 'disc' });
  const paths = runPaths(dir);
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  config.window = { from: '2025-01-01', to: '2026-12-31' };
  config.search.terms = ['sparse autoencoder'];
  config.search.required_terms = ['transformer', 'neural net'];
  config.search.openalex_fields = [];
  writeJsonAtomic(paths.config, config);

  const graph = createGraph({
    name: 'disc', field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'q', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(graph, { question: 'q2', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const c1 = addClosed(graph, { question: 'c1', parentIds: [o2], answers: [{ paper_id: 'arxiv-2501.00001', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  const c2 = addClosed(graph, { question: 'c2', parentIds: [o2], answers: [{ paper_id: 'arxiv-2501.00002', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  graph.papers = [
    { id: 'arxiv-2501.00001', title: 'SAE paper', link: 'https://arxiv.org/abs/2501.00001', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [c1], placed_seq: 1 },
    { id: 'arxiv-2501.00002', title: 'Weight decomposition', link: 'https://arxiv.org/abs/2501.00002', published: '2025-03-01', screen: 'in_scope', processed: true, closed_question_ids: [c2], placed_seq: 2 }
  ];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  return dir;
}

function bibHtml() {
  return `<article><section class="ltx_bibliography"><ul class="ltx_biblist">
  <li class="ltx_bibitem"><span class="ltx_bibblock">Foo. Earlier SAE work. <a href="https://arxiv.org/abs/2401.11111">arXiv:2401.11111</a>, 2024.</span></li>
  <li class="ltx_bibitem"><span class="ltx_bibblock">Bar. A 2025 preprint. <a href="https://arxiv.org/abs/2505.22222">arXiv:2505.22222</a>, 2025.</span></li>
  </ul></section></article>`;
}
function fakeClients() {
  return {
    arxivClient: {
      request: async (url) => { if (url.startsWith(ARXIV_HTML_BASE)) return bibHtml(); throw new Error('no html'); },
      requestBytes: async () => { throw new Error('no pdf'); }
    },
    s2Client: {
      request: async (path) => {
        if (path.includes('/references')) return { next: null, data: [{ citedPaper: { title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } } }] };
        if (path.includes('/citations')) return { next: null, data: [{ citingPaper: { title: 'Forward citing SAE paper for transformers', publicationDate: '2025-06-01', externalIds: { ArXiv: '2506.33333' } } }] };
        return { data: [] };
      }
    },
    openReviewClient: {
      base: 'https://api2.openreview.net',
      requestJson: async (url) => {
        if (url.includes('/groups')) return { groups: [] };
        if (url.includes('NeurIPS.cc')) return { notes: [{ id: 'nr1', forum: 'nr1', content: { title: { value: 'A NeurIPS sparse autoencoder paper' }, authors: { value: ['Au'] } } }] };
        return { notes: [] };
      }
    },
    aclClient: {
      base: 'https://aclanthology.org',
      requestText: async (url) => (url.includes('/events/acl-2025/') ? '<strong><a href="/2025.acl-long.1/">A sparse autoencoder paper at ACL</a></strong>' : { notOk: true, status: 404 })
    },
    lessWrongClient: {
      base: 'https://www.lesswrong.com/api',
      requestText: async (url) => (url.includes('/tag/') && url.includes('page=0') ? 'Showing posts 1 to 1 of 1\n### [A sparse autoencoder LessWrong post](https://www.lesswrong.com/posts/lw1)\nAu  2025-04-01 10:00:00Z\n- 10 karma' : 'Showing posts 1 to 0 of 0')
    },
    siteClient: {
      requestText: async (url) => {
        if (url.endsWith('/robots.txt')) return 'User-agent: *\nAllow: /';
        return { notOk: true, status: 404 };
      }
    },
    openAlexClient: {
      searchPage: async () => ({ meta: { next_cursor: null }, results: [{ id: 'W9', ids: { arxiv: 'arXiv:2507.44444' }, title: 'Sparse autoencoder scaling in transformers', abstract_inverted_index: { Sparse: [0], autoencoder: [1], transformer: [2] }, publication_date: '2025-07-01', primary_location: {}, locations: [], authorships: [] }] })
    }
  };
}
const quietLogger = { log: () => {}, error: () => {} };
const now = () => new Date('2026-12-28T00:00:00Z');

function keysOf(candidates) {
  return candidates.works.map((w) => w.key).sort();
}

test('step 3: a search with no limits and one with limits higher than the data give the same candidates', async () => {
  const noLimit = await discoverSearch({ dir: setup(), now, logger: quietLogger, skipProbe: true, ...fakeClients() });
  // Limits set well above the fixture's data: every route runs in full.
  const highLimits = { forwardSeeds: 1000, conferences: null, conferencePages: 1000, workshopPages: 1000, lwPosts: 1000, sites: 1000, sitePages: 1000 };
  const limited = await discoverSearch({ dir: setup(), now, logger: quietLogger, skipProbe: true, limits: highLimits, ...fakeClients() });
  assert.deepEqual(keysOf(limited), keysOf(noLimit));
});

test('step 3: the word "sample" appears only in cli.js and the limit-setting file', () => {
  const dir = join(process.cwd(), 'src');
  const files = ['discover.js', ...readdirSync(join(dir, 'discovery')).filter((f) => f.endsWith('.js')).map((f) => join('discovery', f))];
  const offenders = [];
  for (const rel of files) {
    if (rel.endsWith('sample-limits.js')) continue;
    const text = readFileSync(join(dir, rel), 'utf8');
    if (/sample/i.test(text)) offenders.push(rel);
  }
  assert.deepEqual(offenders, [], `"sample" found in: ${offenders.join(', ')}`);
});
