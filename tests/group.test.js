import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runGroup } from '../src/group.js';

const ANTHROPIC_ENV = {
  QX_PROVIDER: 'anthropic',
  QX_MODEL: 'test-model',
  ANTHROPIC_API_KEY: 'test-key'
};

function mockFetch(texts) {
  const queue = [...texts];
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: queue.shift() }] }) };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function stage1(paper_doi, questions) {
  return { paper_doi, input_type: 'full_text', provenance: {}, questions };
}

function proposed(question) {
  return { question, answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'Fig 1', review_status: 'proposed' };
}

function rejected(question) {
  return { question, answer: 'No.', answer_type: 'direct', evidence_anchor: 'Fig 1', review_status: 'rejected' };
}

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'qx-group-'));
  writeFileSync(join(dir, 'a.stage1.json'), JSON.stringify(stage1('10.1/a', [proposed('Does A hold?')])));
  writeFileSync(join(dir, 'b.stage1.json'), JSON.stringify(stage1('10.1/b', [proposed('Does B hold?')])));
  // A non-stage1 file that must be ignored.
  writeFileSync(join(dir, 'notes.json'), JSON.stringify({ ignore: true }));
  return { dir, outFile: join(dir, 'out', 'corpus.json') };
}

const validCorpus = {
  closed_questions: [
    {
      id: 'cq1',
      question: 'Does X increase Y in population Z?',
      answers: [
        { paper_doi: '10.1/a', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'Fig 1' }
      ],
      confidence: 'medium',
      review_status: 'proposed'
    }
  ],
  open_questions: [
    {
      id: 'oq1',
      question: 'What drives Y in population Z?',
      closed_question_ids: ['cq1'],
      rationale: 'Shared goal.',
      confidence: 'medium',
      review_status: 'proposed'
    }
  ]
};

test('group --dry-run makes no network call and fills STAGE1_RECORDS', async () => {
  const { dir, outFile } = workspace();
  const printed = [];
  await runGroup({
    inputDir: dir,
    outFile,
    dryRun: true,
    env: {},
    fetchImpl: () => {
      throw new Error('network during dry run');
    },
    logger: { log: (m) => printed.push(m), error: () => {} }
  });
  const out = printed.join('\n');
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(out), false);
  assert.ok(out.includes('10.1/a'));
  assert.ok(out.includes('10.1/b'));
  assert.equal(out.includes('"ignore"'), false);
});

test('group merges input_papers and provenance and writes the corpus', async () => {
  const { dir, outFile } = workspace();
  const fetchImpl = mockFetch([JSON.stringify(validCorpus)]);
  await runGroup({
    inputDir: dir,
    outFile,
    env: ANTHROPIC_ENV,
    fetchImpl,
    now: new Date('2026-12-05T00:00:00Z'),
    logger: { log: () => {}, error: () => {} }
  });
  assert.equal(fetchImpl.calls.length, 1);
  const record = JSON.parse(readFileSync(outFile, 'utf8'));
  assert.deepEqual(record.input_papers, ['10.1/a', '10.1/b']);
  assert.equal(record.provenance.prompt_version, '0.2');
  assert.equal(record.closed_questions.length, 1);
});

test('group writes .invalid.json when a duplicate id survives the retry', async () => {
  const { dir, outFile } = workspace();
  const dup = JSON.parse(JSON.stringify(validCorpus));
  dup.closed_questions.push({ ...dup.closed_questions[0] }); // duplicate id cq1
  const fetchImpl = mockFetch([JSON.stringify(dup), JSON.stringify(dup)]);
  await runGroup({
    inputDir: dir,
    outFile,
    env: ANTHROPIC_ENV,
    fetchImpl,
    logger: { log: () => {}, error: () => {} }
  });
  assert.equal(existsSync(join(dir, 'out', 'corpus.invalid.json')), true);
  assert.equal(existsSync(outFile), false);
});

test('group drops rejected questions and papers left with none (dry run)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-group-'));
  // Paper a keeps one of two questions; paper b has only a rejected one.
  writeFileSync(
    join(dir, 'a.stage1.json'),
    JSON.stringify(stage1('10.1/a', [proposed('Does A hold?'), rejected('Does A2 hold?')]))
  );
  writeFileSync(join(dir, 'b.stage1.json'), JSON.stringify(stage1('10.1/b', [rejected('Does B hold?')])));
  const outFile = join(dir, 'out', 'corpus.json');
  const printed = [];
  const { records } = await runGroup({
    inputDir: dir,
    outFile,
    dryRun: true,
    env: {},
    fetchImpl: () => {
      throw new Error('network during dry run');
    },
    logger: { log: (m) => printed.push(m), error: () => {} }
  });
  const out = printed.join('\n');
  // Rejected question text is absent; paper b is dropped entirely.
  assert.equal(out.includes('Does A2 hold?'), false);
  assert.equal(out.includes('Does B hold?'), false);
  assert.ok(out.includes('Does A hold?'));
  assert.equal(out.includes('10.1/b'), false);
  // Only paper a survives, with one question.
  assert.equal(records.length, 1);
  assert.equal(records[0].paper_doi, '10.1/a');
  assert.equal(records[0].questions.length, 1);
  assert.ok(printed.some((m) => /Skipped 2 rejected question\(s\) and 1 paper\(s\)/.test(m)));
});

test('group excludes dropped papers from input_papers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-group-'));
  writeFileSync(join(dir, 'a.stage1.json'), JSON.stringify(stage1('10.1/a', [proposed('Does A hold?')])));
  writeFileSync(join(dir, 'b.stage1.json'), JSON.stringify(stage1('10.1/b', [rejected('Does B hold?')])));
  const outFile = join(dir, 'out', 'corpus.json');
  const fetchImpl = mockFetch([JSON.stringify(validCorpus)]);
  await runGroup({
    inputDir: dir,
    outFile,
    env: ANTHROPIC_ENV,
    fetchImpl,
    now: new Date('2026-12-05T00:00:00Z'),
    logger: { log: () => {}, error: () => {} }
  });
  const record = JSON.parse(readFileSync(outFile, 'utf8'));
  assert.deepEqual(record.input_papers, ['10.1/a']);
});

test('group errors when every question is rejected', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-group-'));
  writeFileSync(join(dir, 'a.stage1.json'), JSON.stringify(stage1('10.1/a', [rejected('Does A hold?')])));
  writeFileSync(join(dir, 'b.stage1.json'), JSON.stringify(stage1('10.1/b', [rejected('Does B hold?')])));
  const outFile = join(dir, 'out', 'corpus.json');
  await assert.rejects(
    () =>
      runGroup({
        inputDir: dir,
        outFile,
        dryRun: true,
        env: {},
        fetchImpl: () => {
          throw new Error('network during dry run');
        },
        logger: { log: () => {}, error: () => {} }
      }),
    /nothing to group/
  );
});
