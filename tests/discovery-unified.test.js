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
import { createS2Client } from '../src/semantic-scholar.js';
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

test('part 1: S2 refuses everything then answers — the search finishes, then asks only for the missing', async () => {
  const dir = setup();
  const jsonOf = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });
  const state = { refuse: true };
  const s2Fetch = async (url, init) => {
    if (state.refuse) return jsonOf({ message: 'Too Many Requests' }, 429);
    const u = decodeURIComponent(url);
    const citer = { title: 'A forward citing SAE paper for transformers', externalIds: { ArXiv: '2506.33333' }, publicationDate: '2025-06-01' };
    if (u.includes('/paper/batch')) return jsonOf(JSON.parse(init.body).ids.map((id) => ({ paperId: id, externalIds: {}, citationCount: 1, citations: [citer], referenceCount: 0, references: [] })));
    if (u.includes('/citations')) return jsonOf({ next: null, data: [{ citingPaper: citer }] });
    return jsonOf({ next: null, data: [] });
  };
  const mkS2 = () => createS2Client({ fetchImpl: s2Fetch, now: () => 0, sleep: async () => {}, breakerFails: 2, maxRetries: 0 });
  const base = fakeClients();
  const forwardPresent = () => JSON.parse(readFileSync(join(dir, 'discovery', 'candidates.json'), 'utf8')).works.some((w) => w.key === 'arxiv:2506.33333');

  // Run 1: Semantic Scholar refuses everything. The search still finishes.
  const r1 = await discoverSearch({ dir, now, logger: quietLogger, skipProbe: true, ...base, s2Client: mkS2() });
  assert.ok(r1.s2_still_missing > 0, 'ends noting works still missing');
  // Point 4: the count is persisted to candidates.json.
  assert.ok(JSON.parse(readFileSync(join(dir, 'discovery', 'candidates.json'), 'utf8')).s2_still_missing > 0);
  assert.equal(forwardPresent(), false, 'no forward citation while S2 refused');

  // Run 2: Semantic Scholar answers. Only the still-missing S2 work is asked for.
  state.refuse = false;
  await discoverSearch({ dir, now, logger: quietLogger, skipProbe: true, ...base, s2Client: mkS2() });
  assert.equal(forwardPresent(), true, 'the forward citation arrives on the second run');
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
