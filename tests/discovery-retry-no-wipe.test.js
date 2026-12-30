import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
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

// The exact failure: the end-of-search Semantic Scholar retry ran route 1 again and,
// with Semantic Scholar refusing and OpenAlex used up, replaced the forward route (36,973
// records) with none. With the fix, (a) saved OpenAlex answers still count, and (b) the
// route caches are unioned, so a refused retry can never wipe what the first pass found.

const quiet = { log: () => {}, error: () => {} };
const now = () => new Date('2026-12-30T00:00:00Z');

function setup() {
  const parent = mkdtempSync(join(tmpdir(), 'qx-nowipe-'));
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

  mkdirSync(join(dir, 'discovery'), { recursive: true });
  writeJsonAtomic(join(dir, 'discovery', 'settings.json'), {
    extra_words: [], venues: [], venue_title_keywords: ['SAE'], held_out_lists: [],
    topic_words: ['sparse autoencoder', 'SAE', 'interpretability'], ignore_hosts: [], skip_hosts: [],
    read_sites: [], lesswrong_tags: [], lesswrong_searches: [], top_cited_before_window: 1
  });
  return dir;
}

function jsonRes(body, status = 200, retryAfter = null) {
  return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: (n) => (n.toLowerCase() === 'retry-after' ? retryAfter : null) } };
}

// Semantic Scholar answers references (backward) but REFUSES all citations (forward),
// every pass — exactly the evening the bug struck.
function makeS2() {
  const fetchImpl = async (url, init) => {
    const u = decodeURIComponent(url);
    if (/citations/.test(u)) return jsonRes({ message: 'Too Many Requests' }, 429, '1');
    if (u.includes('/paper/batch')) {
      const ids = JSON.parse(init.body).ids;
      const wantCitations = /citations/.test(u);
      if (wantCitations) return jsonRes({ message: 'Too Many Requests' }, 429, '1');
      return jsonRes(ids.map((id) => ({ paperId: id, externalIds: {}, referenceCount: 1, references: [{ title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } }] })));
    }
    if (u.includes('/references')) return jsonRes({ next: null, data: [{ citedPaper: { title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } } }] });
    return jsonRes({ next: null, data: [] });
  };
  return createS2Client({ fetchImpl, now: () => 0, sleep: async () => {}, maxRetries: 0, breakerFails: 9999, maxTotalWaitMs: Infinity });
}

// OpenAlex answers forward citations on the FIRST pass, then its allowance runs out.
function makeOpenAlex(state) {
  const fetchImpl = async () => {
    state.oacalls += 1;
    if (state.oacalls > state.oaLimit) return jsonRes({ error: 'rate' }, 429, '49317'); // used up
    return jsonRes({ meta: { next_cursor: null }, results: [{ id: 'W' + state.oacalls, ids: {}, title: 'An OpenAlex forward citer on sparse autoencoders for transformers', abstract_inverted_index: { sparse: [0] }, publication_date: '2025-07-01', primary_location: {}, locations: [], authorships: [] }] });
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
          return `<feed>${ids.map((id) => `<entry><id>http://arxiv.org/abs/${id}</id><title>T ${id}</title><summary>Abstract ${id}</summary></entry>`).join('')}</feed>`;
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

const forwardWorks = (dir) => JSON.parse(readFileSync(join(dir, 'cache', 'discovery', 'routes', 'forward.json'), 'utf8')).works;

test('the Semantic Scholar retry (OpenAlex used up) does not wipe the forward route', async () => {
  const dir = setup();
  const s = { oacalls: 0, oaLimit: 2 }; // OpenAlex answers the first seed (lookup + cites), then runs out
  const r = await discoverSearch({ dir, now, logger: quiet, skipProbe: true, s2Client: makeS2(), openAlexClient: makeOpenAlex(s), ...otherClients() });

  const fwd = forwardWorks(dir);
  assert.ok(fwd.length > 0, 'the forward route kept the OpenAlex citer the first pass found — the retry did not replace it with none');
  assert.ok(fwd.some((w) => /OpenAlex forward citer/.test(w.title || '')), 'the saved OpenAlex forward citation is present');
  assert.ok(r.s2_still_missing > 0, 'Semantic Scholar is still owed (it refused the forward citations)');
  // The run finished and wrote a report.
  assert.ok(r && Array.isArray(r.works));
});

test('a second run with every service refusing keeps the forward route from the first run', async () => {
  const dir = setup();
  const s1 = { oacalls: 0, oaLimit: 1000 };
  await discoverSearch({ dir, now, logger: quiet, skipProbe: true, s2Client: makeS2(), openAlexClient: makeOpenAlex(s1), ...otherClients() });
  const before = forwardWorks(dir).length;
  assert.ok(before > 0, 'the first run populated the forward route from OpenAlex');

  // Second run: Semantic Scholar refuses forward (as before) AND OpenAlex refuses from the
  // very first call. The forward route must not shrink.
  const s2 = { oacalls: 0, oaLimit: 0 };
  await discoverSearch({ dir, now, logger: quiet, skipProbe: true, s2Client: makeS2(), openAlexClient: makeOpenAlex(s2), ...otherClients() });
  const after = forwardWorks(dir).length;
  assert.ok(after >= before, `forward route did not shrink (before ${before}, after ${after})`);
});
