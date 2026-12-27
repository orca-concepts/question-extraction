import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { restructureRun } from '../src/restructure.js';
import { gapsRun } from '../src/gaps.js';
import { placeRun } from '../src/place.js';
import { computeReport } from '../src/report.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import {
  createGraph,
  addOpen,
  addClosed,
  addGap,
  childrenOf,
  getNode
} from '../src/graph.js';
import { markedChildren } from '../src/notes.js';
import { loadPromptByName } from '../src/prompts.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const ans = (paper, text = 'a', type = 'direct') => ({ paper_id: paper, answer: text, answer_type: type, evidence_anchor: 'R1' });
const closed = (g, parent, q, answers) => addClosed(g, { question: q, parentIds: [parent], answers, origin: 'extracted', rationale: 'r' }, { step: 'place' });
// A goal (o2) that qualifies for generated gaps: at least three closed questions
// beneath it from at least two papers (SPEC.md "Building a graph" step 8; v0.7).
const qualify = (g) => {
  closed(g, 'o2', 'c1 q', [ans('p1')]);
  closed(g, 'o2', 'c2 q', [ans('p2')]);
  closed(g, 'o2', 'c3 q', [ans('p1')]);
};

function temp(tag) {
  const base = mkdtempSync(join(tmpdir(), `qx-${tag}-`));
  return { base, dir: join(base, 'run') };
}

// --- F1: breadth test in restructure -------------------------------------

test('F1: an intermediate over closed questions from one paper is rejected before review with breadth', async () => {
  const { base, dir } = temp('f1a');
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'c1 q', [ans('p1', 'a')]);
        closed(g, 'o2', 'c2 q', [ans('p1', 'b')]); // same paper as c1
        closed(g, 'o2', 'c3 q', [ans('p2', 'c')]); // leaves a remaining child
      }
    });
    const restructure = { proposals: [{ kind: 'intermediate', parent_id: 'o2', question: 'A single-paper sub-goal', child_ids: ['c1', 'c2'], rationale: 'both from p1' }] };
    const prompts = [];
    const res = await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    assert.equal(res.applied, 0);
    assert.equal(res.rejected, 1);
    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.question === 'A single-paper sub-goal'), false, 'no intermediate created');
    const reject = graph.history.find((h) => h.action === 'reject' && h.proposed_question === 'A single-paper sub-goal');
    assert.ok(reject, 'the rejection is recorded');
    assert.equal(reject.failed_test, 'breadth');
    assert.equal(reject.category, 'goal');
    // The single-paper intermediate never reached the reviewer.
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(!reviewPrompt, 'no self-review call was made for a breadth-rejected intermediate');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('F1: an intermediate over closed questions from two papers reaches review and is applied', async () => {
  const { base, dir } = temp('f1b');
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'c1 q', [ans('p1', 'a')]);
        closed(g, 'o2', 'c2 q', [ans('p2', 'b')]); // different paper
        closed(g, 'o2', 'c3 q', [ans('p3', 'c')]);
      }
    });
    const restructure = { proposals: [{ kind: 'intermediate', parent_id: 'o2', question: 'A two-paper sub-goal', child_ids: ['c1', 'c2'], rationale: 'spans p1 and p2' }] };
    const prompts = [];
    const res = await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    assert.equal(res.applied, 1);
    assert.equal(res.rejected, 0);
    const graph = readGraph(dir);
    const inter = graph.nodes.find((n) => n.question === 'A two-paper sub-goal');
    assert.ok(inter, 'the intermediate was created');
    assert.deepEqual(childrenOf(graph, inter.id).map((n) => n.id).sort(), ['c1', 'c2']);
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompt && reviewPrompt.includes('A two-paper sub-goal'), 'the two-paper intermediate reached review');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- F3: scope_extension stated gaps are never placed --------------------

test('F3: a stated scope_extension is never proposed as a gap', async () => {
  const { base, dir } = temp('f3');
  try {
    makeRun(dir);
    const paths = runPaths(dir);
    writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-x', arxiv_id: 'x', title: 'P', abstract: 'a', authors: [], published: '2025-03-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/x.txt', char_count: 100, processed: true }] });
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-x.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:x', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.5', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'Decomposition at scale.', cites_seed_review: false },
      questions: [{ question: 'Does method M decompose a 1-layer model?', answer: 'Yes.', central: true, answer_type: 'method', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [
        { question: 'Does the method hold at larger scale?', kind: 'scope_extension', evidence_anchor: 'Discussion' }
      ],
      verification: [{ question: 'Does method M decompose a 1-layer model?', status: 'faithful' }]
    }));

    const prompts = [];
    const model = async (config, prompt) => {
      prompts.push(prompt);
      const usage = { inputTokens: 10, outputTokens: 5 };
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*(\w+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
      }
      // The place model (wrongly) tries to place the scope_extension gap under o2;
      // the tool must ignore it.
      return { text: JSON.stringify({ decisions: [
        { ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'shows one route works', reason: 'a decomposition result' },
        { ref: 'S0', decision: 'place_under', target_id: 'o2', relation: 'would extend the goal', reason: 'tries to place the scope_extension' }
      ] }), usage };
    };
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });

    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.question === 'Does the method hold at larger scale?'), false, 'scope_extension not added as a gap');
    assert.equal(graph.history.some((h) => h.action === 'reject' && h.category === 'stated_gap'), false, 'not even recorded as a rejected gap');
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(!reviewPrompt || !reviewPrompt.includes('Does the method hold at larger scale?'), 'the scope_extension never reached review');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- F4: surprise checks only closed questions and changed child goals ----

test('F4: new gap children are not marked, while new closed children and changed child goals are', () => {
  const graph = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'Root?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(graph, { question: 'Goal?', parentIds: [o1], origin: 'seed_review', rationale: 'g', review }, { step: 'seed' });
  closed(graph, o2, 'existing closed', [ans('p1')]); // c1, already covered by the previous note
  const o3 = addOpen(graph, { question: 'Child goal?', parentIds: [o2], origin: 'seed_review', rationale: 'cg', review }, { step: 'seed' });
  closed(graph, o2, 'new closed', [ans('p2')]); // c2, new
  const gapId = addGap(graph, { question: 'A new gap?', parentIds: [o2], origin: 'generated', rationale: 'g', review }, { step: 'gaps' }); // new gap child

  const prevNote = { updated: { child_ids: ['c1', o3] }, child_goal_revisions: { [o3]: 1 } };
  const notes = { [o3]: { revision: 2 } }; // o3's note moved on → CHANGED

  const marked = markedChildren(graph, getNode(graph, o2), prevNote, notes);
  assert.equal(marked.get('c2'), 'NEW', 'a new closed child is marked NEW');
  assert.equal(marked.get(o3), 'CHANGED', 'a changed child goal is marked CHANGED');
  assert.equal(marked.has('c1'), false, 'an already-covered closed child is not marked');
  assert.equal(marked.has(gapId), false, 'a new gap child is never marked');
});

// --- F5: generated gaps ---------------------------------------------------

test('F5/v0.7: a goal with too little answered beneath it is skipped by gaps', async () => {
  const { base, dir } = temp('f5a');
  try {
    // o2 qualifies (three closed from two papers); o3 stays empty.
    makeRun(dir, { config: { budgets: { max_generated_gaps: 3 } }, build: qualify });
    const prompts = [];
    const gaps = (prompt) => (prompt.includes('goal (o2):') ? { gaps: [{ question: 'A gap for o2?', rationale: 'r', gap_type: 'missing_aspect', grounds: ['o2'] }] } : { gaps: [] });
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    assert.equal(res.skipped_too_little, 1, 'o3 (nothing answered beneath) is skipped, too little');
    const askedO3 = prompts.some((p) => p.includes('goal (o3):'));
    assert.equal(askedO3, false, 'no gap-generation call was made for the empty goal o3');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('F5: a two-question or two-sentence generated gap is rejected before review with writing', async () => {
  const { base, dir } = temp('f5b');
  try {
    makeRun(dir, { config: { budgets: { max_generated_gaps: 3 } }, build: qualify });
    const prompts = [];
    const gaps = (prompt) =>
      prompt.includes('goal (o2):')
        ? {
            gaps: [
              { question: 'How can decomposition be grounded in the model output?', rationale: 'ok', gap_type: 'missing_aspect', grounds: ['o2'] },
              { question: 'Does X hold? Does Y hold?', rationale: 'two questions', gap_type: 'untried_route', grounds: ['o2'] },
              { question: 'How can X be grounded. The method also matters.', rationale: 'two sentences', gap_type: 'missing_aspect', grounds: ['o2'] }
            ]
          }
        : { gaps: [] };
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    assert.equal(res.generated, 1, 'only the well-formed gap is added');
    assert.equal(res.rejected, 2, 'both the two-question and two-sentence gaps are rejected');
    const graph = readGraph(dir);
    const writingRejects = graph.history.filter((h) => h.action === 'reject' && h.failed_test === 'writing' && h.category === 'generated_gap');
    assert.equal(writingRejects.length, 2);
    // Neither malformed gap reached the reviewer.
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompt && !reviewPrompt.includes('Does X hold?') && !reviewPrompt.includes('The method also matters.'), 'malformed gaps dropped before review');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('F5: abbreviations and decimals are not mistaken for a second sentence', async () => {
  const { base, dir } = temp('f5c');
  try {
    makeRun(dir, { config: { budgets: { max_generated_gaps: 3 } }, build: qualify });
    const gaps = (prompt) =>
      prompt.includes('goal (o2):')
        ? {
            gaps: [
              { question: 'How do sparse autoencoders behave on small models, e.g. GPT-2?', rationale: 'abbreviation', gap_type: 'missing_aspect', grounds: ['o2'] },
              { question: 'Which trains features better for reconstruction, Matryoshka vs. TopK?', rationale: 'abbreviation', gap_type: 'untried_route', grounds: ['o2'] },
              { question: 'How can features be grounded. The method also matters.', rationale: 'two real sentences', gap_type: 'missing_aspect', grounds: ['o2'] }
            ]
          }
        : { gaps: [] };
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps }), now: at, logger: silent });

    assert.equal(res.generated, 2, 'both the "e.g." and "vs." gaps pass the writing check');
    assert.equal(res.rejected, 1, 'the genuinely two-sentence gap is still rejected');
    const graph = readGraph(dir);
    const writingRejects = graph.history.filter((h) => h.action === 'reject' && h.failed_test === 'writing');
    assert.equal(writingRejects.length, 1);
    assert.equal(writingRejects[0].proposed_question, 'How can features be grounded. The method also matters.');
    const kept = childrenOf(graph, 'o2').filter((n) => n.origin === 'generated').map((n) => n.question).sort();
    assert.ok(kept.some((q) => q.includes('e.g. GPT-2')));
    assert.ok(kept.some((q) => q.includes('vs. TopK')));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- F7: single-paper-goals metric ---------------------------------------

test('F7: the single-paper-goals metric counts goals whose answered content is from one paper', () => {
  const { base, dir } = temp('f7');
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'o2 c1', [ans('p1', 'a')]);
        closed(g, 'o2', 'o2 c2', [ans('p1', 'b')]); // o2: all from p1 → single-paper
        closed(g, 'o3', 'o3 c1', [ans('p1', 'c')]);
        closed(g, 'o3', 'o3 c2', [ans('p2', 'd')]); // o3: p1 and p2 → multi-paper
      }
    });
    const data = computeReport(dir);
    const spg = data.metrics.single_paper_goals;
    assert.equal(spg.goals_with_closed, 3, 'o1 (root), o2 and o3 each have a closed descendant');
    assert.equal(spg.count, 1, 'only o2 draws on a single paper');
    assert.deepEqual(spg.goals.map((g) => g.id), ['o2']);
    assert.equal(spg.goals[0].paper_id, 'p1');
    assert.ok(Math.abs(spg.share - 1 / 3) < 1e-9);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- F7: prompt versions --------------------------------------------------

test('F7: Phase F prompt versions are bumped (and later phases on top)', () => {
  assert.equal(loadPromptByName('stage1').version, '0.8');
  assert.equal(loadPromptByName('place').version, '0.7');
  assert.equal(loadPromptByName('restructure').version, '0.5');
  assert.equal(loadPromptByName('review').version, '0.10');
  assert.equal(loadPromptByName('notes').version, '0.4');
  assert.equal(loadPromptByName('gaps').version, '0.7');
  assert.equal(loadPromptByName('verify').version, '0.3');
});
