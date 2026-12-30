import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPages, articleOpening, abstractAfterHeading, stripLessWrongHeader, looksBlocked, pageTitle, pageDate } from '../src/discovery/open-pages.js';

// A mock requester: a map of url-substring -> { text } | { notOk } | { error }.
function mockRequester(routes, log) {
  return {
    getText: async (url) => {
      if (log) log.push(url);
      if (url.endsWith('/robots.txt')) return { text: 'User-agent: *\nAllow: /' };
      for (const [needle, res] of routes) if (url.includes(needle)) return typeof res === 'function' ? res(url) : res;
      return { notOk: true, status: 404 };
    }
  };
}
const neverKnown = { inGraph: () => false, judgedOut: () => false };
const LW_FIXTURE = readFileSync(join(process.cwd(), 'tests', 'fixtures', 'lesswrong-post.md'), 'utf8');

test('open-pages: picks the reader by host and caches text, setting page/abstract cache', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-op-'));
  const works = [
    { title: 'A LW post', url: 'https://www.lesswrong.com/posts/abc/a-lw-post' },
    { title: 'A conf paper', url: 'https://icml.cc/virtual/2026/poster/1' },
    { title: 'A lab post', url: 'https://decode-lab.org/blog/x' }
  ];
  const routes = [
    ['/api/post/abc', { text: LW_FIXTURE }],
    ['icml.cc/virtual/2026/poster/1', { text: '<nav>Home Login</nav><h2>Title</h2><h3>Abstract</h3><p>We decompose activations into sparse features and measure interpretability.</p>' }],
    ['decode-lab.org/blog/x', { text: '<html><head><meta property="og:title" content="Towards monosemanticity"><meta property="article:published_time" content="2025-06-02T00:00:00Z"></head><nav>Menu Home</nav><article>Towards monosemanticity: we decompose a one-layer model into interpretable features.</article><footer>c</footer></html>' }]
  ];
  const r = await openPages(works, { requester: mockRequester(routes), cacheDir, known: neverKnown });
  assert.equal(r.opened, 3);
  assert.ok(works[0].page_cache && works[0].page_cache.startsWith('pages/'));
  assert.ok(works[1].abstract_cache && works[1].abstract_cache.startsWith('abstracts/'));
  assert.ok(works[2].page_cache);
  // LW header lines (title, "By", date, points, tags, Post URL) are gone; the article stays.
  const lw = readFileSync(join(cacheDir, works[0].page_cache), 'utf8');
  assert.ok(!/By \[/.test(lw) && !/points/.test(lw) && !/Post URL/.test(lw), 'metadata stripped');
  assert.ok(/Neural networks are trained/.test(lw), 'article kept');
  // Conference abstract keeps the abstract, not the menu.
  const ab = readFileSync(join(cacheDir, works[1].abstract_cache), 'utf8');
  assert.ok(/decompose activations/.test(ab));
  assert.ok(!/Home Login/.test(ab));
  // Generic article: title from og:title, date from article:published_time.
  assert.equal(works[2].published, '2025-06-02');
});

test('open-pages: never opens arXiv, OpenReview, PDF or doi.org addresses', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-op-'));
  const log = [];
  const works = [
    { title: 'arxiv', arxiv_id: '2501.00001', url: 'https://arxiv.org/abs/2501.00001' },
    { title: 'openreview only', url: 'https://openreview.net/forum?id=X', openreview_id: 'X' },
    { title: 'pdf only', url: 'https://lab.org/paper.pdf' },
    { title: 'doi only', url: 'https://doi.org/10.1/x' }
  ];
  const r = await openPages(works, { requester: mockRequester([], log), cacheDir, known: neverKnown });
  assert.equal(r.opened, 0);
  assert.ok(!log.some((u) => /arxiv\.org|openreview\.net|doi\.org|\.pdf/.test(u)), 'no banned address fetched');
  assert.ok(/OpenReview/.test(works[1].text_skipped));
  assert.ok(/PDF/.test(works[2].text_skipped));
  assert.ok(/doi\.org/.test(works[3].text_skipped));
});

test('open-pages: a bot check / login page is a failure, not saved', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-op-'));
  const works = [{ title: 'blocked', url: 'https://lab.org/x' }];
  const routes = [['lab.org/x', { text: '<html><body>Just a moment... checking your browser before accessing. Please enable JavaScript.</body></html>' }]];
  const r = await openPages(works, { requester: mockRequester(routes), cacheDir, known: neverKnown });
  assert.equal(r.opened, 0);
  assert.equal(r.failed, 1);
  assert.ok(/bot check|login|error/.test(works[0].text_skipped));
  assert.ok(!works[0].page_cache);
});

test('open-pages: obeys robots.txt', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-op-'));
  const works = [{ title: 'disallowed', url: 'https://lab.org/secret/x' }];
  const requester = {
    getText: async (url) => {
      if (url.endsWith('/robots.txt')) return { text: 'User-agent: *\nDisallow: /secret' };
      return { text: '<article>should not be read</article>' };
    }
  };
  const r = await openPages(works, { requester, cacheDir, known: neverKnown });
  assert.equal(r.failed, 1);
  assert.ok(/robots/.test(works[0].text_skipped));
});

test('open-pages: honours the limit and skips graph/judged/has-text/no-url works', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-op-'));
  const log = [];
  const works = [
    { title: 'ok', url: 'https://lab.org/a' },
    { title: 'skipped', url: 'https://lab.org/c' },
    { title: 'in graph', url: 'https://lab.org/g' },
    { title: 'has text', url: 'https://lab.org/t', page_cache: 'pages/x.txt' },
    { title: 'no url' }
  ];
  const routes = [['lab.org/a', { text: '<article>A real article about interpretability and decomposition of features.</article>' }]];
  const known = { inGraph: (w) => w.title === 'in graph', judgedOut: () => false };
  const r = await openPages(works, { requester: mockRequester(routes, log), cacheDir, known, limit: 1 });
  assert.equal(r.opened, 1);
  assert.equal(r.skippedLimit, 1);
  assert.equal(works[1].text_skipped, 'limit');
});

test('open-pages: text helpers', () => {
  assert.ok(/Towards/.test(articleOpening('<nav>Menu</nav><article>Towards monosemanticity and interpretable features in a one-layer transformer model.</article>')));
  assert.equal(abstractAfterHeading('<p>no abstract heading here at all in this page</p>'), null);
  assert.ok(looksBlocked('Please enable JavaScript and cookies to continue'));
  assert.equal(pageTitle('<title>My Article | Some Lab</title>'), 'My Article');
  assert.equal(pageDate('<time datetime="2025-04-01T12:00:00Z">April</time>'), '2025-04-01');
  // The real fixture's metadata block is removed; the article paragraph survives.
  assert.ok(/Neural networks are trained/.test(stripLessWrongHeader(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'lesswrong-post.md'), 'utf8'))));
});
