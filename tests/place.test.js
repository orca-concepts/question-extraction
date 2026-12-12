import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { seedRun } from '../src/seed.js';
import { placeRun } from '../src/place.js';
import { readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { PAPERS, STAGE1_P1, STAGE1_P2, mockModel } from './fixtures/graph-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

async function seeded() {
  const base = mkdtempSync(join(tmpdir(), 'qx-place-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  writeJsonAtomic(runPaths(dir).papers, PAPERS);
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00010.stage1.json'), JSON.stringify(STAGE1_P1));
  writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2501.00020.stage1.json'), JSON.stringify(STAGE1_P2));
  await seedRun({ dir, env: ENV, callModelImpl: mockModel(), seedText: 't', now: at, logger: silent });
  return { base, dir };
}

test('self-review is a separate call that does not see the place model reasoning', async () => {
  const { base, dir } = await seeded();
  try {
    const prompts = [];
    await placeRun({ dir, env: ENV, callModelImpl: mockModel({ onCall: (p) => prompts.push(p) }), now: at, logger: silent });
    const reviewPrompts = prompts.filter((p) => p.includes('# Self-review'));
    assert.ok(reviewPrompts.length >= 1, 'a self-review call was made');
    // The place model's rationale must not leak into the reviewer's prompt.
    for (const rp of reviewPrompts) {
      assert.equal(rp.includes('evaluation of decompositions is a distinct goal'), false);
      assert.equal(rp.includes('combine two methods'), false);
    }
    // The reviewer sees the Shape test and the shape context (B6).
    assert.ok(reviewPrompts[0].includes('**Shape**'));
    assert.ok(/parent depth: \d+/.test(reviewPrompts[0]));
    assert.ok(reviewPrompts[0].includes('fan-out band:'));
    assert.ok(reviewPrompts[0].includes('max depth:'));
    // A place call and a review call are distinct steps in usage.
    const { summarizeUsage } = await import('../src/usage.js');
    const steps = Object.keys(summarizeUsage(runPaths(dir).usage).byStep);
    assert.ok(steps.includes('place'));
    assert.ok(steps.includes('review'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('placement applies same_as, place_under, an accepted and a rejected proposal, and unplaced', async () => {
  const { base, dir } = await seeded();
  try {
    const result = await placeRun({ dir, env: ENV, callModelImpl: mockModel(), now: at, logger: silent });
    assert.equal(result.placed, 2);
    const graph = readGraph(dir);

    // C0 of paper 1 was placed under o2; C0 of paper 2 attached to it as a second
    // answer (a shared, replicated question).
    const shared = graph.nodes.find((n) => n.kind === 'closed' && (n.answers || []).length === 2);
    assert.ok(shared, 'one closed question has two answers');
    assert.deepEqual(
      shared.answers.map((a) => a.answer_type).sort(),
      ['direct', 'replication']
    );

    // The accepted proposal created a new open goal with a machine_accepted review.
    const accepted = graph.nodes.find(
      (n) => n.kind === 'open' && n.origin === 'generated' && n.question.includes('quality of a decomposition')
    );
    assert.ok(accepted);
    assert.equal(accepted.review.verdict, 'machine_accepted');

    // The rejected proposal created no open node; it lives in history only.
    assert.equal(
      graph.nodes.some((n) => n.kind === 'open' && n.question.includes('sparse autoencoders and probing')),
      false
    );
    const rejection = graph.history.find((h) => h.action === 'reject');
    assert.ok(rejection);
    assert.equal(rejection.failed_test, 'gap_gain');
    assert.ok(rejection.proposed_question.includes('sparse autoencoders and probing'));
    // On rejection the closed question falls back under the proposed parent (o1).
    const fallback = graph.nodes.find(
      (n) => n.kind === 'closed' && n.question.includes('sparse autoencoders and probing')
    );
    assert.ok(fallback);
    assert.equal(fallback.parent_ids[0], 'o1');

    // The vision feature-splitting question is held unplaced.
    const unplaced = graph.nodes.filter((n) => n.status === 'unplaced');
    assert.equal(unplaced.length, 1);
    assert.ok(unplaced[0].question.includes('feature splitting'));

    // A stated gap was placed under o2.
    const gap = graph.nodes.find((n) => n.kind === 'open' && n.origin === 'stated_in_paper');
    assert.ok(gap);
    assert.equal(gap.parent_ids[0], 'o2');

    // Both papers recorded in graph.papers with their closed question ids.
    assert.equal(graph.papers.length, 2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('place refuses to run before the graph is seeded', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-place-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    writeJsonAtomic(runPaths(dir).papers, PAPERS);
    await assert.rejects(() => placeRun({ dir, env: ENV, callModelImpl: mockModel(), now: at, logger: silent }), /seed/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
