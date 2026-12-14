import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { restructureRun } from '../src/restructure.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeFileAtomic } from '../src/atomic.js';
import { addClosed, childrenOf, getNode } from '../src/graph.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

function closed(graph, parent, question, answers) {
  return addClosed(graph, { question, parentIds: [parent], answers, origin: 'extracted', rationale: 'r' }, { step: 'place' });
}
const ans = (paper, text, type = 'direct') => ({ paper_id: paper, answer: text, answer_type: type, evidence_anchor: 'R1' });

function temp() {
  const base = mkdtempSync(join(tmpdir(), 'qx-restr-'));
  return { base, dir: join(base, 'run') };
}

test('accepted intermediate partially groups children; an over-band parent keeps its other children', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'c1 q', [ans('p1', 'a')]);
        closed(g, 'o2', 'c2 q', [ans('p2', 'b')]);
        closed(g, 'o2', 'c3 q', [ans('p3', 'c')]);
        closed(g, 'o2', 'c4 q', [ans('p4', 'd')]);
      }
    });
    const restructure = { proposals: [{ kind: 'intermediate', parent_id: 'o2', question: 'A narrower sub-goal', child_ids: ['c1', 'c2'], rationale: 'shared theme' }] };
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure }), now: at, logger: silent });

    const graph = readGraph(dir);
    const inter = graph.nodes.find((n) => n.question === 'A narrower sub-goal');
    assert.ok(inter, 'the intermediate was created');
    assert.deepEqual(childrenOf(graph, inter.id).map((n) => n.id).sort(), ['c1', 'c2']);
    // o2 keeps c3, c4 and gains the intermediate: a partial grouping.
    assert.deepEqual(childrenOf(graph, 'o2').map((n) => n.id).sort(), ['c3', 'c4', inter.id].sort());
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a rejected proposal is recorded with its category and leaves the parent unchanged', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'c1 q', [ans('p1', 'a')]);
        closed(g, 'o2', 'c2 q', [ans('p2', 'b')]);
        closed(g, 'o2', 'c3 q', [ans('p3', 'c')]);
        closed(g, 'o2', 'c4 q', [ans('p4', 'd')]);
      }
    });
    const restructure = { proposals: [{ kind: 'intermediate', parent_id: 'o2', question: 'A rejected sub-goal', child_ids: ['c1', 'c2'], rationale: 'weak theme' }] };
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure, reviews: { R0: 'reject' } }), now: at, logger: silent });

    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.question === 'A rejected sub-goal'), false, 'no intermediate created');
    // The over-band parent is left as-is (still four children) for the report to flag.
    assert.equal(childrenOf(graph, 'o2').length, 4);
    const reject = graph.history.find((h) => h.action === 'reject' && h.proposed_question === 'A rejected sub-goal');
    assert.ok(reject, 'the rejection is in history');
    assert.equal(reject.category, 'goal');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('merge_closed of same-paper siblings keeps the answers attached (one per paper)', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o2', 'SAE in a 1-layer model?', [ans('p1', 'Yes, cleanly.')]);
        closed(g, 'o2', 'SAE in a 2-layer model?', [ans('p1', 'Yes, with noise.')]);
        closed(g, 'o2', 'other q', [ans('p9', 'x')]);
      }
    });
    const restructure = { proposals: [{ kind: 'merge_closed', parent_id: 'o2', question: 'How well do SAEs recover features in small models?', child_ids: ['c1', 'c2'], rationale: 'same paper' }] };
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure }), now: at, logger: silent });

    const graph = readGraph(dir);
    const merged = graph.nodes.find((n) => n.question === 'How well do SAEs recover features in small models?');
    assert.ok(merged);
    assert.equal(merged.origin, 'restructure');
    assert.equal(merged.answers.length, 1, 'both from p1, so one combined answer');
    assert.ok(merged.answers[0].answer.includes('Yes, cleanly.') && merged.answers[0].answer.includes('Yes, with noise.'));
    assert.equal(getNode(graph, 'c1').status, `merged_into:${merged.id}`);
    assert.equal(getNode(graph, 'c2').status, `merged_into:${merged.id}`);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('move relocates a misplaced closed question, keeping its answers', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        closed(g, 'o3', 'Really an activations result', [ans('p1', 'Measured value.'), ans('p2', 'Replicated.')]);
      }
    });
    const restructure = { proposals: [{ kind: 'move', node_id: 'c1', new_parent_id: 'o2', rationale: 'fits activations better' }] };
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure }), now: at, logger: silent });

    const graph = readGraph(dir);
    const moved = getNode(graph, 'c1');
    assert.deepEqual(moved.parent_ids, ['o2']);
    assert.equal(moved.answers.length, 2, 'answers survive the move');
    assert.ok(graph.history.some((h) => h.action === 'move' && h.node_ids.includes('c1')));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('owner feedback reaches the restructure prompt', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => closed(g, 'o2', 'c1 q', [ans('p1', 'a')]) });
    writeFileAtomic(runPaths(dir).feedback, 'Prefer deeper trees over wide ones.');
    const prompts = [];
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ onCall: (p) => prompts.push(p) }), now: at, logger: silent });
    const restrPrompt = prompts.find((p) => p.includes('# Restructure'));
    assert.ok(restrPrompt.includes('Owner guidance'));
    assert.ok(restrPrompt.includes('Prefer deeper trees over wide ones.'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
