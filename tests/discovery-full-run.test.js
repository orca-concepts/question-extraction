import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { discoverSearch } from '../src/discover.js';
import { createS2Client } from '../src/semantic-scholar.js';
import { createOpenAlexClient } from '../src/openalex.js';
import { ARXIV_HTML_BASE } from '../src/arxiv.js';

// Point 4: the whole search over all four routes in a temp run with made-up services,
// with OpenAlex running out halfway and Semantic Scholar refusing half the time. It must
// finish, write its report (before and after the fill), and list what is missing. Then a
// second run with everything answering asks only for the missing work.

const quiet = { log: () => {}, error: () => {} };
const now = () => new Date('2026-12-30T00:00:00Z');

function setup() {
  const parent = mkdtempSync(join(tmpdir(), 'qx-fullrun-'));
  const dir = join(parent, 'run');
  initRun({ dir, name: 'disc' });
  const paths = runPaths(dir);
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  config.window = { from: '2025-01-01', to: '2026-12-31' };
  config.search.terms = ['sparse autoencoder'];
  config.search.required_terms = ['transformer', 'neural net'];
  config.search.openalex_fields = [];
  writeJsonAtomic(paths.config, config);

  const graph = createGraph({ name: 'disc', field: 'MI', seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'q', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const c1 = addClosed(graph, { question: 'c1', parentIds: [o1], answers: [{ paper_id: 'arxiv-2501.00001', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  graph.papers = [{ id: 'arxiv-2501.00001', title: 'SAE paper', link: 'https://arxiv.org/abs/2501.00001', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [c1], placed_seq: 1 }];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });

  // Settings that exercise all four routes without leaning on live URLs.
  mkdirSync(join(dir, 'discovery'), { recursive: true });
  writeJsonAtomic(join(dir, 'discovery', 'settings.json'), {
    extra_words: ['feature circuits'],
    venues: [{ id: 'CVF', source: 's2_bulk', venues: ['CVPR', 'ICCV', 'WACV'], from_year: 2025 }],
    venue_title_keywords: ['sparse autoencoder', 'interpretab', 'monosemantic', 'SAE'],
    held_out_lists: [],
    topic_words: ['sparse autoencoder', 'SAE', 'interpretability', 'monosemantic'],
    ignore_hosts: [],
    skip_hosts: [],
    read_sites: ['lab-a.org'],
    lesswrong_tags: [],
    lesswrong_searches: [],
    top_cited_before_window: 5
  });
  return dir;
}

function jsonRes(body, status = 200, retryAfter = null) {
  return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: (n) => (n.toLowerCase() === 'retry-after' ? retryAfter : null) } };
}

// A forward citer, published in-window, with no abstract on the citation (so the fill
// must look it up) — present only when Semantic Scholar answers the citations.
const CITER = { title: 'A forward citing SAE paper for transformers', externalIds: { ArXiv: '2506.33333' }, publicationDate: '2025-06-01' };

function makeS2(state) {
  const fetchImpl = async (url, init) => {
    state.s2calls += 1;
    const u = decodeURIComponent(url);
    const forward = /citations/.test(u); // forward-citation batch or paging
    if (/references/.test(u)) state.refFetches += 1; // reference-list request (backward)
    // Run 1 refuses the forward half (citations); the backward half (references) answers.
    if (state.refuseForward && forward) return jsonRes({ message: 'Too Many Requests' }, 429, '1');
    if (u.includes('/paper/batch')) {
      const ids = JSON.parse(init.body).ids;
      const row = (id) => ({ paperId: id, externalIds: {}, citationCount: 1, citations: [CITER], referenceCount: 1, references: [{ title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } }] });
      return jsonRes(ids.map(row));
    }
    if (forward) return jsonRes({ next: null, data: [{ citingPaper: CITER }] });
    if (u.includes('/references')) return jsonRes({ next: null, data: [{ citedPaper: { title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } } }] });
    if (u.includes('/search/bulk')) return jsonRes({ token: null, data: [{ paperId: 'cvf1', title: 'Sparse autoencoders for vision transformers', abstract: 'A vision SAE.', venue: 'CVPR', publicationDate: '2025-05-01', externalIds: {} }] });
    return jsonRes({ next: null, data: [] });
  };
  // maxRetries 0 → a refusal fails fast (no long sleep); breaker stays closed.
  return createS2Client({ fetchImpl, now: () => 0, sleep: async () => {}, maxRetries: 0, breakerFails: 9999, maxTotalWaitMs: Infinity });
}

function makeOpenAlex(state) {
  const fetchImpl = async () => {
    state.oacalls += 1;
    if (state.oacalls > state.oaLimit) return jsonRes({ error: 'rate' }, 429, '49317'); // runs out halfway
    return jsonRes({ meta: { next_cursor: null }, results: [{ id: 'W' + state.oacalls, ids: {}, title: 'An OpenAlex work on sparse autoencoders for transformers', abstract_inverted_index: { sparse: [0], autoencoder: [1] }, publication_date: '2025-07-01', primary_location: {}, locations: [], authorships: [] }] });
  };
  return createOpenAlexClient({ fetchImpl, apiKey: 'k', now: () => 0, sleep: async () => {} });
}

function otherClients() {
  return {
    arxivClient: {
      request: async (url) => {
        if (url.startsWith(ARXIV_HTML_BASE)) return '<section class="ltx_bibliography"><ul><li class="ltx_bibitem"><span class="ltx_bibblock">Foo. Earlier SAE work. <a href="https://arxiv.org/abs/2401.11111">arXiv:2401.11111</a>, 2024.</span></li></ul></section>';
        if (url.includes('id_list')) {
          const ids = new URL(url).searchParams.get('id_list').split(',');
          return `<feed>${ids.map((id) => `<entry><id>http://arxiv.org/abs/${id}</id><title>T ${id}</title><summary>Abstract for ${id}</summary></entry>`).join('')}</feed>`;
        }
        throw new Error('HTTP 404');
      },
      requestBytes: async () => { throw new Error('no pdf'); }
    },
    openReviewClient: { base: 'https://api2.openreview.net', requestJson: async () => ({ notes: [], groups: [] }) },
    aclClient: { base: 'https://aclanthology.org', requestText: async () => ({ notOk: true, status: 404 }) },
    lessWrongClient: { base: 'https://www.lesswrong.com/api', requestText: async () => 'Showing posts 1 to 0 of 0' },
    siteClient: { requestText: async (url) => (url.endsWith('/robots.txt') ? 'User-agent: *\nAllow: /' : { notOk: true, status: 404 }) }
  };
}

test('point 4: all four routes finish with OpenAlex out halfway and Semantic Scholar refusing half; then a clean re-run asks only the missing', async () => {
  const dir = setup();
  const forwardPresent = () => existsSync(join(dir, 'discovery', 'candidates.json')) && JSON.parse(readFileSync(join(dir, 'discovery', 'candidates.json'), 'utf8')).works.some((w) => w.key === 'arxiv:2506.33333');

  // Run 1: Semantic Scholar refuses the forward half, OpenAlex runs out after 3 calls.
  const s1 = { s2calls: 0, refFetches: 0, oacalls: 0, oaLimit: 3, refuseForward: true };
  const r1 = await discoverSearch({ dir, now, logger: quiet, skipProbe: true, s2Client: makeS2(s1), openAlexClient: makeOpenAlex(s1), ...otherClients() });

  assert.ok(r1 && Array.isArray(r1.works), 'run 1 finished with candidates');
  assert.ok(existsSync(join(dir, 'discovery', 'report.md')), 'the report was written');
  assert.ok(existsSync(join(dir, 'discovery', 'candidates.json')), 'candidates.json was written');
  assert.ok(r1.s2_still_missing > 0, 'run 1 lists Semantic Scholar work still missing');
  assert.ok(r1.openalex_exhausted, 'run 1 records OpenAlex running out');
  assert.ok(s1.refFetches > 0, 'run 1 fetched the reference list(s)');

  // Run 2: everything answers, OpenAlex does not run out.
  const s2 = { s2calls: 0, refFetches: 0, oacalls: 0, oaLimit: 100000, refuseForward: false };
  const r2 = await discoverSearch({ dir, now, logger: quiet, skipProbe: true, s2Client: makeS2(s2), openAlexClient: makeOpenAlex(s2), ...otherClients() });

  assert.ok(!r2.openalex_exhausted, 'run 2 did not run out of OpenAlex');
  assert.equal(forwardPresent(), true, 'the forward citation that was missing arrives on the clean run');
  assert.equal(r2.s2_still_missing, 0, 'run 2 leaves nothing missing from Semantic Scholar');
  // Only the missing work is asked for: the backward reference list answered in run 1 is
  // served from the committed cache in run 2, so no reference request is re-sent.
  assert.equal(s2.refFetches, 0, 'run 2 re-sent no reference request (cached); only the missing forward was asked');
});
