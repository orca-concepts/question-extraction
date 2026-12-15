import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runExtract } from '../src/extract.js';

const ANTHROPIC_ENV = {
  QX_PROVIDER: 'anthropic',
  QX_MODEL: 'test-model',
  ANTHROPIC_API_KEY: 'test-key'
};

// A mock fetch that returns the queued assistant texts, in order, Anthropic-shaped.
function mockFetch(texts) {
  const queue = [...texts];
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const text = queue.shift();
    return { ok: true, json: async () => ({ content: [{ type: 'text', text }] }) };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function tempWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'qx-test-'));
  const paper = join(dir, 'paper.md');
  writeFileSync(paper, 'A tiny fictional paper body for testing.');
  return { dir, paper, outDir: join(dir, 'out') };
}

const validQuestions = {
  goal_link: 'explicit',
  stated_motivation: { statement: 'Whether X drives Y in population Z.', cites_seed_review: false },
  questions: [
    {
      question: 'Does X increase Y in population Z?',
      answer: 'Yes; X raised Y in the tested population.',
      central: true,
      answer_type: 'direct',
      evidence_anchor: 'Results 3.1, Figure 2',
      confidence: 'high',
      review_status: 'proposed'
    }
  ],
  stated_open_questions: [
    {
      question: 'Does X increase Y in population W?',
      kind: 'future_work',
      evidence_anchor: 'Discussion'
    }
  ]
};

test('--dry-run makes no network call and fills the prompt', async () => {
  const { paper, outDir } = tempWorkspace();
  const fetchImpl = () => {
    throw new Error('network call during dry run');
  };
  const printed = [];
  const result = await runExtract({
    input: paper,
    outDir,
    dryRun: true,
    env: {},
    fetchImpl,
    logger: { log: (m) => printed.push(m), error: () => {} }
  });
  assert.equal(result.dryRun, true);
  const output = printed.join('\n');
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(output), false);
  assert.ok(output.includes('A tiny fictional paper body for testing.'));
});

test('response handling strips fences and merges tool-filled fields', async () => {
  const { paper, outDir } = tempWorkspace();
  const fetchImpl = mockFetch(['```json\n' + JSON.stringify(validQuestions) + '\n```']);
  await runExtract({
    input: paper,
    outDir,
    inputType: 'abstract',
    doi: '10.1234/supplied',
    env: ANTHROPIC_ENV,
    fetchImpl,
    now: new Date('2026-12-05T00:00:00Z'),
    logger: { log: () => {}, error: () => {} }
  });
  assert.equal(fetchImpl.calls.length, 1);
  const record = JSON.parse(readFileSync(join(outDir, 'paper.stage1.json'), 'utf8'));
  assert.equal(record.paper_doi, '10.1234/supplied');
  assert.equal(record.input_type, 'abstract');
  assert.equal(record.provenance.model, 'test-model');
  assert.equal(record.provenance.prompt_version, '0.4');
  assert.equal(record.provenance.framework_version, '0.3.0');
  assert.equal(record.provenance.run_date, '2026-12-05');
  assert.equal(record.goal_link, 'explicit');
  assert.equal(record.questions.length, 1);
  assert.equal(record.stated_open_questions.length, 1);
});

test('paper_doi falls back to unknown:<filename> when none is supplied or found', async () => {
  const { paper, outDir } = tempWorkspace();
  const fetchImpl = mockFetch([JSON.stringify(validQuestions)]);
  await runExtract({
    input: paper,
    outDir,
    env: ANTHROPIC_ENV,
    fetchImpl,
    logger: { log: () => {}, error: () => {} }
  });
  const record = JSON.parse(readFileSync(join(outDir, 'paper.stage1.json'), 'utf8'));
  assert.equal(record.paper_doi, 'unknown:paper.md');
});

test('invalid output is retried once, then succeeds', async () => {
  const { paper, outDir } = tempWorkspace();
  const invalid = JSON.stringify({ questions: [{ question: 'Q?' }] }); // missing required fields
  const fetchImpl = mockFetch([invalid, JSON.stringify(validQuestions)]);
  await runExtract({
    input: paper,
    outDir,
    env: ANTHROPIC_ENV,
    fetchImpl,
    logger: { log: () => {}, error: () => {} }
  });
  assert.equal(fetchImpl.calls.length, 2);
  assert.ok(existsSync(join(outDir, 'paper.stage1.json')));
  assert.equal(existsSync(join(outDir, 'paper.invalid.json')), false);
});

test('a second failure writes .invalid.json and not .stage1.json', async () => {
  const { paper, outDir } = tempWorkspace();
  const invalid = JSON.stringify({ questions: [{ question: 'Q?' }] });
  const fetchImpl = mockFetch([invalid, invalid]);
  const errors = [];
  const result = await runExtract({
    input: paper,
    outDir,
    env: ANTHROPIC_ENV,
    fetchImpl,
    logger: { log: () => {}, error: (m) => errors.push(m) }
  });
  assert.equal(fetchImpl.calls.length, 2);
  assert.ok(existsSync(join(outDir, 'paper.invalid.json')));
  assert.equal(existsSync(join(outDir, 'paper.stage1.json')), false);
  assert.equal(result.results[0].ok, false);
});

test('a real run without a provider fails naming the missing variable', async () => {
  const { paper, outDir } = tempWorkspace();
  await assert.rejects(
    () =>
      runExtract({
        input: paper,
        outDir,
        env: {},
        fetchImpl: () => {
          throw new Error('should not be called');
        },
        logger: { log: () => {}, error: () => {} }
      }),
    /QX_PROVIDER/
  );
});
