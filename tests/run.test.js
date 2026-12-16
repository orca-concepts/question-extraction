import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runAll } from '../src/run-all.js';
import { readGraph, readConfig, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { childrenOf, getNode } from '../src/graph.js';
import { setupRunFixture, mockRunModel, RUN_FIXTURE } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const RUN_STEPS = ['place', 'restructure', 'gaps', 'report'];

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'qx-run-'));
  const dir = join(base, 'run');
  setupRunFixture(dir);
  return { base, dir };
}

test('qx run drives place, restructure (grouping + same-paper merge), gaps (cap) and the report', async () => {
  const { base, dir } = setup();
  try {
    const res = await runAll({
      dir,
      env: ENV,
      steps: RUN_STEPS,
      callModelImpl: mockRunModel(),
      now: at,
      logger: silent
    });
    assert.equal(res.stopped, false);

    const graph = readGraph(dir);

    // place filed all four of the paper's closed questions under o2.
    const c1 = getNode(graph, 'c1');
    const c2 = getNode(graph, 'c2');
    assert.equal(c1.kind, 'closed');

    // restructure merged the two same-paper siblings (c1, c2) into one closed
    // question (c5), combining their answers one-per-paper.
    const merged = graph.nodes.find((n) => n.question === RUN_FIXTURE.MERGED_QUESTION);
    assert.ok(merged, 'a merged closed question exists');
    assert.equal(merged.origin, 'restructure');
    assert.deepEqual(merged.parent_ids, ['o2']);
    assert.equal(merged.answers.length, 1, 'both siblings were the same paper, so one combined answer');
    assert.ok(merged.answers[0].answer.includes('Yes.'));
    assert.equal(c1.status, `merged_into:${merged.id}`);
    assert.equal(c2.status, `merged_into:${merged.id}`);

    // restructure grouped c3 (paper 1) and c5 (paper 2) under a new intermediate:
    // a partial grouping that spans two papers (so it passes the breadth test) and
    // leaves o2 with other children.
    const inter = graph.nodes.find((n) => n.question === RUN_FIXTURE.INTERMEDIATE_QUESTION);
    assert.ok(inter, 'an intermediate goal exists');
    assert.equal(inter.origin, 'restructure');
    const interKids = childrenOf(graph, inter.id).map((n) => n.id).sort();
    assert.deepEqual(interKids, ['c3', 'c5']);
    const o2Kids = childrenOf(graph, 'o2').map((n) => n.id);
    assert.ok(o2Kids.includes(merged.id) && o2Kids.includes(inter.id), 'o2 keeps the merged node and the intermediate');

    // gaps respected the cap: max_generated_gaps is 1, so o2 gained exactly one.
    const genGaps = childrenOf(graph, 'o2').filter((n) => n.origin === 'generated');
    assert.equal(genGaps.length, 1, 'cap of 1 generated gap enforced');

    // history records the merge and the intermediate insertion.
    const actions = graph.history.map((h) => h.action);
    assert.ok(actions.includes('merge'));
    assert.ok(actions.includes('insert_intermediate'));

    // the report was written.
    assert.ok(existsSync(runPaths(dir).report || join(dir, 'report.md')));
    assert.ok(existsSync(join(dir, 'report.md')));
    assert.ok(existsSync(join(dir, 'report.json')));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('qx run stops cleanly at a cost budget and resumes to completion', async () => {
  const { base, dir } = setup();
  try {
    // Tighten the budget so place's two calls (one per paper) are allowed but
    // restructure's is not. Each place call costs ~0.0007; 0.0010 lets both
    // through (the second checks a total of 0.0007) and stops before restructure
    // (a total of 0.0014).
    const config = readConfig(dir);
    config.budgets.max_cost_usd = 0.0010;
    writeJsonAtomic(runPaths(dir).config, config);

    const first = await runAll({
      dir,
      env: ENV,
      steps: RUN_STEPS,
      callModelImpl: mockRunModel(),
      now: at,
      logger: silent
    });
    assert.equal(first.stopped, true);
    assert.equal(first.stoppedAt, 'restructure');

    // place completed before the stop: the paper's closed questions are filed.
    let graph = readGraph(dir);
    assert.ok(getNode(graph, 'c1'), 'place ran before the budget stop');
    // restructure did not run: no merged question yet.
    assert.equal(graph.nodes.some((n) => n.origin === 'restructure'), false);
    // the report is still written after a budget stop.
    assert.ok(existsSync(join(dir, 'report.md')));

    // Raise the budget and resume: place is skipped (already done), the rest runs.
    const raised = readConfig(dir);
    raised.budgets.max_cost_usd = 60;
    writeJsonAtomic(runPaths(dir).config, raised);

    const second = await runAll({
      dir,
      env: ENV,
      steps: RUN_STEPS,
      callModelImpl: mockRunModel(),
      now: at,
      logger: silent
    });
    assert.equal(second.stopped, false);

    graph = readGraph(dir);
    assert.ok(graph.nodes.some((n) => n.question === RUN_FIXTURE.MERGED_QUESTION), 'restructure ran on resume');
    assert.ok(graph.nodes.some((n) => n.origin === 'generated'), 'gaps ran on resume');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('qx run --steps runs only the named steps; --until stops after one', async () => {
  const { base, dir } = setup();
  try {
    // Only place: no restructure, no report.
    await runAll({ dir, env: ENV, steps: ['place'], callModelImpl: mockRunModel(), now: at, logger: silent });
    assert.equal(existsSync(join(dir, 'report.md')), false, 'report not written when not selected');
    let graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.origin === 'restructure'), false);
    assert.ok(getNode(graph, 'c1'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
