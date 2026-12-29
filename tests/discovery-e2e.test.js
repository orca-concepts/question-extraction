import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initRun } from '../src/init.js';
import { runPaths, readConfig } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { discoverSearch, discoverScreen } from '../src/discover.js';
import { ARXIV_HTML_BASE } from '../src/arxiv.js';
import { evaluateStructure, rankPreWindowCited } from '../src/structure-check.js';

// A tiny committed-safe fixture run with a structured root and two arXiv papers.
function setup() {
  const parent = mkdtempSync(join(tmpdir(), 'qx-discover-'));
  const dir = join(parent, 'run'); // initRun creates this fresh folder
  initRun({ dir, name: 'disc' });
  const paths = runPaths(dir);
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  config.window = { from: '2025-01-01', to: '2026-12-31' };
  config.search.terms = ['sparse autoencoder'];
  config.search.required_terms = ['transformer', 'neural net'];
  config.search.openalex_fields = [];
  writeJsonAtomic(paths.config, config);

  // Graph: root o1 with two developed sub-goals (o2, o3), each with a closed child
  // from one graph paper — so o1 is a structured root.
  const graph = createGraph({
    name: 'disc',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(graph, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const o3 = addOpen(graph, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const c1 = addClosed(graph, { question: 'Do SAEs recover features in a 1-layer model?', parentIds: [o2], answers: [{ paper_id: 'arxiv-2501.00001', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  const c2 = addClosed(graph, { question: 'Can weights be decomposed sparsely?', parentIds: [o3], answers: [{ paper_id: 'arxiv-2501.00002', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  graph.papers = [
    { id: 'arxiv-2501.00001', title: 'SAE paper', link: 'https://arxiv.org/abs/2501.00001', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [c1], placed_seq: 1, late: false },
    { id: 'arxiv-2501.00002', title: 'Weight decomposition', link: 'https://arxiv.org/abs/2501.00002', published: '2025-03-01', screen: 'in_scope', processed: true, closed_question_ids: [c2], placed_seq: 2, late: false }
  ];
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  return { dir, paths };
}

// Fake clients: each returns minimal valid shapes for the routes.
function bibHtml() {
  return `<article><section class="ltx_bibliography"><ul class="ltx_biblist">
  <li class="ltx_bibitem"><span class="ltx_bibblock">Foo. Earlier SAE work. <a href="https://arxiv.org/abs/2401.11111">arXiv:2401.11111</a>, 2024.</span></li>
  <li class="ltx_bibitem"><span class="ltx_bibblock">Zed. An even older preprint with no abstract online. <a href="https://arxiv.org/abs/2312.00000">arXiv:2312.00000</a>, 2023.</span></li>
  <li class="ltx_bibitem"><span class="ltx_bibblock">Bar. A 2025 preprint. <a href="https://arxiv.org/abs/2505.22222">arXiv:2505.22222</a>, 2025.</span></li>
  <li class="ltx_bibitem"><span class="ltx_bibblock">Baz. A lab blog post. <a href="https://decode-lab.org/blog/x">link</a>, 2025.</span></li>
  <li class="ltx_bibitem"><span class="ltx_bibblock">Qux. A forum post. <a href="https://www.lesswrong.com/posts/abc">link</a>, 2025.</span></li>
  </ul></section></article>`;
}
function fakeClients() {
  const arxivClient = {
    request: async (url) => {
      if (url.startsWith(ARXIV_HTML_BASE)) return bibHtml();
      throw new Error('no html');
    },
    requestBytes: async () => {
      throw new Error('no pdf');
    }
  };
  const s2Client = {
    request: async (path) => {
      if (path.includes('/references')) return { next: null, data: [{ citedPaper: { title: 'Earlier SAE work', year: 2024, externalIds: { ArXiv: '2401.11111' } } }] };
      if (path.includes('/citations')) return { next: null, data: [{ citingPaper: { title: 'Forward citing SAE paper for transformers', publicationDate: '2025-06-01', externalIds: { ArXiv: '2506.33333' } } }] };
      return { data: [] };
    }
  };
  const openReviewClient = {
    base: 'https://api2.openreview.net',
    requestJson: async (url) => {
      if (url.includes('/groups')) return { groups: [] };
      if (url.includes('NeurIPS.cc%2F2025') || url.includes('NeurIPS.cc/2025')) return { notes: [{ id: 'nr1', forum: 'nr1', content: { title: { value: 'A NeurIPS 2025 sparse autoencoder paper' }, authors: { value: ['Au'] } } }] };
      return { notes: [] };
    }
  };
  const aclClient = {
    base: 'https://aclanthology.org',
    requestText: async (url) => {
      if (url.includes('/events/acl-2025/')) return '<strong><a href="/2025.acl-long.1/">A decomposition paper at ACL</a></strong>';
      return { notOk: true, status: 404 };
    }
  };
  const lessWrongClient = {
    base: 'https://www.lesswrong.com/api',
    requestText: async (url) => {
      if (url.includes('/tag/') && url.includes('page=0')) return 'Showing posts 1 to 1 of 1\n### [A LessWrong post on sparse autoencoders](https://www.lesswrong.com/posts/lw1)\nAu Thor  2025-04-01 10:00:00Z\n- 10 karma';
      return 'Showing posts 1 to 0 of 0';
    }
  };
  const siteClient = {
    requestText: async (url) => {
      if (url.endsWith('/robots.txt')) return 'User-agent: *\nAllow: /';
      if (url.includes('decode-lab.org')) return '<a href="/papers/2025/new-decomposition">A new decomposition paper</a>';
      return { notOk: true, status: 404 };
    }
  };
  // OpenAlex: one in-window arXiv work with a topic-word title (used by route 2 and 4).
  const openAlexClient = {
    searchPage: async () => ({
      meta: { next_cursor: null },
      results: [
        { id: 'W9', ids: { arxiv: 'arXiv:2507.44444' }, title: 'Sparse autoencoder scaling in transformers', abstract_inverted_index: { Sparse: [0], autoencoder: [1], transformer: [2] }, publication_date: '2025-07-01', primary_location: {}, locations: [], authorships: [] }
      ]
    })
  };
  return { arxivClient, s2Client, openReviewClient, aclClient, lessWrongClient, siteClient, openAlexClient };
}

const logs = () => {
  const out = [];
  return { logger: { log: (m) => out.push(String(m)), error: (m) => out.push(String(m)) }, out };
};

test('discover screen --dry-run before search stops with a clear message', async () => {
  const { dir } = setup();
  const { logger, out } = logs();
  const r = await discoverScreen({ dir, dryRun: true, logger, callModelImpl: async () => ({ text: '{}', usage: {} }) });
  assert.equal(r.stopped, true);
  assert.ok(out.join('\n').includes('Run "qx discover search" first'));
});

test('discover search runs all four routes, builds candidates and a report', async () => {
  const { dir, paths } = setup();
  const { logger } = logs();
  const now = () => new Date('2026-12-28T00:00:00Z');
  const candidates = await discoverSearch({ dir, now, logger, skipProbe: true, ...fakeClients() });

  // Forwards found the citing SAE paper (topic-passing); venues/words found the
  // OpenAlex + NeurIPS/ACL works; the pre-window work is held_out_of_date.
  const byKey = new Map(candidates.works.map((w) => [w.key, w]));
  assert.ok(byKey.has('arxiv:2506.33333'), 'forward citing paper present');
  assert.ok(byKey.has('arxiv:2401.11111'), 'pre-window work present (held_out_of_date)');
  assert.equal(byKey.get('arxiv:2401.11111').status, 'held_out_of_date');
  assert.ok([...byKey.values()].some((w) => (w.found_by || []).some((f) => f.route === 'venues')), 'a venue work present');
  // The 2025 preprint with no text is NOT thrown away — it is kept in the set-aside
  // cache (it just cannot pass the topic filter without an abstract).
  const setAside = JSON.parse(readFileSync(join(dir, 'cache', 'discovery', 'set-aside.json'), 'utf8')).works;
  assert.ok(setAside.some((w) => w.key === 'arxiv:2505.22222'), '2505.22222 kept in the set-aside cache');
  assert.ok(candidates.set_aside_counts && Object.keys(candidates.set_aside_counts).length, 'set-aside counts committed');

  const report = readFileSync(join(dir, 'discovery', 'report.md'), 'utf8');
  assert.ok(report.includes('# What the search misses'));
  assert.ok(report.includes('Semantic Scholar'));
  assert.ok(report.includes('Test against the held-out lists'));
  assert.ok(report.includes('Held-out recall (in scope)'));

  // No abstract text is committed into candidates.json.
  const raw = readFileSync(join(dir, 'discovery', 'candidates.json'), 'utf8');
  assert.ok(!raw.includes('"abstract"'), 'candidates.json carries no abstract field');
  assert.ok(!raw.includes('abstract_inverted_index'));

  return candidates;
});

test('discover screen with a mock model screens the in-scope works', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  await discoverSearch({ dir, now, logger: logs().logger, skipProbe: true, ...fakeClients() });
  // A mock screen model: everything in scope.
  const callModelImpl = async () => ({ text: JSON.stringify({ in_scope: true, reason: 'a decomposition paper' }), usage: { inputTokens: 10, outputTokens: 5 } });
  const config = readConfig(dir);
  // give it a price so cost is defined
  const { logger, out } = logs();
  const r = await discoverScreen({ dir, yes: true, callModelImpl, logger, env: { QX_PROVIDER: 'anthropic', QX_MODEL: config.models.screen, ANTHROPIC_API_KEY: 'x' } });
  assert.ok(r.screened >= 1, `screened ${r.screened}`);
  const candidates = JSON.parse(readFileSync(join(dir, 'discovery', 'candidates.json'), 'utf8'));
  assert.ok(candidates.works.some((w) => w.screen === 'in_scope'));
  assert.ok(out.join('\n').includes('screened'));
});

// --- structure-check units: ranking and the rule --------------------------

test('rankPreWindowCited: versions joined, earlier arXiv-id month wins, in-graph excluded', () => {
  const refsByPaper = {
    p1: [
      { arxiv_ids: ['2401.11111v2'], dois: [], title: 'Old A', year: 2025 }, // 2024 by id month, despite year 2025
      { arxiv_ids: ['2312.55555'], dois: [], title: 'Old B', year: 2023 },
      { arxiv_ids: ['2501.99999'], dois: [], title: 'In graph', year: 2025 }
    ],
    p2: [
      { arxiv_ids: ['2401.11111'], dois: [], title: 'Old A', year: 2024 } // same work, counted once per paper
    ]
  };
  const ranked = rankPreWindowCited(refsByPaper, { windowFrom: '2025-01-01', inGraphArxiv: new Set(['2501.99999']) });
  const a = ranked.find((r) => r.arxiv_id === '2401.11111');
  assert.equal(a.count, 2); // cited by both papers, versions joined
  assert.equal(a.published, '2024-01-01'); // earlier id month wins over the 2025 entry year
  assert.ok(!ranked.some((r) => r.arxiv_id === '2501.99999')); // in-graph excluded
  assert.ok(ranked.some((r) => r.arxiv_id === '2312.55555'));
});

// Build a tiny work graph to exercise both halves of the rule.
function workGraphWith({ newGoalDepth2WithTwoPapers = false, didNotFitCount = 0, totalAnswered = 4 } = {}) {
  const g = createGraph({ name: 'w', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'existing sub', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const originalNodeIds = new Set(g.nodes.map((n) => n.id));
  const chosenIds = ['old1', 'old2'];
  // Answered questions that fit under the existing sub-goal o2.
  const fit = totalAnswered - didNotFitCount;
  for (let i = 0; i < fit; i++) addClosed(g, { question: `fit ${i}`, parentIds: [o2], answers: [{ paper_id: i % 2 ? 'old2' : 'old1', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  // Optionally a NEW goal within two levels of the root holding ≥2 older papers.
  if (newGoalDepth2WithTwoPapers) {
    const n = addOpen(g, { question: 'new goal', parentIds: [o1], origin: 'generated', rationale: 'g', review });
    addClosed(g, { question: 'under new 1', parentIds: [n], answers: [{ paper_id: 'old1', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
    addClosed(g, { question: 'under new 2', parentIds: [n], answers: [{ paper_id: 'old2', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  } else {
    // "did not fit" answers placed under a new goal that holds only one paper, to
    // raise the share without triggering rule (a).
    for (let i = 0; i < didNotFitCount; i++) {
      const n = addOpen(g, { question: `thin new ${i}`, parentIds: [o1], origin: 'generated', rationale: 'g', review });
      addClosed(g, { question: `dnf ${i}`, parentIds: [n], answers: [{ paper_id: 'old1', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
    }
  }
  g.papers = [
    { id: 'old1', title: 'Old one', published: '2024-01-01', screen: 'in_scope', processed: true, closed_question_ids: [] },
    { id: 'old2', title: 'Old two', published: '2024-02-01', screen: 'in_scope', processed: true, closed_question_ids: [] }
  ];
  return { g, originalNodeIds, chosenIds };
}

test('evaluateStructure rule (a): a new goal near a root with two older papers => missing', () => {
  const { g, originalNodeIds, chosenIds } = workGraphWith({ newGoalDepth2WithTwoPapers: true });
  // No first update available in this tmp dir, so first-update share is null and only
  // rule (a) can fire.
  const dir = mkdtempSync(join(tmpdir(), 'qx-sc-'));
  const res = evaluateStructure({ dir, workGraph: g, originalNodeIds, chosenIds });
  assert.equal(res.rule_a, true);
  assert.equal(res.missing_structure, true);
});

// --- structure-check pipeline (with mocks) --------------------------------

import { structureCheck } from '../src/structure-check.js';
import { createHash } from 'node:crypto';
import { readFileSync as rf } from 'node:fs';

function atomFor(id, { abstract } = {}) {
  return `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <opensearch:totalResults xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/">1</opensearch:totalResults>
  <entry><id>http://arxiv.org/abs/${id}</id><title>Older paper ${id}</title>
  <summary>${abstract || ''}</summary><published>2024-01-05T00:00:00Z</published>
  <author><name>Au Thor</name></author>
  <arxiv:primary_category term="cs.LG"/></entry></feed>`;
}

function structureFakes() {
  const arxivClient = {
    request: async (url) => {
      if (url.includes('id_list=2401.11111')) return atomFor('2401.11111', { abstract: 'We study sparse autoencoders in transformers and recover features.' });
      if (url.includes('id_list=2312.00000')) return atomFor('2312.00000', { abstract: '' }); // no abstract → unreadable
      throw new Error('no html/pdf'); // HTML and PDF both fail → abstract fallback in corpusFetch
    },
    requestBytes: async () => {
      throw new Error('no pdf');
    }
  };
  const env = { QX_PROVIDER: 'anthropic', QX_MODEL: 'claude-sonnet-5-5', ANTHROPIC_API_KEY: 'x' };
  const callModelImpl = async (_config, prompt) => {
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'decomposition' }), usage };
    if (prompt.includes('# Stage 1')) {
      return {
        text: JSON.stringify({
          goal_link: 'explicit',
          stated_motivation: { statement: 'Whether SAEs recover features.', cites_seed_review: false },
          questions: [{ question: 'Do sparse autoencoders recover features in a small transformer?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
          stated_open_questions: []
        }),
        usage
      };
    }
    if (prompt.includes('# Verify')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
    if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'a decomposition result', relation: 'shows one route works' }] }), usage };
    throw new Error(`unexpected prompt: ${prompt.slice(0, 30)}`);
  };
  return { arxivClient, env, callModelImpl };
}

test('structure-check before discover search stops with a clear message', async () => {
  const { dir } = setup();
  const { logger, out } = logs();
  const r = await structureCheck({ dir, dryRun: true, logger });
  assert.equal(r.stopped, true);
  assert.ok(out.join('\n').includes('Run "qx discover search" first'));
});

test('structure-check runs the pipeline on a copy, leaves the real files unchanged, and replaces an unreadable paper', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  await discoverSearch({ dir, now, logger: logs().logger, skipProbe: true, ...fakeClients() });

  const graphPath = join(dir, 'graph.json');
  const beforeHash = createHash('sha256').update(rf(graphPath)).digest('hex');

  const { arxivClient, env, callModelImpl } = structureFakes();
  const { logger } = logs();
  const res = await structureCheck({ dir, env, yes: true, arxivClient, callModelImpl, now, logger });

  // The unreadable 2312.00000 was named and skipped; 2401.11111 was chosen and placed.
  assert.ok(res.unreadable.some((u) => u.arxiv_id === '2312.00000'));
  assert.ok(res.chosen.some((c) => c.id === 'arxiv-2401.11111'));
  // The real graph.json is byte-for-byte unchanged.
  const afterHash = createHash('sha256').update(rf(graphPath)).digest('hex');
  assert.equal(afterHash, beforeHash);
  assert.equal(res.untouched_real_files, true);
  // A report and result were written.
  assert.ok(existsSync(join(dir, 'structure-check', 'report.md')));
  const report = rf(join(dir, 'structure-check', 'report.md'), 'utf8');
  assert.ok(report.includes('# Structure check'));
  assert.ok(report.includes('did not fit'));
});

import { discoverProbe } from '../src/discover.js';

const SCREEN_ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'claude-sonnet-5-5', ANTHROPIC_API_KEY: 'x' };
function readCand(dir) {
  return JSON.parse(rf(join(dir, 'discovery', 'candidates.json'), 'utf8'));
}

test('D1: a second screen pays for nothing already judged', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  await discoverSearch({ dir, now, logger: logs().logger, skipProbe: true, ...fakeClients() });
  let calls = 0;
  const model = async () => {
    calls += 1;
    return { text: JSON.stringify({ in_scope: true, reason: 'x' }), usage: { inputTokens: 10, outputTokens: 5 } };
  };
  const r1 = await discoverScreen({ dir, yes: true, callModelImpl: model, logger: logs().logger, env: SCREEN_ENV });
  const after1 = calls;
  assert.ok(r1.screened >= 1);
  const r2 = await discoverScreen({ dir, yes: true, callModelImpl: model, logger: logs().logger, env: SCREEN_ENV });
  assert.equal(r2.screened, 0);
  assert.equal(calls, after1, 'no second payment');
});

test('D2: --only words keeps the other routes (assembled from their caches)', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  await discoverSearch({ dir, now, logger: logs().logger, skipProbe: true, ...fakeClients() });
  const venueBefore = readCand(dir).works.filter((w) => (w.found_by || []).some((f) => f.route === 'venues')).length;
  assert.ok(venueBefore > 0);
  await discoverSearch({ dir, now, only: 'words', logger: logs().logger, skipProbe: true, ...fakeClients() });
  const venueAfter = readCand(dir).works.filter((w) => (w.found_by || []).some((f) => f.route === 'venues')).length;
  assert.equal(venueAfter, venueBefore, 'venue works survive an --only words rerun');
});

test('H: discover search stops when arXiv fails the probe', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  const fakes = fakeClients();
  fakes.arxivClient = { request: async () => { throw new Error('arXiv down'); }, requestBytes: async () => { throw new Error('down'); } };
  const r = await discoverSearch({ dir, now, logger: logs().logger, ...fakes }); // probe runs
  assert.equal(r.stopped, true);
  assert.equal(r.reason, 'probe-critical-failed');
});

test('H: discover probe prints ok/failed for each service', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  const { out, logger } = logs();
  const probe = await discoverProbe({ dir, now, logger, ...fakeClients() });
  assert.equal(probe.critical.arxiv, true);
  assert.equal(probe.critical.s2, true);
  const text = out.join('\n');
  assert.ok(/arXiv HTML/.test(text));
  assert.ok(/Semantic Scholar/.test(text));
  assert.ok(/LessWrong/.test(text));
});

test('G6: a cost-limit stop during the structure check is reported unfinished, not a result', async () => {
  const { dir } = setup();
  const now = () => new Date('2026-12-28T00:00:00Z');
  await discoverSearch({ dir, now, logger: logs().logger, skipProbe: true, ...fakeClients() });
  const { arxivClient, env, callModelImpl } = structureFakes();
  const res = await structureCheck({ dir, env, yes: true, maxCost: 0, arxivClient, callModelImpl, now, logger: logs().logger });
  assert.equal(res.stopped, true);
  assert.ok(/cost-limit/.test(res.reason), res.reason);
});

test('evaluateStructure rule (b): the 10% "did not fit" rule, just under and just over', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-sc-')); // no updates/001 → comparison is null, not a threshold
  // Just under: 1 of 20 did not fit = 5% (not > 10%).
  const under = workGraphWith({ didNotFitCount: 1, totalAnswered: 20 });
  const rUnder = evaluateStructure({ dir, workGraph: under.g, originalNodeIds: under.originalNodeIds, chosenIds: under.chosenIds });
  assert.ok(Math.abs(rUnder.share_here - 0.05) < 1e-9, `share ${rUnder.share_here}`);
  assert.equal(rUnder.rule_b, false);
  // Just over: 3 of 20 = 15% (> 10%).
  const over = workGraphWith({ didNotFitCount: 3, totalAnswered: 20 });
  const rOver = evaluateStructure({ dir, workGraph: over.g, originalNodeIds: over.originalNodeIds, chosenIds: over.chosenIds });
  assert.ok(Math.abs(rOver.share_here - 0.15) < 1e-9, `share ${rOver.share_here}`);
  assert.equal(rOver.rule_b, true);
  assert.equal(rOver.missing_structure, true);
  // The first-update comparison is reported but is not a threshold.
  assert.ok('first_update_comparison' in rUnder);
});
