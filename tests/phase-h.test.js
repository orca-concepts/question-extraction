// Phase H: questions are capped at 250 characters (the Orca app stores a
// question in at most 255). Proposed open questions over the limit are rejected
// before review as `writing`; extracted closed and stated open questions over
// the limit do not fail the paper but are counted and listed in the report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { placeRun } from '../src/place.js';
import { restructureRun } from '../src/restructure.js';
import { gapsRun } from '../src/gaps.js';
import { computeReport, writeReport } from '../src/report.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { addClosed, childrenOf } from '../src/graph.js';
import { loadPromptByName } from '../src/prompts.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const ans = (paper, text = 'a', type = 'direct') => ({ paper_id: paper, answer: text, answer_type: type, evidence_anchor: 'R1' });
const closed = (g, parent, q, answers) => addClosed(g, { question: q, parentIds: [parent], answers, origin: 'extracted', rationale: 'r' }, { step: 'place' });

// A goal question comfortably over 250 characters, ending in a question mark.
const LONG_GOAL = 'How can activations be decomposed into interpretable parts ' + 'x'.repeat(220) + '?';
// An extracted closed and a stated open question over the limit.
const LONG_CLOSED = 'Does sparse dictionary learning decompose activations faithfully ' + 'y'.repeat(220) + '?';
const LONG_STATED = 'Does the approach hold at larger scale on other model families ' + 'z'.repeat(220) + '?';

function temp(tag) {
  const base = mkdtempSync(join(tmpdir(), `qx-${tag}-`));
  return { base, dir: join(base, 'run') };
}

// --- place: an over-long propose_open is rejected before review ----------

test('place: a propose_open over 250 characters is rejected before review with writing and falls back to the parent', async () => {
  const { base, dir } = temp('ph-place');
  assert.ok(LONG_GOAL.length > 250);
  try {
    makeRun(dir);
    const paths = runPaths(dir);
    writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-x', arxiv_id: 'x', title: 'P', abstract: 'a', authors: [], published: '2025-03-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/x.txt', char_count: 100, processed: true }] });
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-x.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:x', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.7', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'Decomposition.', cites_seed_review: false },
      questions: [{ question: 'Does method M decompose a 1-layer model?', answer: 'Yes.', central: true, answer_type: 'method', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [],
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
      return { text: JSON.stringify({ decisions: [
        { ref: 'C0', decision: 'propose_open', question: LONG_GOAL, parent_id: 'o2', ideal: 'i', rationale: 'r', parent_relation: 'pr', relation: 'rel' }
      ] }), usage };
    };
    await placeRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });

    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.question === LONG_GOAL), false, 'the over-long goal is not created');
    const reject = graph.history.find((h) => h.action === 'reject' && h.proposed_question === LONG_GOAL);
    assert.ok(reject, 'the rejection is recorded');
    assert.equal(reject.failed_test, 'writing');
    assert.equal(reject.category, 'goal');
    // The closed question falls back under the proposed parent o2.
    const underO2 = childrenOf(graph, 'o2').filter((n) => n.kind === 'closed');
    assert.ok(underO2.some((n) => n.question === 'Does method M decompose a 1-layer model?'), 'the closed question fell back under o2');
    // The over-long proposal never reached the reviewer.
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(!reviewPrompt || !reviewPrompt.includes(LONG_GOAL), 'the over-long goal never reached review');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- restructure: an over-long intermediate is rejected before review ----

test('restructure: an intermediate over 250 characters is rejected before review with writing', async () => {
  const { base, dir } = temp('ph-restr');
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'c1 q', [ans('p1', 'a')]);
        closed(g, 'o2', 'c2 q', [ans('p2', 'b')]); // two papers → breadth would pass
        closed(g, 'o2', 'c3 q', [ans('p3', 'c')]); // leaves a remaining child
      }
    });
    const restructure = { proposals: [{ kind: 'intermediate', parent_id: 'o2', question: LONG_GOAL, child_ids: ['c1', 'c2'], rationale: 'spans two papers but too long' }] };
    const prompts = [];
    const res = await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    assert.equal(res.applied, 0);
    assert.equal(res.rejected, 1);
    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.question === LONG_GOAL), false, 'no intermediate created');
    const reject = graph.history.find((h) => h.action === 'reject' && h.proposed_question === LONG_GOAL);
    assert.ok(reject, 'the rejection is recorded');
    assert.equal(reject.failed_test, 'writing');
    assert.equal(reject.category, 'goal');
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(!reviewPrompt, 'no self-review call was made for the over-long intermediate');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- gaps: an over-long generated gap is rejected before review ----------

test('gaps: a generated gap over 250 characters is rejected before review with writing', async () => {
  const { base, dir } = temp('ph-gaps');
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 3 } },
      build: (g) => {
        closed(g, 'o2', 'c1 q', [ans('p1')]);
        closed(g, 'o2', 'c2 q', [ans('p2')]);
        closed(g, 'o2', 'c3 q', [ans('p1')]);
      }
    });
    const prompts = [];
    const gaps = (prompt) =>
      prompt.includes('goal (o2):')
        ? {
            gaps: [
              { question: 'How can decomposition be grounded in the model output?', rationale: 'ok', gap_type: 'missing_aspect', grounds: ['o2'] },
              { question: LONG_GOAL, rationale: 'too long', gap_type: 'untried_route', grounds: ['o2'] }
            ]
          }
        : { gaps: [] };
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    assert.equal(res.generated, 1, 'only the well-formed gap is added');
    assert.equal(res.rejected, 1, 'the over-long gap is rejected');
    const graph = readGraph(dir);
    const reject = graph.history.find((h) => h.action === 'reject' && h.proposed_question === LONG_GOAL);
    assert.ok(reject, 'the rejection is recorded');
    assert.equal(reject.failed_test, 'writing');
    assert.equal(reject.category, 'generated_gap');
    assert.equal(graph.nodes.some((n) => n.question === LONG_GOAL), false, 'the over-long gap is not added');
    // The over-long gap never reached the reviewer.
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompt && !reviewPrompt.includes(LONG_GOAL), 'the over-long gap dropped before review');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- report: over-250 questions are counted and listed, paper not failed --

test('report: extracted questions over 250 characters are counted and listed, and do not fail the paper', () => {
  const { base, dir } = temp('ph-report');
  assert.ok(LONG_CLOSED.length > 250 && LONG_STATED.length > 250);
  try {
    makeRun(dir, {
      build: (g) => {
        g.papers.push({ id: 'arxiv-x', title: 'Long paper', link: 'u', published: '2025-03-01', screen: 'in_scope', processed: true, closed_question_ids: [] });
      }
    });
    const paths = runPaths(dir);
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-x.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:x', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.7', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'explicit', stated_motivation: { statement: 'Decomposition.', cites_seed_review: false },
      questions: [
        { question: LONG_CLOSED, answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' },
        { question: 'Does method M decompose a 1-layer model?', answer: 'Yes.', central: false, answer_type: 'method', evidence_anchor: 'R2', confidence: 'high', review_status: 'proposed' }
      ],
      stated_open_questions: [
        { question: LONG_STATED, kind: 'future_work', evidence_anchor: 'Discussion' },
        { question: 'Does it hold on vision models?', kind: 'explicit', evidence_anchor: 'Discussion' }
      ],
      verification: [
        { question: LONG_CLOSED, status: 'faithful' },
        { question: 'Does method M decompose a 1-layer model?', status: 'faithful' }
      ]
    }));

    const data = computeReport(dir);
    const q = data.metrics.questions_over_250;
    assert.equal(q.count, 2, 'one closed and one stated over the limit');
    assert.equal(q.closed, 1);
    assert.equal(q.stated, 1);
    assert.deepEqual(q.questions.map((x) => x.kind).sort(), ['closed', 'stated']);
    assert.ok(q.questions.every((x) => x.chars > 250));

    writeReport({ dir, logger: silent });
    const md = readFileSync(paths.reportMd, 'utf8');
    assert.ok(/## Questions over 250 characters/.test(md));
    assert.ok(/\| Questions over 250 characters \| 2 \(1 closed, 1 stated\) \|/.test(md));
    const section = md.split('## Questions over 250 characters')[1].split('\n## ')[0];
    assert.ok(section.includes(LONG_CLOSED));
    assert.ok(section.includes(LONG_STATED));
    assert.ok(!section.includes('Does method M decompose a 1-layer model?'), 'the short closed question is not listed');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// --- prompt versions ------------------------------------------------------

test('Phase H prompt versions are bumped', () => {
  assert.equal(loadPromptByName('stage1').version, '0.8');
  assert.equal(loadPromptByName('seed').version, '0.4');
  assert.equal(loadPromptByName('place').version, '0.6');
  assert.equal(loadPromptByName('restructure').version, '0.5');
  assert.equal(loadPromptByName('gaps').version, '0.6');
  assert.equal(loadPromptByName('roots').version, '0.2');
});

test('the question-writing prompts state the 250-character limit', () => {
  for (const name of ['stage1', 'seed', 'place', 'restructure', 'gaps', 'roots']) {
    const { text } = loadPromptByName(name);
    assert.ok(/250 characters/.test(text), `${name} states the 250-character limit`);
  }
});
