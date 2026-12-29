import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArxivHtmlBibliography, fillTitlesFromS2 } from '../src/discovery/bibliography.js';
import { backwardCandidates, resolvePublished } from '../src/discover.js';
import { topicDecision, flagPossibleDuplicatesIndexed, mergeWorks } from '../src/discovery/merge.js';

// --- A: references without an id are not thrown away -------------------------

test('A: a conference-only paper and a blog post in a bibliography both become candidates', () => {
  const html = `<article><section class="ltx_bibliography"><ul class="ltx_biblist">
    <li class="ltx_bibitem"><span class="ltx_bibblock">A. Author. </span><span class="ltx_bib_title">A conference-only decomposition paper</span><span class="ltx_bibblock">In NeurIPS, 2024.</span></li>
    <li class="ltx_bibitem"><span class="ltx_bibblock">B. Blogger. </span><span class="ltx_bibblock">Towards monosemanticity</span><span class="ltx_bibblock">Transformer Circuits, 2023. <a href="https://transformer-circuits.pub/2023/monosemantic">link</a></span></li>
    </ul></section></article>`;
  const { entries } = parseArxivHtmlBibliography(html);
  assert.equal(entries[0].title, 'A conference-only decomposition paper'); // from ltx_bib_title
  const { works } = backwardCandidates('arxiv-x', entries, []);
  // The conference-only paper (title, no id) and the blog post (title + url) are both candidates.
  assert.ok(works.some((w) => w.title === 'A conference-only decomposition paper' && !w.arxiv_id && !w.doi));
  assert.ok(works.some((w) => /transformer-circuits\.pub/.test((w.urls || [])[0] || '')));
});

test('A: every Semantic Scholar reference is a candidate, even one with no id', () => {
  const { works } = backwardCandidates('arxiv-x', [], [{ title: 'An id-less S2 reference', year: 2024 }]);
  assert.ok(works.some((w) => w.title === 'An id-less S2 reference' && !w.arxiv_id && !w.doi));
});

test('A: one entry carrying several arXiv ids yields one candidate per id', () => {
  const entry = { text: 'Two works 2401.00001 and 2402.00002', title: null, arxiv_ids: ['2401.00001', '2402.00002'], dois: [], urls: [], year: 2024 };
  const { works } = backwardCandidates('arxiv-x', [entry], []);
  assert.ok(works.some((w) => w.arxiv_id === '2401.00001'));
  assert.ok(works.some((w) => w.arxiv_id === '2402.00002'));
});

test('A: a url-only entry is a candidate stored by its URL; an entry with nothing is counted', () => {
  const entries = [
    { text: 'see https://lab.org/x', title: null, arxiv_ids: [], dois: [], urls: ['https://lab.org/x'], year: null },
    { text: '???', title: null, arxiv_ids: [], dois: [], urls: [], year: null }
  ];
  const { works, untitledUnusable } = backwardCandidates('arxiv-x', entries, []);
  assert.ok(works.some((w) => (w.urls || [])[0] === 'https://lab.org/x'));
  assert.equal(untitledUnusable, 1);
});

test('A: fillTitlesFromS2 fills a missing title by the title appearing in the entry text, and attaches ids', () => {
  const entries = [{ text: 'Doe et al. Sparse autoencoders for interpretability. 2024.', title: null, arxiv_ids: [], dois: [], urls: [], year: 2024 }];
  fillTitlesFromS2(entries, [{ title: 'Sparse autoencoders for interpretability', year: 2024, arxivId: '2401.12345' }]);
  assert.equal(entries[0].title, 'Sparse autoencoders for interpretability');
  assert.ok((entries[0].arxiv_ids || []).includes('2401.12345'));
});

// --- B: dates ---------------------------------------------------------------

test('B4: the arXiv id month wins over a later conference date', () => {
  assert.equal(resolvePublished({ arxiv_id: '2401.11111', published: '2025-06-01' }), '2024-01-01');
  assert.equal(resolvePublished({ doi: '10.1/x', published: '2025-06-01' }), '2025-06-01');
});

// --- F1: GPT-2-like works never seed forward citations ----------------------

test('F1: a general ML landmark title does not pass the topic filter', () => {
  const settings = { topicWords: ['sparse autoencoder', 'SAE', 'superposition', 'interpretab'], requiredTerms: ['transformer', 'language model'] };
  assert.equal(topicDecision({}, { title: 'Language models are unsupervised multitask learners' }, settings).pass, false); // GPT-2
  assert.equal(topicDecision({}, { title: 'Attention is all you need' }, settings).pass, false);
});

// --- D4: duplicate flagging is fast -----------------------------------------

test('D4: assembling 30,000 works, 3,000 topic-passing, flags duplicates in under 30 s', () => {
  const adjectives = ['sparse', 'dense', 'linear', 'causal', 'robust', 'scalable', 'efficient', 'faithful', 'modular', 'latent'];
  const nouns = ['autoencoders', 'transcoders', 'crosscoders', 'features', 'circuits', 'neurons', 'manifolds', 'dictionaries', 'probes', 'activations'];
  const works = [];
  for (let i = 0; i < 30000; i++) {
    const a = adjectives[i % adjectives.length];
    const n = nouns[(i >> 3) % nouns.length];
    works.push({ title: `study ${i} on ${a} ${n} in model family ${i % 500}`, topic_pass: i < 3000, status: 'new' });
  }
  const t0 = process.hrtime.bigint();
  flagPossibleDuplicatesIndexed(works, { papersTitles: Array.from({ length: 595 }, (_, i) => `graph paper ${i}`) });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 30000, `took ${ms} ms`);
});

// --- E1: held-out matching across different ids (merge keys) ----------------

test('E1: a work found by arXiv id and listed by DOI merges to one record', () => {
  const merged = mergeWorks([
    { arxiv_id: '2501.00001', doi: '10.1/same', title: 'Same work', routes: ['citations'], found_by: [{ route: 'citations', via: 'p' }] },
    { doi: '10.1/same', title: 'Same work', routes: ['held_out_list'], found_by: [{ route: 'held_out_list', via: 'L' }] }
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual([...merged[0].routes].sort(), ['citations', 'held_out_list']);
});
