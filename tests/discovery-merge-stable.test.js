import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeWorks, dropNotWorks } from '../src/discovery/merge.js';
import { unionRouteWorks } from '../src/discovery/works.js';
import { measureHeldOut } from '../src/discovery/measure.js';

// The fix (points 1 & 2): merging is stable and idempotent, the address is a merge key
// (so address-only records no longer pile up), found_by is kept once, and a record that
// links two works joins them all — without ever joining two different arXiv ids.

const shuffle = (arr, seed) => {
  const a = [...arr];
  // Deterministic reversal + rotation so "order" genuinely differs, without Math.random.
  a.reverse();
  for (let i = 0; i < seed % a.length; i++) a.push(a.shift());
  return a;
};

test('point 2: mergeWorks is idempotent and union(x, x) is stable over three rounds', () => {
  const x = [
    { arxiv_id: '2501.00001', title: 'Alpha', url: 'https://arxiv.org/abs/2501.00001', routes: ['citations'], found_by: [{ route: 'citations', via: 's1' }] },
    { doi: '10.1/x', title: 'Beta', routes: ['venues'], found_by: [{ route: 'venues', via: 'ICLR' }] },
    { title: null, url: 'https://blog.example.org/post-1', routes: ['sites'], found_by: [{ route: 'sites', via: 'example.org' }] },
    { title: null, url: 'https://blog.example.org/post-1', routes: ['citations'], found_by: [{ route: 'citations', via: 'p (bibliography)' }] }
  ];
  const once = mergeWorks(x);
  assert.equal(once.length, 3, 'the two identical blog addresses merge to one work');
  assert.equal(mergeWorks(once).length, 3, 'merging the merged list changes nothing');

  // union(x, x) === merged(x), three times running.
  let acc = mergeWorks(x);
  for (let r = 0; r < 3; r++) {
    acc = unionRouteWorks(acc, mergeWorks(x), {});
    assert.equal(acc.length, 3, `round ${r + 1}: no growth, no duplicates`);
  }
  // found_by of the merged blog work keeps each (route, source) pair once.
  const blog = acc.find((w) => w.url === 'https://blog.example.org/post-1');
  const keys = blog.found_by.map((f) => `${f.route}|${f.via}`);
  assert.equal(new Set(keys).size, keys.length, 'found_by has no duplicate pairs');
  assert.equal(keys.length, 2);
});

test('point 2: the record order never changes how many works there are', () => {
  const x = [
    { arxiv_id: '2501.00001', title: 'Alpha' },
    { doi: '10.1/x', title: 'Shared Title' },
    { title: 'Shared Title', url: 'https://openreview.net/forum?id=ABC' }, // links the DOI work and an OpenReview work by title
    { openreview_id: 'ABC', title: 'Alt' }
  ];
  const base = mergeWorks(x).length;
  for (const seed of [1, 2, 3]) assert.equal(mergeWorks(shuffle(x, seed)).length, base, `order ${seed} gives the same count`);
});

test('point 2: a record linking two separate works (one by DOI, one by title) joins them all', () => {
  const x = [
    { doi: '10.1/y', routes: ['venues'], found_by: [{ route: 'venues', via: 'v' }] },
    { title: 'A Linking Paper', routes: ['sites'], found_by: [{ route: 'sites', via: 's' }] },
    { doi: '10.1/y', title: 'A Linking Paper', routes: ['citations'], found_by: [{ route: 'citations', via: 'c' }] }
  ];
  const merged = mergeWorks(x);
  assert.equal(merged.length, 1, 'the DOI work and the title work are joined through the linking record');
});

test('point 1: two works with different arXiv ids are never joined, even sharing a title', () => {
  const two = mergeWorks([
    { arxiv_id: '2501.00001', title: 'Same Title' },
    { arxiv_id: '2502.00002', title: 'Same Title' }
  ]);
  assert.equal(two.length, 2, 'the two arXiv works stay apart despite the shared title');
  assert.deepEqual(two.map((w) => w.arxiv_id).sort(), ['2501.00001', '2502.00002']);

  // A no-id record sharing that title never binds the two conflicting arXiv works
  // together (it folds into one of them). The count is the same whatever the order.
  const x = [
    { arxiv_id: '2501.00001', title: 'Same Title' },
    { arxiv_id: '2502.00002', title: 'Same Title' },
    { title: 'Same Title' }
  ];
  const merged = mergeWorks(x);
  assert.equal(merged.filter((w) => w.arxiv_id).length, 2, 'the two arXiv works are never merged');
  assert.deepEqual([...new Set(merged.map((w) => w.arxiv_id).filter(Boolean))].sort(), ['2501.00001', '2502.00002']);
  const base = merged.length;
  for (const seed of [1, 2]) assert.equal(mergeWorks(shuffle(x, seed)).length, base, 'order-independent count');
  assert.equal(mergeWorks(merged).length, base, 'idempotent');
});

test('point 1: OpenReview is keyed by id, not the /forum path', () => {
  const x = [
    { url: 'https://openreview.net/forum?id=ABC', title: 'One' },
    { openreview_id: 'ABC', title: 'One (notes)' },
    { url: 'https://openreview.net/forum?id=XYZ', title: 'Different paper' }
  ];
  const merged = mergeWorks(x);
  assert.equal(merged.length, 2, 'same id merges; a different id does not; the shared /forum path never binds them');
});

test('point 1: a LessWrong post is one work by its post id; a front page is not a key', () => {
  const x = [
    { url: 'https://www.lesswrong.com/posts/AbC123/a-post', title: null, found_by: [{ route: 'sites', via: 'lesswrong.com' }] },
    { url: 'https://www.lesswrong.com/api/post/AbC123', title: 'A Post', found_by: [{ route: 'citations', via: 'p' }] },
    { url: 'https://site-a.org/', title: 'Front-page work A' },
    { url: 'https://site-a.org/', title: 'A different work also citing the front page' }
  ];
  const merged = mergeWorks(x);
  const lw = merged.filter((w) => /lesswrong/.test(w.url || '') || /lesswrong/.test((w.urls || []).join()));
  assert.equal(lw.length, 1, 'the two LessWrong addresses for one post merge by post id');
  // The two different-titled front-page works are NOT joined by the shared front page.
  assert.equal(merged.filter((w) => /site-a\.org/.test(w.url || '')).length, 2);
});

test('point 4: held-out recall is not lost when a title is folded away by a merge', () => {
  // Two records for one paper merge (by DOI); their titles differ. The merged record keeps
  // one title but remembers the other in alt_titles, and a held-out lookup by the folded
  // title, preferring a routed record, still finds it.
  const merged = mergeWorks([
    { doi: '10.1/p', title: 'A Clean Title', routes: ['citations'], found_by: [{ route: 'citations', via: 'c' }] },
    { doi: '10.1/p', title: 'A Clean Title (preprint)', routes: ['venues'], found_by: [{ route: 'venues', via: 'v' }] },
    // a routeless held-out-list copy sharing the folded title — must not shadow the routed one
    { title: 'A Clean Title (preprint)', routes: [], found_by: [{ route: 'held_out_list', via: 'L' }] }
  ]);
  const heldOutStats = [{ id: 'L', readable: 1, total: 1, works: [{ title: 'A Clean Title (preprint)', routes: [], found_by: [{ route: 'held_out_list', via: 'L' }] }] }];
  // Give the merged works a status so measureHeldOut's filters behave.
  for (const w of merged) w.status = 'new';
  const m = measureHeldOut(merged, { windowFrom: '2025-01-01', heldOutStats });
  assert.equal(m.lists[0].found, 1, 'the held-out paper is credited via its folded title and a routed record');
});

// ---- point 3: not_works ----

test('point 3: a repo-only work is dropped; an arXiv work keeps its place without the repo', () => {
  const not = ['github.com', 'huggingface.co'];
  const works = [
    { title: 'SAELens', url: 'https://github.com/jbloomAus/SAELens', urls: ['https://github.com/jbloomAus/SAELens'] },
    { arxiv_id: '2501.00001', title: 'A real paper', url: 'https://github.com/x/y', urls: ['https://github.com/x/y', 'https://arxiv.org/abs/2501.00001'] },
    { title: 'A blog post', url: 'https://blog.example.org/p', urls: ['https://blog.example.org/p'] }
  ];
  const { works: kept, dropped } = dropNotWorks(works, not);
  assert.equal(dropped, 1, 'the repo-only work is dropped');
  assert.equal(kept.length, 2);
  const paper = kept.find((w) => w.arxiv_id === '2501.00001');
  assert.ok(!paper.urls.some((u) => /github/.test(u)), 'the github address was stripped');
  assert.ok(!/github/.test(paper.url || ''), 'the primary url is no longer the repo');
});
