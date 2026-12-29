import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abstractAfterHeading, articleOpening, openReviewIdFrom, worthFetching, backwardCandidates, resolvePublished } from '../src/discover.js';
import { parseLessWrongMarkdown, createLessWrongClient, lessWrongPostsBySearch } from '../src/lesswrong.js';
import { createOpenReviewClient, openReviewVenueNotes } from '../src/openreview.js';
import { collectHostCitations, normalizeUrl } from '../src/discovery/hosts.js';
import { mergeWorks } from '../src/discovery/merge.js';
import { evaluateStructure } from '../src/structure-check.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function jsonOf(body) {
  return { ok: true, status: 200, json: async () => body, headers: { get: () => null } };
}
function textOf(body) {
  return { ok: true, status: 200, text: async () => body, headers: { get: () => null } };
}
const noWait = { now: () => 0, sleep: async () => {} };

// --- Item 1: pages and abstracts -------------------------------------------

test('item 1: abstractAfterHeading takes the text after "Abstract", skipping the menu', () => {
  // A conference page: lots of menu first, then an Abstract heading (icml.cc style).
  const html = `<article><nav>Home Schedule Login Sponsors</nav><h2>Sparse Autoencoder Feature Unlearning</h2>
    <h3>Abstract</h3><p>We show that unlearning a feature in a sparse autoencoder is shallow and leaks into monolingual features.</p>
    <h3>OpenReview</h3><a href="https://openreview.net/forum?id=AbC123">reviews</a></article>`;
  const ab = abstractAfterHeading(html);
  assert.ok(ab && /unlearning a feature in a sparse autoencoder is shallow/.test(ab));
  assert.ok(!/Home Schedule Login/.test(ab), 'menu text is not in the abstract');
  assert.equal(abstractAfterHeading('<article><nav>menu</nav><p>no abstract heading here</p></article>'), null);
  assert.equal(openReviewIdFrom(html), 'AbC123');
});

test('item 1: articleOpening keeps the article and drops nav/footer', () => {
  const html = '<html><nav>Menu Home About</nav><article>Towards monosemanticity: we decompose a one-layer model into interpretable features that are monosemantic.</article><footer>© 2025</footer></html>';
  const a = articleOpening(html);
  assert.ok(/Towards monosemanticity/.test(a));
  assert.ok(!/Menu Home About/.test(a));
});

// --- Item 2: LessWrong ------------------------------------------------------

test('item 2: a title with brackets is kept', () => {
  const md = 'Showing posts 1 to 2 of 178\n### [[Linkpost] Interpreting Language Model Parameters](https://www.lesswrong.com/posts/p1/x)\nAuthor  2025-03-01 10:00:00Z\n### [[Summary] Progress Update #1](https://www.lesswrong.com/posts/p2/y)\nAuthor  2025-04-01 10:00:00Z';
  const { total, posts } = parseLessWrongMarkdown(md);
  assert.equal(total, 178);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].title, '[Linkpost] Interpreting Language Model Parameters');
  assert.equal(posts[0].published, '2025-03-01');
});

test('item 2: search results (a bulleted list with relative /api/post urls) are parsed and paged', async () => {
  // The real search format: "## Posts (N total)" and bullets with RELATIVE urls.
  const page0 = '# Search Results: transcoder\n## Posts (3 total)\n- [[Linkpost] Interpreting Language Model Parameters](/api/post/p1) - author: A | karma: 9 | date: 2025-03-01 10:00:00Z\n- [A transcoder result](/api/post/p2) - author: B | date: 2025-05-01 10:00:00Z';
  const page1 = '## Posts (3 total)\n- [A crosscoder study](/api/post/p3) - author: C | date: 2025-06-01 10:00:00Z';
  const fetchImpl = async (url) => (url.includes('page=0') ? textOf(page0) : textOf(page1));
  const client = createLessWrongClient({ fetchImpl, ...noWait });
  const r = await lessWrongPostsBySearch(client, 'transcoder', { pageSize: 2 });
  assert.equal(r.total, 3);
  assert.equal(r.posts.length, 3);
  const linkpost = r.posts.find((p) => p.title === '[Linkpost] Interpreting Language Model Parameters');
  assert.ok(linkpost, 'bracketed title found');
  assert.equal(linkpost.url, 'https://www.lesswrong.com/api/post/p1'); // relative resolved
  assert.equal(linkpost.published, '2025-03-01');
});

// --- Item 3: conferences and workshops -------------------------------------

test('item 3: the strong/weak fetch gate', () => {
  assert.equal(worthFetching('A sparse autoencoder scaling study'), true); // strong
  assert.equal(worthFetching('Feature learning'), false); // one weak word only
  assert.equal(worthFetching('Feature and concept representations'), true); // two weak words
  assert.equal(worthFetching('Usages of memory in planning'), false); // "SAE" must be a whole word
});

test('item 3: an OpenReview note keeps its abstract and date', async () => {
  const note = { id: 'n1', forum: 'n1', cdate: Date.parse('2025-05-20T00:00:00Z'), content: { title: { value: 'A decomposition paper' }, authors: { value: ['A'] }, abstract: { value: 'We decompose activations into sparse features.' } } };
  const fetchImpl = async () => jsonOf({ notes: [note] });
  const client = createOpenReviewClient({ fetchImpl, ...noWait });
  const works = await openReviewVenueNotes(client, 'ICML.cc/2026/Conference', { venueLabel: 'ICML 2026', pageLimit: 50 });
  assert.equal(works[0].abstract, 'We decompose activations into sparse features.');
  assert.equal(works[0].published, '2025-05-20');
});

// --- Item 4: lost checks and work --------------------------------------------

test('item 4: collectHostCitations keeps the URLs so the completeness check can fire', () => {
  const map = collectHostCitations(
    { p1: [{ text: 'lw', urls: ['https://www.lesswrong.com/posts/a'] }], p2: [{ text: 'lw2', urls: ['https://lesswrong.com/posts/b'] }] },
    []
  );
  const rec = map.get('lesswrong.com');
  assert.equal(rec.papers.size, 2);
  assert.ok(rec.entries.every((e) => Array.isArray(e.urls) && e.urls.length));
});

test('item 4: normalizeUrl ignores protocol, www, trailing slash, index.html, query, anchor', () => {
  const a = normalizeUrl('https://www.lab.org/research/x/?utm=1#top');
  assert.equal(a, 'lab.org/research/x');
  assert.equal(normalizeUrl('http://lab.org/research/x/index.html'), 'lab.org/research/x');
});

test('item 4: an entry with several arXiv ids gives no shared title, and the merge does not join them', () => {
  const entry = { text: 'Two works 2401.00001 and 2402.00002', title: 'Some survey section', arxiv_ids: ['2401.00001', '2402.00002'], dois: [], urls: [], year: 2024 };
  const { works } = backwardCandidates('p', [entry], []);
  const a = works.find((w) => w.arxiv_id === '2401.00001');
  const b = works.find((w) => w.arxiv_id === '2402.00002');
  assert.equal(a.title, null);
  assert.equal(b.title, null);
  const merged = mergeWorks([{ arxiv_id: '2401.00001', title: 'Same title', routes: ['a'], found_by: [] }, { arxiv_id: '2402.00002', title: 'Same title', routes: ['b'], found_by: [] }]);
  assert.equal(merged.length, 2, 'different arXiv ids are never merged by title');
});

// --- Item 5: the structure-check rule ---------------------------------------

test('item 5: an answer under a paper-raised question fits (not counted by the rule)', () => {
  const g = createGraph({ name: 'w', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 's' };
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'existing goal', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const original = new Set(g.nodes.map((n) => n.id));
  // A raised question (stated_in_paper) under the existing goal, created by place.
  const raised = addOpen(g, { question: 'a question a paper raised', parentIds: [o2], origin: 'stated_in_paper', rationale: 'raised', review });
  // 10 answers fit under the existing goal; 2 land under the raised question.
  for (let i = 0; i < 10; i++) addClosed(g, { question: `fit ${i}`, parentIds: [o2], answers: [{ paper_id: 'old1', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  for (let i = 0; i < 2; i++) addClosed(g, { question: `raised ans ${i}`, parentIds: [raised], answers: [{ paper_id: 'old2', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  g.papers = [{ id: 'old1', title: 'o1', published: '2024-01-01', processed: true, closed_question_ids: [] }, { id: 'old2', title: 'o2', published: '2024-02-01', processed: true, closed_question_ids: [] }];
  const dir = mkdtempSync(join(tmpdir(), 'qx-sc5-'));
  const res = evaluateStructure({ dir, workGraph: g, originalNodeIds: original, chosenIds: ['old1', 'old2'] });
  // None "did not fit": the raised question's answers fit under an existing goal.
  assert.equal(res.did_not_fit_here, 0, `share ${res.share_here}`);
  assert.equal(res.rule_b, false);
  assert.equal(res.rule_a, false); // the raised question is not a placement-proposed goal
  assert.ok(res.raised_questions.length >= 1, 'raised question listed in the report');
});

test('item 5: a placement-proposed goal near a root with two papers still trips rule (a)', () => {
  const g = createGraph({ name: 'w', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 5 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 's' };
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r', review }, { step: 'seed' });
  const original = new Set(g.nodes.map((n) => n.id));
  const newGoal = addOpen(g, { question: 'a goal placement proposed', parentIds: [o1], origin: 'generated', rationale: 'g', review });
  addClosed(g, { question: 'u1', parentIds: [newGoal], answers: [{ paper_id: 'old1', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  addClosed(g, { question: 'u2', parentIds: [newGoal], answers: [{ paper_id: 'old2', answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }], rationale: 'r' });
  g.papers = [{ id: 'old1', title: 'o1', published: '2024-01-01', processed: true, closed_question_ids: [] }, { id: 'old2', title: 'o2', published: '2024-02-01', processed: true, closed_question_ids: [] }];
  const dir = mkdtempSync(join(tmpdir(), 'qx-sc5b-'));
  const res = evaluateStructure({ dir, workGraph: g, originalNodeIds: original, chosenIds: ['old1', 'old2'] });
  assert.equal(res.rule_a, true);
  assert.equal(res.missing_structure, true);
});
