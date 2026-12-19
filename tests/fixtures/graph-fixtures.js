// Shared fixtures and a mocked model for the seed/place/report tests and the
// end-to-end test. The mock branches on the prompt so one injected callModelImpl
// serves the seed, place and self-review steps with no network.

import { createGraph, addOpen, addClosed, addGap, markUnplaced } from '../../src/graph.js';

export const SEED_RESPONSE = {
  roots: [
    {
      question: 'How can a neural network be decomposed into interpretable parts?',
      anchor: '2.1.2',
      ideal: 'A full, faithful decomposition of any network into human-interpretable parts.',
      children: [
        {
          question: "How can a model's activations be decomposed with sparse dictionary learning?",
          anchor: '2.1.2 (a)',
          ideal: 'Activations decompose into a sparse basis of monosemantic features.',
          cited_papers: 6
        },
        {
          question: "How can a model's parameters be decomposed into interpretable components?",
          anchor: '2.1.2 (b)',
          ideal: 'Parameters decompose into interpretable components explaining behaviour.',
          cited_papers: 4
        }
      ]
    }
  ]
};

// Decisions reference ids the seed step creates deterministically: o1 (root),
// o2 and o3 (its children). Paper 1 runs first and creates c1 (from C0).
export const PLACE_P1 = {
  decisions: [
    { ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'a sparse dictionary learning result' },
    {
      ref: 'C1',
      decision: 'propose_open',
      question: 'How can the quality of a decomposition be evaluated?',
      parent_id: 'o1',
      rationale: 'evaluation of decompositions is a distinct goal'
    },
    { ref: 'S0', decision: 'place_under', target_id: 'o2', reason: 'states a scaling gap for this goal' }
  ]
};

export const PLACE_P2 = {
  decisions: [
    { ref: 'C0', decision: 'same_as', target_id: 'c1', reason: 'the same question, as a replication' },
    {
      ref: 'C1',
      decision: 'propose_open',
      question: 'How can sparse autoencoders and probing be combined?',
      parent_id: 'o1',
      rationale: 'combine two methods'
    },
    { ref: 'C2', decision: 'unplaced', reason: 'No root covers vision feature-splitting.' }
  ]
};

export const STAGE1_P1 = {
  paper_doi: 'arXiv:2501.00010',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'explicit',
  stated_motivation: { statement: 'Whether sparse autoencoders yield interpretable features.', cites_seed_review: true },
  questions: [
    {
      question: 'Do sparse autoencoders recover monosemantic features in a small transformer?',
      answer: 'Yes; most learned dictionary features were monosemantic.',
      central: true,
      answer_type: 'direct',
      evidence_anchor: 'Results 4',
      confidence: 'high',
      review_status: 'proposed'
    },
    {
      question: 'Can decomposition quality be scored without ground-truth features?',
      answer: 'A proposed metric tracks recovery of known features.',
      central: false,
      answer_type: 'method',
      evidence_anchor: 'Results 5',
      confidence: 'medium',
      review_status: 'proposed'
    }
  ],
  stated_open_questions: [
    {
      question: 'Do sparse autoencoders scale to frontier-size models?',
      kind: 'future_work',
      evidence_anchor: 'Discussion'
    }
  ],
  verification: [
    { question: 'Do sparse autoencoders recover monosemantic features in a small transformer?', status: 'faithful' },
    { question: 'Can decomposition quality be scored without ground-truth features?', status: 'faithful' }
  ]
};

export const STAGE1_P2 = {
  paper_doi: 'arXiv:2501.00020',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'vague',
  stated_motivation: { statement: 'Whether SAE monosemanticity replicates and how it relates to probing.', cites_seed_review: false },
  questions: [
    {
      question: 'Do sparse autoencoders recover monosemantic features in a small transformer?',
      answer: 'Replicated on another model; features were again mostly monosemantic.',
      central: true,
      answer_type: 'replication',
      evidence_anchor: 'Results 3',
      confidence: 'high',
      review_status: 'proposed'
    },
    {
      question: 'How can sparse autoencoders and probing be combined?',
      answer: 'A combined pipeline is sketched.',
      central: false,
      answer_type: 'direct',
      evidence_anchor: 'Results 6',
      confidence: 'low',
      review_status: 'proposed'
    },
    {
      question: 'Does feature splitting increase with dictionary size on vision models?',
      answer: 'Unclear from the data shown.',
      central: false,
      answer_type: 'partial',
      evidence_anchor: 'Results 7',
      confidence: 'low',
      review_status: 'proposed'
    }
  ],
  stated_open_questions: [],
  verification: [
    { question: 'Do sparse autoencoders recover monosemantic features in a small transformer?', status: 'faithful' },
    { question: 'How can sparse autoencoders and probing be combined?', status: 'faithful' },
    { question: 'Does feature splitting increase with dictionary size on vision models?', status: 'faithful' }
  ]
};

export const PAPERS = {
  papers: [
    {
      id: 'arxiv-2501.00010',
      arxiv_id: '2501.00010',
      title: 'Sparse autoencoders recover monosemantic features',
      abstract: 'We train sparse autoencoders on a small transformer.',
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
    },
    {
      id: 'arxiv-2501.00020',
      arxiv_id: '2501.00020',
      title: 'Replicating sparse autoencoder monosemanticity',
      abstract: 'We replicate SAE monosemanticity and probe feature splitting.',
      authors: ['B. Scientist'],
      published: '2025-05-01',
      primary_category: 'cs.LG',
      url: 'https://arxiv.org/abs/2501.00020',
      screen: 'in_scope',
      screen_reason: 'decomposition method',
      text_status: 'full_text',
      input_type: 'full_text',
      text_path: 'cache/arxiv-2501.00020.txt',
      char_count: 1000,
      processed: true
    }
  ]
};

// A three-level graph (root → open child → closed/gap leaves) with a
// multi-parent closed node and an unplaced node, for the outline test.
export function buildThreeLevelGraph() {
  const g = createGraph({
    name: 'demo',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 3, fan_out_max: 8, max_depth: 4 }
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'From the seed review.' };
  const root = addOpen(g, { question: 'How can a neural network be decomposed into interpretable parts?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: "How can a model's activations be decomposed with sparse dictionary learning?", parentIds: [root], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  const o3 = addOpen(g, { question: "How can a model's parameters be decomposed into interpretable components?", parentIds: [root], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  addClosed(g, { question: 'Do sparse autoencoders recover monosemantic features in a small transformer?', parentIds: [o2], answers: [{ paper_id: 'arxiv-2501.00010', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R4' }], origin: 'extracted', rationale: 'leaf' });
  addClosed(g, { question: 'Can a decomposition be evaluated without ground-truth features?', parentIds: [o2, o3], answers: [{ paper_id: 'arxiv-2501.00010', answer: 'A metric.', answer_type: 'method', evidence_anchor: 'R5' }], origin: 'extracted', rationale: 'multi-parent leaf' });
  addGap(g, { question: 'Do sparse autoencoders scale to frontier-size models?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'arxiv-2501.00010', anchor: 'Discussion' }], rationale: 'gap' });
  markUnplaced(g, { question: 'Does feature splitting increase with dictionary size on vision models?', answers: [{ paper_id: 'arxiv-2501.00020', answer: 'Unclear.', answer_type: 'partial', evidence_anchor: 'R7' }], origin: 'extracted', rationale: 'no fit' });
  return g;
}

// One injected model for every Phase B step. Branches on the prompt heading.
// `failPlaceFor` lists paper ids whose place call should return invalid JSON, so
// the place step fails after its retry.
export function mockModel({ onCall, failPlaceFor = [] } = {}) {
  const failSet = new Set(failPlaceFor);
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 100, outputTokens: 50 };
    if (prompt.includes('# Seed')) {
      return { text: JSON.stringify(SEED_RESPONSE), usage };
    }
    if (prompt.includes('# Self-review')) {
      // Decide per proposal block: accept gap proposals and the evaluation goal;
      // reject other goals. Each block runs from its `ref:` line to the next.
      const matches = [...prompt.matchAll(/ref:\s*([PG]\d+)/g)];
      const reviews = matches.map((m, idx) => {
        const start = m.index;
        const end = idx + 1 < matches.length ? matches[idx + 1].index : prompt.length;
        const block = prompt.slice(start, end);
        const isGap = /proposal kind:\s*gap/.test(block);
        const accept = isGap || /proposed open question:[^\n]*quality of a decomposition/.test(block);
        return accept
          ? {
              ref: m[1],
              verdict: 'accept',
              tests: [
                { test: 'fit', pass: true },
                { test: 'meaningfulness', pass: true },
                { test: 'novelty', pass: true }
              ],
              failed_test: '',
              reason: isGap ? 'A genuine open gap a researcher could take up.' : 'Exposes evaluation as a new goal.'
            }
          : {
              ref: m[1],
              verdict: 'reject',
              tests: [{ test: 'gap_gain', pass: false }],
              failed_test: 'gap_gain',
              reason: 'A conjunction of two methods that exposes nothing new.'
            };
      });
      return { text: JSON.stringify({ reviews }), usage };
    }
    if (prompt.includes('# Place')) {
      // Read the paper being placed from its "Paper id:" marker, not from any
      // occurrence of the id (the graph outline now names the paper that raised a
      // question, which would otherwise leak paper 1's id into paper 2's prompt).
      const m = prompt.match(/Paper id:\s*\*\*([^*]+)\*\*/);
      const id = m ? m[1].trim() : prompt.includes('arxiv-2501.00010') ? 'arxiv-2501.00010' : 'arxiv-2501.00020';
      if (failSet.has(id)) return { text: 'this is not valid JSON {{{', usage };
      const body = id === 'arxiv-2501.00010' ? PLACE_P1 : PLACE_P2;
      return { text: JSON.stringify(body), usage };
    }
    throw new Error('mockModel: unexpected prompt');
  };
}
