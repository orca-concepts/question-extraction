import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { verifyRun, applyVerification } from '../src/verify.js';
import { placeRun } from '../src/place.js';
import { readStage1, readGraph, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');

const q = (over = {}) => ({
  question: 'Q?',
  answer: 'An answer.',
  central: false,
  answer_type: 'direct',
  evidence_anchor: 'Results 1',
  confidence: 'high',
  review_status: 'proposed',
  ...over
});
const baseStage1 = (questions) => ({
  paper_doi: 'arXiv:2501.00050',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
  goal_link: 'explicit',
  stated_motivation: { statement: 'Whether the method works.', cites_seed_review: false },
  questions,
  stated_open_questions: []
});

// --- applyVerification (unit) -------------------------------------------

test('applyVerification corrects one answer (keeping the original) and removes another', () => {
  const stage1 = baseStage1([
    q({ question: 'Q central?', central: true, answer: 'A broad, over-general claim.' }),
    q({ question: 'Q two?', answer: 'Original two.' }),
    q({ question: 'Q three?', answer: 'Unsupported three.', answer_type: 'method' })
  ]);
  const { record, counts } = applyVerification(stage1, {
    verifications: [
      { ref: 'C0', status: 'faithful' },
      { ref: 'C1', status: 'corrected', corrected_answer: 'Two, only for the tested subgroup.', reason: 'Dropped a condition.' },
      { ref: 'C2', status: 'removed', reason: 'No evidence at the anchor.' }
    ]
  });
  assert.deepEqual(counts, { faithful: 1, corrected: 1, removed: 1 });
  // The removed question is gone from questions, kept in verification.
  assert.equal(record.questions.length, 2);
  assert.equal(record.questions.some((x) => x.question === 'Q three?'), false);
  // The corrected answer replaced the original; the original is kept.
  const two = record.questions.find((x) => x.question === 'Q two?');
  assert.equal(two.answer, 'Two, only for the tested subgroup.');
  const vTwo = record.verification.find((v) => v.question === 'Q two?');
  assert.equal(vTwo.status, 'corrected');
  assert.equal(vTwo.original_answer, 'Original two.');
  const vThree = record.verification.find((v) => v.question === 'Q three?');
  assert.equal(vThree.status, 'removed');
  assert.ok(vThree.reason);
  // The central question is untouched and still first.
  assert.equal(record.questions[0].question, 'Q central?');
  assert.equal(record.questions[0].central, true);
});

test('removing the central question reassigns central to the model-named survivor, listed first', () => {
  const stage1 = baseStage1([
    q({ question: 'Q central?', central: true }),
    q({ question: 'Q runner-up?' }),
    q({ question: 'Q other?' })
  ]);
  const { record } = applyVerification(stage1, {
    verifications: [
      { ref: 'C0', status: 'removed', reason: 'Not the paper\'s claim.' },
      { ref: 'C1', status: 'faithful' },
      { ref: 'C2', status: 'faithful' }
    ],
    new_central_ref: 'C1'
  });
  assert.equal(record.questions.length, 2);
  assert.equal(record.questions[0].question, 'Q runner-up?');
  assert.equal(record.questions[0].central, true);
  assert.equal(record.questions.filter((x) => x.central).length, 1);
});

// --- verifyRun (end to end, mocked) -------------------------------------

function setupRun(questions) {
  const base = mkdtempSync(join(tmpdir(), 'qx-verify-'));
  const dir = join(base, 'run');
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  mkdirSync(paths.cacheDir, { recursive: true });
  writeFileSync(join(paths.cacheDir, 'arxiv-2501.00050.txt'), 'Paper text with the evidence.');
  writeJsonAtomic(paths.papers, {
    papers: [
      {
        id: 'arxiv-2501.00050', arxiv_id: '2501.00050', title: 'A paper', abstract: 'a', authors: [],
        published: '2025-03-01', primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r',
        text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-2501.00050.txt', char_count: 100, processed: true
      }
    ]
  });
  writeFileAtomic(join(paths.stage1Dir, 'arxiv-2501.00050.stage1.json'), JSON.stringify(baseStage1(questions)));
  return { base, dir };
}

test('verifyRun rewrites the stage 1 record and the report counts outcomes', async () => {
  const { base, dir } = setupRun([
    q({ question: 'Q central?', central: true, answer: 'Over-general.' }),
    q({ question: 'Q two?', answer: 'Original.' }),
    q({ question: 'Q three?', answer: 'Unsupported.' })
  ]);
  try {
    const model = async (config, prompt) => {
      assert.ok(prompt.includes('# Verify'));
      return {
        text: JSON.stringify({
          verifications: [
            { ref: 'C0', status: 'faithful' },
            { ref: 'C1', status: 'corrected', corrected_answer: 'Only for the subgroup.', reason: 'Restored the condition.' },
            { ref: 'C2', status: 'removed', reason: 'Not supported.' }
          ]
        }),
        usage: { inputTokens: 10, outputTokens: 5 }
      };
    };
    const res = await verifyRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(res.verified, 1);
    assert.deepEqual([res.faithful, res.corrected, res.removed], [1, 1, 1]);

    const s1 = readStage1(dir, 'arxiv-2501.00050');
    assert.equal(s1.questions.length, 2);
    assert.ok(Array.isArray(s1.verification) && s1.verification.length === 3);

    // Re-running verify does nothing (already verified).
    const again = await verifyRun({ dir, env: ENV, callModelImpl: () => { throw new Error('should not call'); }, now: at, logger: silent });
    assert.equal(again.verified, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('placement skips a paper that has not been verified yet', async () => {
  // A seeded graph plus one processed paper whose stage 1 record has no verification.
  const { base, dir } = setupRun([q({ question: 'Q central?', central: true })]);
  try {
    const graph = createGraph({
      name: 'run', field: 'f',
      seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' },
      window: { from: '2025-01-01', to: '2026-12-31' },
      shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 }
    });
    addOpen(graph, { question: 'Root goal?', origin: 'seed_review', rationale: 'root', review: { verdict: 'machine_accepted', tests: [], reason: 'r' } }, { step: 'seed' });
    writeJsonAtomic(runPaths(dir).graph, graph);

    // The place model must never be called, since the paper is skipped first.
    const res = await placeRun({ dir, env: ENV, callModelImpl: () => { throw new Error('place model should not be called'); }, now: at, logger: silent });
    assert.equal(res.placed, 0);
    assert.equal(readGraph(dir).papers.length, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
