// Fixtures and a mocked model for the `qx run` end-to-end test: a pre-seeded
// graph, one paper whose four closed questions all land under one goal, and a
// mock that drives place, restructure (an intermediate grouping and a merge of
// same-paper siblings) and gaps (cap enforced) with no network.

import { initRun } from '../../src/init.js';
import { runPaths } from '../../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../../src/atomic.js';
import { createGraph, addOpen } from '../../src/graph.js';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

export const STAGE1 = {
  paper_doi: 'arXiv:2501.00010',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'explicit',
  stated_motivation: { statement: 'Whether sparse autoencoders recover monosemantic features at small scale.', cites_seed_review: true },
  questions: [
    { question: 'Do sparse autoencoders recover monosemantic features in a 1-layer transformer?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' },
    { question: 'Do sparse autoencoders recover monosemantic features in a 2-layer transformer?', answer: 'Yes.', central: false, answer_type: 'direct', evidence_anchor: 'R2', confidence: 'high', review_status: 'proposed' },
    { question: 'Does a 4x dictionary size change reconstruction loss?', answer: 'Slightly.', central: false, answer_type: 'partial', evidence_anchor: 'R3', confidence: 'medium', review_status: 'proposed' },
    { question: 'Does an 8x dictionary size change reconstruction loss?', answer: 'More.', central: false, answer_type: 'partial', evidence_anchor: 'R4', confidence: 'medium', review_status: 'proposed' }
  ],
  stated_open_questions: [],
  verification: [
    { question: 'Do sparse autoencoders recover monosemantic features in a 1-layer transformer?', status: 'faithful' },
    { question: 'Do sparse autoencoders recover monosemantic features in a 2-layer transformer?', status: 'faithful' },
    { question: 'Does a 4x dictionary size change reconstruction loss?', status: 'faithful' },
    { question: 'Does an 8x dictionary size change reconstruction loss?', status: 'faithful' }
  ]
};

export const PAPER = {
  id: 'arxiv-2501.00010',
  arxiv_id: '2501.00010',
  title: 'Sparse autoencoders recover monosemantic features',
  abstract: 'We train sparse autoencoders on small transformers.',
  authors: ['A. Researcher'],
  published: '2025-02-01',
  primary_category: 'cs.LG',
  url: 'https://arxiv.org/abs/2501.00010',
  screen: 'in_scope',
  screen_reason: 'decomposition method',
  text_status: 'full_text',
  input_type: 'full_text',
  text_path: 'cache/arxiv-2501.00010.txt',
  char_count: 1000,
  processed: true
};

// A second paper, published later, so placement runs it after the first. Its
// questions land under the same goal (o2); one of them joins the intermediate so
// that the intermediate gathers closed questions from two papers (the F1 breadth
// test — a single-paper intermediate is rejected before review).
export const STAGE1_2 = {
  paper_doi: 'arXiv:2501.00020',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.5', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'explicit',
  stated_motivation: { statement: 'Whether sparse autoencoders transfer across model families.', cites_seed_review: false },
  questions: [
    { question: 'Do sparse autoencoders recover monosemantic features in a 6-layer transformer?', answer: 'Mostly.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' },
    { question: 'Do sparse-autoencoder features transfer between two model families?', answer: 'Partly.', central: false, answer_type: 'partial', evidence_anchor: 'R2', confidence: 'medium', review_status: 'proposed' }
  ],
  stated_open_questions: [],
  verification: [
    { question: 'Do sparse autoencoders recover monosemantic features in a 6-layer transformer?', status: 'faithful' },
    { question: 'Do sparse-autoencoder features transfer between two model families?', status: 'faithful' }
  ]
};

export const PAPER2 = {
  id: 'arxiv-2501.00020',
  arxiv_id: '2501.00020',
  title: 'Sparse autoencoder features across model families',
  abstract: 'We test sparse autoencoders on larger and different transformers.',
  authors: ['B. Researcher'],
  published: '2025-03-01',
  primary_category: 'cs.LG',
  url: 'https://arxiv.org/abs/2501.00020',
  screen: 'in_scope',
  screen_reason: 'decomposition method',
  text_status: 'full_text',
  input_type: 'full_text',
  text_path: 'cache/arxiv-2501.00020.txt',
  char_count: 1000,
  processed: true
};

const PLACE = {
  decisions: [
    { ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'a sparse dictionary learning result' },
    { ref: 'C1', decision: 'place_under', target_id: 'o2', reason: 'a sparse dictionary learning result' },
    { ref: 'C2', decision: 'place_under', target_id: 'o2', reason: 'a dictionary-size result' },
    { ref: 'C3', decision: 'place_under', target_id: 'o2', reason: 'a dictionary-size result' }
  ]
};

const MERGED_QUESTION = 'How well do sparse autoencoders recover monosemantic features in small transformers?';
const INTERMEDIATE_QUESTION = 'How do sparse autoencoders behave as model and dictionary size grow?';

const RESTRUCTURE = {
  proposals: [
    { kind: 'merge_closed', parent_id: 'o2', question: MERGED_QUESTION, child_ids: ['c1', 'c2'], rationale: 'same paper, same goal (divergence test)' },
    // The intermediate gathers c3 (paper 1) and c5 (paper 2), so it spans two
    // papers and passes the F1 breadth pre-check.
    { kind: 'intermediate', parent_id: 'o2', question: INTERMEDIATE_QUESTION, child_ids: ['c3', 'c5'], rationale: 'a narrower shared goal spanning two papers' }
  ]
};

export const RUN_FIXTURE = { MERGED_QUESTION, INTERMEDIATE_QUESTION };

// Build a pre-seeded graph (root o1, children o2 and o3) with a small fan-out
// band so one goal easily runs over it.
export function setupRunFixture(dir) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);

  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  config.budgets.max_generated_gaps = 1;
  writeJsonAtomic(paths.config, config);

  writeJsonAtomic(paths.papers, { papers: [PAPER, PAPER2] });
  writeFileAtomic(join(paths.stage1Dir, 'arxiv-2501.00010.stage1.json'), JSON.stringify(STAGE1));
  writeFileAtomic(join(paths.stage1Dir, 'arxiv-2501.00020.stage1.json'), JSON.stringify(STAGE1_2));

  const graph = createGraph({
    name: 'run',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'From the seed review.' };
  const o1 = addOpen(graph, { question: 'How can a neural network be decomposed into interpretable parts?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  addOpen(graph, { question: "How can a model's activations be decomposed with sparse dictionary learning?", parentIds: [o1], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  addOpen(graph, { question: "How can a model's parameters be decomposed into interpretable components?", parentIds: [o1], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  writeJsonAtomic(paths.graph, graph);
}

// Create a run dir, apply a config patch, and write a caller-built graph. The
// builder receives a fresh graph (root o1, goals o2 and o3) and may add nodes.
export function makeRun(dir, { build, config: patch } = {}) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  if (patch) {
    const config = JSON.parse(readFileSync(paths.config, 'utf8'));
    Object.assign(config.budgets, patch.budgets || {});
    Object.assign(config.search, patch.search || {});
    writeJsonAtomic(paths.config, config);
  }
  const graph = createGraph({
    name: 'run',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'How can a neural network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  addOpen(graph, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  addOpen(graph, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  if (build) build(graph);
  writeJsonAtomic(paths.graph, graph);
  return { paths, graph };
}

// A judge/place model driven by canned restructure, review and gap responses.
export function cannedModel({ restructure, reviews = {}, gaps, queries, onCall } = {}) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Restructure')) return { text: JSON.stringify(restructure || { proposals: [] }), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
      return {
        text: JSON.stringify({
          reviews: refs.map((ref) => {
            const verdict = reviews[ref] || 'accept';
            return {
              ref,
              verdict,
              tests: [{ test: 'gap_gain', pass: verdict === 'accept' }],
              failed_test: verdict === 'accept' ? '' : 'gap_gain',
              reason: verdict === 'accept' ? 'Earns its place.' : 'Duplicates a sibling.'
            };
          })
        }),
        usage
      };
    }
    if (prompt.includes('# Generate gap')) return { text: JSON.stringify(gaps ? gaps(prompt) : { gaps: [] }), usage };
    if (prompt.includes('# Source')) return { text: JSON.stringify(queries ? queries(prompt) : { queries: [] }), usage };
    throw new Error(`cannedModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
}

// Accept every proposal in a self-review prompt.
function acceptAll(prompt) {
  const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
  return {
    reviews: refs.map((ref) => ({
      ref,
      verdict: 'accept',
      tests: [{ test: 'gap_gain', pass: true }],
      failed_test: '',
      reason: 'Earns its place.'
    }))
  };
}

// Two gap candidates for the sparse-dictionary-learning goal only; none
// elsewhere. Match the goal line itself ("goal (o2):") so the same question
// appearing as a parent line for the intermediate does not trigger gaps there.
function gapsFor(prompt) {
  if (prompt.includes('goal (o2):')) {
    return {
      gaps: [
        { question: 'Do sparse autoencoders recover monosemantic features in vision transformers?', rationale: 'no child covers vision', gap_type: 'missing_aspect', grounds: ['o2'] },
        { question: 'Do sparse-autoencoder features transfer across model families?', rationale: 'transfer is untested', gap_type: 'untried_route', grounds: ['o2'] }
      ]
    };
  }
  return { gaps: [] };
}

// One injected model for place, self-review, restructure and gaps.
export function mockRunModel({ onCall } = {}) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 100, outputTokens: 50 };
    if (prompt.includes('# Place')) return { text: JSON.stringify(PLACE), usage };
    if (prompt.includes('# Self-review')) return { text: JSON.stringify(acceptAll(prompt)), usage };
    if (prompt.includes('# Restructure')) return { text: JSON.stringify(RESTRUCTURE), usage };
    if (prompt.includes('# Generate gap')) return { text: JSON.stringify(gapsFor(prompt)), usage };
    throw new Error(`mockRunModel: unexpected prompt starting "${prompt.slice(0, 40)}"`);
  };
}
