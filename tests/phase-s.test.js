// Phase S: three placement fixes (SPEC v0.14). No real API or network: every
// model, search and fetch call is mocked.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initRun } from '../src/init.js';
import { placeRun, isStructuredRoot } from '../src/place.js';
import { extractRun } from '../src/extract-run.js';
import { updateRun } from '../src/update.js';
import { readGraph, readStage1, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, addGap, markUnplaced } from '../src/graph.js';
import { validateRecord } from '../src/validate.js';
import { validateOrcaImport } from '../src/export-orca.js';
import { pointsAtPaper } from '../src/wording.js';
import { readNotFit } from '../src/not-fit.js';
import { BudgetReachedError } from '../src/usage.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { latestUpdate, updatePaths } from '../src/update-runs.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-26T00:00:00Z');
const REVIEW = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
const ans = (pid) => [{ paper_id: pid, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }];

// A paper record for papers.json.
function paperRec(id, { published = '2025-06-01', processed = true } = {}) {
  return {
    id, arxiv_id: id.replace(/^arxiv-/, ''), title: id, abstract: 'a', authors: [],
    published, primary_category: 'cs.LG', url: `https://arxiv.org/abs/${id}`,
    screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text',
    text_path: `cache/${id}.txt`, char_count: 100, processed
  };
}

// A verified stage 1 record from a list of closed questions and stated questions.
function stage1Of(closed, stated = []) {
  return {
    paper_doi: 'arXiv:p', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.9', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false },
    questions: closed.map((q, i) => ({ question: q, answer: 'Yes.', central: i === 0, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' })),
    stated_open_questions: stated.map((q) => ({ question: q, kind: 'future_work', evidence_anchor: 'D' })),
    verification: closed.map((q) => ({ question: q, status: 'faithful' }))
  };
}

// A place/self-review model: place decisions per paper id, verdicts from a map
// (unknown refs accepted). Captures prompts for inspection.
function placeModel({ decisions, verdicts = {}, prompts = [] }) {
  return async (config, prompt) => {
    prompts.push(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Place')) {
      const m = prompt.match(/Paper id:\s*\*\*([^*]+)\*\*/);
      const id = m ? m[1].trim() : '';
      return { text: JSON.stringify({ decisions: decisions[id] || [] }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]);
      return {
        text: JSON.stringify({
          reviews: refs.map((ref) => {
            const v = verdicts[ref] || 'accept';
            return { ref, verdict: v, tests: [{ test: 'fit', pass: v === 'accept' }], failed_test: v === 'accept' ? '' : 'fit', reason: 'r' };
          })
        }),
        usage
      };
    }
    throw new Error('placeModel: unexpected prompt ' + prompt.slice(0, 40));
  };
}

// Build a run dir with a caller-built graph and one pending paper to place.
function setupPlace(dir, { shape, build, papers, stage1s }) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  const graph = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape });
  build(graph);
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers });
  for (const [id, s1] of Object.entries(stage1s)) writeFileAtomic(join(paths.stage1Dir, `${id}.stage1.json`), JSON.stringify(s1));
  return paths;
}

// ---------------------------------------------------------------------------
// S1: structured roots.
// ---------------------------------------------------------------------------

// A root with `n` developed open sub-goals (each with a closed child).
function structuredGraph(shape) {
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
  return { g, o1, o2, o3 };
}

test('S1 isStructuredRoot: a root with fan_out_min developed sub-goals is structured; childless sub-goals or a higher band are not', () => {
  // Two developed sub-goals, band min 2 → structured.
  {
    const { g, o2, o3 } = structuredGraph({ fan_out_min: 2, fan_out_max: 8, max_depth: 4 });
    addClosed(g, { question: 'a?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' });
    addClosed(g, { question: 'b?', parentIds: [o3], answers: ans('p'), origin: 'extracted', rationale: 'l' });
    assert.equal(isStructuredRoot(g, 'o1'), true);
    assert.equal(isStructuredRoot(g, 'o2'), false, 'a non-root is never a structured root');
  }
  // Same two developed sub-goals but band min 3 → not structured.
  {
    const { g, o2, o3 } = structuredGraph({ fan_out_min: 3, fan_out_max: 8, max_depth: 4 });
    addClosed(g, { question: 'a?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' });
    addClosed(g, { question: 'b?', parentIds: [o3], answers: ans('p'), origin: 'extracted', rationale: 'l' });
    assert.equal(isStructuredRoot(g, 'o1'), false);
  }
  // Open children with nothing beneath them → not structured.
  {
    const { g } = structuredGraph({ fan_out_min: 2, fan_out_max: 8, max_depth: 4 });
    assert.equal(isStructuredRoot(g, 'o1'), false, 'open children with no child of their own are not developed');
  }
});

test('S1 every route that would end at a structured root holds the closed question as unplaced', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s1-'));
  const dir = join(base, 'run');
  try {
    const build = (g) => {
      const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
      const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
      const o3 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
      const la = addClosed(g, { question: 'leaf a?', parentIds: [o2], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
      const lb = addClosed(g, { question: 'leaf b?', parentIds: [o3], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
      // A question a paper raised directly under the root, for the answer_raised route.
      addGap(g, { question: 'A raised question under the root?', parentIds: [o1], origin: 'stated_in_paper', sources: [{ source_id: 'arxiv-raise', anchor: 'D' }], rationale: 'raised' }, { step: 'place' });
      g.papers = [
        { id: 'arxiv-old', title: 'Old', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [la, lb], placed_seq: 1, late: false },
        { id: 'arxiv-raise', title: 'Raiser', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 2, late: false }
      ];
    };
    const papers = [paperRec('arxiv-old', { published: '2025-01-01' }), paperRec('arxiv-raise', { published: '2025-01-01' }), paperRec('arxiv-new', { published: '2025-06-01' })];
    const stage1s = {
      'arxiv-new': stage1Of([
        'Does W decompose a transformer directly under the root?',
        'Does V belong under a proposed goal?',
        'Does U answer the raised question?',
        'Does T target the root itself?'
      ])
    };
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers, stage1s });

    const decisions = {
      'arxiv-new': [
        { ref: 'C0', decision: 'place_under', target_id: 'o1', relation: 'r', reason: 'r' }, // route A
        { ref: 'C1', decision: 'propose_open', question: 'How can a brand new goal be achieved?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' }, // route B (rejected)
        { ref: 'C2', decision: 'answer_raised', target_id: 'o4', relation: 'r', reason: 'r' }, // route C (match rejected)
        { ref: 'C3', decision: 'answer_raised', target_id: 'o1', relation: 'r', reason: 'r' } // route D (target is the root)
      ]
    };
    // Reject the proposed goal (P0) and the raised-question match (A2) so routes B and C fall back to the root.
    const model = placeModel({ decisions, verdicts: { P0: 'reject', A2: 'reject' } });
    await placeRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });

    const graph = readGraph(dir);
    const unplaced = graph.nodes.filter((n) => n.status === 'unplaced');
    assert.equal(unplaced.length, 4, 'all four routes held the closed question as unplaced');
    // None of the new paper's questions were placed under the root.
    const underRoot = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'closed' && n.parent_ids[0] === 'o1');
    assert.equal(underRoot.length, 0, 'no closed question sits directly under the structured root');
    // Each held node records a plain, owner-facing reason (S6.4): no decision names.
    for (const u of unplaced) {
      assert.ok(/No goal covers this yet/i.test(u.rationale), `plain held reason: ${u.rationale}`);
      assert.equal(/place_under|answer_raised|propose_open|reached by|reached when/i.test(u.rationale), false, `no decision names: ${u.rationale}`);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S1 a root with fewer than fan_out_min developed sub-goals keeps today’s behaviour (placed under the root)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s1b-'));
  const dir = join(base, 'run');
  try {
    const build = (g) => {
      const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
      const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
      const la = addClosed(g, { question: 'leaf a?', parentIds: [o2], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
      g.papers = [{ id: 'arxiv-old', title: 'Old', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [la], placed_seq: 1, late: false }];
    };
    // Band min 2, only one developed sub-goal (o2) → the root is not structured.
    const papers = [paperRec('arxiv-old', { published: '2025-01-01' }), paperRec('arxiv-new')];
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers, stage1s: { 'arxiv-new': stage1Of(['Does W decompose directly under the root?']) } });
    const model = placeModel({ decisions: { 'arxiv-new': [{ ref: 'C0', decision: 'place_under', target_id: 'o1', relation: 'r', reason: 'r' }] } });
    await placeRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    const graph = readGraph(dir);
    assert.equal(graph.nodes.filter((n) => n.status === 'unplaced').length, 0, 'nothing held');
    const placed = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('directly under the root'));
    assert.equal(placed.parent_ids[0], 'o1', 'placed directly under the (unstructured) root');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S1 a rejected goal whose parent is not a root still falls back to that parent', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s1c-'));
  const dir = join(base, 'run');
  try {
    const build = (g) => {
      const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
      addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
      g.papers = [];
    };
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does W decompose activations?']) } });
    // Propose a goal under the non-root o2; reject it → falls back under o2, not unplaced.
    const model = placeModel({ decisions: { 'arxiv-new': [{ ref: 'C0', decision: 'propose_open', question: 'How can a fresh goal be achieved?', parent_id: 'o2', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' }] }, verdicts: { P0: 'reject' } });
    await placeRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    const graph = readGraph(dir);
    assert.equal(graph.nodes.filter((n) => n.status === 'unplaced').length, 0, 'nothing held under a non-root parent');
    const placed = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('decompose activations'));
    assert.equal(placed.parent_ids[0], 'o2');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// S2: a raised question under a goal proposed in the same call (target_ref).
// ---------------------------------------------------------------------------

// A plain root o1 with one non-structured child o2 (o2 childless).
function simpleBuild(g) {
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
  addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
  g.papers = [];
}

test('S2 a raised question goes under a goal proposed in the same call, reviewed together, and is not added if the goal is rejected', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s2a-'));
  const dir = join(base, 'run');
  try {
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build: simpleBuild, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does Q decompose a transformer?'], ['Does the broader goal of Q hold across model families?']) } });
    const decisions = { 'arxiv-new': [
      { ref: 'C0', decision: 'propose_open', question: 'How can Q be achieved broadly?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
      { ref: 'S0', decision: 'place_under', target_ref: 'C0', relation: 'states a gap for the new goal' }
    ] };
    const prompts = [];
    const model = placeModel({ decisions, prompts }); // accept all
    await placeRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });

    const graph = readGraph(dir);
    const newGoal = graph.nodes.find((n) => n.kind === 'open' && n.question === 'How can Q be achieved broadly?');
    assert.ok(newGoal, 'the proposed goal was created');
    const closed = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('Does Q decompose'));
    assert.equal(closed.parent_ids[0], newGoal.id, 'the closed question sits under the new goal');
    const raised = graph.nodes.find((n) => n.origin === 'stated_in_paper' && n.question.includes('broader goal of Q'));
    assert.ok(raised, 'the raised question was added');
    assert.equal(raised.parent_ids[0], newGoal.id, 'the raised question sits under the goal proposed in the same call');

    // The goal (P0) and the waiting raised question (G0) were reviewed in one call.
    const review = prompts.find((p) => p.includes('# Self-review') && /ref:\s*P0/.test(p) && /ref:\s*G0/.test(p));
    assert.ok(review, 'the proposed goal and the raised question share one review call');
    assert.ok(/goal proposed in this same answer/i.test(review), 'the raised-question block names the proposed goal as its parent');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S2 when the proposed goal is rejected, neither it nor the raised question is added (even if the raised verdict is accept)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s2b-'));
  const dir = join(base, 'run');
  try {
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build: simpleBuild, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does Q decompose a transformer?'], ['Does the broader goal of Q hold across model families?']) } });
    const decisions = { 'arxiv-new': [
      { ref: 'C0', decision: 'propose_open', question: 'How can Q be achieved broadly?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
      { ref: 'S0', decision: 'place_under', target_ref: 'C0', relation: 'states a gap for the new goal' }
    ] };
    // Reject the goal P0, accept the raised G0 — the raised must still not be added.
    const model = placeModel({ decisions, verdicts: { P0: 'reject', G0: 'accept' } });
    await placeRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });

    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.kind === 'open' && n.question === 'How can Q be achieved broadly?'), false, 'no goal created');
    assert.equal(graph.nodes.some((n) => n.origin === 'stated_in_paper' && n.question.includes('broader goal of Q')), false, 'the raised question was not added');
    // The closed question fell back under o1 (not structured here).
    const closed = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('Does Q decompose'));
    assert.equal(closed.parent_ids[0], 'o1');
    // The non-addition is recorded with recordRejection (stated_gap, fit).
    const rej = graph.history.find((h) => h.action === 'reject' && h.category === 'stated_gap' && h.proposed_question && h.proposed_question.includes('broader goal of Q'));
    assert.ok(rej, 'a stated_gap rejection was recorded');
    assert.equal(rej.failed_test, 'fit');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S2 target_ref resolves against an existing goal match and against a place_under target (winning over target_id)', async () => {
  // Row 1 (existing match): the proposed goal matches an existing goal under the parent.
  {
    const base = mkdtempSync(join(tmpdir(), 'qx-s2c-'));
    const dir = join(base, 'run');
    try {
      const build = (g) => {
        const o1 = addOpen(g, { question: 'root?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
        addOpen(g, { question: 'How can Q be achieved broadly?', parentIds: [o1], origin: 'generated', rationale: 'existing goal', review: REVIEW }, { step: 'place' });
        g.papers = [];
      };
      setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does Q decompose a transformer?'], ['Does the broader goal of Q hold?']) } });
      const decisions = { 'arxiv-new': [
        { ref: 'C0', decision: 'propose_open', question: 'How can Q be achieved broadly?', parent_id: 'o1', rationale: 'r', ideal: 'i', parent_relation: 'pr', relation: 'r' },
        { ref: 'S0', decision: 'place_under', target_ref: 'C0', relation: 'gap for that goal' }
      ] };
      await placeRun({ dir, env: ENV, callModelImpl: placeModel({ decisions }), now: AT, logger: silent });
      const graph = readGraph(dir);
      const raised = graph.nodes.find((n) => n.origin === 'stated_in_paper');
      assert.equal(raised.parent_ids[0], 'o2', 'the raised question went under the existing matched goal (o2)');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
  // Row 4 + override: C0 is a place_under o2; S0 gives both target_ref C0 and a
  // different target_id o3 — target_ref wins.
  {
    const base = mkdtempSync(join(tmpdir(), 'qx-s2d-'));
    const dir = join(base, 'run');
    try {
      const build = (g) => {
        const o1 = addOpen(g, { question: 'root?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
        addOpen(g, { question: 'goal two?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
        addOpen(g, { question: 'goal three?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
        g.papers = [];
      };
      setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does Q decompose a transformer?'], ['Does the broader goal of Q hold?']) } });
      const decisions = { 'arxiv-new': [
        { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' },
        { ref: 'S0', decision: 'place_under', target_id: 'o3', target_ref: 'C0', relation: 'gap' }
      ] };
      await placeRun({ dir, env: ENV, callModelImpl: placeModel({ decisions }), now: AT, logger: silent });
      const graph = readGraph(dir);
      const raised = graph.nodes.find((n) => n.origin === 'stated_in_paper');
      assert.equal(raised.parent_ids[0], 'o2', 'target_ref (resolving to o2) wins over target_id o3');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
});

test('S2 a target_ref that resolves to nothing, with no usable target_id, is not added', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s2e-'));
  const dir = join(base, 'run');
  try {
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build: simpleBuild, papers: [paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does Q decompose a transformer?'], ['Does the broader goal of Q hold?']) } });
    const decisions = { 'arxiv-new': [
      { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' },
      { ref: 'S0', decision: 'place_under', target_ref: 'C9', relation: 'gap' } // no such closed ref, no target_id
    ] };
    await placeRun({ dir, env: ENV, callModelImpl: placeModel({ decisions }), now: AT, logger: silent });
    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.origin === 'stated_in_paper'), false, 'the raised question was not added');
    const rej = graph.history.find((h) => h.action === 'reject' && h.category === 'stated_gap' && h.failed_test === 'fit');
    assert.ok(rej, 'recorded as a stated_gap fit rejection');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S2 a raised question whose only fitting parent is a structured root is not added', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s2f-'));
  const dir = join(base, 'run');
  try {
    const build = (g) => {
      const o1 = addOpen(g, { question: 'root?', origin: 'seed_review', rationale: 'root', review: REVIEW }, { step: 'seed' });
      const o2 = addOpen(g, { question: 'goal two?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
      const o3 = addOpen(g, { question: 'goal three?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review: REVIEW }, { step: 'seed' });
      addClosed(g, { question: 'a?', parentIds: [o2], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
      addClosed(g, { question: 'b?', parentIds: [o3], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'l' });
      g.papers = [{ id: 'arxiv-old', title: 'Old', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 1, late: false }];
    };
    setupPlace(dir, { shape: { fan_out_min: 2, fan_out_max: 8, max_depth: 4 }, build, papers: [paperRec('arxiv-old', { published: '2025-01-01' }), paperRec('arxiv-new')], stage1s: { 'arxiv-new': stage1Of(['Does Q decompose?'], ['Does the broad goal hold across models?']) } });
    // S0 targets the structured root o1 directly.
    const decisions = { 'arxiv-new': [
      { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' },
      { ref: 'S0', decision: 'place_under', target_id: 'o1', relation: 'gap' }
    ] };
    await placeRun({ dir, env: ENV, callModelImpl: placeModel({ decisions }), now: AT, logger: silent });
    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.origin === 'stated_in_paper'), false, 'not added under a structured root');
    assert.ok(graph.history.some((h) => h.action === 'reject' && h.category === 'stated_gap' && h.failed_test === 'fit'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// S3: the points-at-paper wording check.
// ---------------------------------------------------------------------------

test('S3 pointsAtPaper flags paper-relative wording and leaves ordinary wording alone', () => {
  const flagged = [
    'How does the method compare for this model compared with IMV-LSTM?',
    'Do the loose bounds obtained here tighten with more data?',
    'Does this approach generalize?',
    'Does the present study replicate on other datasets?',
    'Does our method scale to larger models?',
    'Did the authors measure latency?',
    'Does this experiment hold at scale?'
  ];
  for (const q of flagged) assert.equal(pointsAtPaper(q), true, `should flag: ${q}`);
  const clean = [
    'Do transformers above 10 billion parameters show emergent abilities?',
    'Do these interventions reduce loss below the baseline?',
    'Do we observe the same effect in vision models?', // "we" is not flagged
    'Does adhering to a schedule improve coherence where noise is high?' // adhere/where/there-like words
  ];
  for (const q of clean) assert.equal(pointsAtPaper(q), false, `should not flag: ${q}`);
});

// Build a run dir with one fetched, unprocessed paper for extract-run.
function extractDir(base) {
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  mkdirSync(paths.cacheDir, { recursive: true });
  writeFileSync(join(paths.cacheDir, 'arxiv-x.txt'), 'Paper body.');
  writeJsonAtomic(paths.papers, { papers: [paperRec('arxiv-x', { published: '2025-02-01', processed: false })] });
  return dir;
}

function extractResponse(question, stated = []) {
  return {
    goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false },
    questions: [{ question, answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: stated.map((q) => ({ question: q, kind: 'future_work', evidence_anchor: 'D' }))
  };
}

function queuedModel(responses) {
  const q = [...responses];
  let calls = 0;
  const f = async () => {
    calls += 1;
    return { text: JSON.stringify(q.shift() ?? {}), usage: { inputTokens: 10, outputTokens: 5 } };
  };
  f.callCount = () => calls;
  return f;
}

test('S3 extract-run: a flagged first response triggers the one retry; a clean retry is used', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s3a-'));
  try {
    const dir = extractDir(base);
    const model = queuedModel([extractResponse('Does the method here beat the baseline?'), extractResponse('Does method M beat baseline B on dataset D?')]);
    await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(model.callCount(), 2, 'made exactly two calls');
    const s1 = readStage1(dir, 'arxiv-x');
    assert.equal(pointsAtPaper(s1.questions[0].question), false, 'the clean rewrite was used');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S3 extract-run: a still-flagged retry is used anyway, and never a third call', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s3b-'));
  try {
    const dir = extractDir(base);
    const model = queuedModel([extractResponse('Does the method here beat the baseline?'), extractResponse('Does this approach beat the baseline?')]);
    await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(model.callCount(), 2, 'no third call');
    const s1 = readStage1(dir, 'arxiv-x');
    assert.ok(pointsAtPaper(s1.questions[0].question), 'the (still-flagged) retry was used');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S3 extract-run: an invalid retry falls back to the valid first response', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s3c-'));
  try {
    const dir = extractDir(base);
    // The retry is missing required fields → invalid; fall back to the first.
    const model = queuedModel([extractResponse('Does the method here beat the baseline?'), { questions: [{ question: 'Q?' }] }]);
    await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(model.callCount(), 2);
    const s1 = readStage1(dir, 'arxiv-x');
    assert.ok(s1 && s1.questions[0].question.includes('here'), 'kept the valid first response');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S3 extract-run: a clean first response makes exactly one call', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s3d-'));
  try {
    const dir = extractDir(base);
    const model = queuedModel([extractResponse('Does method M beat baseline B on dataset D?')]);
    await extractRun({ dir, env: ENV, callModelImpl: model, now: AT, logger: silent });
    assert.equal(model.callCount(), 1, 'no retry when nothing is flagged');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S3 an existing stage 1 record containing "here" still validates (the check is not in validateRecord)', () => {
  const record = {
    paper_doi: 'arXiv:x', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.9', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false },
    questions: [{ question: 'Does the method proposed here work on model A?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: [{ question: 'Does this approach hold at scale?', kind: 'future_work', evidence_anchor: 'D' }]
  };
  assert.equal(pointsAtPaper(record.questions[0].question), true, 'the wording is indeed flagged');
  const { valid } = validateRecord(record, 1);
  assert.equal(valid, true, 'but the record still validates');
});

// ---------------------------------------------------------------------------
// S4 / S6 / S7 / S8: the update report, export, and resume.
// ---------------------------------------------------------------------------

const NEW_ENTRY = {
  arxiv_id: '2506.11111', title: 'A new decomposition method', abstract: 'We propose a new decomposition method.',
  authors: ['N. Author'], published: '2026-06-01', primary_category: 'cs.LG', url: 'https://arxiv.org/abs/2506.11111'
};

function fakeClient(entries) {
  return {
    async searchPage(q, { start = 0 } = {}) {
      return start > 0 ? { totalResults: entries.length, entries: [] } : { totalResults: entries.length, entries };
    },
    async request(url) {
      if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`;
      return '<feed></feed>';
    },
    async requestBytes() { throw new Error('no pdf'); }
  };
}

// A finished run whose graph has a structured root o1 (o2, o3 each developed) and
// a pre-existing unplaced closed question.
function finishedStructuredRun(dir) {
  makeRun(dir, {
    build: (g) => {
      const la = addClosed(g, { question: 'existing a?', parentIds: ['o2'], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'r' }, { step: 'place' });
      const lb = addClosed(g, { question: 'existing b?', parentIds: ['o3'], answers: ans('arxiv-old'), origin: 'extracted', rationale: 'r' }, { step: 'place' });
      const u = markUnplaced(g, { question: 'a pre-existing unplaced question?', answers: ans('arxiv-old'), origin: 'extracted', rationale: 'held earlier' }, { step: 'place' });
      g.papers = [{ id: 'arxiv-old', title: 'Old paper', link: 'https://arxiv.org/abs/old', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [la, lb, u], placed_seq: 1, late: false }];
    }
  });
  writeJsonAtomic(runPaths(dir).papers, { papers: [paperRec('arxiv-old', { published: '2025-02-01' })] });
}

// The new paper's extracted questions: C0 held under the root, C1 flagged under
// o2, S0 a flagged stated question (dropped). Returns a stateful model; when
// `throwAtNotesAfterPlace` is set, the first goal-note call after placement throws
// a budget stop (for the resume test).
function updateModel({ prompts = [], throwAtNotesAfterPlace = false } = {}) {
  let placed = false;
  return async (config, prompt) => {
    prompts.push(prompt);
    const usage = { inputTokens: 5, outputTokens: 5 };
    if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'a decomposition method' }), usage };
    if (prompt.includes('Stage 1 — Extract')) {
      return {
        text: JSON.stringify({
          goal_link: 'none', stated_motivation: { statement: 'A new method.', cites_seed_review: false },
          questions: [
            { question: 'Does a sparse autoencoder decompose a transformer?', answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' },
            { question: 'Does this method beat the baseline on model A?', answer: 'Yes.', central: false, answer_type: 'direct', evidence_anchor: 'R2', confidence: 'high', review_status: 'proposed' }
          ],
          stated_open_questions: [{ question: 'Does the approach here scale to larger models?', kind: 'future_work', evidence_anchor: 'D' }]
        }),
        usage
      };
    }
    if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [] }), usage };
    if (prompt.includes('Goal note')) {
      if (throwAtNotesAfterPlace && placed) throw new BudgetReachedError(999, 1);
      return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
    }
    if (prompt.includes('# Place')) {
      placed = true;
      return { text: JSON.stringify({ decisions: [
        { ref: 'C0', decision: 'place_under', target_id: 'o1', relation: 'r', reason: 'held route' },
        { ref: 'C1', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'under o2' },
        { ref: 'S0', decision: 'place_under', target_id: 'o2', relation: 'gap' }
      ] }), usage };
    }
    if (prompt.includes('Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
    }
    throw new Error('updateModel: unexpected prompt: ' + prompt.slice(0, 60));
  };
}

test('S4/S6/S7 the update report lists what did not fit, held answers are absent from a valid export', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s4-'));
  const dir = join(base, 'run');
  try {
    finishedStructuredRun(dir);
    const res = await updateRun({ dir, env: ENV, yes: true, client: fakeClient([NEW_ENTRY]), callModelImpl: updateModel(), now: AT, logger: silent });
    assert.equal(res.added, 1);
    assert.equal(res.held, 1, 'one answer was held');

    const number = latestUpdate(dir).number;
    const report = readFileSync(updatePaths(dir, number).reportMd, 'utf8');
    assert.ok(/## Did not fit the graph/.test(report));
    assert.ok(/### Answers held because no goal covers them \(1\)/.test(report));
    assert.ok(/### Raised questions not added \(1\)/.test(report));
    assert.ok(/### Answers added whose wording still points at their paper \(1\)/.test(report));
    // The held list has the new paper's held question, not the pre-existing unplaced one.
    assert.ok(/Does a sparse autoencoder decompose a transformer\?/.test(report));
    assert.equal(/a pre-existing unplaced question\?/.test(report), false, 'the pre-existing unplaced question is not in this update’s held list');
    // The flagged answer is listed, the dropped raised question is listed.
    assert.ok(/Does this method beat the baseline on model A\?/.test(report));
    assert.ok(/Does the approach here scale to larger models\?/.test(report));
    // The held note appears on the paper line in "Papers added".
    assert.ok(/1 held, no goal covers them/.test(report));

    // The not_fit record has one entry in each list.
    const notFit = readNotFit(join(updatePaths(dir, number).dir, 'not_fit.json'));
    assert.equal(notFit.heldAnswers.length, 1);
    assert.equal(notFit.raisedNotAdded.length, 1);
    assert.equal(notFit.flaggedAnswers.length, 1);

    // S7: the export validates and the held question is absent, while the flagged
    // (but placed) answer is present.
    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.deepEqual(validateOrcaImport(orca), [], 'the export validates');
    assert.equal(orca.questions.some((q) => q.text === 'Does a sparse autoencoder decompose a transformer?'), false, 'the held question is not exported');
    assert.ok(orca.questions.some((q) => q.text === 'Does this method beat the baseline on model A?'), 'the flagged-but-placed answer is exported');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('S8 stopping after placement and rerunning keeps the report lists complete and repeats no placement call', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-s8-'));
  const dir = join(base, 'run');
  try {
    finishedStructuredRun(dir);
    // First run: stop at the notes step that follows placement.
    const firstPrompts = [];
    const r1 = await updateRun({ dir, env: ENV, yes: true, client: fakeClient([NEW_ENTRY]), callModelImpl: updateModel({ prompts: firstPrompts, throwAtNotesAfterPlace: true }), now: AT, logger: silent });
    assert.equal(r1.stopped, true, 'the update stopped');
    assert.equal(latestUpdate(dir).status, 'open', 'the update is still open');
    // Placement already ran and persisted its not_fit record.
    const number = latestUpdate(dir).number;
    const after1 = readNotFit(join(updatePaths(dir, number).dir, 'not_fit.json'));
    assert.equal(after1.heldAnswers.length, 1);
    assert.equal(after1.raisedNotAdded.length, 1);
    assert.equal(after1.flaggedAnswers.length, 1);

    // Resume: completes without re-placing or re-extracting.
    const secondPrompts = [];
    const r2 = await updateRun({ dir, env: ENV, yes: true, client: fakeClient([NEW_ENTRY]), callModelImpl: updateModel({ prompts: secondPrompts }), now: AT, logger: silent });
    assert.equal(r2.added, 1);
    assert.equal(r2.held, 1);
    assert.equal(secondPrompts.some((p) => p.includes('# Place')), false, 'no placement call on resume');
    assert.equal(secondPrompts.some((p) => p.includes('Stage 1 — Extract')), false, 'no extraction call on resume');

    // The report still has the complete three lists.
    const report = readFileSync(updatePaths(dir, number).reportMd, 'utf8');
    assert.ok(/### Answers held because no goal covers them \(1\)/.test(report));
    assert.ok(/### Raised questions not added \(1\)/.test(report));
    assert.ok(/### Answers added whose wording still points at their paper \(1\)/.test(report));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
