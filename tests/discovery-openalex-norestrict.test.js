import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createOpenAlexClient,
  openAlexSearchTerm,
  buildWorksFilter,
  OPENALEX_ARXIV_SOURCE_ID
} from '../src/openalex.js';

function jsonOf(body) {
  return { ok: true, status: 200, json: async () => body, headers: { get: () => null } };
}

// The existing (arXiv-restricted) search must send exactly the same requests as
// before; the no-restriction search (Phase V route 2) drops only the source filter.
test('buildWorksFilter: default keeps the arXiv source filter; arxivOnly:false drops it', () => {
  const withArxiv = buildWorksFilter({ term: 'sparse autoencoder', from: '2025-01-01', to: '2026-12-31' });
  assert.ok(withArxiv.includes(`locations.source.id:${OPENALEX_ARXIV_SOURCE_ID}`));
  assert.equal(
    withArxiv,
    `locations.source.id:${OPENALEX_ARXIV_SOURCE_ID},from_publication_date:2025-01-01,to_publication_date:2026-12-31,title_and_abstract.search:"sparse autoencoder"`
  );
  const without = buildWorksFilter({ term: 'sparse autoencoder', from: '2025-01-01', to: '2026-12-31', arxivOnly: false });
  assert.ok(!without.includes('locations.source.id'));
  assert.equal(without, 'from_publication_date:2025-01-01,to_publication_date:2026-12-31,title_and_abstract.search:"sparse autoencoder"');
});

test('openAlexSearchTerm: default sends the same URL as before; no-restriction keeps works lacking an arXiv id', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    // One arXiv work and one conference-only work (no arXiv id).
    return jsonOf({
      meta: { next_cursor: null },
      results: [
        { id: 'W1', ids: { arxiv: 'arXiv:2501.00001' }, title: 'ArXiv one', publication_date: '2025-02-01', primary_location: {}, locations: [], authorships: [] },
        { id: 'W2', doi: 'https://doi.org/10.1/conf', title: 'Conference only', publication_date: '2025-03-01', primary_location: { landing_page_url: 'https://openreview.net/forum?id=ABC' }, locations: [], authorships: [] }
      ]
    });
  };
  const client = createOpenAlexClient({ fetchImpl, now: () => 0, sleep: async () => {}, apiKey: 'K' });

  const def = await openAlexSearchTerm(client, { term: 't', from: '2025-01-01', to: '2026-12-31' });
  assert.equal(def.entries.length, 1); // only the arXiv work kept, as before
  assert.equal(def.skippedNoId, 1);
  assert.ok(decodeURIComponent(urls[0]).includes(`locations.source.id:${OPENALEX_ARXIV_SOURCE_ID}`));

  urls.length = 0;
  const open = await openAlexSearchTerm(client, { term: 't', from: '2025-01-01', to: '2026-12-31', arxivOnly: false });
  assert.equal(open.entries.length, 2); // both kept
  assert.equal(open.entries[1].openreview_id, 'ABC');
  assert.equal(open.entries[1].doi, '10.1/conf');
  assert.ok(!decodeURIComponent(urls[0]).includes('locations.source.id'));
});
