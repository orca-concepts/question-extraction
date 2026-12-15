import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { notesRun } from '../src/notes.js';
import { readNotes, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

function noteModel(onCall) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    return {
      text: JSON.stringify({
        ideal: 'The goal is fully met.',
        aspects: [{ aspect: 'reconstruction', children: [], routes: [] }],
        thread: 'Nothing yet.',
        disputes: '',
        dependencies: ''
      }),
      usage: { inputTokens: 10, outputTokens: 5 }
    };
  };
}

function seededGraph(dir) {
  initRun({ dir, name: 'run' });
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'Full decomposition.', review }, { step: 'seed' });
  addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'Activations decompose.', review }, { step: 'seed' });
  addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'Parameters decompose.', review }, { step: 'seed' });
  writeJsonAtomic(runPaths(dir).graph, g);
  return g;
}

test('notes are written for every goal first, then only refreshed when a goal\'s child ids change', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-notes-'));
  const dir = join(base, 'run');
  try {
    seededGraph(dir);

    // First run: all three goals (o1, o2, o3) get a note.
    const ids1 = [];
    const first = await notesRun({ dir, env: ENV, callModelImpl: noteModel((p) => ids1.push(p)), now: at, logger: silent });
    assert.equal(first.refreshed, 3);
    assert.equal(first.skipped, 0);
    const notes1 = readNotes(dir);
    assert.ok(notes1.o1 && notes1.o2 && notes1.o3);
    assert.deepEqual(notes1.o2.updated.child_ids, []);
    assert.equal(notes1.o2.aspects[0].aspect, 'reconstruction');

    // Add a closed child under o2, which changes only o2's child ids.
    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    // Rebuild the same graph then add the child, to keep ids stable (o1,o2,o3 then c1).
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'Full decomposition.', review }, { step: 'seed' });
    addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'Activations decompose.', review }, { step: 'seed' });
    addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'Parameters decompose.', review }, { step: 'seed' });
    addClosed(g, { question: 'Does an SAE recover features on model A?', parentIds: ['o2'], answers: [{ paper_id: 'p', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
    writeJsonAtomic(runPaths(dir).graph, g);

    // Second run: only o2 changed, so only o2 is refreshed.
    const prompts2 = [];
    const second = await notesRun({ dir, env: ENV, callModelImpl: noteModel((p) => prompts2.push(p)), now: at, logger: silent });
    assert.equal(second.refreshed, 1, 'only the changed goal is refreshed');
    assert.equal(second.skipped, 2);
    assert.equal(prompts2.length, 1);
    assert.ok(prompts2[0].includes('# Goal note'));

    const notes2 = readNotes(dir);
    assert.deepEqual(notes2.o2.updated.child_ids, ['c1']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
