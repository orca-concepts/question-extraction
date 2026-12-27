import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { placeRun } from '../src/place.js';
import { notesRun } from '../src/notes.js';
import { readGraph, readNotes, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import {
  createGraph,
  addOpen,
  addGap,
  addClosed,
  placementOrder,
  buildGraphOutline
} from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const USAGE = { inputTokens: 100, outputTokens: 50 };

function newGraph() {
  return createGraph({
    name: 'p',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:2501.16496', title: 'Open Problems', url: 'u', section: '2.1.2' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 3, fan_out_max: 8, max_depth: 4 }
  });
}

const paperRecord = (over) => ({
  id: 'x',
  title: 't',
  link: null,
  published: '2025-01-01',
  screen: 'in_scope',
  processed: true,
  closed_question_ids: [],
  ...over
});

// ---- placementOrder (P1) --------------------------------------------------

test('placementOrder uses placed_seq when every placed paper has one', () => {
  const g = newGraph();
  g.papers = [
    paperRecord({ id: 'b', placed_seq: 2, late: true, published: '2025-01-01' }),
    paperRecord({ id: 'a', placed_seq: 1, late: false, published: '2025-05-01' }),
    paperRecord({ id: 'c', placed_seq: 3, late: false, published: '2025-03-01' })
  ];
  assert.deepEqual(placementOrder(g), ['a', 'b', 'c']);
});

test('placementOrder falls back to publication date then id for a pre-v0.11 graph', () => {
  const g = newGraph();
  g.papers = [
    paperRecord({ id: 'x', published: '2025-05-01' }),
    paperRecord({ id: 'y', published: '2025-01-01' }),
    paperRecord({ id: 'z', published: '2025-01-01' }),
    paperRecord({ id: 'unprocessed', published: '2024-01-01', processed: false })
  ];
  // By date then id; the unprocessed paper is not in placement order.
  assert.deepEqual(placementOrder(g), ['y', 'z', 'x']);
});

// ---- buildGraphOutline date-gated raised questions (P1) -------------------

function graphWithRaised() {
  const g = newGraph();
  const root = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root' }, { step: 'seed' });
  addGap(
    g,
    {
      question: 'Do decompositions scale to frontier models?',
      parentIds: [root],
      origin: 'stated_in_paper',
      sources: [{ source_id: 'p-future', anchor: 'Discussion' }],
      rationale: 'raised'
    },
    { step: 'place' }
  );
  g.papers = [paperRecord({ id: 'p-future', published: '2025-09-01' })];
  return g;
}

test('a raised question raised after the placing paper is shown as a plain gap', () => {
  const g = graphWithRaised();
  // Placing paper is from 2025-06, before the raising paper (2025-09).
  const earlier = buildGraphOutline(g, { asOfMonth: '2025-06' });
  assert.ok(earlier.includes('[gap]'), 'rendered as a plain gap');
  assert.ok(!earlier.includes('[raised by'), 'not offered as a raised-question target');
});

test('a raised question raised in or before the placing paper month is shown as raised', () => {
  const g = graphWithRaised();
  assert.ok(buildGraphOutline(g, { asOfMonth: '2025-09' }).includes('[raised by p-future, 2025-09]'), 'same month is still a target');
  assert.ok(buildGraphOutline(g, { asOfMonth: '2025-12' }).includes('[raised by p-future, 2025-09]'), 'a later paper sees it as a target');
  // With no asOfMonth (the chronological default) it is always shown as raised.
  assert.ok(buildGraphOutline(g).includes('[raised by p-future, 2025-09]'));
});

// ---- placing a late paper end to end (P1) ---------------------------------

const LATE_STAGE1 = {
  paper_doi: 'arXiv:2400.00001',
  input_type: 'full_text',
  provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.11.0', run_date: '2026-12-05' },
  goal_link: 'explicit',
  stated_motivation: { statement: 'An early decomposition result.', cites_seed_review: false },
  questions: [
    {
      question: 'Does an early decomposition method recover features?',
      answer: 'Yes, partially.',
      central: true,
      answer_type: 'direct',
      evidence_anchor: 'Results 2',
      confidence: 'high',
      review_status: 'proposed'
    }
  ],
  stated_open_questions: [],
  verification: [{ question: 'Does an early decomposition method recover features?', status: 'faithful' }]
};

function latePlaceMock(onCall) {
  return async (config, prompt) => {
    if (onCall) onCall(prompt);
    if (prompt.includes('# Place')) {
      return {
        text: JSON.stringify({
          decisions: [
            { ref: 'C0', decision: 'answer_raised', target_id: 'o2', relation: 'answers the raised question in part' }
          ]
        }),
        usage: USAGE
      };
    }
    throw new Error(`latePlaceMock: unexpected prompt:\n${prompt.slice(0, 80)}`);
  };
}

test('a late paper records placed_seq and late, and an answer_raised to a later-raised question falls back to its parent', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-phasep-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });

    // A graph already holding two papers placed in publication order (Feb and Sep
    // 2025), and a raised question raised by the September paper.
    const g = newGraph();
    const root = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root' }, { step: 'seed' });
    addGap(
      g,
      {
        question: 'Do decompositions scale to frontier models?',
        parentIds: [root],
        origin: 'stated_in_paper',
        sources: [{ source_id: 'arxiv-2501.00090', anchor: 'Discussion' }],
        rationale: 'raised'
      },
      { step: 'place' }
    );
    g.papers = [
      paperRecord({ id: 'arxiv-2501.00010', title: 'Early placed', published: '2025-02-01', placed_seq: 1, late: false }),
      paperRecord({ id: 'arxiv-2501.00090', title: 'Raiser', published: '2025-09-01', placed_seq: 2, late: false })
    ];
    writeJsonAtomic(runPaths(dir).graph, g);

    // papers.json: the two already-placed papers (so they stay out of the pending
    // set) and the late paper to place (May 2024, before both).
    const papers = {
      papers: [
        { id: 'arxiv-2501.00010', title: 'Early placed', url: 'u1', published: '2025-02-01', screen: 'in_scope', processed: true },
        { id: 'arxiv-2501.00090', title: 'Raiser', url: 'u2', published: '2025-09-01', screen: 'in_scope', processed: true },
        { id: 'arxiv-2400.00001', title: 'Late comer', url: 'u3', published: '2024-05-01', screen: 'in_scope', processed: true }
      ]
    };
    writeJsonAtomic(runPaths(dir).papers, papers);
    writeFileAtomic(join(runPaths(dir).stage1Dir, 'arxiv-2400.00001.stage1.json'), JSON.stringify(LATE_STAGE1));

    const prompts = [];
    const result = await placeRun({ dir, env: ENV, callModelImpl: latePlaceMock((p) => prompts.push(p)), now: at, logger: silent });
    assert.equal(result.placed, 1);

    const graph = readGraph(dir);
    const late = graph.papers.find((p) => p.id === 'arxiv-2400.00001');
    assert.ok(late, 'the late paper was recorded');
    assert.equal(late.late, true, 'marked late (placed after papers published later than it)');
    assert.equal(late.placed_seq, 3, 'took the next placement position');

    // R6: the outline (the cached fixed part) no longer hides later-raised
    // questions — it shows every raised question with its `[raised by …, <month>]`
    // marker — and the per-paper part states this paper's month (2024-05). The
    // month gate that turns a later-raised question into an ordinary gap is enforced
    // by the code below, not by hiding it in the prompt.
    const placePrompt = prompts.find((p) => p.includes('# Place'));
    assert.ok(placePrompt.includes('[raised by arxiv-2501.00090, 2025-09]'), 'the outline shows the raised question');
    assert.ok(placePrompt.includes('2024-05'), 'the paper part states this paper is published in 2024-05');

    // The answer_raised to the later-raised question fell back to the raised
    // question's parent goal (o1), with the reason recorded.
    const closed = graph.nodes.find((n) => n.kind === 'closed' && n.question.includes('early decomposition method'));
    assert.ok(closed, 'the closed question was placed');
    assert.equal(closed.parent_ids[0], 'o1');
    const entry = graph.history.find((h) => h.action === 'add_closed' && h.node_ids.includes(closed.id));
    assert.ok(/raised after this paper/i.test(entry.reason), 'the fallback reason was recorded');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---- notes: a late child is recorded apart and does not count (P1) --------

function lateNotesMock() {
  return async (config, prompt) => {
    // Classify the new late child c2 as a new aspect; the note gains aspect B.
    return {
      text: JSON.stringify({
        ideal: 'A full decomposition.',
        aspects: [
          { aspect: 'A', children: ['c1'] },
          { aspect: 'B', children: ['c2'] }
        ],
        thread: 'c1 then c2.',
        checks: [{ child: 'c2', outcome: 'new_aspect', aspect: 'B', reason: 'a side the note did not list' }]
      }),
      usage: USAGE
    };
  };
}

test('a late closed child is counted in check_counts_late, flagged late, and does not raise surprise_load', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-phasep-notes-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });

    const g = newGraph();
    const root = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root' }, { step: 'seed' });
    addClosed(
      g,
      { question: 'An on-time result?', parentIds: [root], answers: [{ paper_id: 'p-old', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'leaf' },
      { step: 'place' }
    );
    addClosed(
      g,
      { question: 'A late result?', parentIds: [root], answers: [{ paper_id: 'p-late', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R2' }], origin: 'extracted', rationale: 'leaf' },
      { step: 'place' }
    );
    g.papers = [
      paperRecord({ id: 'p-old', published: '2025-05-01', placed_seq: 1, late: false }),
      paperRecord({ id: 'p-late', published: '2024-03-01', placed_seq: 2, late: true })
    ];
    writeJsonAtomic(runPaths(dir).graph, g);
    writeJsonAtomic(runPaths(dir).papers, { papers: [] });

    // A previous note covering only c1, so the late child c2 is new and checked.
    const prevNote = {
      ideal: 'A full decomposition.',
      aspects: [{ aspect: 'A', children: ['c1'] }],
      thread: 'c1.',
      disputes: '',
      dependencies: '',
      revision: 1,
      surprises: [],
      check_counts: { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 },
      check_counts_late: { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 },
      surprise_load: 0,
      needs_refresh: false,
      child_goal_revisions: {},
      sources: [],
      updated: { date: '2026-01-01', child_ids: ['c1'], children_covered: 1 }
    };
    writeJsonAtomic(runPaths(dir).notes, { o1: prevNote });

    await notesRun({ dir, env: ENV, callModelImpl: lateNotesMock(), now: at, logger: silent });

    const notes = readNotes(dir);
    const note = notes.o1;
    assert.equal(note.check_counts_late.new_aspect, 1, 'the late new aspect went to the late bucket');
    assert.equal(note.check_counts.new_aspect, 0, 'and not to the ordinary bucket');
    assert.equal(note.surprise_load, 0, 'surprise load is unchanged by a late child');
    const s = note.surprises.find((x) => x.child === 'c2');
    assert.ok(s, 'the surprise was still recorded');
    assert.equal(s.late, true, 'and flagged late');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
