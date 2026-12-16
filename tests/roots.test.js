import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rootsRun } from '../src/roots.js';
import { readRootCandidates, runPaths } from '../src/runs.js';
import { markUnplaced } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const ans = (paper) => ({ paper_id: paper, answer: `answer from ${paper}`, answer_type: 'direct', evidence_anchor: 'R1' });

function unplaced(g, question, paper) {
  return markUnplaced(g, { question, answers: [ans(paper)], origin: 'extracted', rationale: 'no fit' }, { step: 'place' });
}

test('qx roots writes valid groups, drops a group naming a placed node, and never changes graph.json', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-roots-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, {
      build: (g) => {
        unplaced(g, 'Does probing beat decomposition on task A?', 'p1'); // c1
        unplaced(g, 'Does probing beat decomposition on task B?', 'p2'); // c2
        unplaced(g, 'An orphan question about datasets?', 'p3'); // c3
      }
    });
    const graphPath = runPaths(dir).graph;
    const before = readFileSync(graphPath);

    // Group {c1,c2} is valid; group {c3,o2} names a placed node (o2) and must be
    // dropped, sending c3 to ungrouped.
    const model = async (_config, prompt) => {
      assert.ok(prompt.includes('# Surprise at the top'));
      return {
        text: JSON.stringify({
          groups: [
            { question: 'How does probing compare with decomposition across tasks?', ideal: 'Probing and decomposition are compared on every task.', member_ids: ['c1', 'c2'], rationale: 'both compare probing with decomposition' },
            { question: 'A bad group', ideal: 'x', member_ids: ['c3', 'o2'], rationale: 'names a placed node' }
          ],
          ungrouped: []
        }),
        usage: { inputTokens: 10, outputTokens: 5 }
      };
    };
    const res = await rootsRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(res.groups, 1);

    const rc = readRootCandidates(dir);
    assert.equal(rc.groups.length, 1, 'the bad group was dropped');
    assert.deepEqual(rc.groups[0].member_ids, ['c1', 'c2']);
    assert.deepEqual(rc.ungrouped, ['c3'], 'the dropped group\'s valid member falls to ungrouped');
    assert.equal(rc.generated_on, '2026-12-05');

    assert.deepEqual(readFileSync(graphPath), before, 'graph.json is byte-identical');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('qx roots makes no model call when fewer than two questions are unplaced', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-roots2-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, { build: (g) => unplaced(g, 'The only orphan?', 'p1') });
    const model = () => { throw new Error('no model call expected'); };
    const res = await rootsRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(res.groups, 0);
    const rc = readRootCandidates(dir);
    assert.deepEqual(rc.groups, []);
    assert.deepEqual(rc.ungrouped, ['c1']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
