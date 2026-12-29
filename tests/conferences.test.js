import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkshopIndex, parseWorkshopPapers, abstractFromPaperPage, isMechInterpName } from '../src/conferences.js';

// Fixtures cut from the live icml.cc/virtual/2026 pages (no real abstract text).

test('item 3: the workshop index keeps only interpretability/mechanistic workshops', () => {
  const html = `
    <a href="/virtual/2026/workshop/54071">Workshop on Mechanistic Interpretability</a>
    <a href="/virtual/2026/workshop/54096">2nd Workshop on Compositional Learning: Interpretability, …</a>
    <a href="/virtual/2026/workshop/54099">Workshop on Mechanism Design for ML</a>
    <a href="/virtual/2026/workshop/54100">Workshop on Optimization</a>`;
  const ws = parseWorkshopIndex(html, 'icml.cc', 2026);
  const ids = ws.map((w) => w.id).sort();
  assert.deepEqual(ids, ['54071', '54096']); // "Mechanism Design" (mechanis) and "Optimization" excluded
  assert.equal(ws.find((w) => w.id === '54071').url, 'https://icml.cc/virtual/2026/workshop/54071');
});

test('item 3: a workshop page parses paper rows and drops session rows', () => {
  const html = `
<tr class="schedule-row"><td class="schedule-event-name"><a href="/virtual/2026/82881">Coffee break</a></td></tr>
<tr class="schedule-row"><td class="schedule-event-name"><a href="/virtual/2026/82900">Conditional Dependence Structure in Sparse Autoencoder Features</a></td>
  <td class="schedule-authors">Jane Doe · John Smith</td>
  <td><a href="https://openreview.net/forum?id=AbC123">OpenReview</a></td></tr>
<tr class="schedule-row"><td class="schedule-event-name"><a href="/virtual/2026/82901">Sparse Autoencoder Feature Unlearning is Shallow: Lessons from Monolingual Features</a></td>
  <td class="schedule-authors">A. Researcher</td>
  <td><a href="https://openreview.net/forum?id=ZzZ999">OpenReview</a></td></tr>`;
  const papers = parseWorkshopPapers(html, { host: 'icml.cc', year: 2026, venueLabel: 'ICML 2026 Mech Interp', allPapersOnTopic: true });
  assert.equal(papers.length, 2); // the coffee break (no OpenReview link) is dropped
  assert.ok(papers.some((p) => /Conditional Dependence Structure in Sparse Autoencoder Features/.test(p.title) && p.openreview_id === 'AbC123'));
  assert.ok(papers.some((p) => /Feature Unlearning is Shallow/.test(p.title) && p.openreview_id === 'ZzZ999'));
  assert.ok(papers.every((p) => p.from_interp_workshop === true && (p.routes || []).includes('venues')));
  assert.deepEqual(papers[0].authors, ['Jane Doe', 'John Smith']);
});

test('item 3: isMechInterpName — only a mechanistic-interpretability workshop lets every paper through', () => {
  assert.equal(isMechInterpName('Workshop on Mechanistic Interpretability'), true);
  assert.equal(isMechInterpName('Principled Design for Trustworthy AI: Interpretability, Robustness, and Safety'), false);
});

test('item 3: abstractFromPaperPage prefers .abstract-text-inner, then the general way', () => {
  const page = '<div class="abstract-text-inner">We study sparse autoencoder feature geometry in depth.</div>';
  assert.ok(/sparse autoencoder feature geometry/.test(abstractFromPaperPage(page, () => null)));
  const noInner = '<article><h3>Abstract</h3><p>General fallback abstract text here, long enough.</p></article>';
  assert.equal(abstractFromPaperPage(noInner, () => 'FALLBACK'), 'FALLBACK');
});
