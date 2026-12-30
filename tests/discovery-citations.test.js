import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBibtex, tcBibliography } from '../src/discovery/transformer-circuits.js';
import { createS2Client, s2BatchEdges, s2References } from '../src/semantic-scholar.js';
import { buildCoverage } from '../src/discovery/measure.js';
import { articleReferenceLinks, sitemapEntries } from '../src/sites.js';
import { looksBlocked } from '../src/discovery/open-pages.js';
import { cleanRefTitle } from '../src/discovery/works.js';

function jsonOf(body, { status = 200, headers = {} } = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: (k) => headers[k.toLowerCase()] ?? null } };
}
const noWait = { now: () => 0, sleep: async () => {} };

test('part 1: parseBibtex reads title/year/arXiv/DOI', () => {
  const bib = `
@article{doe2024,
  title = {Sparse {Autoencoders} for Interpretability},
  author = {Doe, Jane and Smith, John},
  year = {2024},
  eprint = {2401.12345},
  url = {https://arxiv.org/abs/2401.12345}
}
@inproceedings{roe2023, title="A method paper", author="Roe, A", year="2023", doi="10.1/ABC"}`;
  const e = parseBibtex(bib);
  assert.equal(e.length, 2);
  assert.equal(e[0].title, 'Sparse Autoencoders for Interpretability');
  assert.equal(e[0].year, 2024);
  assert.ok(e[0].arxiv_ids.includes('2401.12345'));
  assert.equal(e[1].dois[0], '10.1/abc');
});

test('part 2: tcBibliography fetches the d-bibliography src and parses it', async () => {
  const requester = {
    getText: async (url) => {
      if (url.endsWith('/article/')) return { text: '<d-bibliography src="bib.bib"></d-bibliography><d-cite key="doe2024"></d-cite>' };
      if (url.endsWith('/bib.bib')) return { text: '@article{doe2024, title={Towards monosemanticity}, year={2023}, url={https://transformer-circuits.pub/2023/x}}' };
      return { notOk: true, status: 404 };
    }
  };
  const r = await tcBibliography('https://transformer-circuits.pub/article/', { requester });
  assert.equal(r.source, 'bib-file');
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].title, 'Towards monosemanticity');
});

test('part 2: tcBibliography keeps only the entries the article cites', async () => {
  const requester = {
    getText: async (url) => {
      if (url.endsWith('/a/')) return { text: '<d-bibliography src="b.bib"></d-bibliography>Text <d-cite key="keep1,keep2"></d-cite> more <d-cite key="keep2"></d-cite>' };
      if (url.endsWith('/b.bib')) return { text: '@article{keep1,title={Kept one},year={2024}}\n@article{keep2,title={Kept two},year={2024}}\n@article{drop3,title={Dropped},year={2024}}' };
      return { notOk: true, status: 404 };
    }
  };
  const r = await (await import('../src/discovery/transformer-circuits.js')).tcBibliography('https://transformer-circuits.pub/a/', { requester });
  assert.equal(r.entries.length, 2);
  assert.deepEqual(r.entries.map((e) => e.key).sort(), ['keep1', 'keep2']);
});

test('part 1: s2BatchEdges splits a too-large batch and keeps answered chunks', async () => {
  const client = {
    request: async (_p, init) => {
      const ids = JSON.parse(init.body).ids;
      if (ids.length > 1) throw new Error('Semantic Scholar request failed with HTTP 400.');
      return [{ paperId: ids[0], externalIds: {}, citationCount: 0, citations: [], referenceCount: 0, references: [] }];
    }
  };
  const m = await s2BatchEdges(client, ['A', 'B', 'C'], { chunkSize: 3, want: 'both' });
  assert.equal(m.size, 3); // split 3 -> down to singletons, all answered
  assert.ok(m.get('A') && m.get('C'));
});

test('part 1: route1Forwards counts distinct seeds, not repeats', async () => {
  const { route1Forwards } = await import('../src/discovery/route-citations.js');
  const X = { title: 'A citer', externalIds: { ArXiv: '2509.00009' }, publicationDate: '2025-06-01' };
  const client = {
    request: async (_p, init) => {
      const ids = JSON.parse(init.body).ids;
      return ids.map((id) => ({ paperId: id, externalIds: { ArXiv: id.replace('ARXIV:', '') }, citationCount: 1, citations: [X] }));
    },
    circuitState: () => ({ open: false }),
    resetCircuit: () => {}
  };
  const meta = {};
  const works = await route1Forwards('d', [{ arxiv_id: '2501.11111' }, { arxiv_id: '2502.22222' }], { clients: { s2Client: client }, windowFrom: '2025-01-01', windowTo: '2026-12-31', logger: { log() {} }, forwardMeta: meta });
  const x = works.find((w) => w.arxiv_id === '2509.00009');
  assert.equal(x.cites_count, 2); // cited by two distinct seeds, counted once each
  assert.equal(meta.s2_answered, 2);
});

test('part 1: s2BatchEdges maps nested edges and flags short arrays', async () => {
  const client = {
    request: async () => [
      {
        paperId: 'p1',
        externalIds: { ArXiv: '2501.00001' },
        citationCount: 3,
        citations: [{ title: 'Citer A', externalIds: { ArXiv: '2506.00002' }, publicationDate: '2025-06-01' }],
        referenceCount: 1,
        references: [{ title: 'Ref B', externalIds: { DOI: '10.1/b' }, year: 2020 }]
      }
    ]
  };
  const m = await s2BatchEdges(client, ['ARXIV:2501.00001'], { want: 'both' });
  const r = m.get('ARXIV:2501.00001');
  assert.equal(r.citations.length, 1);
  assert.equal(r.citations[0].arxiv_id, '2506.00002');
  assert.equal(r.citationsShort, true); // 1 returned < citationCount 3
  assert.equal(r.referencesShort, false);
});

test('part 1: the circuit breaker opens after repeated failures and resets', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonOf({}, { status: 429 });
  };
  const client = createS2Client({ fetchImpl, ...noWait, maxRetries: 0, breakerFails: 2 });
  await assert.rejects(() => s2References(client, 'ARXIV:1'));
  await assert.rejects(() => s2References(client, 'ARXIV:2'));
  assert.equal(client.circuitState().open, true);
  const before = calls;
  // While open, a request fails immediately without hitting the network.
  await assert.rejects(() => s2References(client, 'ARXIV:3'));
  assert.equal(calls, before, 'no network call while the circuit is open');
  client.resetCircuit();
  assert.equal(client.circuitState().open, false);
});

test('part 1: a later citations page that fails marks the work incomplete', async () => {
  let n = 0;
  const fetchImpl = async (url) => {
    if (!url.includes('/citations')) return jsonOf({ data: [] });
    n += 1;
    if (url.includes('offset=0')) return jsonOf({ next: 2, data: [{ citingPaper: { title: 'A', externalIds: {}, publicationDate: '2025-01-01' } }] });
    return jsonOf({}, { status: 500 });
  };
  const client = createS2Client({ fetchImpl, ...noWait, maxRetries: 0 });
  const meta = {};
  const { s2Citations } = await import('../src/semantic-scholar.js');
  const rows = await s2Citations(client, 'ARXIV:1', { pageLimit: 2, meta });
  assert.equal(rows.length, 1);
  assert.equal(meta.incomplete, true);
});

test('part 7: coverage columns add up to the total (never-opened counted)', () => {
  const works = [
    { status: 'new', topic_pass: true, routes: ['citations'], abstract_cache: 'a.txt' }, // with text (hasText reads cache; simulate below)
    { status: 'new', topic_pass: true, routes: ['citations'], text_skipped: 'limit' },
    { status: 'new', topic_pass: true, routes: ['citations'], text_skipped: 'HTTP 404' },
    { status: 'new', topic_pass: true, routes: ['citations'] } // never opened, no reason
  ];
  // workFields reads the cache; with no dir the first has no real text, so treat all as
  // "no text" — the point is the columns sum to the total regardless.
  const cov = buildCoverage(works, '/nonexistent', {});
  const c = cov.citations;
  assert.equal(c.topic_passing, 4);
  assert.equal(c.with_text + c.no_text_limit + c.no_text_other, 4, 'columns sum to the total');
  assert.ok(c.other_reasons.includes('never opened'));
});

test('part 5: article reference links strip query/anchor, drop the page and front page', () => {
  const html = `
    <article>
      <a href="https://arxiv.org/abs/2501.00001?utm=1#sec2">a cited paper</a>
      <a href="https://lab.org/post">the page itself</a>
      <a href="https://lab.org/">front page</a>
      <a href="https://lab.org/">home</a>
      <a href="/tag/x">tag</a>
    </article>`;
  const links = articleReferenceLinks(html, 'https://lab.org/post');
  const urls = links.map((l) => l.url);
  assert.deepEqual(urls, ['https://arxiv.org/abs/2501.00001']); // query + anchor gone; page/front/tag dropped
  assert.equal(links[0].link_text, 'a cited paper'); // link text is a note, not a title
});

test('part 9: cleanRefTitle rejects one-word and lowercase sentence fragments', () => {
  assert.equal(cleanRefTitle('Models'), null);
  assert.equal(cleanRefTitle('generalize the one-dimensional definition of a language model feature to the multi dimensional setting here'), null);
  assert.equal(cleanRefTitle('Sparse Autoencoders Find Features'), 'Sparse Autoencoders Find Features');
});

test('part 8: looksBlocked needs a short page or check markup', () => {
  assert.equal(looksBlocked('Just a moment...'), true); // short + phrase
  const longArticle = 'We discuss cloudflare tunnels in production. ' + 'word '.repeat(400);
  assert.equal(looksBlocked(longArticle), false); // long article merely mentioning it
  assert.equal(looksBlocked('<div class="g-recaptcha"></div>'), true); // check markup
});

test('part 3: resolveTitleSeeds accepts only an exact title match', async () => {
  const { resolveTitleSeeds } = await import('../src/discovery/route-citations.js');
  const clients = {
    s2Client: {
      request: async (p) => {
        if (/towards/i.test(decodeURIComponent(p))) return { data: [{ paperId: 'S1', title: 'Towards Monosemanticity', externalIds: {} }] };
        return { data: [{ paperId: 'S2', title: 'A completely different paper', externalIds: {} }] };
      }
    }
  };
  const r = await resolveTitleSeeds([{ title: 'Towards Monosemanticity' }, { title: 'A post with no match' }], { clients, logger: { log() {} } });
  assert.equal(r.found.length, 1);
  assert.equal(r.found[0].title, 'Towards Monosemanticity');
  assert.equal(r.seeds[0].s2_id, 'S1');
  assert.equal(r.notFound.length, 1);
});

test('part 4: sitemapEntries reads lastmod', () => {
  const xml = '<urlset><url><loc>https://lab.org/a</loc><lastmod>2025-03-01</lastmod></url><url><loc>https://lab.org/b</loc></url></urlset>';
  const e = sitemapEntries(xml);
  assert.deepEqual(e, [{ url: 'https://lab.org/a', lastmod: '2025-03-01' }, { url: 'https://lab.org/b', lastmod: null }]);
});
