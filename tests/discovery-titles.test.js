import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, isUsableTitle, mergePrefixTitles } from '../src/discovery/merge.js';
import { parseTransformerCircuitsIndex, articleReferenceLinks } from '../src/sites.js';

test('step 5: cleanTitle drops a leading year, arrow and full stop', () => {
  assert.equal(cleanTitle('2025. REVIVING YOUR CACHE'), 'REVIVING YOUR CACHE');
  assert.equal(cleanTitle('→ Count Me If You Can'), 'Count Me If You Can');
  assert.equal(cleanTitle('. Leading dot title'), 'Leading dot title');
  assert.equal(cleanTitle('A normal title'), 'A normal title');
  assert.equal(isUsableTitle('Models'), false);
  assert.equal(isUsableTitle('Sparse autoencoders'), true);
});

test('step 5: prefix titles merge into the longer title when year and author agree', () => {
  const works = [
    { title: 'Sparse autoencoders find', authors: ['Alice'], published: '2025-01-01', routes: ['venues'], found_by: [{ route: 'venues', via: 'v' }] },
    { title: 'Sparse autoencoders find highly interpretable features', authors: ['Alice'], published: '2025-03-01', routes: ['citations'], found_by: [{ route: 'citations', via: 'c' }] }
  ];
  const merged = mergePrefixTitles(works);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].title, 'Sparse autoencoders find highly interpretable features');
  assert.deepEqual([...merged[0].routes].sort(), ['citations', 'venues']);
});

test('step 5: prefix titles do NOT merge when the first author disagrees, or a short/one-word title', () => {
  const diffAuthor = mergePrefixTitles([
    { title: 'Sparse autoencoders find', authors: ['Alice'], published: '2025-01-01' },
    { title: 'Sparse autoencoders find highly interpretable features', authors: ['Bob'], published: '2025-01-01' }
  ]);
  assert.equal(diffAuthor.length, 2);
  // "Models" (one word) is never a title, so it cannot swallow another.
  const oneWord = mergePrefixTitles([{ title: 'Models' }, { title: 'Models of superposition in transformers' }]);
  assert.equal(oneWord.length, 2);
});

test('step 5: Transformer Circuits — headline only, month from data-date, site name dropped', () => {
  const html = `
    <a href="https://transformer-circuits.pub/">Transformer Circuits Thread</a>
    <a href="2026/december-update/index.html" data-date="2026-12-11" class="note"><h3>Circuits Updates — December 2026</h3><div class="description">A short update on new evidence.</div></a>
    <a href="https://alignment.anthropic.com/2025/activation-oracles/"><h3>Circuits Cross-Post — Activation Oracles</h3><div class="description">We train models.</div></a>`;
  const entries = parseTransformerCircuitsIndex(html, 'https://transformer-circuits.pub/');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].title, 'Circuits Updates — December 2026');
  assert.ok(!/description|short update/i.test(entries[0].title), 'no description in the title');
  assert.equal(entries[0].date, '2026-12-11');
  assert.ok(!entries.some((e) => /Transformer Circuits Thread/i.test(e.title)), 'site name dropped');
});

test('step 5: non-arXiv article reference links drop menus/tags and keep external or 3-word titles', () => {
  const html = `
    <nav><a href="/tag/interpretability">Interpretability</a><a href="/users/alice">Alice</a></nav>
    <article>
      <a href="https://arxiv.org/abs/2501.00001">A cited arXiv paper here</a>
      <a href="https://other-lab.org/paper">x</a>
      <a href="/local/page">read more</a>
      <a href="#section">jump</a>
    </article>`;
  const links = articleReferenceLinks(html, 'https://lab.org/post');
  const urls = links.map((l) => l.url);
  assert.ok(urls.some((u) => u.includes('arxiv.org/abs/2501.00001')));
  assert.ok(urls.some((u) => u.includes('other-lab.org/paper')), 'external kept even with a short title');
  assert.ok(!urls.some((u) => u.includes('/tag/')), 'tag menu dropped');
  assert.ok(!urls.some((u) => u.includes('/users/')), 'user page dropped');
  assert.ok(!urls.some((u) => u.includes('/local/page')), 'internal 2-word link dropped');
  assert.ok(!urls.some((u) => u.includes('#section')), 'fragment dropped');
});
