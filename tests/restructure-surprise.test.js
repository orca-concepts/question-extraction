import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { restructureRun } from '../src/restructure.js';
import { readNotes, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { addClosed } from '../src/graph.js';
import { makeRun, cannedModel } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const ans = (paper) => ({ paper_id: paper, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' });

// A complete stored note with a given surprise load (its surprises list is that
// long, so the block shows them all).
function note(id, ideal, load) {
  const surprises = Array.from({ length: load }, (_, i) => ({ child: `c${i + 1}`, outcome: 'new_aspect', aspect: `aspect ${i + 1}`, reason: 'unexpected', paper_ids: [`p${i + 1}`], date: '2026-12-01' }));
  return {
    ideal,
    aspects: [{ aspect: 'base', children: [], routes: [] }],
    thread: 't',
    disputes: '',
    dependencies: '',
    revision: 2,
    surprises,
    check_counts: { expected: 0, new_route: 0, new_aspect: load, conflict: 0, unchecked: 0 },
    surprise_load: load,
    needs_refresh: false,
    child_goal_revisions: {},
    sources: [],
    updated: { date: '2026-12-01', child_ids: [], children_covered: 0 }
  };
}

test('the restructure prompt carries the surprise block, and loads reset only for goals whose children changed', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-rs-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p3')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p4')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    // o2 and o3 both over the surprise threshold (default 3); only o2 will have a
    // child-changing restructure applied.
    writeJsonAtomic(runPaths(dir).notes, { o2: note('o2', 'acts', 4), o3: note('o3', 'params', 5) });

    const restructure = { proposals: [{ kind: 'intermediate', parent_id: 'o2', question: 'A narrower sub-goal', child_ids: ['c1', 'c2'], rationale: 'shared aspect' }] };
    const prompts = [];
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure, onCall: (p) => prompts.push(p) }), now: at, logger: silent });

    const restrPrompt = prompts.find((p) => p.includes('# Restructure'));
    assert.ok(/## Accumulated surprise/.test(restrPrompt), 'the surprise heading is present');
    assert.ok(/o2 \(surprise load 4\)/.test(restrPrompt));
    assert.ok(/o3 \(surprise load 5\)/.test(restrPrompt));
    // o2 is listed below o3 (highest first).
    assert.ok(restrPrompt.indexOf('o3 (surprise load 5)') < restrPrompt.indexOf('o2 (surprise load 4)'));

    const notes = readNotes(dir);
    assert.equal(notes.o2.surprise_load, 0, 'o2 changed, so its surprise load reset');
    assert.equal(notes.o2.surprises.length, 4, 'the surprises list is kept as history');
    assert.equal(notes.o3.surprise_load, 5, 'o3 was untouched, so its load is unchanged');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an empty surprise block states that no goal reached the threshold', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-rs2-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, { build: (g) => addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1')], origin: 'extracted', rationale: 'r' }, { step: 'place' }) });
    const prompts = [];
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure: { proposals: [] }, onCall: (p) => prompts.push(p) }), now: at, logger: silent });
    const restrPrompt = prompts.find((p) => p.includes('# Restructure'));
    assert.ok(/No goal has reached the surprise threshold\./.test(restrPrompt));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
