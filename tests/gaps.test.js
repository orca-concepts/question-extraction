import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gapsRun } from '../src/gaps.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeFileAtomic } from '../src/atomic.js';
import { addClosed, addGap, childrenOf } from '../src/graph.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

const ans = (paper, text) => ({ paper_id: paper, answer: text, answer_type: 'direct', evidence_anchor: 'R1' });

function temp() {
  const base = mkdtempSync(join(tmpdir(), 'qx-gaps-'));
  return { base, dir: join(base, 'run') };
}

// Two candidates for o2 only (matched on its goal line), none for other goals.
// Grounds reference o2 (an existing node id), so they pass the grounding pre-check.
const gapsForO2 = (prompt) =>
  prompt.includes('goal (o2):')
    ? {
        gaps: [
          { question: 'Gap one?', rationale: 'r1', gap_type: 'missing_aspect', grounds: ['o2'] },
          { question: 'Gap two?', rationale: 'r2', gap_type: 'untried_route', grounds: ['o2'] }
        ]
      }
    : { gaps: [] };

test('the max_generated_gaps cap is enforced: extra accepted candidates are dropped', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 1 } },
      build: (g) => addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' })
    });
    // Both candidates pass review, but the cap of 1 keeps only one.
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps: gapsForO2 }), now: at, logger: silent });
    assert.equal(res.generated, 1);
    const graph = readGraph(dir);
    const gaps = childrenOf(graph, 'o2').filter((n) => n.origin === 'generated');
    assert.equal(gaps.length, 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a generated gap whose grounds do not exist is rejected before review', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 3 } },
      build: (g) => addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' })
    });
    const prompts = [];
    const gaps = (prompt) =>
      prompt.includes('goal (o2):')
        ? {
            gaps: [
              { question: 'Grounded gap?', rationale: 'ok', gap_type: 'missing_aspect', grounds: ['o2'] },
              { question: 'Ungrounded gap?', rationale: 'bad', gap_type: 'untried_route', grounds: ['c999'] }
            ]
          }
        : { gaps: [] };
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps, onCall: (p) => prompts.push(p) }), now: at, logger: silent });
    assert.equal(res.generated, 1, 'only the grounded gap is added');
    assert.equal(res.rejected, 1, 'the ungrounded gap is rejected');

    const graph = readGraph(dir);
    const reject = graph.history.find((h) => h.action === 'reject' && h.failed_test === 'grounding');
    assert.ok(reject, 'the ungrounded gap is rejected on grounding');
    assert.equal(reject.proposed_question, 'Ungrounded gap?');
    assert.equal(reject.category, 'generated_gap');
    // The ungrounded gap never reached the reviewer.
    const reviewPrompt = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompt && !reviewPrompt.includes('Ungrounded gap?'), 'the ungrounded gap was dropped before review');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a rejected gap is recorded with category generated_gap', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 3 } },
      build: (g) => addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' })
    });
    // GG0 accepted, GG1 rejected.
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps: gapsForO2, reviews: { GG1: 'reject' } }), now: at, logger: silent });
    assert.equal(res.generated, 1);
    assert.equal(res.rejected, 1);
    const graph = readGraph(dir);
    const reject = graph.history.find((h) => h.action === 'reject' && h.category === 'generated_gap');
    assert.ok(reject, 'the rejected gap is recorded with its category');
    assert.equal(reject.proposed_question, 'Gap two?');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a goal already at the cap is skipped (no model call spends on it)', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 1 } },
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addGap(g, { question: 'Existing gap?', parentIds: ['o2'], origin: 'generated', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 'r' } }, { step: 'gaps' });
      }
    });
    const res = await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps: gapsForO2 }), now: at, logger: silent });
    assert.equal(res.generated, 0, 'o2 already at the cap, nothing added');
    assert.ok(res.skipped >= 1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('owner feedback reaches the gaps prompt', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      config: { budgets: { max_generated_gaps: 1 } },
      build: (g) => addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' })
    });
    writeFileAtomic(runPaths(dir).feedback, 'Focus gaps on evaluation methods.');
    const prompts = [];
    await gapsRun({ dir, env: ENV, callModelImpl: cannedModel({ gaps: gapsForO2, onCall: (p) => prompts.push(p) }), now: at, logger: silent });
    const gapPrompt = prompts.find((p) => p.includes('# Generate gap'));
    assert.ok(gapPrompt.includes('Owner guidance'));
    assert.ok(gapPrompt.includes('Focus gaps on evaluation methods.'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
