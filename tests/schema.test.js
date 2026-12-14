import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { readJson } from '../src/paths.js';
import { validateRecord, validateSchema } from '../src/validate.js';

const here = dirname(fileURLToPath(import.meta.url));
const examples = join(here, '..', 'examples');

function loadStage1() {
  return readJson(join(examples, 'fictional-paper.stage1.json'));
}
function loadStage2() {
  return readJson(join(examples, 'fictional-corpus.stage2.json'));
}

test('schema accepts the stage 1 example', () => {
  const { valid, errors } = validateRecord(loadStage1(), 1);
  assert.equal(valid, true, errors.join('; '));
});

test('schema accepts the stage 2 example', () => {
  const { valid, errors } = validateRecord(loadStage2(), 2);
  assert.equal(valid, true, errors.join('; '));
});

test('stage 1 requires goal_link', () => {
  const record = loadStage1();
  delete record.goal_link;
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 rejects an unknown goal_link', () => {
  const record = loadStage1();
  record.goal_link = 'maybe';
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 requires stated_open_questions (may be empty)', () => {
  const record = loadStage1();
  delete record.stated_open_questions;
  assert.equal(validateSchema(record, 1).valid, false);
  record.stated_open_questions = [];
  assert.equal(validateSchema(record, 1).valid, true);
});

test('stage 1 accepts a dependency stated open question with depends_on', () => {
  const record = loadStage1();
  record.stated_open_questions = [
    {
      question: 'Can X be scaled to larger models?',
      kind: 'dependency',
      depends_on: 'Does X hold at small scale?',
      evidence_anchor: 'Discussion'
    }
  ];
  assert.equal(validateSchema(record, 1).valid, true);
});

test('stage 1 accepts the implementation stated-open-question kind', () => {
  const record = loadStage1();
  record.stated_open_questions = [
    { question: 'Would a larger calibration set reduce the error?', kind: 'implementation', evidence_anchor: 'Discussion' }
  ];
  assert.equal(validateSchema(record, 1).valid, true);
});

test('stage 1 rejects a stated open question with an unknown kind', () => {
  const record = loadStage1();
  record.stated_open_questions = [{ question: 'Q?', kind: 'guess', evidence_anchor: 'Discussion' }];
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 rejects a stated open question missing its anchor', () => {
  const record = loadStage1();
  record.stated_open_questions = [{ question: 'Q?', kind: 'explicit' }];
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 rejects a question missing its answer', () => {
  const record = loadStage1();
  delete record.questions[0].answer;
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 rejects an unknown answer_type', () => {
  const record = loadStage1();
  record.questions[0].answer_type = 'speculation';
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 rejects an extra (unknown) field', () => {
  const record = loadStage1();
  record.questions[0].surprise = 'nope';
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 1 rejects more than 3 suggested_open_questions', () => {
  const record = loadStage1();
  record.questions[0].suggested_open_questions = ['a', 'b', 'c', 'd'];
  assert.equal(validateSchema(record, 1).valid, false);
});

test('stage 2 rejects a closed question missing confidence', () => {
  const record = loadStage2();
  delete record.closed_questions[0].confidence;
  assert.equal(validateSchema(record, 2).valid, false);
});

test('stage 2 rejects a closed question missing review_status', () => {
  const record = loadStage2();
  delete record.closed_questions[0].review_status;
  assert.equal(validateSchema(record, 2).valid, false);
});

test('stage 2 rejects a closed question with an unknown review_status', () => {
  const record = loadStage2();
  record.closed_questions[0].review_status = 'maybe';
  assert.equal(validateSchema(record, 2).valid, false);
});

test('stage 2 rejects duplicate closed_question ids', () => {
  const record = loadStage2();
  record.closed_questions[1].id = record.closed_questions[0].id;
  const { valid, errors } = validateRecord(record, 2);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /Duplicate closed_question id/.test(e)));
});

test('stage 2 rejects dangling closed_question_ids', () => {
  const record = loadStage2();
  record.open_questions[0].closed_question_ids = ['does-not-exist'];
  const { valid, errors } = validateRecord(record, 2);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /unknown closed_question id/.test(e)));
});
