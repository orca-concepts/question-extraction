// Which works are worth paying to screen (December 30, 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { whyNotScreen } from '../src/discovery/works.js';

const by = (route, via) => [{ route, via }];

test('kept: cited by a graph paper, accepted at a venue, on a lab site, or on arXiv', () => {
  assert.equal(whyNotScreen({ title: 'A', url: 'https://x.org/a', found_by: by('citations', 'arxiv-2605.31245 (bibliography)') }), null);
  assert.equal(whyNotScreen({ title: 'A', openreview_id: 'abc', found_by: by('venues', 'NeurIPS 2025 Mechanistic Interpretability Workshop') }), null);
  assert.equal(whyNotScreen({ title: 'A', found_by: by('venues', 'TMLR') }), null);
  assert.equal(whyNotScreen({ title: 'A', url: 'https://goodfire.ai/a', found_by: by('sites', 'goodfire.ai') }), null);
  assert.equal(whyNotScreen({ title: 'A', arxiv_id: '2610.24521', found_by: by('citations', 'arxiv:2502.17514') }), null);
});

test('left out: fragments, comments, keyword matches, and uncited forum posts', () => {
  assert.match(whyNotScreen({ title: 'We can sample SAE activations after the activation function', urls: [], found_by: by('citations', 'arxiv-2410.21508 (bibliography)') }), /fragment/);
  assert.match(whyNotScreen({ title: 'Comment on A Post', url: 'https://www.lesswrong.com/x', found_by: by('sites', 'lesswrong.com') }), /comment/);
  assert.match(whyNotScreen({ title: 'Quantum layers', doi: '10.1109/x', found_by: by('venues', 'openalex-no-restriction:superposition') }), /not cited/);
  assert.match(whyNotScreen({ title: 'A post', url: 'https://www.lesswrong.com/posts/x', found_by: by('sites', 'lesswrong.com') }), /not cited/);
});
