import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, addGap, insertIntermediate } from '../src/graph.js';
import {
  buildOrcaImport,
  validateOrcaImport,
  exportOrca,
  kindValue,
  seedReviewRaisedBy,
  shortenQuestion
} from '../src/export-orca.js';

const silent = { log: () => {}, error: () => {} };
const review = { verdict: 'machine_accepted', tests: [], reason: 'ok' };
const LONG = 'Does a variance-gated variational autoencoder estimate individual manifold dimensions and reach sparser latents at matched reconstruction error than sparse autoencoders and ordinary variational autoencoders on synthetic data, image data, language model activations and plain text corpora of several kinds?';

// A graph exercising every node origin, answer type, a multi-parent node, and an
// over-long question.
function build() {
  const g = createGraph({
    name: 'demo',
    field: 'f',
    seed_review: { id: 'arXiv:2501.16496', title: 't', url: 'u', section: 's' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 }
  });
  // review_goal (root) and a review_goal child.
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'full', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'acts', review }, { step: 'seed' });
  // a generated goal proposed during placement (no gap_type) -> "goal".
  const og = addOpen(g, { question: 'How can SAE latents be grounded in model output?', parentIds: [o2], origin: 'generated', rationale: 'proposed goal', ideal: 'grounded', relation: 'r', review }, { step: 'place' });
  // closed children under o2, each a different answer type and paper.
  const c1 = addClosed(g, { question: 'Do sparse autoencoders recover features on model A?', parentIds: [o2], answers: [{ paper_id: 'arxiv-aa', answer: 'Yes, cleanly.', answer_type: 'direct', evidence_anchor: 'Fig 1' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  const c2 = addClosed(g, { question: 'Does the method change behaviour in mice?', parentIds: [o2], answers: [{ paper_id: 'arxiv-aa', answer: 'Partly, only in adolescents.', answer_type: 'partial', evidence_anchor: 'Fig 2' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  const c3 = addClosed(g, { question: 'Does the intervention have any measurable effect?', parentIds: [o2], answers: [{ paper_id: 'arxiv-bb', answer: 'No effect was found.', answer_type: 'null', evidence_anchor: 'Table 1' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  // a split intermediate (origin restructure) grouping two of o2's closed children -> "goal".
  insertIntermediate(g, { question: 'How well does the method recover features in practice?', parentId: o2, childIds: [c1, c2], rationale: 'aspect', ideal: 'practice', relation: 'r', review }, { step: 'split' });
  // a stated-in-paper open question (gap) -> "paper_open", with raised_by.
  addGap(g, { question: 'Can meta-SAEs mitigate feature absorption?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'arxiv-aa', anchor: 'Discussion' }], rationale: 'gap' }, { step: 'place' });
  // a generated gap with a gap_type -> "ai_open".
  addGap(g, { question: 'Do features transfer across model families?', parentIds: [og], origin: 'generated', gapType: 'missing_aspect', grounds: [c1], rationale: 'gap', review }, { step: 'gaps' });
  // a multi-parent closed node (first-parent choice + warning).
  addClosed(g, { question: 'Does decomposition quality predict grounding?', parentIds: [o2, og], answers: [{ paper_id: 'arxiv-bb', answer: 'It correlates.', answer_type: 'theoretical', evidence_anchor: 'Sec 4' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  // an over-long closed question (shortened on export).
  addClosed(g, { question: LONG, parentIds: [o2], answers: [{ paper_id: 'arxiv-bb', answer: 'Yes.', answer_type: 'method', evidence_anchor: 'Sec 5' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  // an unplaced closed node (must NOT be exported).
  g.nodes.push({ id: 'c999', kind: 'closed', question: 'An unplaced question.', parent_ids: [], origin: 'extracted', answers: [{ paper_id: 'arxiv-bb', answer: 'x', answer_type: 'direct', evidence_anchor: 'Sec 6' }], rationale: 'unplaced', status: 'unplaced' });

  g.papers.push({ id: 'arxiv-aa', title: 'Absorption in SAEs', link: 'https://arxiv.org/abs/2409.14507', published: '2024-09-01', screen: 'in_scope', processed: true, closed_question_ids: [c1, c2] });
  g.papers.push({ id: 'arxiv-bb', title: 'A journal paper', link: 'https://example.org/paper', published: '2025-03-01', screen: 'in_scope', processed: true, closed_question_ids: [c3] });
  return g;
}

// papers.json records a venue for arxiv-bb (a journal paper) and none for arxiv-aa.
const PAPERS = [
  { id: 'arxiv-aa', arxiv_id: '2409.14507', title: 'Absorption in SAEs', url: 'https://arxiv.org/abs/2409.14507', published: '2024-09-01' },
  { id: 'arxiv-bb', title: 'A journal paper', url: 'https://example.org/paper', published: '2025-03-01', venue: 'Journal of Decomposition' }
];

// Stage 1 for arxiv-aa: its first question is central; the second was corrected.
const STAGE1_AA = {
  paper_doi: 'arXiv:2409.14507', input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.7', framework_version: '0.9.0', run_date: '2026-12-18' },
  goal_link: 'explicit', stated_motivation: { statement: 'x', cites_seed_review: true },
  questions: [
    { question: 'Do sparse autoencoders recover features on model A?', answer: 'Yes, cleanly.', central: true, answer_type: 'direct', evidence_anchor: 'Fig 1', confidence: 'high', review_status: 'proposed' },
    { question: 'Does the method change behaviour in mice?', answer: 'Partly, only in adolescents.', central: false, answer_type: 'partial', evidence_anchor: 'Fig 2', confidence: 'medium', review_status: 'proposed' }
  ],
  stated_open_questions: [],
  verification: [
    { question: 'Do sparse autoencoders recover features on model A?', status: 'faithful' },
    { question: 'Does the method change behaviour in mice?', status: 'corrected', original_answer: 'Yes in all mice.' }
  ]
};

const getStage1 = (id) => (id === 'arxiv-aa' ? STAGE1_AA : null);

function built() {
  return buildOrcaImport({ graph: build(), papers: PAPERS, getStage1, version: '0.9', generatedOn: '2026-12-18' });
}

test('kindValue maps each node origin', () => {
  assert.equal(kindValue({ kind: 'closed' }), 'answered');
  assert.equal(kindValue({ kind: 'open', origin: 'seed_review' }), 'review_goal');
  assert.equal(kindValue({ kind: 'open', origin: 'stated_in_paper' }), 'paper_open');
  assert.equal(kindValue({ kind: 'open', origin: 'generated' }), 'goal'); // placement goal
  assert.equal(kindValue({ kind: 'open', origin: 'restructure' }), 'goal'); // intermediate / split
  assert.equal(kindValue({ kind: 'open', origin: 'generated', gap_type: 'missing_aspect' }), 'ai_open');
});

test('tag mapping for every origin and answer type', () => {
  const { data } = built();
  const q = (id) => data.questions.find((x) => x.id === id);
  const byText = (t) => data.questions.find((x) => x.text === t);
  // Only review_goal and ai_open carry a Kind tag now.
  assert.deepEqual(q('o1').tags.kind, ['review_goal']);
  assert.deepEqual(q('o2').tags.kind, ['review_goal']);
  // A placement goal and a split intermediate are no longer Kind-tagged.
  assert.equal(q('o3').tags.kind, undefined); // generated placement goal
  assert.equal(q('o4').tags.kind, undefined); // split intermediate (origin restructure)
  // A stated-in-paper question is no longer Kind-tagged (its "Raised by" shows the paper).
  const paperRaised = byText('Can meta-SAEs mitigate feature absorption?');
  assert.equal(paperRaised.tags.kind, undefined);
  assert.equal(paperRaised.tags.gap_type, undefined);
  // The generated gap keeps its ai_open Kind tag and its gap_type.
  const aiOpen = byText('Do features transfer across model families?');
  assert.deepEqual(aiOpen.tags.kind, ['ai_open']);
  assert.deepEqual(aiOpen.tags.gap_type, ['missing_aspect']);
  // Answered (closed) questions carry no kind tag (SPEC v0.10).
  assert.equal(q('c1').tags.kind, undefined);
  // The Kind tag group declares only review_goal and ai_open.
  const kindGroup = data.tag_groups.find((g) => g.key === 'kind');
  assert.deepEqual(kindGroup.values.map((v) => v.key).sort(), ['ai_open', 'review_goal']);
  // Non-direct answer types are carried through; direct answers carry no
  // answer_type tag (SPEC v0.10).
  const types = new Set(data.answers.flatMap((a) => a.tags.answer_type || []));
  for (const t of ['partial', 'null', 'theoretical', 'method']) assert.ok(types.has(t), `answer_type ${t}`);
  assert.equal(types.has('direct'), false, 'direct answers are not tagged');
  // unplaced node excluded.
  assert.equal(q('c999'), undefined);
});

test('raised_by names the raising paper on a stated question, as a plain URL string', () => {
  const { data } = built();
  const paperRaised = data.questions.find((x) => x.text === 'Can meta-SAEs mitigate feature absorption?');
  assert.deepEqual(paperRaised.raised_by, ['https://arxiv.org/abs/2409.14507']);
});

test('a seed_review goal records the review as a titled raised_by object', () => {
  const { data } = built();
  // build()'s seed_review has title "t", url "u" and a section with no number.
  assert.deepEqual(data.questions.find((x) => x.id === 'o1').raised_by, [{ url: 'u', title: 't' }]);
  assert.deepEqual(data.questions.find((x) => x.id === 'o2').raised_by, [{ url: 'u', title: 't' }]);
  // seedReviewRaisedBy: a leading section number is named; none -> title alone; no url -> null.
  assert.deepEqual(
    seedReviewRaisedBy({ url: 'https://arxiv.org/abs/2501.16496', title: 'Open Problems', section: '2.1.2 Neural network decomposition' }),
    { url: 'https://arxiv.org/abs/2501.16496', title: 'Open Problems (section 2.1.2)' }
  );
  assert.deepEqual(seedReviewRaisedBy({ url: 'u', title: 'Only a title', section: 'Discussion' }), { url: 'u', title: 'Only a title' });
  assert.equal(seedReviewRaisedBy({ title: 't', section: '1' }), null);
});

test('the Central question tag group is kept but not shown on cards', () => {
  const { data } = built();
  const central = data.tag_groups.find((g) => g.key === 'central');
  assert.ok(central, 'the central group is still emitted');
  assert.equal(central.show_on_cards, false);
  assert.deepEqual(central.values.map((v) => v.key), ['yes']);
});

test('first parent is used, with a warning naming the others', () => {
  const { data, warnings } = built();
  const multi = data.questions.find((x) => x.text === 'Does decomposition quality predict grounding?');
  assert.equal(multi.parent, 'o2'); // first parent
  assert.ok(warnings.some((w) => w.includes(multi.id) && w.includes('o3')), 'warning names the dropped parent');
});

test('central tag from the stage 1 record; no answer_check group (SPEC v0.10)', () => {
  const { data } = built();
  const central = data.answers.find((a) => a.id === 'c1:arxiv-aa');
  assert.deepEqual(central.tags.central, ['yes']);
  // The answer_check group is gone — verification is run bookkeeping, not a reader tag.
  assert.equal(central.tags.answer_check, undefined);
  assert.equal(data.tag_groups.some((g) => g.key === 'answer_check'), false);
  const corrected = data.answers.find((a) => a.id === 'c2:arxiv-aa');
  assert.equal(corrected.tags.central, undefined); // not central
  assert.equal(corrected.tags.answer_check, undefined);
});

test('publisher is the venue, else arXiv, else omitted', () => {
  const { data } = built();
  const arxivAns = data.answers.find((a) => a.id === 'c1:arxiv-aa');
  assert.equal(arxivAns.publisher, 'arXiv');
  const journalAns = data.answers.find((a) => a.id === 'c3:arxiv-bb');
  assert.equal(journalAns.publisher, 'Journal of Decomposition');
});

test('an over-long question is shortened at a word boundary with an ellipsis, and warned', () => {
  const { data, warnings } = built();
  const q = data.questions.find((x) => x.text.endsWith('…'));
  assert.ok(q, 'a shortened question exists');
  assert.ok(q.text.length <= 255);
  assert.ok(!q.text.endsWith(' …'));
  assert.ok(warnings.some((w) => w.includes(q.id) && /characters/.test(w)));
  // shortenQuestion itself: boundary and length.
  const s = shortenQuestion(LONG);
  assert.ok(s.length <= 255 && s.endsWith('…') && !/\s…$/.test(s));
  assert.equal(shortenQuestion('short'), 'short');
});

test('the built output passes every orca-import/1 rule', () => {
  const { data } = built();
  assert.deepEqual(validateOrcaImport(data), []);
  assert.equal(data.format, 'orca-import/1');
  assert.equal(data.source.key, 'question-extraction:demo');
  assert.equal(data.source.name, 'question-extraction');
  assert.equal(data.source.version, '0.9');
  assert.equal(data.source.generated_on, '2026-12-18');
});

test('validateOrcaImport catches the format rules', () => {
  const base = { format: 'orca-import/1', source: { key: 'k' }, tag_groups: [{ key: 'kind', name: 'Kind', applies_to: 'question', values: [{ key: 'goal', label: 'Goal' }] }], questions: [{ id: 'q1', text: 'A?', parent: null, tags: { kind: ['goal'] } }], answers: [] };
  assert.deepEqual(validateOrcaImport(base), []);
  // missing parent
  assert.ok(validateOrcaImport({ ...base, questions: [{ id: 'q1', text: 'A?', parent: 'nope', tags: {} }] }).some((e) => /parent/.test(e)));
  // cycle
  assert.ok(validateOrcaImport({ ...base, questions: [{ id: 'a', text: 'A?', parent: 'b', tags: {} }, { id: 'b', text: 'B?', parent: 'a', tags: {} }] }).some((e) => /ancestor|cycle/.test(e)));
  // bad url
  assert.ok(validateOrcaImport({ ...base, answers: [{ id: 'x', question: 'q1', url: 'ftp://x', title: 't', published_on: '2025-01-01' }] }).some((e) => /url/.test(e)));
  // text too long
  assert.ok(validateOrcaImport({ ...base, questions: [{ id: 'q1', text: 'x'.repeat(256), parent: null, tags: {} }] }).some((e) => /1–255|255/.test(e)));
  // undeclared tag value
  assert.ok(validateOrcaImport({ ...base, questions: [{ id: 'q1', text: 'A?', parent: null, tags: { kind: ['nope'] } }] }).some((e) => /undeclared value/.test(e)));
});

test('exportOrca writes a valid file and prints counts', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-orca-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'demo' });
    writeJsonAtomic(runPaths(dir).graph, build());
    writeJsonAtomic(runPaths(dir).papers, { papers: PAPERS });
    writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-aa.stage1.json'), JSON.stringify(STAGE1_AA));
    const res = exportOrca({ dir, now: new Date('2026-12-18T12:00:00'), logger: silent });
    const out = join(dir, 'orca-import.json');
    assert.ok(existsSync(out));
    const data = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(validateOrcaImport(data), []);
    assert.equal(data.format, 'orca-import/1');
    assert.ok(res.counts.answers >= 4);
    assert.ok(res.counts.questions_by_kind.review_goal === 2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

function baseGraph() {
  return createGraph({
    name: 'demo',
    field: 'f',
    seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 }
  });
}

test('a LaTeX paper title is exported as plain Unicode text', () => {
  const g = baseGraph();
  const o1 = addOpen(g, { question: 'Root?', origin: 'seed_review', rationale: 'root', ideal: 'x', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'Sub-goal?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'y', review }, { step: 'seed' });
  const c1 = addClosed(g, { question: 'Leaf?', parentIds: [o2], answers: [{ paper_id: 'arxiv-cc', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'Fig 1' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  const latex = 'C$^{2}$R: Cross-sample $\\alpha$';
  g.papers.push({ id: 'arxiv-cc', title: latex, link: 'https://arxiv.org/abs/1', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [c1] });
  const { data } = buildOrcaImport({ graph: g, papers: [{ id: 'arxiv-cc', title: latex, url: 'https://arxiv.org/abs/1', published: '2025-01-01' }], getStage1: () => null, version: '0.9', generatedOn: '2026-12-18' });
  const ans = data.answers.find((a) => a.id === `${c1}:arxiv-cc`);
  assert.equal(ans.title, 'C²R: Cross-sample α');
  assert.equal(ans.title.includes('$'), false);
  assert.deepEqual(validateOrcaImport(data), []);
});

test('a closed question under a root gets the "No sub-goal yet" placement tag; one under a sub-goal does not', () => {
  const g = baseGraph();
  const o1 = addOpen(g, { question: 'Root?', origin: 'seed_review', rationale: 'root', ideal: 'x', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'Sub-goal?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'y', review }, { step: 'seed' });
  const underRoot = addClosed(g, { question: 'Directly under the root?', parentIds: [o1], answers: [{ paper_id: 'arxiv-aa', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'Fig 1' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  const underGoal = addClosed(g, { question: 'Under a sub-goal?', parentIds: [o2], answers: [{ paper_id: 'arxiv-aa', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'Fig 2' }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  g.papers.push({ id: 'arxiv-aa', title: 't', link: 'https://arxiv.org/abs/1', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [underRoot, underGoal] });
  const { data } = buildOrcaImport({ graph: g, papers: [{ id: 'arxiv-aa', title: 't', url: 'https://arxiv.org/abs/1', published: '2025-01-01' }], getStage1: () => null, version: '0.9', generatedOn: '2026-12-18' });
  const q = (id) => data.questions.find((x) => x.id === id);
  assert.deepEqual(q(underRoot).tags.placement, ['no_subgoal']);
  assert.equal(q(underGoal).tags.placement, undefined);
  // The group is emitted (at least one question uses it) and declares the value.
  const grp = data.tag_groups.find((gg) => gg.key === 'placement');
  assert.ok(grp && grp.values.some((v) => v.key === 'no_subgoal' && v.label === 'No sub-goal yet'));
  assert.deepEqual(validateOrcaImport(data), []);
});

test('a validation failure stops the export without writing a file', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-orca-fail-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'demo' });
    // An active node whose first parent is not an exported (active) node: the
    // builder emits a dangling parent, which the format forbids.
    const g = {
      run: { name: 'demo' },
      nodes: [
        { id: 'o1', kind: 'open', question: 'Root?', parent_ids: [], origin: 'seed_review', rationale: 'r', status: 'active' },
        { id: 'c1', kind: 'closed', question: 'Leaf?', parent_ids: ['oGHOST'], origin: 'extracted', rationale: 'r', status: 'active', answers: [{ paper_id: 'arxiv-aa', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'x' }] }
      ],
      papers: [{ id: 'arxiv-aa', title: 't', link: 'https://arxiv.org/abs/1', published: '2025-01-01' }],
      history: []
    };
    writeJsonAtomic(runPaths(dir).graph, g);
    writeJsonAtomic(runPaths(dir).papers, { papers: [] });
    assert.throws(() => exportOrca({ dir, logger: silent }), /validation|parent/i);
    assert.equal(existsSync(join(dir, 'orca-import.json')), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
