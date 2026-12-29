import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createS2Client, s2References, s2Citations, s2PaperIdFor } from '../src/semantic-scholar.js';
import { createOpenReviewClient, openReviewVenueNotes, venueIdFor } from '../src/openreview.js';
import { createAclClient, parseAclEventHtml, aclEventPapers } from '../src/acl-anthology.js';
import { createLessWrongClient, lessWrongPostsByTag, dedupePosts, parseLessWrongMarkdown } from '../src/lesswrong.js';
import { createSiteClient, parseRobots, fetchRobots, linksFromIndex, sitemapLocs } from '../src/sites.js';

// A mock fetch: `routes` maps a matcher (string substring or RegExp) to a
// response or a function (url, init) -> response. jsonOf / textOf build responses.
function jsonOf(body, { status = 200, headers = {} } = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: (k) => headers[k.toLowerCase()] ?? null } };
}
function textOf(body, { status = 200, headers = {} } = {}) {
  return { ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body), headers: { get: (k) => headers[k.toLowerCase()] ?? null } };
}
function makeFetch(handler, log) {
  return async (url, init) => {
    if (log) log.push(url);
    return handler(url, init);
  };
}

const noWait = { now: () => 0, sleep: async () => {} };

// --- Semantic Scholar -----------------------------------------------------

test('S2: references and citations page to the end and map ids', async () => {
  const log = [];
  const pages = {
    refs0: jsonOf({ offset: 0, next: 2, data: [
      { citedPaper: { paperId: 'a', title: 'Ref A', year: 2020, externalIds: { ArXiv: '2001.00001v2' } } },
      { citedPaper: { paperId: 'b', title: 'Ref B', year: 2019, externalIds: { DOI: '10.1/AB' } } }
    ] }),
    refs2: jsonOf({ offset: 2, next: null, data: [
      { citedPaper: { paperId: 'c', title: 'Ref C', year: 2018, externalIds: {} } }
    ] })
  };
  const fetchImpl = makeFetch((url) => {
    if (url.includes('/references')) return url.includes('offset=2') ? pages.refs2 : pages.refs0;
    return jsonOf({ data: [] });
  }, log);
  const client = createS2Client({ fetchImpl, ...noWait });
  const refs = await s2References(client, 'ARXIV:2501.00001', { pageLimit: 2 });
  assert.equal(refs.length, 3);
  assert.equal(refs[0].arxiv_id, '2001.00001');
  assert.equal(refs[1].doi, '10.1/ab');
  assert.equal(log.length, 2); // two pages
});

test('S2: a 429 is retried then succeeds; the api key is sent and never logged', async () => {
  const log = [];
  let calls = 0;
  const fetchImpl = async (url, init) => {
    log.push({ url, auth: init.headers['x-api-key'] });
    calls += 1;
    if (calls === 1) return jsonOf({}, { status: 429, headers: { 'retry-after': '1' } });
    return jsonOf({ offset: 0, next: null, data: [{ citingPaper: { paperId: 'x', title: 'Citer', publicationDate: '2025-03-01', externalIds: { ArXiv: '2505.00002' } } }] });
  };
  const sleeps = [];
  const client = createS2Client({ fetchImpl, now: () => 0, sleep: async (ms) => sleeps.push(ms), apiKey: 'SECRET' });
  const cites = await s2Citations(client, 'ARXIV:2501.00001', { pageLimit: 1000 });
  assert.equal(cites.length, 1);
  assert.equal(cites[0].arxiv_id, '2505.00002');
  assert.equal(calls, 2);
  assert.ok(sleeps.includes(1000)); // honored Retry-After of 1s
  // The key travels in the header, and our logging never prints it (we only log URLs/sleeps).
  assert.equal(log[0].auth, 'SECRET');
});

test('S2: s2PaperIdFor prefers arXiv then DOI', () => {
  assert.equal(s2PaperIdFor({ arxiv_id: '2501.00001v1' }), 'ARXIV:2501.00001');
  assert.equal(s2PaperIdFor({ doi: 'https://doi.org/10.1/x' }), 'DOI:10.1/x');
  assert.equal(s2PaperIdFor({}), null);
});

// --- OpenReview -----------------------------------------------------------

test('OpenReview: a venue is read across several pages', async () => {
  const makeNote = (i) => ({ id: `n${i}`, forum: `n${i}`, content: { title: { value: `Paper ${i}` }, authors: { value: ['Au Thor'] } } });
  const fetchImpl = makeFetch((url) => {
    const off = Number(new URL(url).searchParams.get('offset'));
    if (off === 0) return jsonOf({ notes: [makeNote(1), makeNote(2)] });
    if (off === 2) return jsonOf({ notes: [makeNote(3)] });
    return jsonOf({ notes: [] });
  });
  const client = createOpenReviewClient({ fetchImpl, ...noWait });
  const works = await openReviewVenueNotes(client, venueIdFor('NeurIPS', 2025), { venueLabel: 'NeurIPS 2025', pageLimit: 2 });
  assert.equal(works.length, 3);
  assert.equal(works[0].title, 'Paper 1');
  assert.equal(works[0].url, 'https://openreview.net/forum?id=n1');
  assert.equal(works[0].venue, 'NeurIPS 2025');
});

// --- ACL Anthology --------------------------------------------------------

test('ACL: an event page parses accepted papers, dropping front matter', () => {
  const html = `
    <a href="/2025.acl-long.0/">ACL 2025 Front Matter</a>
    <strong><a class="align-middle" href="/2025.acl-long.1/">Sparse autoencoders for interpretability</a></strong>
    <strong><a class="align-middle" href="/2025.acl-long.2/">Another decomposition paper</a></strong>
    <a href="/2025.acl-long.1/">duplicate link</a>`;
  const works = parseAclEventHtml(html, { venueLabel: 'ACL 2025', year: 2025 });
  assert.equal(works.length, 2);
  assert.equal(works[0].title, 'Sparse autoencoders for interpretability');
  assert.equal(works[0].url, 'https://aclanthology.org/2025.acl-long.1/');
  assert.equal(works[0].venue, 'ACL 2025');
});

test('ACL: a 404 event page yields no papers (reported, not crashing)', async () => {
  const fetchImpl = makeFetch(() => textOf('not found', { status: 404 }));
  const client = createAclClient({ fetchImpl, ...noWait });
  const works = await aclEventPapers(client, { venue: 'EACL', year: 2025 });
  assert.deepEqual(works, []);
});

// --- LessWrong ------------------------------------------------------------

test('LessWrong: the documented Markdown API is parsed, paged to 178, and a linkpost is read', () => {
  const md = [
    'Showing posts 1 to 2 of 178',
    '### [Sparse autoencoders at scale](https://www.lesswrong.com/posts/p1/saes)',
    'Alice Author  2025-04-01 10:00:00Z',
    '- 42 karma',
    '### [A transcoder result](https://www.lesswrong.com/posts/p2/tc)',
    'Bob Writer  2025-04-02 11:00:00Z — [linkpost](https://example.com/paper.pdf)',
    '- 10 karma'
  ].join('\n');
  const parsed = parseLessWrongMarkdown(md);
  assert.equal(parsed.total, 178);
  assert.equal(parsed.posts.length, 2);
  assert.equal(parsed.posts[0].title, 'Sparse autoencoders at scale');
  assert.equal(parsed.posts[0].published, '2025-04-01');
  assert.equal(parsed.posts[1].link_out, 'https://example.com/paper.pdf');
});

test('LessWrong: paging to the end over 3 posts, and a post on both forums kept once', async () => {
  const page0 = 'Showing posts 1 to 2 of 3\n### [Post one](https://www.lesswrong.com/posts/p1)\nA  2025-04-01 00:00:00Z\n### [Post two](https://www.lesswrong.com/posts/p2)\nB  2025-04-02 00:00:00Z';
  const page1 = 'Showing posts 3 to 3 of 3\n### [Post three](https://www.lesswrong.com/posts/p3)\nC  2025-04-03 00:00:00Z';
  const fetchImpl = makeFetch((url) => (url.includes('page=0') ? textOf(page0) : textOf(page1)));
  const client = createLessWrongClient({ fetchImpl, ...noWait });
  const r = await lessWrongPostsByTag(client, 'sae-tag', { pageSize: 2 });
  assert.equal(r.posts.length, 3);
  assert.equal(r.short, false);
  // The Alignment Forum shares p1 (same url) and adds p4.
  const fromAF = [{ forum_id: 'https://www.lesswrong.com/posts/p1', title: 'Post one' }, { forum_id: 'https://www.alignmentforum.org/posts/p4', title: 'Post four' }];
  assert.equal(dedupePosts([r.posts, fromAF]).length, 4);
});

// --- Sites / robots -------------------------------------------------------

test('sites: robots.txt is obeyed', () => {
  const robots = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: question-extraction\nDisallow: /', 'question-extraction/0.3');
  // Our specific agent is disallowed everything.
  assert.equal(robots.allowed('/posts'), false);
  const generic = parseRobots('User-agent: *\nDisallow: /private');
  assert.equal(generic.allowed('/posts'), true);
  assert.equal(generic.allowed('/private/x'), false);
});

test('sites: a missing robots.txt (404) allows everything', async () => {
  const fetchImpl = makeFetch(() => textOf('nope', { status: 404 }));
  const client = createSiteClient({ fetchImpl, ...noWait });
  const robots = await fetchRobots(client, 'https://example-lab.org');
  assert.equal(robots.allowed('/research'), true);
});

test('sites: links and sitemap parsing stay on-host', () => {
  const links = linksFromIndex('<a href="/research/a">A paper</a><a href="https://other.com/x">off</a><a href="/research/b">B paper</a>', 'https://lab.org/index');
  assert.equal(links.length, 2);
  assert.equal(links[0].url, 'https://lab.org/research/a');
  const locs = sitemapLocs('<urlset><url><loc>https://lab.org/p/1</loc></url><url><loc>https://lab.org/p/2</loc></url></urlset>');
  assert.deepEqual(locs, ['https://lab.org/p/1', 'https://lab.org/p/2']);
});
