import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { splitRun } from '../src/split.js';
import { placeRun } from '../src/place.js';
import { restructureRun } from '../src/restructure.js';
import { writeReport } from '../src/report.js';
import { readGraph, readConfig, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { addClosed, addOpen, childrenOf, getNode } from '../src/graph.js';
import { loadPromptByName } from '../src/prompts.js';
import { initRun } from '../src/init.js';
import { makeRun } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const ans = (paper, text, type = 'direct') => ({ paper_id: paper, answer: text, answer_type: type, evidence_anchor: 'R1' });

function temp() {
  const base = mkdtempSync(join(tmpdir(), 'qx-split-'));
  return { base, dir: join(base, 'run') };
}

// A model that answers the split and self-review prompts. `intermediates` may be
// an array or a function(prompt) so it can vary by goal/round; `reviews` maps a
// proposal ref to a verdict (default accept). `onCall(prompt)` observes prompts.
function splitModel({ intermediates = [], reviews = {}, onCall } = {}) {
  return async (_config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Split an over-full goal')) {
      const raw = typeof intermediates === 'function' ? intermediates(prompt) : intermediates;
      const list = Array.isArray(raw) ? raw : [raw];
      return { text: JSON.stringify({ intermediates: list }), usage };
    }
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
      return {
        text: JSON.stringify({
          reviews: refs.map((ref) => {
            const verdict = reviews[ref] || 'accept';
            return { ref, verdict, tests: [{ test: 'gap_gain', pass: verdict === 'accept' }], failed_test: verdict === 'accept' ? '' : 'gap_gain', reason: 'r' };
          })
        }),
        usage
      };
    }
    throw new Error(`splitModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
}

const inter = (member_ids, extra = {}) => ({
  question: extra.question || 'How do sparse autoencoders behave as model size grows?',
  ideal: 'All sizes are covered.',
  relation: 'Narrows how the goal is met for one aspect.',
  member_ids,
  aspect: extra.aspect || 'scale',
  rationale: 'groups the scale results'
});

test('over-full goals are examined deepest-first, then by overage', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        // o2 (depth 2) gets four closed children and an open child o4 (depth 3)
        // that is itself over-full with four closed children (leaves at depth 4).
        for (const [i, p] of [['c1', 'p1'], ['c2', 'p2'], ['c3', 'p3'], ['c4', 'p4']]) {
          addClosed(g, { question: `${i} q`, parentIds: ['o2'], answers: [ans(p, 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        }
        const o4 = addOpen(g, { question: 'A deeper goal?', parentIds: ['o2'], origin: 'seed_review', rationale: 'r', ideal: 'i', review: { verdict: 'machine_accepted', tests: [], reason: 'r' } }, { step: 'seed' });
        for (const [i, p] of [['c5', 'p1'], ['c6', 'p2'], ['c7', 'p3'], ['c8', 'p4']]) {
          addClosed(g, { question: `${i} q`, parentIds: [o4], answers: [ans(p, 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        }
      }
    });
    const examined = [];
    const onCall = (p) => {
      const m = /goal \((o\d+)\):/.exec(p);
      if (p.includes('# Split an over-full goal') && m) examined.push(m[1]);
    };
    // Reject the one proposal that reaches review (o4's names non-children and is
    // pre-rejected), so the run stays to one round but still examines each
    // over-full goal in order.
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'c3']), reviews: { I0: 'reject' }, onCall }), now: at, logger: silent });
    // The deeper goal (o4, depth 3) is examined before o2 (depth 2).
    assert.deepEqual(examined, ['o4', 'o2']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an intermediate over closed children from one paper is rejected before review (breadth)', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p2', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    let reviewed = false;
    const onCall = (p) => { if (p.includes('# Self-review')) reviewed = true; };
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'c3']), onCall }), now: at, logger: silent });

    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.origin === 'restructure'), false, 'no intermediate created');
    const reject = graph.history.find((h) => h.step === 'split' && h.action === 'reject');
    assert.ok(reject, 'a split rejection was recorded');
    assert.equal(reject.failed_test, 'breadth');
    assert.equal(reject.category, 'goal');
    assert.equal(reviewed, false, 'the single-paper proposal never reached the reviewer');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a proposal naming a non-child id is rejected before review (shape)', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p3', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p4', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    // 'o3' is a goal but not a child of o2.
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'o3']) }), now: at, logger: silent });
    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.origin === 'restructure'), false);
    const reject = graph.history.find((h) => h.step === 'split' && h.action === 'reject');
    assert.ok(reject && reject.failed_test === 'shape');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an overlapping member drops the later intermediate (shape); the first is applied', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p3', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p4', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c5 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const intermediates = [
      inter(['c1', 'c2', 'c3'], { question: 'First aspect goal?', aspect: 'a1' }),
      inter(['c3', 'c4', 'c5'], { question: 'Second aspect goal?', aspect: 'a2' }) // c3 overlaps -> dropped
    ];
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates }), now: at, logger: silent });
    const graph = readGraph(dir);
    assert.ok(graph.nodes.some((n) => n.question === 'First aspect goal?'), 'first intermediate applied');
    assert.equal(graph.nodes.some((n) => n.question === 'Second aspect goal?'), false, 'overlapping intermediate dropped');
    const reject = graph.history.find((h) => h.step === 'split' && h.action === 'reject' && h.failed_test === 'shape');
    assert.ok(reject, 'the overlap was recorded as a shape rejection');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an accepted split moves its members under the intermediate and keeps their answers and relation', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'first'), ans('p2', 'second')], origin: 'extracted', rationale: 'r', relation: 'a partial answer' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p3', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p4', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'c3'], { question: 'How do SAEs behave at small scale?' }) }), now: at, logger: silent });

    const graph = readGraph(dir);
    const node = graph.nodes.find((n) => n.question === 'How do SAEs behave at small scale?');
    assert.ok(node, 'the intermediate exists');
    assert.equal(node.origin, 'restructure');
    assert.equal(node.relation, 'Narrows how the goal is met for one aspect.');
    assert.equal(node.ideal, 'All sizes are covered.');
    assert.deepEqual(node.parent_ids, ['o2']);
    assert.deepEqual(childrenOf(graph, node.id).map((n) => n.id).sort(), ['c1', 'c2', 'c3']);
    // o2 keeps c4 and gains the intermediate.
    assert.deepEqual(childrenOf(graph, 'o2').map((n) => n.id).sort(), ['c4', node.id].sort());
    // Answers and the relation tag survive the move.
    const c1 = getNode(graph, 'c1');
    assert.equal(c1.answers.length, 2);
    assert.equal(c1.relation, 'a partial answer');
    // History records the split with step "split" and the aspect in the reason.
    const h = graph.history.find((e) => e.step === 'split' && e.action === 'insert_intermediate' && e.node_ids.includes(node.id));
    assert.ok(h && /scale/.test(h.reason));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a second round splits a newly created, still over-full intermediate', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        for (const [c, p] of [['c1', 'p1'], ['c2', 'p2'], ['c3', 'p3'], ['c4', 'p4'], ['c5', 'p5']]) {
          addClosed(g, { question: `${c} q`, parentIds: ['o2'], answers: [ans(p, 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        }
      }
    });
    // Round 1 (goal o2): take c1..c4 into one intermediate (4 children -> over-full).
    // Round 2 (that intermediate): take c1,c2,c3 into a sub-intermediate.
    const intermediates = (prompt) => {
      const gid = /goal \((o\d+)\):/.exec(prompt)[1];
      if (gid === 'o2') return [inter(['c1', 'c2', 'c3', 'c4'], { question: 'Round one goal?', aspect: 'r1' })];
      return [inter(['c1', 'c2', 'c3'], { question: 'Round two goal?', aspect: 'r2' })];
    };
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates }), now: at, logger: silent });

    const graph = readGraph(dir);
    const r1 = graph.nodes.find((n) => n.question === 'Round one goal?');
    const r2 = graph.nodes.find((n) => n.question === 'Round two goal?');
    assert.ok(r1 && r2, 'both rounds created an intermediate');
    assert.deepEqual(r2.parent_ids, [r1.id], 'the second intermediate sits under the first');
    const splits = graph.history.filter((h) => h.step === 'split' && h.action === 'insert_intermediate');
    assert.equal(splits.length, 2);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('rounds stop when a round accepts nothing', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        for (const [c, p] of [['c1', 'p1'], ['c2', 'p2'], ['c3', 'p3'], ['c4', 'p4']]) {
          addClosed(g, { question: `${c} q`, parentIds: ['o2'], answers: [ans(p, 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        }
      }
    });
    let splitCalls = 0;
    const onCall = (p) => { if (p.includes('# Split an over-full goal')) splitCalls += 1; };
    // The reviewer rejects, so the round accepts nothing and the loop stops after
    // one round even though o2 stays over-full.
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'c3']), reviews: { I0: 'reject' }, onCall }), now: at, logger: silent });
    assert.equal(splitCalls, 1, 'only one round ran');
    const graph = readGraph(dir);
    assert.equal(graph.nodes.some((n) => n.origin === 'restructure'), false);
    assert.equal(childrenOf(graph, 'o2').length, 4, 'o2 is left over-full');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a split flags the goal note for refresh and resets its surprise load', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c2 q', parentIds: ['o2'], answers: [ans('p2', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c3 q', parentIds: ['o2'], answers: [ans('p3', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        addClosed(g, { question: 'c4 q', parentIds: ['o2'], answers: [ans('p4', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
    });
    const paths = runPaths(dir);
    writeJsonAtomic(paths.notes, {
      o2: { ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', revision: 2, surprises: [], check_counts: {}, surprise_load: 5, needs_refresh: false, child_goal_revisions: {}, sources: [], updated: { date: '2026-11-01', child_ids: ['c1', 'c2', 'c3', 'c4'], children_covered: 4 } }
    });
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'c3']) }), now: at, logger: silent });
    const notes = JSON.parse(readFileSync(paths.notes, 'utf8'));
    assert.equal(notes.o2.needs_refresh, true);
    assert.equal(notes.o2.surprise_load, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// place + notes model that also answers the split prompt (returning no
// intermediate), so placeRun's periodic refresh can drive the split step.
function placeNotesSplitModel(onCall) {
  return async (_config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Place')) {
      return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'r', relation: 'contributes' }] }), usage };
    }
    if (prompt.includes('# Goal note')) {
      const markedLine = /marked children to check \(against the previous note\): ([^\n]+)/.exec(prompt);
      const marked = markedLine ? markedLine[1].split(',').map((s) => s.trim()) : [];
      return { text: JSON.stringify({ ideal: 'met', aspects: [{ aspect: 'base', children: [], routes: [] }], thread: 't', disputes: '', dependencies: '', checks: marked.map((id) => ({ child: id, outcome: 'expected', aspect: 'base', reason: 'r' })) }), usage };
    }
    if (prompt.includes('# Split an over-full goal')) return { text: JSON.stringify({ intermediates: [] }), usage };
    throw new Error(`unexpected prompt "${prompt.slice(0, 30)}"`);
  };
}

test('placeRun runs split after a periodic refresh when enabled, and not when disabled', async () => {
  for (const enabled of [true, false]) {
    const { base, dir } = temp();
    try {
      initRun({ dir, name: 'run' });
      const paths = runPaths(dir);
      const config = JSON.parse(readFileSync(paths.config, 'utf8'));
      config.notes.refresh_every_papers = 2;
      config.notes.split_during_place = enabled;
      config.shape = { fan_out_min: 1, fan_out_max: 1, max_depth: 4 };
      writeJsonAtomic(paths.config, config);
      mkdirSync(paths.cacheDir, { recursive: true });

      const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
      const { createGraph, addOpen } = await import('../src/graph.js');
      const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 1, fan_out_max: 1, max_depth: 4 } });
      const o1 = addOpen(g, { question: 'Root?', origin: 'seed_review', rationale: 'root', ideal: 'full', review }, { step: 'seed' });
      addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'acts', review }, { step: 'seed' });
      writeJsonAtomic(paths.graph, g);

      const ids = ['p1', 'p2'];
      const papers = ids.map((id, i) => {
        writeFileSync(join(paths.cacheDir, `${id}.txt`), 'text');
        writeFileAtomic(join(paths.stage1Dir, `${id}.stage1.json`), JSON.stringify({
          paper_doi: `arXiv:${id}`, input_type: 'full_text',
          provenance: { model: 'm', prompt_version: '0.7', framework_version: '0.3.0', run_date: '2026-12-05' },
          goal_link: 'explicit', stated_motivation: { statement: 's', cites_seed_review: false },
          questions: [{ question: `Q from ${id}?`, answer: 'A.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
          stated_open_questions: [], verification: [{ question: `Q from ${id}?`, status: 'faithful' }]
        }));
        return { id, arxiv_id: id, title: id, abstract: 'a', authors: [], published: `2025-0${i + 1}-01`, primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: `cache/${id}.txt`, char_count: 100, processed: true };
      });
      writeJsonAtomic(paths.papers, { papers });

      const events = [];
      const onCall = (p) => { if (p.includes('# Split an over-full goal')) events.push('split'); };
      const res = await placeRun({ dir, env: ENV, callModelImpl: placeNotesSplitModel(onCall), now: at, logger: silent });
      assert.equal(res.placed, 2);
      if (enabled) assert.ok(events.includes('split'), 'split ran after the periodic refresh');
      else assert.equal(events.includes('split'), false, 'split did not run when disabled');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
});

test('the restructure size guard skips, exits successfully, and records the skip for the report', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, { build: (g) => addClosed(g, { question: 'c1 q', parentIds: ['o2'], answers: [ans('p1', 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' }) });
    const paths = runPaths(dir);
    const config = JSON.parse(readFileSync(paths.config, 'utf8'));
    config.restructure = { max_prompt_tokens: 1 }; // any real graph prompt exceeds this
    writeJsonAtomic(paths.config, config);

    const model = () => { throw new Error('no model call expected when restructure is skipped'); };
    const res = await restructureRun({ dir, env: ENV, callModelImpl: model, now: at, logger: silent });
    assert.equal(res.stopped, false);
    assert.equal(res.skipped, true);
    assert.equal(res.applied, 0);

    assert.ok(existsSync(paths.restructureSkip), 'a skip marker was written');
    const marker = JSON.parse(readFileSync(paths.restructureSkip, 'utf8'));
    assert.equal(marker.skipped, true);

    // The report surfaces the skip.
    writeReport({ dir, logger: silent });
    const md = readFileSync(paths.reportMd, 'utf8');
    assert.ok(/too large for one call/.test(md));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the report Splits section lists created intermediates and goals still over max', async () => {
  const { base, dir } = temp();
  try {
    makeRun(dir, {
      build: (g) => {
        for (const [c, p] of [['c1', 'p1'], ['c2', 'p2'], ['c3', 'p3'], ['c4', 'p4'], ['c5', 'p5']]) {
          addClosed(g, { question: `${c} q`, parentIds: ['o2'], answers: [ans(p, 'a')], origin: 'extracted', rationale: 'r' }, { step: 'place' });
        }
      }
    });
    // Group only three of o2's five children, so o2 (now with c4, c5 and the
    // intermediate = 3 children) is within band; the intermediate holds 3.
    await splitRun({ dir, env: ENV, callModelImpl: splitModel({ intermediates: inter(['c1', 'c2', 'c3'], { question: 'A scale sub-goal?' }) }), now: at, logger: silent });
    writeReport({ dir, logger: silent });
    const paths = runPaths(dir);
    const data = JSON.parse(readFileSync(paths.reportJson, 'utf8'));
    assert.equal(data.metrics.splits.intermediates_created, 1);
    const md = readFileSync(paths.reportMd, 'utf8');
    assert.ok(/## Splits/.test(md));
    assert.ok(/A scale sub-goal\?/.test(md));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the split prompt declares prompt_version 0.1', () => {
  assert.equal(loadPromptByName('split').version, '0.1');
});
