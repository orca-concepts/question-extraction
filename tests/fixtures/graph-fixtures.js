// Shared fixtures and a mocked model for the seed/place/report tests and the
// end-to-end test. The mock branches on the prompt so one injected callModelImpl
// serves the seed, place and self-review steps with no network.

export const SEED_RESPONSE = {
  roots: [
    {
      question: 'How can a neural network be decomposed into interpretable parts?',
      anchor: '2.1.2',
      children: [
        {
          question: "How can a model's activations be decomposed with sparse dictionary learning?",
          anchor: '2.1.2 (a)',
          cited_papers: 6
        },
        {
          question: "How can a model's parameters be decomposed into interpretable components?",
          anchor: '2.1.2 (b)',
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
  provenance: { model: 'm', prompt_version: '0.2', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'explicit',
  questions: [
    {
      question: 'Do sparse autoencoders recover monosemantic features in a small transformer?',
      answer: 'Yes; most learned dictionary features were monosemantic.',
      answer_type: 'direct',
      evidence_anchor: 'Results 4',
      confidence: 'high',
      review_status: 'proposed'
    },
    {
      question: 'Can decomposition quality be scored without ground-truth features?',
      answer: 'A proposed metric tracks recovery of known features.',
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
  ]
};

export const STAGE1_P2 = {
  paper_doi: 'arXiv:2501.00020',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.2', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'vague',
  questions: [
    {
      question: 'Do sparse autoencoders recover monosemantic features in a small transformer?',
      answer: 'Replicated on another model; features were again mostly monosemantic.',
      answer_type: 'replication',
      evidence_anchor: 'Results 3',
      confidence: 'high',
      review_status: 'proposed'
    },
    {
      question: 'How can sparse autoencoders and probing be combined?',
      answer: 'A combined pipeline is sketched.',
      answer_type: 'direct',
      evidence_anchor: 'Results 6',
      confidence: 'low',
      review_status: 'proposed'
    },
    {
      question: 'Does feature splitting increase with dictionary size on vision models?',
      answer: 'Unclear from the data shown.',
      answer_type: 'partial',
      evidence_anchor: 'Results 7',
      confidence: 'low',
      review_status: 'proposed'
    }
  ],
  stated_open_questions: []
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

// One injected model for every Phase B step. Branches on the prompt heading.
export function mockModel({ onCall } = {}) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 100, outputTokens: 50 };
    if (prompt.includes('# Seed')) {
      return { text: JSON.stringify(SEED_RESPONSE), usage };
    }
    if (prompt.includes('# Self-review')) {
      // Accept only the evaluation proposal; match the proposed-question line so
      // sibling context mentioning it does not flip the verdict.
      const accept = /proposed open question:[^\n]*quality of a decomposition/.test(prompt);
      const refs = [...prompt.matchAll(/ref:\s*(P\d+)/g)].map((m) => m[1]);
      const reviews = refs.map((ref) =>
        accept
          ? {
              ref,
              verdict: 'accept',
              tests: [
                { test: 'fit', pass: true },
                { test: 'gap_gain', pass: true },
                { test: 'meaningfulness', pass: true },
                { test: 'novelty', pass: true }
              ],
              failed_test: '',
              reason: 'Exposes evaluation as a goal the siblings did not.'
            }
          : {
              ref,
              verdict: 'reject',
              tests: [{ test: 'gap_gain', pass: false }],
              failed_test: 'gap_gain',
              reason: 'A conjunction of two methods that exposes nothing new.'
            }
      );
      return { text: JSON.stringify({ reviews }), usage };
    }
    if (prompt.includes('# Place')) {
      const body = prompt.includes('arxiv-2501.00010') ? PLACE_P1 : PLACE_P2;
      return { text: JSON.stringify(body), usage };
    }
    throw new Error('mockModel: unexpected prompt');
  };
}
