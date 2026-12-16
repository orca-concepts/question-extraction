import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeReport, computeReport } from '../src/report.js';
import { runPaths } from '../src/runs.js';
import { addClosed, addGap } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';

const silent = { log: () => {}, error: () => {} };
const review = { verdict: 'machine_accepted', tests: [], reason: 'stated' };
const ans = (paper, answer) => ({ paper_id: paper, answer, answer_type: 'direct', evidence_anchor: 'R1' });

// Two stated-in-paper open questions placed under o2: one that has since gained a
// closed question beneath it (answered), one that is still open (no closed child).
test('the report counts and lists stated open questions later answered', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-soa-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, {
      build: (g) => {
        const answered = addGap(
          g,
          { question: 'Does the method hold at larger scale?', parentIds: ['o2'], origin: 'stated_in_paper', rationale: 'stated', review },
          { step: 'place' }
        );
        // A closed question later placed beneath the stated open question.
        addClosed(g, { question: 'Does the method hold at 7B scale?', parentIds: [answered], answers: [ans('p1', 'Yes.')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        // A stated open question that is still open (nothing answered beneath it).
        addGap(g, { question: 'Does the method transfer across modalities?', parentIds: ['o2'], origin: 'stated_in_paper', rationale: 'stated', review }, { step: 'place' });
      }
    });

    const data = computeReport(dir);
    const soa = data.metrics.stated_open_answered;
    assert.equal(soa.count, 1, 'only the stated open question with a closed child beneath it is counted');
    assert.equal(soa.questions.length, 1);
    assert.equal(soa.questions[0].question, 'Does the method hold at larger scale?');

    const paths = runPaths(dir);
    writeReport({ dir, logger: silent });
    const md = readFileSync(paths.reportMd, 'utf8');
    assert.ok(/\| Stated open questions later answered \| 1 \|/.test(md), 'summary row shows the count');
    assert.ok(/## Stated open questions later answered/.test(md), 'the section is present');
    const section = md.split('## Stated open questions later answered')[1].split('\n## ')[0];
    assert.ok(/Does the method hold at larger scale\?/.test(section), 'the answered question is listed');
    assert.ok(!/Does the method transfer across modalities\?/.test(section), 'the still-open question is not listed');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the report shows none when no stated open question has been answered', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-soa0-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, {
      build: (g) => addGap(g, { question: 'Does the method transfer across modalities?', parentIds: ['o2'], origin: 'stated_in_paper', rationale: 'stated', review }, { step: 'place' })
    });
    const data = computeReport(dir);
    assert.equal(data.metrics.stated_open_answered.count, 0);
    writeReport({ dir, logger: silent });
    const md = readFileSync(runPaths(dir).reportMd, 'utf8');
    assert.ok(/\| Stated open questions later answered \| 0 \|/.test(md));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
