import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArxivHtmlBibliography,
  parsePdfReferences,
  fillTitlesFromS2
} from '../src/discovery/bibliography.js';
import {
  mergeWorks,
  flagPossibleDuplicates,
  titleOverlap,
  normalizeTitle,
  buildKnownIndex,
  workStatus,
  topicDecision
} from '../src/discovery/merge.js';
import { chapman, captureRecapture, routeOverlaps } from '../src/discovery/estimate.js';
import { hostOf, isIgnoredHost, collectHostCitations, classifySites } from '../src/discovery/hosts.js';
import { suggestWords } from '../src/discovery/words.js';

// --- Route 1: bibliography parsing ---------------------------------------

const LAYOUT_A = `
<article><section class="ltx_bibliography"><h2 class="ltx_title">References</h2>
<ul class="ltx_biblist">
<li class="ltx_bibitem" id="bib.bib1"><span class="ltx_bibblock">Jane Doe, John Smith. </span>
<span class="ltx_bibblock">Sparse autoencoders for interpretability. </span>
<span class="ltx_bibblock">arXiv preprint <a href="https://arxiv.org/abs/2401.12345" class="ltx_ref ltx_url">arXiv:2401.12345</a>, 2024.</span></li>
<li class="ltx_bibitem" id="bib.bib2"><span class="ltx_bibblock">A. Researcher. </span>
<span class="ltx_bibblock">A method paper. </span>
<span class="ltx_bibblock">In NeurIPS, 2023. <a href="https://doi.org/10.1109/ABC.2023.456">doi</a></span></li>
</ul></section></article>`;

// A different real layout: numbered tag spans and a bare URL in text.
const LAYOUT_B = `
<div class="ltx_bibliography"><h2>References</h2>
<ol class="ltx_biblist">
<li class="ltx_bibitem"><span class="ltx_tag ltx_tag_bibitem">[1]</span> B. Author. Transcoders are better. 2025. https://openreview.net/forum?id=ABC123 .</li>
<li class="ltx_bibitem"><span class="ltx_tag ltx_tag_bibitem">[2]</span> C. Author. Old work. hep-th/9901001, 1999.</li>
</ol></div>`;

test('bibliography: layout A reads entries, arXiv id, DOI and year', () => {
  const { usable, entries } = parseArxivHtmlBibliography(LAYOUT_A);
  assert.equal(usable, true);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0].arxiv_ids, ['2401.12345']);
  assert.equal(entries[0].year, 2024);
  assert.ok(entries[0].urls.includes('https://arxiv.org/abs/2401.12345'));
  assert.ok(entries[1].dois.includes('10.1109/abc.2023.456'));
});

test('bibliography: layout B reads numbered entries, URLs and old-style arXiv id', () => {
  const { usable, entries } = parseArxivHtmlBibliography(LAYOUT_B);
  assert.equal(usable, true);
  assert.equal(entries.length, 2);
  assert.ok(entries[0].urls.some((u) => u.includes('openreview.net/forum?id=ABC123')));
  assert.equal(entries[0].year, 2025);
  assert.ok(entries[1].arxiv_ids.includes('hep-th/9901001'));
});

test('bibliography: no bibliography element is not usable', () => {
  const { usable, entries } = parseArxivHtmlBibliography('<article><p>no refs</p></article>');
  assert.equal(usable, false);
  assert.equal(entries.length, 0);
});

test('bibliography: PDF fallback reads from the last references heading to the end', () => {
  const text = [
    'Title',
    '1 Introduction',
    'We discuss References in the table of contents but not here.',
    'Body text ...',
    'References',
    '[1] Foo Bar. Something useful. arXiv:2301.00001, 2023.',
    '[2] Baz Qux. Another thing. https://example.com/paper, 2022.'
  ].join('\n');
  const { usable, entries } = parsePdfReferences(text);
  assert.equal(usable, true);
  assert.equal(entries.length, 2);
  assert.ok(entries[0].arxiv_ids.includes('2301.00001'));
  assert.equal(entries[0].year, 2023);
  assert.ok(entries[1].urls.includes('https://example.com/paper'));
});

test('bibliography: fillTitlesFromS2 fills a missing title by matching arXiv id', () => {
  const entries = [{ text: 'x', arxiv_ids: ['2401.12345'], dois: [], urls: [], year: null }];
  fillTitlesFromS2(entries, [{ title: 'Sparse autoencoders for interpretability', year: 2024, arxivId: '2401.12345v2' }]);
  assert.equal(entries[0].title, 'Sparse autoencoders for interpretability');
  assert.equal(entries[0].year, 2024);
});

// --- V6: merge, status, topic filter -------------------------------------

test('merge: same work by each key becomes one record, keeping both links', () => {
  const works = [
    { arxiv_id: '2501.00001', title: 'A', url: 'https://arxiv.org/abs/2501.00001', routes: ['citations'] },
    { arxiv_id: '2501.00001v3', title: 'A conference version', url: 'https://openreview.net/forum?id=X', openreview_id: 'X', routes: ['venues'] },
    { doi: '10.1/x', title: 'B', routes: ['words'] },
    { doi: '10.1/X', title: 'B again', routes: ['sites'] },
    { openreview_id: 'Z', title: 'C', routes: ['venues'] },
    { openreview_id: 'Z', title: 'C2', routes: ['citations'] },
    { title: 'Exactly The Same Title', routes: ['sites'] },
    { title: 'exactly the same title', routes: ['words'] }
  ];
  const merged = mergeWorks(works);
  assert.equal(merged.length, 4);
  const a = merged.find((w) => w.arxiv_id === '2501.00001');
  assert.deepEqual([...a.routes].sort(), ['citations', 'venues']);
  assert.equal(a.openreview_id, 'X');
  assert.ok(a.urls.includes('https://arxiv.org/abs/2501.00001'));
  assert.ok(a.urls.includes('https://openreview.net/forum?id=X'));
  const b = merged.find((w) => w.doi && w.doi.toLowerCase() === '10.1/x');
  assert.deepEqual([...b.routes].sort(), ['sites', 'words']);
});

test('merge: near-equal titles (0.6..0.85) are flagged, not merged', () => {
  const a = 'deep sparse autoencoders for vision transformers';
  const b = 'deep sparse autoencoders for language transformers';
  const ov = titleOverlap(a, b);
  assert.ok(ov >= 0.6 && ov <= 0.85, `overlap ${ov}`);
  const works = flagPossibleDuplicates(mergeWorks([{ title: a, routes: [] }, { title: b, routes: [] }]));
  assert.equal(works.length, 2);
  assert.ok(works[0].possible_duplicate && works[0].possible_duplicate.length === 1);
});

test('status: in_graph, judged_out, held_out_of_date, new', () => {
  const index = buildKnownIndex({
    papers: [
      { id: 'arxiv-2501.00009', arxiv_id: '2501.00009', title: 'Out', screen: 'out_of_scope' }
    ],
    graphPapers: [{ id: 'arxiv-2501.00001', title: 'In the graph', link: 'u' }]
  });
  const from = '2025-01-01';
  assert.equal(workStatus({ arxiv_id: '2501.00001', published: '2025-05-01' }, index, from), 'in_graph');
  assert.equal(workStatus({ arxiv_id: '2501.00009', published: '2025-05-01' }, index, from), 'judged_out');
  assert.equal(workStatus({ arxiv_id: '2412.00001', published: '2024-11-01' }, index, from), 'held_out_of_date');
  assert.equal(workStatus({ arxiv_id: '2505.00001', published: '2025-06-01' }, index, from), 'new');
});

test('topic filter: topic word passes; bare superposition needs a required term; SAE whole word; interpretab title vs abstract', () => {
  const settings = { topicWords: ['sparse autoencoder', 'superposition', 'SAE', 'interpretab'], requiredTerms: ['transformer', 'neural net'] };
  assert.equal(topicDecision({}, { title: 'A study of sparse autoencoder features' }, settings).pass, true);
  // Bare "superposition" from physics, no ML term:
  assert.equal(topicDecision({}, { title: 'Superposition in quantum optics' }, settings).pass, false);
  // "superposition" with an ML term:
  assert.equal(topicDecision({}, { title: 'Superposition in a transformer' }, settings).pass, true);
  // Neither, but cites 3 route-1 works:
  assert.equal(topicDecision({ cites_count: 3 }, { title: 'Unrelated title' }, settings).pass, true);
  // From an interpretability workshop:
  assert.equal(topicDecision({ from_interp_workshop: true }, { title: 'Unrelated title' }, settings).pass, true);
  // "SAE" only as a whole word: "usages" must NOT match; "SAE" and "SAEs" do.
  assert.equal(topicDecision({}, { title: 'On the usages of memory' }, settings).pass, false);
  assert.equal(topicDecision({}, { title: 'Scaling SAEs to large models' }, settings).pass, true);
  // "interpretab" in the title always counts:
  assert.equal(topicDecision({}, { title: 'An interpretable model' }, settings).pass, true);
  // "interpretable" only in an abstract needs a qualifier word:
  assert.equal(topicDecision({}, { title: 'A clinical score', abstract: 'We build an interpretable predictor for triage.' }, settings).pass, false);
  assert.equal(topicDecision({}, { title: 'A clinical score', abstract: 'An interpretable account of neuron activations.' }, settings).pass, true);
});

// --- V6: capture-recapture ----------------------------------------------

test('chapman: worked by hand', () => {
  // n1=6, n2=5, m=2 -> ((7*6)/3)-1 = 13
  assert.equal(chapman(6, 5, 2), 13);
});

test('captureRecapture and overlaps over topic-passing works', () => {
  const works = [
    { routes: ['citations'], topic_pass: true },
    { routes: ['citations', 'venues'], topic_pass: true },
    { routes: ['venues'], topic_pass: true },
    { routes: ['sites'], topic_pass: true },
    { routes: ['words'], topic_pass: false } // excluded (not topic-passing)
  ];
  const cr = captureRecapture(works);
  assert.equal(cr.n1, 2); // citations
  assert.equal(cr.n2, 3); // venues/sites/words among passing
  assert.equal(cr.m, 1); // the one in both
  assert.equal(cr.observed, 4);
  const ov = routeOverlaps(works).find((o) => o.a === 'citations' && o.b === 'venues');
  assert.equal(ov.count, 1);
});

// --- Route 3: hosts ------------------------------------------------------

test('hosts: hostOf, ignore list, counting and the two-paper site rule', () => {
  assert.equal(hostOf('https://www.lesswrong.com/posts/abc'), 'lesswrong.com');
  assert.equal(isIgnoredHost('raw.githubusercontent.com', ['githubusercontent.com']), true);
  assert.equal(isIgnoredHost('lesswrong.com', ['githubusercontent.com']), false);

  const refsByPaper = {
    p1: [{ text: 'LW post', urls: ['https://www.lesswrong.com/posts/a'] }, { text: 'gh', urls: ['https://github.com/x'] }],
    p2: [{ text: 'LW post 2', urls: ['https://lesswrong.com/posts/b'] }],
    p3: [{ text: 'one-off', urls: ['https://example-lab.org/blog/1'] }]
  };
  const counts = collectHostCitations(refsByPaper, ['github.com']);
  assert.equal(counts.get('lesswrong.com').papers.size, 2);
  assert.ok(!counts.has('github.com')); // ignored
  const { sites, single } = classifySites(counts, { ignoreHosts: ['github.com'], graphHosts: [] });
  assert.ok(sites.some((s) => s.host === 'lesswrong.com' && s.paper_count === 2));
  assert.ok(single.some((s) => s.host === 'example-lab.org'));
});

test('hosts: a host already in the graph is a site even if cited once', () => {
  const counts = collectHostCitations({ p1: [{ text: 't', urls: ['https://transformer-circuits.pub/2025/x'] }] }, []);
  const { sites } = classifySites(counts, { ignoreHosts: [], graphHosts: ['transformer-circuits.pub'] });
  assert.ok(sites.some((s) => s.host === 'transformer-circuits.pub'));
});

// --- V5: suggested words -------------------------------------------------

test('suggestWords: counts uncovered words and phrases, skips covered ones', () => {
  const texts = [
    'Crosscoder diffing reveals shared features across models',
    'Crosscoder diffing for model comparison and shared features',
    'Shared features and crosscoder diffing analysis'
  ];
  const { unigrams, bigrams } = suggestWords(texts, { searchTerms: ['sparse autoencoder'], extraWords: [], minCount: 2 });
  assert.ok(unigrams.some((u) => u.word === 'crosscoder' && u.count === 3));
  assert.ok(bigrams.some((b) => b.phrase === 'crosscoder diffing' && b.count === 3));
});
