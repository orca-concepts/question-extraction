// The address key, on the shapes real sites return (found on the saved lists of the
// mechinterp-decomposition run, December 30, 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeWorks, dropNotWorks } from '../src/discovery/merge.js';
import { DEFAULT_NOT_WORKS } from '../src/discovery/settings.js';

const LW = 'https://www.lesswrong.com/api/post/';
const w = (title, url, extra = {}) => ({ title, url, routes: ['sites'], ...extra });

test('LessWrong posts whose slugs start with the same word stay separate', () => {
  const out = mergeWorks([
    w('The Chain Lens [interim]', `${LW}the-chain-lens-interim`),
    w('The Assistant Axis Is Mostly a Register Axis', `${LW}the-assistant-axis-is-mostly-a-regi`),
    w('What Is a Feature?', `${LW}what-is-a-feature`),
    w('What if not Circuits?', `${LW}what-if-not-circuits`),
  ]);
  assert.equal(out.length, 4);
});

test('one post by its id, on LessWrong and the Alignment Forum, is one work', () => {
  const out = mergeWorks([
    w('Negative results', 'https://www.lesswrong.com/posts/4uXCAJNuPKtKBsi28/negative-results-for-saes'),
    w('SAE progress update 2', 'https://www.alignmentforum.org/posts/4uXCAJNuPKtKBsi28/sae-progress-update-2-draft'),
  ]);
  assert.equal(out.length, 1);
});

test('a comment is not joined to its post by address', () => {
  const out = mergeWorks([
    w('On the functional self of LLMs', `${LW}on-the-functional-self-of-llms`),
    w('Comment on On the functional self of LLMs', `${LW}on-the-functional-self-of-llms/comments/abc123`),
  ]);
  assert.equal(out.length, 2);
});

test('addresses that differ only in their query are different pages; tracking is ignored', () => {
  assert.equal(mergeWorks([
    w('Thesis one', 'http://urn.kb.se/resolve?urn=urn:nbn:se:kth:diva-378215'),
    w('Thesis two', 'http://urn.kb.se/resolve?urn=urn:nbn:se:kth:diva-378172'),
  ]).length, 2);
  assert.equal(mergeWorks([
    w('A post', 'https://example.org/a-post?utm_source=x'),
    w('A post, 2024', 'https://example.org/a-post'),
  ]).length, 1);
});

test('an address shared by works with different ids joins none of them, and stays stable', () => {
  const footer = 'https://math.nist.gov/~BMiller/LaTeXML/';
  const list = [
    w('Paper one', footer, { arxiv_id: '2103.15949' }),
    w('Paper two', footer, { arxiv_id: '2404.00001' }),
    w('Invertible matrix', footer),
    w(null, footer),
  ];
  const once = mergeWorks(list);
  assert.equal(once.length, 4);
  assert.equal(mergeWorks([...once, ...once]).length, 4);
});

test('a work with no address at all is not dropped as a code page', () => {
  const { works, dropped } = dropNotWorks([
    { title: 'A cited title with no link', urls: [], routes: ['citations'] },
    { title: 'An accepted paper', openreview_id: 'zLkpt30ngy', urls: [], routes: ['venues'] },
    { title: 'SAELens', url: 'https://github.com/jbloomAus/SAELens', urls: ['https://github.com/jbloomAus/SAELens'], routes: ['citations'] },
  ], DEFAULT_NOT_WORKS);
  assert.equal(dropped, 1);
  assert.deepEqual(works.map((x) => x.title), ['A cited title with no link', 'An accepted paper']);
});
