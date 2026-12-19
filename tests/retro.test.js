import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import {
  createGraph,
  addOpen,
  addClosed,
  addGap,
  addAnswer,
  move,
  insertIntermediate
} from '../src/graph.js';
import { computeRetro, writeRetro } from '../src/retro.js';

const silent = { log: () => {}, error: () => {} };

// A hand-built run that exercises every section of qx retro:
//   - a raised question answered by a match-moved closed question, and one
//     placement filed directly beneath a raised question (section 2);
//   - a split intermediate created after all placement (section 4);
//   - a replication with an earlier answer on the same node and one without,
//     and a dispute that names earlier work (section 5);
//   - an orca-import.json with an unused tag value and a default value
//     (section 6);
//   - goal notes with surprises so the calibration has something to count
//     (section 1), and usage.jsonl with growing per-paper place cost (section 7).
function buildRun(dir) {
  initRun({ dir, name: 'retro-fixture' });
  const paths = runPaths(dir);

  const PAPERS = [
    { id: 'p1', title: 'Paper one', link: 'u1', published: '2025-01-10', processed: true },
    { id: 'p2', title: 'Paper two', link: 'u2', published: '2025-03-10', processed: true },
    { id: 'p3', title: 'Paper three', link: 'u3', published: '2025-08-10', processed: true }
  ];

  const graph = createGraph({
    name: 'retro-fixture',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 5 }
  });
  graph.papers = PAPERS.map((p) => ({ ...p, screen: 'in_scope', closed_question_ids: [] }));

  const seedReview = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: seedReview }, { step: 'seed' });
  const o2 = addOpen(graph, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'child', review: seedReview }, { step: 'seed' });

  const ans = (paper, type, anchor, answer) => ({ paper_id: paper, answer, answer_type: type, evidence_anchor: anchor });

  // Placement of p1.
  const c1 = addClosed(graph, { question: 'Q c1?', parentIds: [o2], answers: [ans('p1', 'direct', 'A1', 'Yes.')], rationale: 'r' }, { step: 'place' });
  // A raised question from p1 (future_work), later answered by match and placement.
  const o3 = addGap(
    graph,
    { question: 'RAISED does it hold at scale?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'p1', anchor: 'D1' }], rationale: 'gap' },
    { step: 'place' }
  );
  // A placement-created goal (proposing paper p1) that later grows with a p3 child.
  const o9 = addOpen(graph, { question: 'How do features transfer?', parentIds: [o2], origin: 'generated', rationale: 'proposed', review: seedReview }, { step: 'place' });
  addClosed(graph, { question: 'Q c-a?', parentIds: [o9], answers: [ans('p1', 'direct', 'AA', 'Yes.')], rationale: 'r' }, { step: 'place' });

  // Placement of p2.
  const c2 = addClosed(graph, { question: 'Q c2?', parentIds: [o2], answers: [ans('p2', 'direct', 'A2', 'Yes.')], rationale: 'r' }, { step: 'place' });
  // A placement-created single-paper goal (proposing paper p2) that never grows.
  const o4 = addOpen(graph, { question: 'How do dictionaries scale?', parentIds: [o2], origin: 'generated', rationale: 'proposed', review: seedReview }, { step: 'place' });
  addClosed(graph, { question: 'Q c3?', parentIds: [o4], answers: [ans('p2', 'direct', 'A3', 'Yes.')], rationale: 'r' }, { step: 'place' });
  // A raised question from p2 that is never taken up (explicit).
  const o6 = addGap(
    graph,
    { question: 'RAISED what about theory?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'p2', anchor: 'D2' }], rationale: 'gap' },
    { step: 'place' }
  );
  // A raised question whose text is not in its paper's stage 1 record (a join failure).
  addGap(
    graph,
    { question: 'RAISED text that does not join', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'p1', anchor: 'D3' }], rationale: 'gap' },
    { step: 'place' }
  );

  // Replication with an earlier answer on the same node: c5 answered by p1 (direct)
  // then repeated by p3 (replication).
  const c5 = addClosed(graph, { question: 'Q c5?', parentIds: [o2], answers: [ans('p1', 'direct', 'A5', 'Yes.')], rationale: 'r' }, { step: 'place' });
  addAnswer(graph, c5, ans('p3', 'replication', 'A5b', 'Repeated at scale.'));
  // Replication without an earlier answer on the same node (single answer, p2).
  const c6 = addClosed(graph, { question: 'Q c6?', parentIds: [o2], answers: [ans('p2', 'replication', 'A6', 'Repeated.')], rationale: 'r' }, { step: 'place' });
  // A dispute (single answer, p3) that names earlier work in its stage 1 record.
  const c7 = addClosed(graph, { question: 'Q c7?', parentIds: [o2], answers: [ans('p3', 'dispute', 'A7', 'Contradicted.')], rationale: 'r' }, { step: 'place' });

  // Placement of p3: a closed question filed directly beneath the raised question o3.
  addClosed(graph, { question: 'Q c4?', parentIds: [o3], answers: [ans('p3', 'direct', 'A4', 'Holds.')], rationale: 'r' }, { step: 'place' });
  // A later p3 child under o9, so that placement goal grows after its creation.
  addClosed(graph, { question: 'Q c-b?', parentIds: [o9], answers: [ans('p3', 'direct', 'AB', 'Yes.')], rationale: 'r' }, { step: 'place' });

  // Match step: move c2 beneath the raised question o3.
  move(graph, c2, [o3], { step: 'match', reason: 'answers it', relation: 'partial answer' });

  // Split step (after all placement): group c6 and c7 under a new intermediate.
  insertIntermediate(graph, { question: 'How do repeats and disputes behave?', parentId: o2, childIds: [c6, c7], rationale: 'aspect', ideal: 'i', relation: 'rel' }, { step: 'split' });

  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: PAPERS.map((p) => ({ ...p, screen: 'in_scope', text_status: 'full_text' })) });

  // Goal notes: one goal (o2) with two surprises.
  const notes = {
    [o2]: {
      ideal: 'i',
      aspects: [
        { aspect: 'A1-side', children: [c1, c5], routes: [] },
        { aspect: 'A2-side', children: [c6], routes: [] }
      ],
      thread: [],
      disputes: [],
      dependencies: [],
      revision: 2,
      surprises: [
        { child: c5, outcome: 'new_aspect', aspect: 'A1-side', reason: 'unexpected', paper_ids: ['p1'], date: '2025-01' },
        { child: c6, outcome: 'new_route', aspect: 'A2-side', reason: 'unexpected', paper_ids: ['p2'], date: '2025-03' }
      ],
      check_counts: { expected: 2, new_route: 1, new_aspect: 1, conflict: 0, unchecked: 0 },
      surprise_load: 2,
      needs_refresh: false,
      child_goal_revisions: {},
      sources: [],
      updated: { date: '2025-08-20', child_ids: [c1, c5, c6], children_covered: 3 }
    }
  };
  writeJsonAtomic(paths.notes, notes);

  // Stage 1 records for the join (section 3) and the disputes field (section 5).
  const stage1 = (paperId, body) => writeFileAtomic(join(paths.stage1Dir, `${paperId}.stage1.json`), JSON.stringify(body));
  stage1('p1', {
    paper_doi: 'p1',
    stated_open_questions: [{ question: 'RAISED does it hold at scale?', kind: 'future_work', evidence_anchor: 'D1' }],
    questions: [{ question: 'Q c1?', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'A1' }]
  });
  stage1('p2', {
    paper_doi: 'p2',
    stated_open_questions: [{ question: 'RAISED what about theory?', kind: 'explicit', evidence_anchor: 'D2' }],
    questions: [{ question: 'Q c6?', answer: 'Repeated.', answer_type: 'replication', evidence_anchor: 'A6' }]
  });
  stage1('p3', {
    paper_doi: 'p3',
    stated_open_questions: [],
    questions: [
      { question: 'Q c7?', answer: 'Contradicted.', answer_type: 'dispute', evidence_anchor: 'A7', disputes: 'Smith et al. (2024) found the opposite.' },
      { question: 'Q c5?', answer: 'Repeated at scale.', answer_type: 'replication', evidence_anchor: 'A5b' }
    ]
  });

  // orca-import.json: a tag group with an unused value ('theoretical') and a
  // default value (>40% of answers are 'direct').
  const orca = {
    format: 'orca-import/1',
    source: { key: 'question-extraction:retro-fixture', name: 'question-extraction', version: '0.9', generated_on: '2025-08-20' },
    tag_groups: [
      { key: 'kind', applies_to: 'question', values: [{ key: 'answered' }, { key: 'goal' }, { key: 'paper_open' }] },
      { key: 'answer_type', applies_to: 'answer', values: [{ key: 'direct' }, { key: 'replication' }, { key: 'dispute' }, { key: 'theoretical' }] }
    ],
    questions: [
      { id: o2, tags: { kind: ['goal'] } },
      { id: c1, tags: { kind: ['answered'] } },
      { id: o3, tags: { kind: ['paper_open'] } }
    ],
    answers: [
      { id: 'a1', tags: { answer_type: ['direct'] } },
      { id: 'a2', tags: { answer_type: ['direct'] } },
      { id: 'a3', tags: { answer_type: ['replication'] } },
      { id: 'a4', tags: { answer_type: ['dispute'] } }
    ],
    warnings: []
  };
  writeJsonAtomic(join(paths.dir, 'orca-import.json'), orca);

  // usage.jsonl: per-paper place cost that grows, plus a couple of other steps.
  const usage = [
    { step: 'screen', id: 'p1', model: 'm', input_tokens: 1, output_tokens: 1, cost: 0.001 },
    { step: 'place', id: 'p1', model: 'm', input_tokens: 1, output_tokens: 1, cost: 0.01 },
    { step: 'place', id: 'p2', model: 'm', input_tokens: 1, output_tokens: 1, cost: 0.02 },
    { step: 'place', id: 'p3', model: 'm', input_tokens: 1, output_tokens: 1, cost: 0.03 },
    { step: 'review', id: 'o3', model: 'm', input_tokens: 1, output_tokens: 1, cost: 0.005 }
  ];
  writeFileAtomic(paths.usage, usage.map((u) => JSON.stringify({ timestamp: '2025-08-20T00:00:00.000Z', ...u })).join('\n') + '\n');

  return { paths, ids: { o1, o2, o3, o4, o6, o9, c1, c2, c5, c6, c7 } };
}

test('retro section 1: surprise calibration counts and follow-up', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro1-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const sc = computeRetro(dir).sections.surprise_calibration;
    assert.equal(sc.overall.expected, 2);
    assert.equal(sc.overall.new_route, 1);
    assert.equal(sc.overall.new_aspect, 1);
    assert.equal(sc.overall_total, 4);
    // Surprises dated by the paper behind them, in half-years.
    assert.equal(sc.by_half_year['2025-H1'].new_aspect, 1);
    assert.equal(sc.by_half_year['2025-H1'].new_route, 1);
    // The new_aspect surprise's aspect (c1, c5) draws on p1 and p3 -> a "real" new
    // aspect; the new_route's aspect (c6 only, p2) stays with one paper.
    assert.equal(sc.new_aspect_follow_up.real, 1);
    assert.equal(sc.new_aspect_follow_up.stayed, 0);
    assert.equal(sc.new_route_follow_up.real, 0);
    assert.equal(sc.new_route_follow_up.stayed, 1);
    // If only new_aspect and conflict counted, the load drops from 2 to 1.
    assert.equal(sc.surprise_load_all, 2);
    assert.equal(sc.surprise_load_new_aspect_and_conflict_only, 1);
    assert.equal(sc.top_goals_by_checks.length, 1);
    assert.equal(sc.top_goals_by_checks[0].total, 4);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro section 2: placement vs match-moved under raised questions', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro2-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const pr = computeRetro(dir).sections.placement_and_raised;
    assert.equal(pr.closed_under_raised, 2, 'c2 (moved) and c4 (placed) sit under o3');
    assert.equal(pr.placement_placed, 1);
    assert.equal(pr.match_moved, 1);
    // o3 was created before c2, so the raised question was already present.
    assert.equal(pr.moved_raised_already_present, 1);
    assert.equal(pr.moved_raised_not_yet_present, 0);
    assert.equal(pr.moved_within_parent_goal_subtree, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro section 3: take-up by kind, depth and join failures', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro3-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const tu = computeRetro(dir).sections.raised_take_up;
    assert.equal(tu.raised_questions, 3);
    assert.equal(tu.taken_up, 1, 'only o3 has a closed question beneath it');
    assert.equal(tu.by_kind.future_work.total, 1);
    assert.equal(tu.by_kind.future_work.taken_up, 1);
    assert.equal(tu.by_kind.explicit.total, 1);
    assert.equal(tu.by_kind.explicit.taken_up, 0);
    // The raised question whose text does not match its stage 1 record is a join
    // failure and its kind is unknown.
    assert.equal(tu.join_failures.length, 1);
    assert.equal(tu.by_kind.unknown.total, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro section 4: goal growth by creation path', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro4-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const gg = computeRetro(dir).sections.goal_growth;
    // Two placement-created goals: o4 (single paper, never grows) and o9 (grows
    // with a later paper).
    assert.equal(gg.placement.count, 2);
    assert.equal(gg.placement.grew_after_creation, 1);
    assert.equal(gg.placement.single_paper_at_end, 1);
    // One split intermediate, built after placement from c6 (p2) and c7 (p3).
    assert.equal(gg.split.count, 1);
    assert.equal(gg.split.grew_after_creation, 0);
    assert.equal(gg.split.median_papers_at_creation, 2);
    assert.equal(gg.split.median_papers_at_end, 2);
    // Seed goals: created first, so every paper arrived over time.
    assert.equal(gg.seed_review.count, 2);
    assert.equal(gg.single_paper_at_end_by_path.placement, 1);
    assert.equal(gg.single_paper_at_end_by_path.split, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro section 5: shared questions, replications and disputes', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro5-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const sh = computeRetro(dir).sections.shared_questions;
    assert.equal(sh.shared_questions, 1, 'only c5 has two answers');
    assert.equal(sh.replication.total, 2);
    assert.equal(sh.replication.with_earlier_answer, 1, 'c5 replication has p1 before it');
    assert.equal(sh.replication.without_earlier_answer, 1, 'c6 replication stands alone');
    assert.equal(sh.replication.names_earlier_work, 0, 'the schema has no field for replications');
    assert.equal(sh.dispute.total, 1);
    assert.equal(sh.dispute.without_earlier_answer, 1);
    assert.equal(sh.dispute.names_earlier_work, 1, 'c7 names earlier work in its disputes field');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro section 6: tag audit with an unused value and a default', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro6-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const ta = computeRetro(dir).sections.tag_audit;
    assert.equal(ta.present, true);
    const answerType = ta.groups.find((g) => g.key === 'answer_type');
    assert.deepEqual(answerType.unused_values, ['theoretical'], "no answer carries 'theoretical'");
    // Two of four answers are 'direct' = 50% > 40%, a default.
    assert.deepEqual(answerType.default_values, ['direct']);
    const direct = answerType.values.find((v) => v.key === 'direct');
    assert.equal(direct.count, 2);
    assert.equal(direct.share_of_applicable, 0.5);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro section 7: cost by step and growing place cost', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retro7-'));
  const dir = join(base, 'run');
  try {
    buildRun(dir);
    const c = computeRetro(dir).sections.cost;
    assert.ok(Math.abs(c.by_step.place.cost - 0.06) < 1e-9);
    assert.equal(c.by_step.place.calls, 3);
    assert.equal(c.place_series_length, 3);
    // Place cost grows over placement order: first paper cheapest, last dearest.
    assert.ok(Math.abs(c.first_paper_place_cost - 0.01) < 1e-9);
    assert.ok(Math.abs(c.last_paper_place_cost - 0.03) < 1e-9);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('retro writes retro.md and retro.json', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-retrow-'));
  const dir = join(base, 'run');
  try {
    const { paths } = buildRun(dir);
    const data = writeRetro({ dir, logger: silent });
    assert.ok(data.sections.surprise_calibration);
    const md = readFileSync(join(paths.dir, 'retro.md'), 'utf8');
    assert.ok(/# Retrospective: retro-fixture/.test(md));
    assert.ok(/## 1\. Surprise calibration/.test(md));
    assert.ok(/## 7\. Cost by step and over placement order/.test(md));
    const jsonText = readFileSync(join(paths.dir, 'retro.json'), 'utf8');
    assert.ok(JSON.parse(jsonText).sections.tag_audit.present);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
