import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeReport, computeReport } from '../src/report.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { addClosed, markUnplaced } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';

const silent = { log: () => {}, error: () => {} };
const ans = (paper) => ({ paper_id: paper, answer: `answer ${paper}`, answer_type: 'direct', evidence_anchor: 'R1' });

test('the report renders the Surprise and Surprise-at-the-top sections', () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-rep-'));
  const dir = join(base, 'run');
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        markUnplaced(g, { question: 'orphan A?', answers: [ans('p2')], origin: 'extracted', rationale: 'no fit' }, { step: 'place' }); // c2
        markUnplaced(g, { question: 'orphan B?', answers: [ans('p3')], origin: 'extracted', rationale: 'no fit' }, { step: 'place' }); // c3
      }
    });
    const paths = runPaths(dir);
    writeJsonAtomic(paths.notes, {
      o2: {
        ideal: 'acts', aspects: [{ aspect: 'base', children: ['c1'], routes: [] }], thread: 't', disputes: '', dependencies: '',
        revision: 2,
        surprises: [{ child: 'c1', outcome: 'new_aspect', aspect: 'scaling', reason: 'unexpected scaling result', paper_ids: ['p1'], date: '2026-12-01' }],
        check_counts: { expected: 1, new_route: 0, new_aspect: 1, conflict: 0, unchecked: 0 },
        surprise_load: 1, needs_refresh: false, child_goal_revisions: {}, sources: [], updated: { date: '2026-12-01', child_ids: ['c1'], children_covered: 1 }
      }
    });
    writeJsonAtomic(paths.rootCandidates, {
      groups: [{ question: 'How do orphans share a goal?', ideal: 'orphans unified', member_ids: ['c2', 'c3'], rationale: 'shared goal' }],
      ungrouped: [],
      generated_on: '2026-12-05'
    });

    const data = computeReport(dir);
    assert.equal(data.metrics.surprise.total, 2);
    assert.equal(data.metrics.surprise.by_outcome.new_aspect, 1);
    assert.equal(data.top_surprise.length, 1);
    assert.equal(data.top_surprise[0].id, 'o2');
    assert.equal(data.root_candidates.groups.length, 1);

    writeReport({ dir, logger: silent });
    const md = readFileSync(paths.reportMd, 'utf8');
    assert.ok(/## Surprise\b/.test(md));
    assert.ok(/new_aspect/.test(md));
    assert.ok(/scaling/.test(md));
    assert.ok(/## Surprise at the top/.test(md));
    assert.ok(/How do orphans share a goal\?/.test(md));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
