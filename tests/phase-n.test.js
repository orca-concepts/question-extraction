import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { notesRun } from '../src/notes.js';
import { placeRun } from '../src/place.js';
import { matchRun } from '../src/match.js';
import { computeReport } from '../src/report.js';
import { validateRecord } from '../src/validate.js';
import { resolveNamedWork } from '../src/named-work.js';
import { buildOrcaImport } from '../src/export-orca.js';
import { readNotes, readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, addGap } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
const ans = (paper, type = 'direct', anchor = 'R1', answer = 'a') => ({ paper_id: paper, answer, answer_type: type, evidence_anchor: anchor });

// ---------------------------------------------------------------------------
// Change 1 — only new_aspect and conflict count as surprise.
// ---------------------------------------------------------------------------

// A notes model returning one check per marked child from a per-child spec.
function notesModel(spec = {}) {
  return async (_config, prompt) => {
    const goal = (/goal \((o\d+)\):/.exec(prompt) || [])[1] || '?';
    const markedLine = /marked children to check \(against the previous note\): ([^\n]+)/.exec(prompt);
    const marked = markedLine ? markedLine[1].split(',').map((s) => s.trim()) : [];
    const g = spec[goal] || {};
    const checks = marked.map((id) => ({ child: id, outcome: (g[id] && g[id].outcome) || 'expected', aspect: (g[id] && g[id].aspect) || 'base', reason: 'r' }));
    return {
      text: JSON.stringify({ ideal: 'met', aspects: [{ aspect: 'base', children: [], routes: [] }], thread: 't', disputes: '', dependencies: '', checks }),
      usage: { inputTokens: 10, outputTokens: 5 }
    };
  };
}

function seedTwoLevel(dir) {
  initRun({ dir, name: 'run' });
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', sources: [{ source_id: 'arXiv:1', anchor: '2.1.2' }], rationale: 'root', ideal: 'i', review }, { step: 'seed' });
  addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'i', review }, { step: 'seed' }); // o2
  writeJsonAtomic(runPaths(dir).graph, g);
  return g;
}

function addClosedUnder(dir, parent, paperId, date) {
  const g = readGraph(dir);
  g.papers.push({ id: paperId, title: paperId, link: 'u', published: date, screen: 'in_scope', processed: true, closed_question_ids: [] });
  addClosed(g, { question: `Q from ${paperId}?`, parentIds: [parent], answers: [ans(paperId)], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  writeJsonAtomic(runPaths(dir).graph, g);
}

test('surprise load and refresh marking ignore new_route (SPEC v0.10)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-n1-'));
  const dir = join(base, 'run');
  try {
    seedTwoLevel(dir);
    addClosedUnder(dir, 'o2', 'p1', '2025-01-10'); // c1 — founds the first note
    await notesRun({ dir, env: ENV, callModelImpl: notesModel(), now: at, logger: silent });

    // Add two new children: one new_route, one new_aspect.
    addClosedUnder(dir, 'o2', 'p2', '2025-03-10'); // c2 → new_route
    addClosedUnder(dir, 'o2', 'p3', '2025-04-10'); // c3 → new_aspect
    await notesRun({
      dir,
      env: ENV,
      callModelImpl: notesModel({ o2: { c2: { outcome: 'new_route', aspect: 'base' }, c3: { outcome: 'new_aspect', aspect: 'geometry' } } }),
      now: at,
      logger: silent
    });

    const notes = readNotes(dir);
    const o2 = notes.o2;
    // Both outcomes are counted in check_counts…
    assert.equal(o2.check_counts.new_route, 1);
    assert.equal(o2.check_counts.new_aspect, 1);
    // …and both are recorded in the surprises list…
    assert.equal(o2.surprises.length, 2);
    // …but only the new_aspect counts toward the surprise load.
    assert.equal(o2.surprise_load, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a lone new_route does not add to the load or flag the parent', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-n1b-'));
  const dir = join(base, 'run');
  try {
    seedTwoLevel(dir);
    // Give o1 a note first so there is something to (not) flag.
    addClosedUnder(dir, 'o2', 'p1', '2025-01-10'); // c1
    // Write o1's and o2's first notes.
    await notesRun({ dir, env: ENV, callModelImpl: notesModel(), now: at, logger: silent });
    // Manually ensure o1 has a note by refreshing after a child-goal change is not
    // needed; instead add a note for o1 directly.
    const notes0 = readNotes(dir);
    notes0.o1 = { ideal: 'i', aspects: [{ aspect: 'base', children: ['o2'], routes: [] }], thread: '', disputes: '', dependencies: '', revision: 1, surprises: [], check_counts: { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 }, surprise_load: 0, needs_refresh: false, child_goal_revisions: { o2: notes0.o2.revision }, sources: [], updated: { date: '2025-01-10', child_ids: ['o2'], children_covered: 1 } };
    writeJsonAtomic(runPaths(dir).notes, notes0);

    addClosedUnder(dir, 'o2', 'p2', '2025-03-10'); // c2 → new_route only
    await notesRun({ dir, env: ENV, callModelImpl: notesModel({ o2: { c2: { outcome: 'new_route', aspect: 'base' } } }), now: at, logger: silent });

    const notes = readNotes(dir);
    assert.equal(notes.o2.surprise_load, 0, 'a new route is not a surprise');
    assert.equal(notes.o2.check_counts.new_route, 1);
    assert.equal(notes.o1.needs_refresh, false, 'the parent is not flagged by a new route alone');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Change 2 — placement files answers beneath raised questions; match skips them.
// ---------------------------------------------------------------------------

test('a closed question placed beneath a raised question is reviewed, gets a relation, and match skips it', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-n2-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'i', review }, { step: 'seed' });
    // The raising paper p0 (earlier) and the raised question o3 it posed under o2.
    g.papers.push({ id: 'arxiv-2501.00001', title: 'Raiser', link: 'u0', published: '2025-01-05', screen: 'in_scope', processed: true, closed_question_ids: [] });
    const oR = addGap(g, { question: 'Do sparse autoencoders scale to frontier models?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'arxiv-2501.00001', anchor: 'Discussion' }], rationale: 'gap' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);

    const papers = {
      papers: [
        { id: 'arxiv-2501.00001', arxiv_id: '2501.00001', title: 'Raiser', published: '2025-01-05', url: 'u0', screen: 'in_scope', text_status: 'full_text', processed: true },
        { id: 'arxiv-2501.00009', arxiv_id: '2501.00009', title: 'Answerer', published: '2025-06-10', url: 'u9', screen: 'in_scope', text_status: 'full_text', processed: true }
      ]
    };
    writeJsonAtomic(runPaths(dir).papers, papers);
    const stage1 = {
      paper_doi: 'arXiv:2501.00009', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'Whether SAEs scale.', cites_seed_review: false },
      questions: [{ question: 'Do sparse autoencoders scale to a 70B model?', answer: 'Yes, they do.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [],
      verification: [{ question: 'Do sparse autoencoders scale to a 70B model?', status: 'faithful' }]
    };
    writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00009.stage1.json'), JSON.stringify(stage1));

    const relation = 'Shows SAEs still recover features at 70B, a partial answer to whether they scale.';
    const placeModel = async (_config, prompt) => {
      const usage = { inputTokens: 100, outputTokens: 50 };
      if (prompt.includes('# Place')) {
        return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'answer_raised', target_id: oR, relation, reason: 'answers the raised question' }] }), usage };
      }
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }, { test: 'grounding', pass: true }], failed_test: '', reason: 'answers it' })) }), usage };
      }
      throw new Error('unexpected prompt');
    };

    // The place prompt marks the raised question, so the place model can target it.
    let placePrompt = '';
    await placeRun({ dir, env: ENV, callModelImpl: async (c, p) => { if (p.includes('# Place')) placePrompt = p; return placeModel(c, p); }, now: at, logger: silent });
    assert.ok(new RegExp(`${oR} · open · 0 children · .*\\[raised by arxiv-2501\\.00001, 2025-01\\]`).test(placePrompt), 'the raised question is marked in the outline');

    const graph = readGraph(dir);
    const placed = graph.nodes.find((n) => n.kind === 'closed' && (n.answers || []).some((a) => a.paper_id === 'arxiv-2501.00009'));
    assert.ok(placed, 'the answering question was placed');
    assert.deepEqual(placed.parent_ids, [oR], 'it sits beneath the raised question');
    assert.equal(placed.relation, relation, 'its relation states the partial answer');
    // A match history entry was recorded via the place step (step: place), and the
    // closed node is now a descendant of the raised question.

    // Match must skip it: it is already beneath the raised question, so there are
    // no candidates and no model call is made.
    const throwIfCalled = async () => { throw new Error('match should not call the model'); };
    const res = await matchRun({ dir, env: ENV, callModelImpl: throwIfCalled, now: at, logger: silent });
    assert.equal(res.matched, 0);
    assert.equal(res.skipped, 1, 'the one raised question is skipped (its answer is already beneath it)');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Change 3 — replication naming a corpus paper offered that paper's question first;
// replicates required in schema validation.
// ---------------------------------------------------------------------------

test('resolveNamedWork matches by arXiv id and by close title', () => {
  const papers = [
    { id: 'arxiv-2501.00010', arxiv_id: '2501.00010', title: 'Sparse autoencoders recover monosemantic features' },
    { id: 'arxiv-2502.11111', arxiv_id: '2502.11111', title: 'A totally different paper about dogs' }
  ];
  // The resolver returns an array of candidate ids (Phase O).
  assert.deepEqual(resolveNamedWork('as shown by arXiv:2501.00010', papers), ['arxiv-2501.00010']);
  assert.deepEqual(resolveNamedWork('Sparse autoencoders recover monosemantic features (2024)', papers), ['arxiv-2501.00010']);
  assert.deepEqual(resolveNamedWork('some unrelated 1998 study', papers), []);
});

test('resolveNamedWork never returns the naming paper itself', () => {
  const papers = [
    { id: 'arxiv-2606.14673', arxiv_id: '2606.14673', title: 'A self-citing paper' },
    { id: 'arxiv-2501.00010', arxiv_id: '2501.00010', title: 'An earlier study it names' }
  ];
  // Naming its own id resolves to nothing, not to itself.
  assert.deepEqual(resolveNamedWork('our earlier arXiv:2606.14673 analysis', papers, 'arxiv-2606.14673'), []);
  // Naming its own title likewise.
  assert.deepEqual(resolveNamedWork('A self-citing paper', papers, 'arxiv-2606.14673'), []);
  // A genuinely different paper still resolves even with the naming paper excluded.
  assert.deepEqual(resolveNamedWork('arXiv:2501.00010', papers, 'arxiv-2606.14673'), ['arxiv-2501.00010']);
});

test('a replication naming a corpus paper is offered that paper\'s question first in the place prompt', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-n3-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'i', review }, { step: 'seed' });
    // The earlier paper pA is already placed with a closed question c1.
    g.papers.push({ id: 'arxiv-2501.00010', title: 'SAEs recover features', link: 'u', published: '2025-01-10', screen: 'in_scope', processed: true, closed_question_ids: [] });
    const c1 = addClosed(g, { question: 'Do sparse autoencoders recover monosemantic features in a small transformer?', parentIds: [o2], answers: [ans('arxiv-2501.00010')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
    // Record c1 on the paper so the exporter/placement can find it.
    g.papers.find((p) => p.id === 'arxiv-2501.00010').closed_question_ids = [c1];
    writeJsonAtomic(runPaths(dir).graph, g);

    const papers = {
      papers: [
        { id: 'arxiv-2501.00010', arxiv_id: '2501.00010', title: 'SAEs recover features', published: '2025-01-10', url: 'u', screen: 'in_scope', text_status: 'full_text', processed: true },
        { id: 'arxiv-2501.00020', arxiv_id: '2501.00020', title: 'Replication study', published: '2025-05-10', url: 'u2', screen: 'in_scope', text_status: 'full_text', processed: true }
      ]
    };
    writeJsonAtomic(runPaths(dir).papers, papers);
    const stage1 = {
      paper_doi: 'arXiv:2501.00020', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'Whether the SAE result replicates.', cites_seed_review: false },
      questions: [{ question: 'Do sparse autoencoders recover monosemantic features in a small transformer?', answer: 'Replicated; again mostly monosemantic.', central: true, answer_type: 'replication', replicates: 'arXiv:2501.00010', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [],
      verification: [{ question: 'Do sparse autoencoders recover monosemantic features in a small transformer?', status: 'faithful' }]
    };
    writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00020.stage1.json'), JSON.stringify(stage1));

    let placePrompt = '';
    const model = async (_config, prompt) => {
      const usage = { inputTokens: 100, outputTokens: 50 };
      if (prompt.includes('# Place')) {
        placePrompt = prompt;
        return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'same_as', target_id: c1, scope_comparison: 'same scope', reason: 'same question, replicated' }] }), usage };
      }
      if (prompt.includes('# Self-review')) return { text: JSON.stringify({ reviews: [] }), usage };
      throw new Error('unexpected prompt');
    };
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });

    assert.ok(/the named work \(arXiv:2501\.00010\) is in the corpus as arxiv-2501\.00010/.test(placePrompt), 'the named work is resolved and named');
    assert.ok(new RegExp(`offered first for \`same_as\`:[\\s\\S]*\\(${c1}\\)`).test(placePrompt), 'the named paper\'s closed question is offered first');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('replicates is required for a replication answer in stage 1 validation', () => {
  const baseRec = {
    paper_doi: 'x', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false },
    questions: [{ question: 'Does X replicate?', answer: 'Yes.', central: true, answer_type: 'replication', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: []
  };
  const missing = validateRecord(baseRec, 1);
  assert.equal(missing.valid, false, 'a replication without replicates is invalid');
  assert.ok(missing.errors.some((e) => /replicates/.test(e)));

  const withIt = structuredClone(baseRec);
  withIt.questions[0].replicates = 'Smith et al. (2023)';
  assert.equal(validateRecord(withIt, 1).valid, true, 'adding replicates makes it valid');
});

// ---------------------------------------------------------------------------
// Change 4 — export omits default/bookkeeping tags and unused values, appends named work.
// ---------------------------------------------------------------------------

test('export omits the kind tag on answered questions, the answer_type tag on direct answers, and the answer_check group', () => {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
  const c1 = addClosed(g, { question: 'Does X hold?', parentIds: [o1], answers: [ans('arxiv-aa', 'direct', 'R1', 'Yes.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  const c2 = addClosed(g, { question: 'Does Y replicate Z?', parentIds: [o1], answers: [ans('arxiv-bb', 'replication', 'R2', 'Replicated.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  g.papers = [
    { id: 'arxiv-aa', title: 'Paper AA', link: 'https://arxiv.org/abs/aa', published: '2025-01-01', processed: true, closed_question_ids: [c1] },
    { id: 'arxiv-bb', title: 'Paper BB', link: 'https://arxiv.org/abs/bb', published: '2025-02-01', processed: true, closed_question_ids: [c2] }
  ];
  const stage1 = {
    'arxiv-bb': { questions: [{ question: 'Does Y replicate Z?', answer: 'Replicated.', answer_type: 'replication', replicates: 'Smith et al. (2023)', evidence_anchor: 'R2' }] }
  };
  const { data } = buildOrcaImport({ graph: g, papers: g.papers, getStage1: (id) => stage1[id] || null, version: '0.10', generatedOn: '2026-12-19' });

  const qc1 = data.questions.find((q) => q.id === c1);
  assert.equal(qc1.tags.kind, undefined, 'an answered question carries no kind tag');
  const ac1 = data.answers.find((a) => a.id === `${c1}:arxiv-aa`);
  assert.equal(ac1.tags.answer_type, undefined, 'a direct answer carries no answer_type tag');
  const ac2 = data.answers.find((a) => a.id === `${c2}:arxiv-bb`);
  assert.deepEqual(ac2.tags.answer_type, ['replication'], 'a non-direct answer keeps its answer_type tag');
  // No answer_check group, and the answer_type group declares only used values.
  assert.equal(data.tag_groups.some((grp) => grp.key === 'answer_check'), false);
  const atGroup = data.tag_groups.find((grp) => grp.key === 'answer_type');
  assert.deepEqual(atGroup.values.map((v) => v.key), ['replication'], 'only values in use are declared; direct is dropped');
  // The replication names an earlier work not on this question, so it is appended.
  assert.ok(/Repeats: Smith et al\. \(2023\)\.$/.test(ac2.comment), 'the named work is appended to the comment');
});

test('export does not append a named work that is already answered on the same question', () => {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
  // One closed node with two answers: the original (pA) and a replication (pB) that names pA.
  const c1 = addClosed(g, { question: 'Does X hold?', parentIds: [o1], answers: [ans('arxiv-2501.00010', 'direct', 'R1', 'Yes.'), ans('arxiv-bb', 'replication', 'R2', 'Replicated.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  g.papers = [
    { id: 'arxiv-2501.00010', arxiv_id: '2501.00010', title: 'Original', link: 'https://arxiv.org/abs/2501.00010', published: '2025-01-01', processed: true, closed_question_ids: [c1] },
    { id: 'arxiv-bb', title: 'Replication', link: 'https://arxiv.org/abs/bb', published: '2025-02-01', processed: true, closed_question_ids: [] }
  ];
  const stage1 = { 'arxiv-bb': { questions: [{ question: 'Does X hold?', answer: 'Replicated.', answer_type: 'replication', replicates: 'arXiv:2501.00010', evidence_anchor: 'R2' }] } };
  const { data } = buildOrcaImport({ graph: g, papers: g.papers, getStage1: (id) => stage1[id] || null, version: '0.10', generatedOn: '2026-12-19' });
  const repl = data.answers.find((a) => a.id === `${c1}:arxiv-bb`);
  assert.equal(/Repeats:/.test(repl.comment), false, 'the named work is on the same question, so nothing is appended');
});

test('a replication/dispute with no named work and no earlier answer carries no answer_type tag', () => {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
  // c1: a lone replication — no named work in stage 1, no other answer on the node.
  const c1 = addClosed(g, { question: 'Does X replicate?', parentIds: [o1], answers: [ans('arxiv-aa', 'replication', 'R1', 'Replicated.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  // c2: a replication with an earlier direct answer on the same node → the label
  // points at that co-located answer, so it keeps the tag.
  const c2 = addClosed(g, { question: 'Does Y hold?', parentIds: [o1], answers: [ans('arxiv-aa', 'direct', 'R2', 'Yes.'), ans('arxiv-bb', 'replication', 'R3', 'Replicated.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  // c3: a lone dispute with no named work → no tag.
  const c3 = addClosed(g, { question: 'Does Z hold?', parentIds: [o1], answers: [ans('arxiv-cc', 'dispute', 'R4', 'Contradicted.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  g.papers = [
    { id: 'arxiv-aa', title: 'Paper AA', link: 'https://arxiv.org/abs/aa', published: '2025-01-01', processed: true, closed_question_ids: [c1] },
    { id: 'arxiv-bb', title: 'Paper BB', link: 'https://arxiv.org/abs/bb', published: '2025-02-01', processed: true, closed_question_ids: [] },
    { id: 'arxiv-cc', title: 'Paper CC', link: 'https://arxiv.org/abs/cc', published: '2025-03-01', processed: true, closed_question_ids: [c3] }
  ];
  // Stage 1 records without any replicates/disputes field (the named work is absent).
  const stage1 = {
    'arxiv-aa': { questions: [{ question: 'Does X replicate?', answer: 'Replicated.', answer_type: 'replication', evidence_anchor: 'R1' }, { question: 'Does Y hold?', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R2' }] },
    'arxiv-bb': { questions: [{ question: 'Does Y hold?', answer: 'Replicated.', answer_type: 'replication', evidence_anchor: 'R3' }] },
    'arxiv-cc': { questions: [{ question: 'Does Z hold?', answer: 'Contradicted.', answer_type: 'dispute', evidence_anchor: 'R4' }] }
  };
  const { data } = buildOrcaImport({ graph: g, papers: g.papers, getStage1: (id) => stage1[id] || null, version: '0.10', generatedOn: '2026-12-19' });

  const loneRep = data.answers.find((a) => a.id === `${c1}:arxiv-aa`);
  assert.equal(loneRep.tags.answer_type, undefined, 'a lone replication with nothing to point at carries no answer_type tag');
  assert.equal(/Repeats:/.test(loneRep.comment), false, 'and nothing is appended');

  const repWithEarlier = data.answers.find((a) => a.id === `${c2}:arxiv-bb`);
  assert.deepEqual(repWithEarlier.tags.answer_type, ['replication'], 'a replication with an earlier answer on the same question keeps its tag');

  const loneDispute = data.answers.find((a) => a.id === `${c3}:arxiv-cc`);
  assert.equal(loneDispute.tags.answer_type, undefined, 'a lone dispute with nothing to point at carries no answer_type tag');

  // Only c2's replication kept a tag, so the group declares just that one value;
  // `dispute` was dropped as unused.
  const atGroup = data.tag_groups.find((grp) => grp.key === 'answer_type');
  assert.deepEqual(atGroup.values.map((v) => v.key), ['replication']);
});

test('a named work that resolves to the answer\'s own paper still gets appended', () => {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
  // A dispute on a node with only this one answer; its named work string happens to
  // resolve to its own paper (a self-reference), which must not count as the named
  // work being on the same question.
  const c1 = addClosed(g, { question: 'Does X hold?', parentIds: [o1], answers: [ans('arxiv-2606.14673', 'dispute', 'R1', 'Contradicted.')], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  g.papers = [
    { id: 'arxiv-2606.14673', arxiv_id: '2606.14673', title: 'Self-citing paper', link: 'https://arxiv.org/abs/2606.14673', published: '2026-06-01', processed: true, closed_question_ids: [c1] }
  ];
  const stage1 = {
    'arxiv-2606.14673': { questions: [{ question: 'Does X hold?', answer: 'Contradicted.', answer_type: 'dispute', disputes: 'our own earlier arXiv:2606.14673 analysis', evidence_anchor: 'R1' }] }
  };
  const { data } = buildOrcaImport({ graph: g, papers: g.papers, getStage1: (id) => stage1[id] || null, version: '0.10', generatedOn: '2026-12-19' });
  const a1 = data.answers.find((a) => a.id === `${c1}:arxiv-2606.14673`);
  assert.deepEqual(a1.tags.answer_type, ['dispute'], 'it keeps the dispute tag');
  assert.ok(/Conflicts with: our own earlier arXiv:2606\.14673 analysis\.$/.test(a1.comment), 'the named work is appended, not treated as on the same question');
});

// ---------------------------------------------------------------------------
// Change 5 — single-paper goals metric excludes raised and generated questions.
// ---------------------------------------------------------------------------

test('the single-paper-goals metric excludes raised and generated questions', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-n5-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'i', review }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'i', review }, { step: 'seed' });
    // o2: a single-paper real goal → counts.
    addClosed(g, { question: 'q a?', parentIds: [o2], answers: [ans('p1')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
    // o3: two papers → not single-paper, but a real goal with closed descendants.
    addClosed(g, { question: 'q b?', parentIds: [o3], answers: [ans('p1')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
    addClosed(g, { question: 'q c?', parentIds: [o3], answers: [ans('p2')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
    // A raised question (stated_in_paper) with a single-paper child — must be excluded.
    const oR = addGap(g, { question: 'A raised question?', parentIds: [o3], origin: 'stated_in_paper', sources: [{ source_id: 'p1', anchor: 'D' }], rationale: 'gap' }, { step: 'place' });
    addClosed(g, { question: 'q under raised?', parentIds: [oR], answers: [ans('p1')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
    // A generated goal with a single-paper child — must be excluded.
    const oG = addOpen(g, { question: 'A generated goal?', parentIds: [o3], origin: 'generated', rationale: 'g', ideal: 'i', review }, { step: 'place' });
    addClosed(g, { question: 'q under generated?', parentIds: [oG], answers: [ans('p2')], origin: 'extracted', rationale: 'r' }, { step: 'place' });

    g.papers = [
      { id: 'p1', title: 'P1', link: 'u', published: '2025-01-01', processed: true, closed_question_ids: [] },
      { id: 'p2', title: 'P2', link: 'u', published: '2025-02-01', processed: true, closed_question_ids: [] }
    ];
    writeJsonAtomic(runPaths(dir).graph, g);
    writeJsonAtomic(runPaths(dir).papers, { papers: g.papers });

    const data = computeReport(dir);
    const spg = data.metrics.single_paper_goals;
    const ids = spg.goals.map((x) => x.id).sort();
    assert.deepEqual(ids, [o2], 'only the real single-paper goal o2 counts');
    assert.equal(ids.includes(oR), false, 'the raised question is excluded');
    assert.equal(ids.includes(oG), false, 'the generated goal is excluded');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
