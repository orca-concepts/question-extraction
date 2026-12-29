// Phase T (qx consolidate) tests. No real API or network: every model call is
// mocked, and --dry-run makes no call at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initRun } from '../src/init.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph } from '../src/runs.js';
import { createGraph, addOpen, addClosed, addGap, getNode } from '../src/graph.js';
import { consolidateRun, touchedGoals, consolidationIntegrityProblems } from '../src/consolidate.js';
import { tidyRun } from '../src/tidy.js';
import { exportOrca } from '../src/export-orca.js';
import { updateRun } from '../src/update.js';
import {
  newUpdateRecord,
  writeUpdate,
  latestUpdate,
  readUpdate,
  updatePaths,
  lastCompleteExportId
} from '../src/update-runs.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const AT = () => new Date('2026-12-27T00:00:00Z');
const USAGE = { inputTokens: 10, outputTokens: 5 };
const ans = (pid, type = 'direct') => [{ paper_id: pid, answer: 'Yes.', answer_type: type, evidence_anchor: 'R1' }];

function temp(prefix = 'qx-t-') {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return { base, dir: join(base, 'run') };
}

// A graph-paper placement record.
function gp(id, o = {}) {
  return { id, title: id, link: `https://arxiv.org/abs/${id}`, published: '2025-06-01', screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: 1, late: false, ...o };
}
// A papers.json record (enough for the exporter).
function pr(id, o = {}) {
  return { id, arxiv_id: id, title: id, abstract: 'a', authors: [], published: '2025-06-01', primary_category: 'cs.LG', url: `https://arxiv.org/abs/${id}`, screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: `cache/${id}.txt`, char_count: 100, processed: true, ...o };
}

function newGraph(shape = { fan_out_min: 2, fan_out_max: 10, max_depth: 5 }) {
  return createGraph({
    name: 'run',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape
  });
}

function setup(dir, { graph, papers = [], notes = null }) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers });
  if (notes) writeJsonAtomic(paths.notes, notes);
  return paths;
}

// A mock model for the consolidate steps, branching on the prompt heading.
function consolidateMock({ tidyByGoal = {}, verdicts = {}, onCall } = {}) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = USAGE;
    if (prompt.includes('# Goal note')) {
      return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: 't', disputes: '', dependencies: '', checks: [] }), usage };
    }
    if (prompt.includes('# Tidy one goal')) {
      const m = prompt.match(/goal \((o\d+)\):/);
      const id = m ? m[1] : '';
      return { text: JSON.stringify({ proposals: tidyByGoal[id] || [] }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]);
      return {
        text: JSON.stringify({
          reviews: refs.map((ref) => {
            const v = verdicts[ref] || 'accept';
            return { ref, verdict: v, tests: [{ test: 'fit', pass: v === 'accept' }], failed_test: v === 'accept' ? '' : 'fit', reason: 'r' };
          })
        }),
        usage
      };
    }
    if (prompt.includes('# Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Reword why a question')) {
      const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
      return { text: JSON.stringify({ reasons: ids.map((id) => ({ id, text: 'These sit together because they test closely related things in the same area.' })) }), usage };
    }
    throw new Error('consolidateMock: unexpected prompt: ' + prompt.slice(0, 50));
  };
}

// ---------------------------------------------------------------------------
// T2: which goals are touched.
// ---------------------------------------------------------------------------

test('T2 touched goals include a question matched beneath a raised question, plus parents; an unrelated goal is not touched', () => {
  const g = newGraph();
  const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const o3 = addOpen(g, { question: 'g3 (unrelated)', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  const o4 = addOpen(g, { question: 'g4', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  // A raised question oR under o2 with a closed child answered by the late paper L:
  // oR has a child so it is not a gap — a "goal" that the late paper touched.
  const oR = addGap(g, { question: 'raised R', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'p0', anchor: 'D' }], rationale: 'raised' }, { step: 'place' });
  addClosed(g, { question: 'answers R?', parentIds: [oR], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  // A raised question oS under o4 sourced from the late paper L.
  addGap(g, { question: 'raised S', parentIds: [o4], origin: 'stated_in_paper', sources: [{ source_id: 'L', anchor: 'D' }], rationale: 'raised' }, { step: 'place' });

  const touched = touchedGoals(g, ['L']);
  assert.ok(touched.includes(oR), 'the raised question with a late-answered child is itself touched');
  assert.ok(touched.includes(o2), "the raised question's parent goal is touched");
  assert.ok(touched.includes(o4), 'the parent of a raised question sourced from the late paper is touched');
  assert.ok(touched.includes(o1), "the touched goals' own parents are touched");
  assert.ok(!touched.includes(o3), 'an unrelated goal is not touched');
});

// ---------------------------------------------------------------------------
// T1: --dry-run previews and makes no call, writing nothing.
// ---------------------------------------------------------------------------

test('T1 --dry-run prints a preview, opens no record, writes nothing and makes no model call', async () => {
  const { base, dir } = temp('qx-t-dry-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'late result?', parentIds: [o2], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [gp('p1', { placed_seq: 1 }), gp('L', { placed_seq: 2, late: true, published: '2025-01-01' })];
    setup(dir, { graph: g, papers: [pr('p1'), pr('L', { published: '2025-01-01' })] });

    let calls = 0;
    const res = await consolidateRun({ dir, env: ENV, dryRun: true, callModelImpl: async () => { calls += 1; return { text: '{}', usage: USAGE }; }, now: AT, logger: silent });
    assert.equal(calls, 0, 'no model call in a dry run');
    assert.equal(res.dryRun, true);
    assert.equal(res.latePapers, 1);
    assert.ok(res.goals >= 1, 'it reports the goals it would examine');
    assert.ok(!existsSync(runPaths(dir).updatesDir), 'no update record folder was created');
    assert.ok(!existsSync(runPaths(dir).orcaImport), 'no export was written');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T1 no late papers waiting: say so, write no record and no export', async () => {
  const { base, dir } = temp('qx-t-none-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    addClosed(g, { question: 'on-time?', parentIds: [o1], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [gp('p1', { placed_seq: 1 })]; // no late paper
    setup(dir, { graph: g, papers: [pr('p1')] });
    const res = await consolidateRun({ dir, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.equal(res.noLatePapers, true);
    assert.ok(!existsSync(runPaths(dir).updatesDir), 'no record was opened');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// T3/T6/T7: a full consolidation moves and groups, keeps every node, writes a
// chained export and the report, and advances consolidated_through_seq.
// ---------------------------------------------------------------------------

function e2eGraph() {
  const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 5 });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const o4 = addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  const c1 = addClosed(g, { question: 'q1?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c2 = addClosed(g, { question: 'q2?', parentIds: [o2], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c3 = addClosed(g, { question: 'q3?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c5 = addClosed(g, { question: 'q5?', parentIds: [o2], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  // A child that neither moves nor joins the intermediate, so the intermediate
  // leaves at least one other child beside it (fix 6).
  const c6 = addClosed(g, { question: 'q6?', parentIds: [o2], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  const c4 = addClosed(g, { question: 'q4?', parentIds: [o4], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
  g.papers = [gp('p1', { placed_seq: 1, published: '2025-06-01' }), gp('L', { placed_seq: 2, late: true, published: '2025-01-01' })];
  return { g, ids: { o1, o2, o4, c1, c2, c3, c5, c6, c4 } };
}

test('T3/T6/T7 a consolidation moves and groups, keeps every starting node, chains the export and advances consolidated_through_seq', async () => {
  const { base, dir } = temp('qx-t-e2e-');
  try {
    const { g, ids } = e2eGraph();
    setup(dir, { graph: g, papers: [pr('p1', { published: '2025-06-01' }), pr('L', { published: '2025-01-01' })] });

    // A prior, complete update whose export is the previous version in the chain.
    writeUpdate(dir, { ...newUpdateRecord({ number: 1, type: 'update', started: '2026-12-01T00:00:00Z', previousExportId: null }), status: 'complete', finished: '2026-12-01T00:00:00Z', export_id: 'E1' });
    // The previous export file on disk, as update 1 would have written it.
    exportOrca({ dir, now: AT(), logger: silent });

    const startNodeIds = g.nodes.map((n) => n.id);
    const startText = new Map(g.nodes.map((n) => [n.id, n.question]));
    const startAnswers = new Map(g.nodes.filter((n) => n.kind === 'closed').map((n) => [n.id, JSON.stringify(n.answers || [])]));

    const tidyByGoal = {
      [ids.o2]: [
        { kind: 'move', node_id: ids.c3, new_parent_id: ids.o4, relation: 'a parameter-decomposition result', reason: 'fits parameters better' },
        { kind: 'intermediate', question: 'How do activation decompositions behave as scale grows?', ideal: 'scale understood', relation: 'the scaling side', member_ids: [ids.c1, ids.c2, ids.c5], rationale: 'groups the scaling results' },
        { kind: 'possible_duplicate', other_goal_id: ids.o4, rationale: 'they look alike' }
      ]
    };
    const res = await consolidateRun({ dir, env: ENV, yes: true, callModelImpl: consolidateMock({ tidyByGoal }), now: AT, logger: silent });

    assert.equal(res.number, 2, 'the consolidation took the next record number');
    const graph = readGraph(dir);

    // T6/Never: every starting node is still active with the same question text.
    for (const id of startNodeIds) {
      const n = getNode(graph, id);
      assert.ok(n && n.status === 'active', `node ${id} is still active`);
      assert.equal(n.question, startText.get(id), `node ${id} keeps its wording`);
      if (startAnswers.has(id)) assert.equal(JSON.stringify(n.answers || []), startAnswers.get(id), `node ${id} keeps its answers`);
    }
    // The move and the grouping were applied.
    assert.equal(getNode(graph, ids.c3).parent_ids[0], ids.o4, 'c3 moved under o4');
    const intermediate = graph.nodes.find((n) => n.kind === 'open' && n.origin === 'restructure' && n.status === 'active');
    assert.ok(intermediate, 'an intermediate goal was created');
    assert.deepEqual([ids.c1, ids.c2, ids.c5].map((id) => getNode(graph, id).parent_ids[0]).sort(), [intermediate.id, intermediate.id, intermediate.id].sort());

    // The record is a complete consolidation that chains the export.
    const rec = readUpdate(dir, 2);
    assert.equal(rec.type, 'consolidation');
    assert.equal(rec.status, 'complete');
    assert.equal(rec.previous_export_id, 'E1', 'previous_export_id follows the prior update');
    assert.ok(rec.export_id && rec.export_id !== 'E1', 'a new export id was recorded');

    const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
    assert.equal(orca.source.export_id, rec.export_id);
    assert.equal(orca.source.previous_export_id, 'E1');
    assert.equal(orca.source.update_number, 2);

    // consolidated_through_seq advanced to the highest late placed_seq handled.
    assert.equal(graph.consolidated_through_seq, 2);

    // The report lists the move and the new goal.
    const report = readFileSync(updatePaths(dir, 2).reportMd, 'utf8');
    assert.ok(/Questions moved \(1\)/.test(report));
    assert.ok(/New goals \(1\)/.test(report));
    assert.ok(/Possible duplicate goals/.test(report));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// T3 resume: a stop at the limit does not move consolidated_through_seq; a rerun
// finishes without repeating a finished call; a second run finds nothing to do.
// ---------------------------------------------------------------------------

test('T3 a limit stop leaves consolidated_through_seq alone; a rerun repeats no call; a second run finds nothing', async () => {
  const { base, dir } = temp('qx-t-resume-');
  try {
    const { g } = e2eGraph();
    setup(dir, { graph: g, papers: [pr('p1', { published: '2025-06-01' }), pr('L', { published: '2025-01-01' })] });

    // Each call costs ~$2 (1e6 input tokens at $2/Mtok), so a $1 limit lets exactly
    // one call through, then the next call stops the run before it is made.
    const bigUsage = { inputTokens: 1_000_000, outputTokens: 0 };
    const stopNotes = [];
    const stopModel = async (config, prompt) => {
      if (prompt.includes('# Goal note')) { stopNotes.push(prompt); return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: 't', checks: [] }), usage: bigUsage }; }
      throw new Error('stopModel: only one notes call should happen before the limit');
    };
    const r1 = await consolidateRun({ dir, env: ENV, yes: true, maxCost: 1, callModelImpl: stopModel, now: AT, logger: silent });
    assert.equal(r1.stopped, true, 'stopped at the limit');
    assert.equal(stopNotes.length, 1, 'exactly one notes call was made before the stop');
    const afterStop = readGraph(dir);
    assert.ok(!Number.isInteger(afterStop.consolidated_through_seq), 'consolidated_through_seq did not move on a limit stop');
    assert.equal(latestUpdate(dir).status, 'open', 'the consolidation stays open');
    // The first goal rewritten (deepest first) is recorded done.
    const notesDone = JSON.parse(readFileSync(join(updatePaths(dir, 1).dir, 'consolidate_notes1_done.json'), 'utf8'));
    assert.equal(notesDone.length, 1, 'one goal was finished');
    const firstDone = notesDone[0];

    // Resume with a higher limit; the finished goal's notes call must not repeat.
    const notesGoals = [];
    const model = consolidateMock({ onCall: (p) => { const m = p.match(/# Goal note[\s\S]*?goal \((o\d+)\):/); if (m) notesGoals.push(m[1]); } });
    const r2 = await consolidateRun({ dir, env: ENV, yes: true, maxCost: 1000, callModelImpl: model, now: AT, logger: silent });
    assert.ok(!r2.stopped, 'the rerun finishes');
    assert.ok(!notesGoals.includes(firstDone), `the already-rewritten goal ${firstDone} was not rewritten again on resume`);
    assert.equal(readGraph(dir).consolidated_through_seq, 2, 'now consolidated through seq 2');
    assert.equal(readUpdate(dir, 1).status, 'complete');

    // A second consolidation finds nothing to do.
    const r3 = await consolidateRun({ dir, env: ENV, yes: true, callModelImpl: async () => { throw new Error('no call expected'); }, now: AT, logger: silent });
    assert.equal(r3.noLatePapers, true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// T1: an update after a consolidation still offers papers the update before it
// deferred; previous_export_id follows on across update, consolidation, update.
// ---------------------------------------------------------------------------

test('T1 an update after a consolidation offers the deferred paper, and previous_export_id follows on', async () => {
  const { base, dir } = temp('qx-t-chain-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    addClosed(g, { question: 'x?', parentIds: [o1], answers: ans('arxiv-x'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [gp('arxiv-x', { placed_seq: 1 })];
    // A deferred candidate, already in scope and not in the graph, waiting for a later update.
    setup(dir, { graph: g, papers: [pr('arxiv-x'), pr('arxiv-deferred', { published: '2025-07-01' }), pr('arxiv-other', { published: '2025-08-01' })] });

    // Update 1 complete, with one paper deferred and its export E1.
    writeUpdate(dir, {
      ...newUpdateRecord({ number: 1, type: 'update', started: '2026-12-01T00:00:00Z', previousExportId: null }),
      status: 'complete', finished: '2026-12-01T00:00:00Z', confirmed: true,
      chosen_paper_ids: ['arxiv-x'], deferred_paper_ids: ['arxiv-deferred'], export_id: 'E1'
    });
    // Consolidation 2 complete, with its own export E2 chained from E1.
    writeUpdate(dir, {
      ...newUpdateRecord({ number: 2, type: 'consolidation', started: '2026-12-02T00:00:00Z', previousExportId: 'E1' }),
      status: 'complete', finished: '2026-12-02T00:00:00Z', export_id: 'E2'
    });

    // The chain helper both commands use: a new record now takes E2 as its previous.
    assert.equal(lastCompleteExportId(dir), 'E2', 'the latest complete record of either type is the consolidation');

    // A third update (stopped at the confirmation, non-interactive) still chooses
    // the deferred paper first, despite the consolidation sitting between them.
    const res = await updateRun({
      dir, env: ENV, yes: false, interactive: false,
      client: { async searchPage() { return { totalResults: 0, entries: [] }; }, async request() { return '<feed></feed>'; }, async requestBytes() { throw new Error('no pdf'); } },
      callModelImpl: async () => ({ text: '{}', usage: USAGE }),
      now: AT, logger: silent
    });
    assert.equal(res.stopped, true);
    const u3 = latestUpdate(dir);
    assert.equal(u3.number, 3);
    assert.ok((u3.chosen_paper_ids || []).includes('arxiv-deferred'), 'the deferred paper is offered again after the consolidation');
    assert.equal(u3.previous_export_id, 'E2', 'the update after the consolidation chains from its export');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T1 qx update stops if a consolidation is still open, and qx consolidate stops if an update is still open', async () => {
  const { base, dir } = temp('qx-t-openother-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    addClosed(g, { question: 'late?', parentIds: [o1], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [gp('p1', { placed_seq: 1 }), gp('L', { placed_seq: 2, late: true, published: '2025-01-01' })];
    setup(dir, { graph: g, papers: [pr('p1'), pr('L', { published: '2025-01-01' })] });

    // An open consolidation blocks qx update.
    writeUpdate(dir, { ...newUpdateRecord({ number: 1, type: 'consolidation', started: '2026-12-01T00:00:00Z' }), status: 'open' });
    await assert.rejects(
      () => updateRun({ dir, env: ENV, yes: true, client: { async searchPage() { return { totalResults: 0, entries: [] }; }, async request() { return '<feed></feed>'; }, async requestBytes() { throw new Error(); } }, callModelImpl: async () => ({ text: '{}', usage: USAGE }), now: AT, logger: silent }),
      /finish it with "qx consolidate"/
    );

    // An open update blocks qx consolidate.
    writeUpdate(dir, { ...newUpdateRecord({ number: 1, type: 'update', started: '2026-12-01T00:00:00Z' }), status: 'open' });
    await assert.rejects(
      () => consolidateRun({ dir, env: ENV, yes: true, callModelImpl: async () => ({ text: '{}', usage: USAGE }), now: AT, logger: silent }),
      /finish it with "qx update"/
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// T6: the two export checks stop the write.
// ---------------------------------------------------------------------------

test('T6 the export stops when an existing question text changed, and when a prior id is missing', () => {
  const { base, dir } = temp('qx-t-export-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'a real question?', parentIds: [o1], answers: ans('p1'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [gp('p1', { placed_seq: 1 })];
    const paths = setup(dir, { graph: g, papers: [pr('p1')] });

    // Check 1: an existing question's text changed.
    writeJsonAtomic(paths.orcaImport, { format: 'orca-import/1', source: { key: 'k' }, tag_groups: [], questions: [{ id: c1, text: 'DIFFERENT text', parent: o1, tags: {} }], answers: [] });
    assert.throws(() => exportOrca({ dir, now: AT(), logger: silent }), /change the text/);

    // Check 2: a prior question id is missing from the new file.
    writeJsonAtomic(paths.orcaImport, {
      format: 'orca-import/1', source: { key: 'k' }, tag_groups: [],
      questions: [{ id: c1, text: 'a real question?', parent: o1, tags: {} }, { id: 'oGhost', text: 'a question that is gone now', parent: null, tags: {} }],
      answers: []
    });
    assert.throws(() => exportOrca({ dir, now: AT(), requireAllPriorIds: true, logger: silent }), /drop .* question/);
    // Without the flag (a plain update export), the dropped id does not stop the write.
    const ok = exportOrca({ dir, now: AT(), requireAllPriorIds: false, logger: silent });
    assert.ok(ok && ok.outPath, 'a plain export writes even when a prior id is gone');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// T4: every code rejection, one test each. Driven through tidyRun directly.
// ---------------------------------------------------------------------------

// Run tidy on one goal with a single mocked proposal; return { graph, state }.
async function runTidy(dir, graph, goalId, proposals, papers = []) {
  setup(dir, { graph, papers });
  const tr = await tidyRun({
    dir, env: ENV, goalIds: [goalId], latePaperIds: [],
    callModelImpl: consolidateMock({ tidyByGoal: { [goalId]: proposals } }),
    now: AT, logger: silent
  });
  return { graph: readGraph(dir), state: tr.state };
}

function assertRejected(state, substr) {
  assert.equal(state.rejected.count, 1, 'exactly one proposal was rejected');
  const key = Object.keys(state.rejected.byReason)[0];
  assert.ok(key && key.includes(substr), `rejection reason "${key}" mentions "${substr}"`);
  assert.equal(state.moves.length, 0, 'no move was applied');
  assert.equal(state.newGoals.length, 0, 'no intermediate was applied');
}

test('T4 reject: a move to the same parent', async () => {
  const { base, dir } = temp('qx-t-r1-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: c1, new_parent_id: o2, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'same parent');
    assert.equal(getNode(graph, c1).parent_ids[0], o2, 'c1 stayed put');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a move under the node itself or something beneath it', async () => {
  const { base, dir } = temp('qx-t-r2-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o5 = addOpen(g, { question: 'g5', parentIds: [o2], origin: 'generated', rationale: 'c' }, { step: 'place' });
    const o6 = addOpen(g, { question: 'g6', parentIds: [o5], origin: 'generated', rationale: 'c' }, { step: 'place' });
    addClosed(g, { question: 'c?', parentIds: [o6], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'keep?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: o5, new_parent_id: o6, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'beneath it');
    assert.equal(getNode(graph, o5).parent_ids[0], o2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a move to a gap', async () => {
  const { base, dir } = temp('qx-t-r3-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const gap = addGap(g, { question: 'a gap?', parentIds: [o2], origin: 'generated', rationale: 'g' }, { step: 'gaps' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: c1, new_parent_id: gap, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'gap');
    assert.equal(getNode(graph, c1).parent_ids[0], o2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a move to a node that is not an active open question', async () => {
  const { base, dir } = temp('qx-t-r4-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: c1, new_parent_id: c2, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'not an active open question');
    assert.equal(getNode(graph, c1).parent_ids[0], o2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a closed question moved directly under a structured root', async () => {
  const { base, dir } = temp('qx-t-r5-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 5 });
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const sa = addOpen(g, { question: 'sub a', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const sb = addOpen(g, { question: 'sub b', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'ac?', parentIds: [sa], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'bc?', parentIds: [sb], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const oG = addOpen(g, { question: 'gG', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [oG], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c2?', parentIds: [oG], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, oG, [{ kind: 'move', node_id: c1, new_parent_id: o1, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'structured root');
    assert.equal(getNode(graph, c1).parent_ids[0], oG);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a move that would leave this goal with no children', async () => {
  const { base, dir } = temp('qx-t-r6-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'g3', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'keep?', parentIds: [o3], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c1 = addClosed(g, { question: 'only?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: c1, new_parent_id: o3, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'no children');
    assert.equal(getNode(graph, c1).parent_ids[0], o2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a move that would push a branch past the maximum depth', async () => {
  const { base, dir } = temp('qx-t-r7-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 2 });
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'g3', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'd?', parentIds: [o3], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: c1, new_parent_id: o3, relation: 'x', reason: 'y' }]);
    assertRejected(state, 'maximum depth');
    assert.equal(getNode(graph, c1).parent_ids[0], o2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: a second move of the same node in one consolidation', async () => {
  const { base, dir } = temp('qx-t-r8-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'g3', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o4 = addOpen(g, { question: 'g4', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { state } = await runTidy(dir, g, o2, [
      { kind: 'move', node_id: c1, new_parent_id: o3, relation: 'x', reason: 'y' },
      { kind: 'move', node_id: c1, new_parent_id: o4, relation: 'x', reason: 'y' }
    ]);
    const reasons = Object.keys(state.rejected.byReason);
    assert.ok(reasons.some((r) => r.includes('second move')), 'the second move of the same node was rejected');
    assert.equal(state.moves.length, 1, 'only the first move was applied');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: an intermediate over 250 characters', async () => {
  const { base, dir } = temp('qx-t-r9-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('pa'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('pb'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c3 = addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('pa'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c4?', parentIds: [o2], answers: ans('pb'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const longQ = 'How ' + 'x'.repeat(260) + '?';
    const { state } = await runTidy(dir, g, o2, [{ kind: 'intermediate', question: longQ, ideal: 'i', relation: 'r', member_ids: [c1, c2, c3], rationale: 'y' }]);
    assertRejected(state, '250 characters');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: an intermediate that takes all of the goal\'s children', async () => {
  const { base, dir } = temp('qx-t-r10-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('pa'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('pb'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c3 = addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('pa'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { state } = await runTidy(dir, g, o2, [{ kind: 'intermediate', question: 'How do these group?', ideal: 'i', relation: 'r', member_ids: [c1, c2, c3], rationale: 'y' }]);
    assertRejected(state, 'takes all');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: an intermediate with fewer than three children', async () => {
  const { base, dir } = temp('qx-t-r11-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('pa'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('pb'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('pa'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c4?', parentIds: [o2], answers: ans('pb'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { state } = await runTidy(dir, g, o2, [{ kind: 'intermediate', question: 'How do two group?', ideal: 'i', relation: 'r', member_ids: [c1, c2], rationale: 'y' }]);
    assertRejected(state, 'fewer than three');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('T4 reject: an intermediate whose closed children come from fewer than two papers', async () => {
  const { base, dir } = temp('qx-t-r12-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c3 = addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c4?', parentIds: [o2], answers: ans('pB'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { state } = await runTidy(dir, g, o2, [{ kind: 'intermediate', question: 'How do these group?', ideal: 'i', relation: 'r', member_ids: [c1, c2, c3], rationale: 'y' }]);
    assertRejected(state, 'fewer than two papers');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Review-round fixes: apply-time re-checks (fix 1), move context (fix 2), the
// relation requirement (fix 3), the integrity safeguard (fix 1), fix 6.
// ---------------------------------------------------------------------------

test('fix1 X under Y and Y under X both accepted: only the first applies, the other is rejected, every node reaches the root', async () => {
  const { base, dir } = temp('qx-t-swap-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 6 });
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const G = addOpen(g, { question: 'g', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const X = addOpen(g, { question: 'goal X', parentIds: [G], origin: 'generated', rationale: 'c' }, { step: 'place' });
    const Y = addOpen(g, { question: 'goal Y', parentIds: [G], origin: 'generated', rationale: 'c' }, { step: 'place' });
    addClosed(g, { question: 'xl?', parentIds: [X], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'yl?', parentIds: [Y], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'keep?', parentIds: [G], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const startIds = g.nodes.filter((n) => n.status === 'active').map((n) => n.id);
    const { graph, state } = await runTidy(dir, g, G, [
      { kind: 'move', node_id: X, new_parent_id: Y, relation: 'r', reason: 'y' },
      { kind: 'move', node_id: Y, new_parent_id: X, relation: 'r', reason: 'y' }
    ]);
    assert.equal(state.moves.length, 1, 'only the first move was applied');
    assert.ok(Object.keys(state.rejected.byReason).some((r) => r.includes('beneath it')), 'the second move was rejected at apply time');
    assert.deepEqual(consolidationIntegrityProblems(graph, startIds), [], 'every node still reaches a root');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('fix1 two moves each within the depth limit but not together: the second is rejected', async () => {
  const { base, dir } = temp('qx-t-depth2-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 4 });
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const G = addOpen(g, { question: 'g', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    // A childless open goal (height 0) that can be moved deep and then be a target.
    const A = addOpen(g, { question: 'goal A', parentIds: [G], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const B = addClosed(g, { question: 'B?', parentIds: [G], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'keep?', parentIds: [G], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const W1 = addOpen(g, { question: 'w1', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const W2 = addOpen(g, { question: 'w2', parentIds: [W1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'w?', parentIds: [W2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, G, [
      { kind: 'move', node_id: A, new_parent_id: W2, relation: 'r', reason: 'ok alone' }, // A -> depth 4, fine
      { kind: 'move', node_id: B, new_parent_id: A, relation: 'r', reason: 'ok before A moves' } // B under A -> depth 5 once A has moved
    ]);
    assert.equal(state.moves.length, 1, 'only the first move was applied');
    assert.ok(Object.keys(state.rejected.byReason).some((r) => r.includes('maximum depth')), 'the second move was rejected for depth');
    assert.equal(getNode(graph, B).parent_ids[0], G, 'B stayed under its goal');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('fix1 the integrity safeguard reports a detached node and a lost start node', () => {
  const g = newGraph();
  // A hand-built broken graph: o2 and o3 are each other's parent (a cycle), so
  // neither reaches a root; o4 was active at the start but is now removed.
  g.nodes = [
    { id: 'o1', kind: 'open', question: 'root', parent_ids: [], origin: 'seed_review', rationale: 'r', status: 'active' },
    { id: 'o2', kind: 'open', question: 'a', parent_ids: ['o3'], origin: 'generated', rationale: 'r', status: 'active' },
    { id: 'o3', kind: 'open', question: 'b', parent_ids: ['o2'], origin: 'generated', rationale: 'r', status: 'active' },
    { id: 'o4', kind: 'open', question: 'gone', parent_ids: ['o1'], origin: 'generated', rationale: 'r', status: 'removed' }
  ];
  const problems = consolidationIntegrityProblems(g, ['o1', 'o4']);
  assert.ok(problems.some((p) => p.includes('o2') && p.includes('reach a root')), 'the cycle node o2 is flagged');
  assert.ok(problems.some((p) => p.includes('o3') && p.includes('reach a root')), 'the cycle node o3 is flagged');
  assert.ok(problems.some((p) => p.includes('o4') && p.includes('no longer active')), 'the lost start node o4 is flagged');
  // A sound graph produces no problems.
  const sound = newGraph();
  const r = addOpen(sound, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
  const c = addOpen(sound, { question: 'child', parentIds: [r], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
  assert.deepEqual(consolidationIntegrityProblems(sound, [r, c]), []);
});

test('fix2 the review text for a move shows the current goal and the node current relation', async () => {
  const { base, dir } = temp('qx-t-movectx-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const G = addOpen(g, { question: 'How can G be told apart distinctly?', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'another goal', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const X = addClosed(g, { question: 'x?', parentIds: [G], answers: ans('p'), origin: 'extracted', rationale: 'l', relation: 'CURRENT-RELATION-DISTINCT' }, { step: 'place' });
    addClosed(g, { question: 'keep?', parentIds: [G], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });

    setup(dir, { graph: g, papers: [] });
    const prompts = [];
    await tidyRun({
      dir, env: ENV, goalIds: [G], latePaperIds: [],
      callModelImpl: consolidateMock({ tidyByGoal: { [G]: [{ kind: 'move', node_id: X, new_parent_id: o3, relation: 'new rel', reason: 'y' }] }, onCall: (p) => prompts.push(p) }),
      now: AT, logger: silent
    });
    const review = prompts.find((p) => p.includes('# Self-review'));
    assert.ok(review, 'a review call was made');
    assert.ok(review.includes('How can G be told apart distinctly?'), 'the review shows the current goal');
    assert.ok(review.includes('CURRENT-RELATION-DISTINCT'), 'the review shows the node current relation');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('fix3 a move with no relation is rejected', async () => {
  const { base, dir } = temp('qx-t-norel-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'g3', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'd?', parentIds: [o3], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [{ kind: 'move', node_id: c1, new_parent_id: o3, reason: 'y' }]); // no relation
    assertRejected(state, 'relation');
    assert.equal(getNode(graph, c1).parent_ids[0], o2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('fix4 answering n leaves no record, and qx update can then start', async () => {
  const { base, dir } = temp('qx-t-decline-');
  try {
    const g = newGraph();
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    addClosed(g, { question: 'late?', parentIds: [o1], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    g.papers = [gp('p1', { placed_seq: 1 }), gp('L', { placed_seq: 2, late: true, published: '2025-01-01' })];
    setup(dir, { graph: g, papers: [pr('p1'), pr('L', { published: '2025-01-01' })] });

    const res = await consolidateRun({ dir, env: ENV, yes: false, interactive: true, ask: async () => 'n', callModelImpl: async () => { throw new Error('no model call expected'); }, now: AT, logger: silent });
    assert.equal(res.stopped, true);
    assert.equal(res.reason, 'declined');
    assert.ok(!existsSync(runPaths(dir).updatesDir), 'no record folder was created');
    assert.equal(latestUpdate(dir), null, 'no update record exists');

    // qx update can now start (no open consolidation blocks it); no new papers here.
    const up = await updateRun({
      dir, env: ENV, yes: true,
      client: { async searchPage() { return { totalResults: 0, entries: [] }; }, async request() { return '<feed></feed>'; }, async requestBytes() { throw new Error('no pdf'); } },
      callModelImpl: async () => ({ text: '{}', usage: USAGE }), now: AT, logger: silent
    });
    assert.equal(up.noNewPapers, true, 'qx update ran without being blocked');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('fix6 moves plus an intermediate that would leave only the intermediate: the intermediate is rejected', async () => {
  const { base, dir } = temp('qx-t-onlyint-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 10, max_depth: 5 });
    const o1 = addOpen(g, { question: 'root', origin: 'seed_review', rationale: 'r' }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'g2', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o3 = addOpen(g, { question: 'g3', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    const o4 = addOpen(g, { question: 'g4', parentIds: [o1], origin: 'seed_review', rationale: 'c' }, { step: 'seed' });
    addClosed(g, { question: 'd3?', parentIds: [o3], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'd4?', parentIds: [o4], answers: ans('p'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const m1 = addClosed(g, { question: 'm1?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const m2 = addClosed(g, { question: 'm2?', parentIds: [o2], answers: ans('pB'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const m3 = addClosed(g, { question: 'm3?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const x = addClosed(g, { question: 'x?', parentIds: [o2], answers: ans('pB'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const y = addClosed(g, { question: 'y?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const { graph, state } = await runTidy(dir, g, o2, [
      { kind: 'move', node_id: x, new_parent_id: o3, relation: 'r', reason: 'y' },
      { kind: 'move', node_id: y, new_parent_id: o4, relation: 'r', reason: 'y' },
      { kind: 'intermediate', question: 'How do m group?', ideal: 'i', relation: 'r', member_ids: [m1, m2, m3], rationale: 'y' }
    ]);
    assert.equal(state.moves.length, 2, 'both moves were applied');
    assert.equal(state.newGoals.length, 0, 'the intermediate was not created');
    assert.ok(Object.keys(state.rejected.byReason).some((r) => r.includes('takes all')), 'the intermediate was rejected as taking all remaining children');
    assert.equal(getNode(graph, m1).parent_ids[0], o2, 'o2 still holds its remaining children directly');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// Fix 5: the report lists a split-made goal and a question moved by matching.
test('fix5 the report lists a goal made by splitting and a question moved by matching', async () => {
  const { base, dir } = temp('qx-t-report-');
  try {
    const g = newGraph({ fan_out_min: 2, fan_out_max: 3, max_depth: 5 });
    const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
    const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
    // o2 over-full (fan_out_max 3) so the split step groups three of its children.
    const c1 = addClosed(g, { question: 'c1?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c2 = addClosed(g, { question: 'c2?', parentIds: [o2], answers: ans('pB'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    const c3 = addClosed(g, { question: 'c3?', parentIds: [o2], answers: ans('pA'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    addClosed(g, { question: 'c4 late?', parentIds: [o2], answers: ans('L'), origin: 'extracted', rationale: 'l' }, { step: 'place' }); // late -> o2 touched
    const cX = addClosed(g, { question: 'candidate answer from a later paper?', parentIds: [o2], answers: ans('pB'), origin: 'extracted', rationale: 'l' }, { step: 'place' });
    // A raised question sourced from the late paper L, so matching examines it.
    addGap(g, { question: 'what remains open after L?', parentIds: [o2], origin: 'stated_in_paper', sources: [{ source_id: 'L', anchor: 'D' }], rationale: 'raised' }, { step: 'place' });
    g.papers = [
      gp('pA', { placed_seq: 1, published: '2025-05-01' }),
      gp('pB', { placed_seq: 2, published: '2025-06-01' }),
      gp('L', { placed_seq: 3, late: true, published: '2025-01-01' })
    ];
    setup(dir, { graph: g, papers: [pr('pA', { published: '2025-05-01' }), pr('pB', { published: '2025-06-01' }), pr('L', { published: '2025-01-01' })] });

    const model = async (config, prompt) => {
      const usage = USAGE;
      if (prompt.includes('# Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: 't', disputes: '', dependencies: '', checks: [] }), usage };
      if (prompt.includes('# Split an over-full')) {
        const m = prompt.match(/goal \((o\d+)\):/);
        const id = m ? m[1] : '';
        if (id === o2) {
          return { text: JSON.stringify({ intermediates: [{ question: 'How do activation decompositions scale?', ideal: 'i', relation: 'r', member_ids: [c1, c2, c3], aspect: 'scale', rationale: 'groups scaling' }] }), usage };
        }
        return { text: JSON.stringify({ intermediates: [] }), usage };
      }
      if (prompt.includes('# Tidy one goal')) return { text: JSON.stringify({ proposals: [] }), usage };
      if (prompt.includes('# Match raised')) {
        // Return the candidate whose line mentions "candidate".
        const line = prompt.split('\n').find((l) => /^\(c\d+\).*candidate/.test(l));
        const mm = line && line.match(/^\((c\d+)\)/);
        const id = mm ? mm[1] : cX;
        return { text: JSON.stringify({ matches: [{ id, relation: 'answers what L raised', closeness: 'full' }] }), usage };
      }
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], failed_test: '', reason: 'r' })) }), usage };
      }
      if (prompt.includes('Reword why a question')) {
        const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
        return { text: JSON.stringify({ reasons: ids.map((id) => ({ id, text: 'These examine closely related things and so belong near one another.' })) }), usage };
      }
      throw new Error('model: unexpected prompt: ' + prompt.slice(0, 50));
    };

    const res = await consolidateRun({ dir, env: ENV, yes: true, callModelImpl: model, now: AT, logger: silent });
    assert.equal(res.number, 1);
    const report = readFileSync(updatePaths(dir, 1).reportMd, 'utf8');
    assert.ok(/How do activation decompositions scale\?/.test(report), 'the report lists the goal the split step made');
    assert.ok(/Questions moved beneath a question a paper raised \(1\)/.test(report), 'the matching move is counted');
    assert.ok(/candidate answer from a later paper\?/.test(report), 'the matched question is named');
    assert.ok(/what remains open after L\?/.test(report), 'the raised question it now sits under is named');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
