import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeReport, computeReport } from '../src/report.js';
import { runPaths } from '../src/runs.js';
import { addClosed } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';

const silent = { log: () => {}, error: () => {} };
const ans = (paper, answer) => ({ paper_id: paper, answer, answer_type: 'direct', evidence_anchor: 'R1' });

// A three-sentence answer (long by sentences), a 60-word two-sentence answer
// (long by words), and a 30-word two-sentence answer (within the rule).
const THREE_SENTENCES = 'The method reduces loss. It also improves recall. The effect holds across layers.';
const SIXTY_WORDS = 'alpha '.repeat(29) + 'alpha. ' + 'beta '.repeat(29) + 'beta.';
const THIRTY_WORDS = 'one '.repeat(14) + 'one. ' + 'two '.repeat(14) + 'two.';

test('the report counts placed answers longer than two sentences or 50 words', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-la-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'three-sentence answer?', parentIds: ['o2'], answers: [ans('p1', THREE_SENTENCES)], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'sixty-word answer?', parentIds: ['o2'], answers: [ans('p2', SIXTY_WORDS)], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'thirty-word answer?', parentIds: ['o2'], answers: [ans('p3', THIRTY_WORDS)], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });

    const data = computeReport(dir);
    const la = data.metrics.long_answers;
    assert.equal(la.total, 3, 'all three placed answers counted in the denominator');
    assert.equal(la.count, 2, 'the three-sentence and the 60-word answer are flagged, the 30-word one is not');
    const flagged = la.answers.map((a) => a.question);
    assert.ok(flagged.includes('three-sentence answer?'));
    assert.ok(flagged.includes('sixty-word answer?'));
    assert.ok(!flagged.includes('thirty-word answer?'));

    const paths = runPaths(dir);
    writeReport({ dir, logger: silent });
    const md = readFileSync(paths.reportMd, 'utf8');
    assert.ok(/## Answers longer than two sentences or 50 words/.test(md));
    // The outline lists every closed question, so scope the checks to the section.
    const section = md.split('## Answers longer than two sentences or 50 words')[1].split('\n## ')[0];
    assert.ok(/three-sentence answer\?/.test(section));
    assert.ok(/sixty-word answer\?/.test(section));
    assert.ok(!/thirty-word answer\?/.test(section));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
