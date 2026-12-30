import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLessWrongTags, lessWrongPostTags, createLessWrongClient } from '../src/lesswrong.js';
import { feedLinks, firstPathSegment } from '../src/sites.js';
import { createS2Client, s2References } from '../src/semantic-scholar.js';
import { createOpenAlexClient, openAlexForwardCites } from '../src/openalex.js';

const noWait = { now: () => 0, sleep: async () => {} };
function jsonOf(body, { status = 200, headers = {} } = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: (k) => headers[k.toLowerCase()] ?? null } };
}
function textOf(body, { status = 200, headers = {} } = {}) {
  return { ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body), headers: { get: (k) => headers[k.toLowerCase()] ?? null } };
}

test('step 4: LessWrong post tags are parsed and fetched', async () => {
  const md = '# Title\n\n*   By [A](/users/a)\n*   2025-01-01Z\n*   Tag: [Sparse Autoencoders (SAEs)](/w/sparse-autoencoders-saes)\n*   Tag: [Interpretability (ML & AI)](/w/interpretability-ml-and-ai)\n\nBody.';
  assert.deepEqual(parseLessWrongTags(md), ['sparse-autoencoders-saes', 'interpretability-ml-and-ai']);
  const client = createLessWrongClient({ fetchImpl: async () => textOf(md), ...noWait });
  const tags = await lessWrongPostTags(client, 'https://www.lesswrong.com/posts/abc/x');
  assert.ok(tags.includes('sparse-autoencoders-saes'));
});

test('step 4: feedLinks reads Atom and RSS item links; firstPathSegment', () => {
  const atom = '<feed><entry><link href="https://lab.org/a"/></entry><entry><link href="https://lab.org/b"/></entry></feed>';
  assert.deepEqual(feedLinks(atom), ['https://lab.org/a', 'https://lab.org/b']);
  const rss = '<rss><channel><item><link>https://lab.org/c</link></item></channel></rss>';
  assert.deepEqual(feedLinks(rss), ['https://lab.org/c']);
  assert.equal(firstPathSegment('https://lab.org/research/x'), 'research');
  assert.equal(firstPathSegment('https://lab.org/'), '');
});

test('step 4: a later citations page that fails keeps the pages already read', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    if (!url.includes('/references')) return jsonOf({ data: [] });
    calls += 1;
    if (url.includes('offset=0')) return jsonOf({ offset: 0, next: 2, data: [{ citedPaper: { paperId: 'a', title: 'A', year: 2024, externalIds: {} } }] });
    return jsonOf({}, { status: 500 }); // the second page keeps failing
  };
  const client = createS2Client({ fetchImpl, now: () => 0, sleep: async () => {}, maxRetries: 1 });
  const refs = await s2References(client, 'ARXIV:2501.00001', { pageLimit: 2 });
  assert.equal(refs.length, 1, 'kept the first page despite the second failing');
  assert.ok(calls >= 2);
});

test('step 4: OpenAlex forward cites finds a work by its arXiv DOI then pages its citers', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    const u = decodeURIComponent(url);
    urls.push(u);
    if (u.includes('doi:10.48550')) return jsonOf({ results: [{ id: 'https://openalex.org/W123' }], meta: { next_cursor: null } });
    if (u.includes('cites:W123')) return jsonOf({ meta: { next_cursor: null }, results: [{ id: 'W9', doi: 'https://doi.org/10.1/x', title: 'A citing paper', publication_date: '2025-06-01', primary_location: {}, locations: [], authorships: [], abstract_inverted_index: { Sparse: [0] } }] });
    return jsonOf({ results: [], meta: { next_cursor: null } });
  };
  const client = createOpenAlexClient({ fetchImpl, now: () => 0, sleep: async () => {}, apiKey: 'K' });
  const r = await openAlexForwardCites(client, { arxivId: '2501.00001', from: '2025-01-01', to: '2026-12-31' });
  assert.equal(r.found, true);
  assert.equal(r.works.length, 1);
  assert.equal(r.works[0].title, 'A citing paper');
  assert.ok(urls.some((u) => u.includes('cites:W123')));
});
