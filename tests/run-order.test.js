import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { runAll, ORDER } from '../src/run-all.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

test('qx run runs selected steps in canonical order, with verify before place and notes after', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-order-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const paths = runPaths(dir);
    mkdirSync(paths.cacheDir, { recursive: true });
    writeFileSync(join(paths.cacheDir, 'arxiv-p.txt'), 'text');

    // One paper already extracted (current version), verified, and placed, so each
    // step finds nothing pending and no model call is needed.
    writeJsonAtomic(paths.papers, { papers: [{
      id: 'arxiv-p', arxiv_id: 'p', title: 'P', abstract: 'a', authors: [], published: '2025-02-01',
      primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text',
      input_type: 'full_text', text_path: 'cache/arxiv-p.txt', char_count: 100, processed: true
    }] });
    writeFileAtomic(join(paths.stage1Dir, 'arxiv-p.stage1.json'), JSON.stringify({
      paper_doi: 'arXiv:p', input_type: 'full_text',
      provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
      goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false },
      questions: [{ question: 'Q?', answer: 'A.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
      stated_open_questions: [], verification: [{ question: 'Q?', status: 'faithful' }]
    }));

    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    addOpen(g, { question: 'Root goal?', origin: 'seed_review', rationale: 'root', ideal: 'met.', review }, { step: 'seed' });
    g.papers.push({ id: 'arxiv-p', title: 'P', link: 'u', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [] });
    writeJsonAtomic(paths.graph, g);

    // o1 has no children; a note covering [] keeps notes from running the model.
    writeJsonAtomic(paths.notes, { o1: { ideal: 'met.', aspects: [], thread: '', disputes: '', dependencies: '', updated: { date: '2026-12-05', child_ids: [], children_covered: 0 } } });

    const order = [];
    const logger = { log: (m) => { const mm = /^== (\w+) ==$/.exec(m); if (mm) order.push(mm[1]); }, error: () => {} };
    // Pass the steps scrambled; run-all must put them in canonical order. With
    // --steps each distinct step runs once, so notes appears once (before place).
    const model = () => { throw new Error('no model call expected'); };
    const res = await runAll({ dir, env: ENV, steps: ['place', 'roots', 'notes', 'verify', 'extract'], callModelImpl: model, now: at, logger });
    assert.equal(res.stopped, false);
    assert.deepEqual(order, ['extract', 'verify', 'notes', 'place', 'roots']);
    assert.ok(order.indexOf('verify') < order.indexOf('place'), 'verify runs before place');
    assert.ok(order.indexOf('notes') < order.indexOf('place'), 'notes runs before place');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the full run order is the SPEC v0.9 sequence: match before split, notes around each, roots before report', () => {
  assert.deepEqual(ORDER, [
    'search', 'screen', 'fetch', 'extract', 'verify', 'seed',
    'notes', 'place', 'notes', 'match', 'notes', 'split', 'notes', 'source', 'restructure', 'notes', 'conflicts', 'gaps', 'roots', 'report'
  ]);
  // notes runs five times; the first is before place, the last before gaps.
  const notesAt = ORDER.map((s, i) => (s === 'notes' ? i : -1)).filter((i) => i >= 0);
  assert.equal(notesAt.length, 5);
  assert.ok(notesAt[0] < ORDER.indexOf('place'), 'first notes is before place');
  // match sits after place and before split, each bracketed by a notes refresh.
  assert.ok(ORDER.indexOf('place') < ORDER.indexOf('match'), 'match runs after place');
  assert.ok(ORDER.indexOf('match') < ORDER.indexOf('split'), 'match runs before split');
  assert.ok(notesAt[1] < ORDER.indexOf('match') && ORDER.indexOf('match') < notesAt[2], 'notes bracket match');
  assert.ok(notesAt[2] < ORDER.indexOf('split') && ORDER.indexOf('split') < notesAt[3], 'notes bracket split');
  assert.ok(ORDER.indexOf('split') < ORDER.indexOf('restructure'), 'split runs before restructure');
  assert.ok(ORDER.indexOf('roots') < ORDER.indexOf('report'), 'roots is before report');
  assert.ok(ORDER.indexOf('restructure') < notesAt[4], 'the fifth notes follows restructure');
  // conflicts runs after restructure's notes and before gaps (SPEC v0.12, Q2).
  assert.ok(notesAt[4] < ORDER.indexOf('conflicts'), "conflicts follows restructure's notes");
  assert.ok(ORDER.indexOf('conflicts') < ORDER.indexOf('gaps'), 'conflicts runs before gaps');
});
