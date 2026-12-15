import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRecord, validateSchema } from '../src/validate.js';

// A valid stage 1 record builder (v0.4): one central question, listed first.
function record(questions, extra = {}) {
  return {
    paper_doi: 'arXiv:2501.00001',
    input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'explicit',
    stated_motivation: { statement: 'Whether X holds.', cites_seed_review: false },
    questions,
    stated_open_questions: [],
    ...extra
  };
}
const q = (over = {}) => ({
  question: 'Does X increase Y in Z?',
  answer: 'Yes.',
  central: false,
  answer_type: 'direct',
  evidence_anchor: 'Results 1',
  confidence: 'high',
  review_status: 'proposed',
  ...over
});

test('exactly one central question is required: one central, listed first, is valid', () => {
  const r = record([q({ central: true }), q({ question: 'Does A affect B?' })]);
  assert.equal(validateRecord(r, 1).valid, true);
});

test('zero central questions is rejected', () => {
  const r = record([q(), q({ question: 'Does A affect B?' })]);
  const { valid, errors } = validateRecord(r, 1);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /exactly one question must be central/i.test(e)));
});

test('several central questions are rejected', () => {
  const r = record([q({ central: true }), q({ question: 'Does A affect B?', central: true })]);
  const { valid, errors } = validateRecord(r, 1);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /exactly one question must be central/i.test(e)));
});

test('the central question must be listed first', () => {
  const r = record([q(), q({ question: 'Does A affect B?', central: true })]);
  const { valid, errors } = validateRecord(r, 1);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /listed first/i.test(e)));
});

test('a dispute answer without a named conflicting result (disputes) is rejected by the schema', () => {
  const r = record([q({ central: true, answer_type: 'dispute' })]);
  // Schema-level: the if/then requires `disputes` for a dispute answer.
  assert.equal(validateSchema(r, 1).valid, false);
});

test('a dispute answer with disputes is accepted', () => {
  const r = record([q({ central: true, answer_type: 'dispute', disputes: 'Smith et al. 2024 found the opposite.' })]);
  assert.equal(validateRecord(r, 1).valid, true);
});

test('stated_motivation is required', () => {
  const r = record([q({ central: true })]);
  delete r.stated_motivation;
  assert.equal(validateSchema(r, 1).valid, false);
});
