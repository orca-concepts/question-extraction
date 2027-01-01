// Phase AA tests (docs/FOLLOW_ORCA.md): before a run adds anything, it takes over what
// people changed in Orca. No network and no model. tests/fixtures/orca-edits.json is a
// real answer from Orca; tests/fixtures/orca-graph.json holds the part of the real graph
// that it speaks of. Everything happens in temporary folders.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph } from '../src/runs.js';
import { readJson } from '../src/paths.js';
import { getNode, childrenOf, isGap, addAnswer, orcaMarks, buildGraphOutline } from '../src/graph.js';
import { exportOrca, diffExport, validateOrcaImport } from '../src/export-orca.js';
import { followOrca, applyOrcaEdits } from '../src/follow-orca.js';
import { computeMeasures } from '../src/choices.js';
import { estimateUpdate } from '../src/update-estimate.js';
import { updateRun } from '../src/update.js';
import { consolidateRun } from '../src/consolidate.js';
import { runAll } from '../src/run-all.js';
import { splitRun } from '../src/split.js';
import { tidyRun } from '../src/tidy.js';
import { computeCandidates } from '../src/match.js';
import { linkNamedRun } from '../src/link-named.js';
import { restructureRun } from '../src/restructure.js';
import { reasonSources } from '../src/reasons.js';
import { causeByNode } from '../src/export-fields.js';
import * as Git from '../src/git.js';
import { publishGraph, getGraph, existingProjectPaths, rmrf } from '../src/graph-project.js';
import { goRun } from '../src/go.js';
import { cannedModel } from './fixtures/run-fixtures.js';

process.env.GIT_AUTHOR_NAME ||= 'Test Owner';
process.env.GIT_AUTHOR_EMAIL ||= 'owner@users.noreply.github.com';
process.env.GIT_COMMITTER_NAME ||= 'Test Owner';
process.env.GIT_COMMITTER_EMAIL ||= 'owner@users.noreply.github.com';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const EDITS = fixture('orca-edits.json');
const SLICE = fixture('orca-graph.json');
const SOURCE = EDITS.source_key;
const ENV = { QX_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-ant-testkey0001', OPENALEX_API_KEY: 'oa-testkey-0001' };
const AT = () => new Date('2027-01-05T12:00:00Z');
const silent = { log() {}, error() {} };
const capture = () => {
  const lines = [];
  const add = (...a) => lines.push(a.join(' '));
  return { log: add, error: add, lines, text: () => lines.join('\n') };
};
const cleanups = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'qx-aa-'));
  cleanups.push(d);
  return d;
};
test.after(() => cleanups.forEach((d) => rmrf(d)));

// --- Stand-ins ----------------------------------------------------------------

// An answer from Orca with only the given lists filled.
const edits = ({ questions = {}, answers = {} } = {}) => ({
  ...EDITS,
  questions: { reworded: [], moved: [], removed: [], added: [], ...questions },
  answers: { edited: [], removed: [], added: [], ...answers }
});
const reply = (status, body) => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { ok: status >= 200 && status < 300, status, text: async () => text, json: async () => JSON.parse(text) };
};
// An Orca that gives this answer. `asked` collects the addresses.
const orca = (body, { status = 200, asked = [] } = {}) => async (url) => {
  asked.push(String(url));
  return /\/edits\?/.test(url) ? reply(status, body) : reply(503, '');
};

// A run folder with the part of the real graph, and its export as the last import.
function makeRun({ orcaAddress = 'https://orca.example/c/decomposition', waiting = false, older = false, change } = {}) {
  const s = structuredClone(SLICE);
  const dir = join(temp(), 'run');
  initRun({ dir, name: s.config.name });
  const paths = runPaths(dir);
  writeJsonAtomic(paths.config, s.config);
  if (change) change(s.graph);
  writeJsonAtomic(paths.graph, s.graph);
  const papers = s.papers.papers;
  if (waiting) {
    for (const n of ['1', '2']) {
      const id = `2612.9000${n}`;
      papers.push({ ...s.newPaper.paper, id: `arxiv-${id}`, arxiv_id: id, url: `https://arxiv.org/abs/${id}`, title: `${s.newPaper.paper.title} (${n})`, published: older && n === '2' ? '2026-06-30' : `2026-12-3${n - 1}`, screen: 'pending', screen_reason: null, text_status: 'pending', input_type: null, text_path: null, char_count: null, processed: false });
    }
  }
  writeJsonAtomic(paths.papers, { ...s.papers, papers });
  for (const [id, record] of Object.entries(s.stage1)) writeJsonAtomic(join(paths.stage1Dir, `${id}.stage1.json`), record);
  writeJsonAtomic(join(dir, 'choices.json'), { format: 'qx-run-choices/1', ...(orcaAddress ? { orca: orcaAddress } : {}), choices: {} });
  mkdirSync(join(dir, 'updates', '001'), { recursive: true });
  writeJsonAtomic(join(dir, 'updates', '001', 'update.json'), s.update);
  writeFileSync(paths.usage, s.usage.map((l) => JSON.stringify(l)).join('\n') + '\n');
  exportOrca({ dir, now: AT(), logger: silent });
  return dir;
}

const title = (p) => (p.match(/^# (.+)$/m) || [])[1] || '?';
const refs = (p, re) => [...new Set([...p.matchAll(re)].map((m) => m[1]))];

// A model that gives each step's answer in its real form. `place(i, paper)` says where
// the i-th answered question of a paper goes.
function model({ place, prompts = [] } = {}) {
  let paper = 0;
  return async (_config, prompt) => {
    prompts.push(prompt);
    const t = title(prompt);
    const answer = () => {
      if (/^Relevance screen/.test(t)) return { in_scope: true, reason: 'In scope.' };
      if (/^Stage 1/.test(t)) {
        const { goal_link, stated_motivation, questions, stated_open_questions, paper_doi } = SLICE.newPaper.stage1;
        return { paper_doi, goal_link, stated_motivation, questions, stated_open_questions };
      }
      if (/^Verify/.test(t)) return { verifications: [] };
      if (/^Place/.test(t)) {
        const body = prompt.slice(prompt.lastIndexOf('## This paper'));
        const k = paper++;
        return { decisions: refs(body, /^(C\d+) \[/gm).map((ref, i) => ({ ref, reason: 'Fits.', relation: 'Gives one measured part.', scope_comparison: 'Same scope.', ...place(i, k, readGraphIds(prompt)) })) };
      }
      if (/^Self-review/.test(t)) return { reviews: refs(prompt, /ref:\s*([A-Za-z]+\d+)/g).map((ref) => ({ ref, verdict: 'accept', tests: [{ test: 'fit', pass: true }], reason: 'Sound.' })) };
      if (/^Goal note/.test(t)) return { ideal: 'A complete and checked answer.', aspects: [], thread: 'A thread.' };
      if (/^Match raised/.test(t)) return { matches: [] };
      if (/^Split/.test(t)) return { intermediates: [] };
      if (/^Tidy/.test(t)) return { proposals: [] };
      if (/^Tag what/.test(t)) return { tags: refs(prompt, /^\W*(Q\d+)\b/gm).map((ref) => ({ ref, objects: ['sparse autoencoder'], criteria: ['sparsity'] })) };
      if (/^Find the rival/.test(t)) return { rivals: false, why: 'These do not compete for one choice.' };
      if (/^Reword/.test(t)) return { reasons: refs(prompt, /^Item (\w+) \(/gm).map((id) => ({ id, text: 'These sit together because they test closely related things.' })) };
      throw new Error(`no stand-in for: ${t}`);
    };
    return { text: JSON.stringify(answer()), usage: { inputTokens: 1000, outputTokens: 100 } };
  };
}
// The id that a question has in the outline of a place prompt.
const readGraphIds = (prompt) => (text) => (prompt.match(new RegExp(`\\b([oc]\\d+) · (?:open|closed) · [^\\n]*${text}`)) || [])[1];

const html = (id) => `<html><body><p>${id} ${'This paper studies sparse dictionaries in detail. '.repeat(400)}</p></body></html>`;
const arxiv = {
  request: async (u) => (/\/html\//.test(u) ? html(u) : '<feed xmlns="http://www.w3.org/2005/Atom"></feed>'),
  requestBytes: async () => { throw new Error('no pdf'); },
  searchPage: async () => ({ results: [], meta: { count: 0, next_cursor: null } })
};
const noNet = async (u) => { throw new Error(`no network: ${u}`); };
const implFor = (callModelImpl) => ({ client: arxiv, arxivClient: arxiv, webFetchImpl: noNet, callModelImpl });
const update = (dir, body, { place = () => ({ decision: 'place_under', target_id: 'o1059' }), prompts = [], logger = silent, ...more } = {}) =>
  updateRun({ dir, env: ENV, yes: true, interactive: false, fetchImpl: noNet, orcaFetchImpl: orca(body), now: AT, logger, ...implFor(model({ place, prompts })), ...more });

const follow = (dir, body, more = {}) => followOrca({ dir, fetchImpl: orca(body), logger: silent, askRemoved: async () => 'y', ...more });
const exported = (dir) => readJson(runPaths(dir).orcaImport);
const graphText = (dir) => readFileSync(runPaths(dir).graph, 'utf8');
const plain = (data) => JSON.stringify(data, (k, v) => (k === 'export_id' || k === 'previous_export_id' ? undefined : v));

// --- 1 --------------------------------------------------------------------------

test('AA 1 nothing changed in Orca: every prompt of an update and the import are the same as without this phase', async () => {
  const run = async (orcaAddress) => {
    const dir = makeRun({ orcaAddress, waiting: true });
    const prompts = [];
    const logger = capture();
    const before = graphText(dir);
    const place = (i) => (i ? { decision: 'same_as', target_id: 'c476' } : { decision: 'place_under', target_id: 'o1059' });
    await update(dir, edits(), { prompts, place, logger });
    assert.notEqual(graphText(dir), before);
    return { prompts, data: exported(dir), update: readJson(join(dir, 'updates', '002', 'update.json')), log: logger.text() };
  };
  // A run without an `orca` address never asks: that is the tool as it was.
  const without = await run(null);
  const asked = await run('https://orca.example/c/decomposition');
  assert.ok(asked.prompts.length > 8);
  assert.deepEqual(asked.prompts, without.prompts);
  const noAddress = (d) => plain({ ...d, choices_sheet: undefined });
  assert.equal(noAddress(asked.data), noAddress(without.data));
  assert.ok(!('from_orca' in asked.update));
  assert.ok(!/People changed|know what was changed/.test(asked.log));
});

// --- 2 --------------------------------------------------------------------------

test('AA 2 each kind of change alone, and the whole example file; twice changes nothing and adds no history', () => {
  const graph = SLICE.graph;
  const alone = (part, check) => {
    const { graph: g, changes, notes } = applyOrcaEdits(graph, edits(part));
    assert.deepEqual(notes, []);
    const again = applyOrcaEdits(g, edits(part));
    assert.equal(JSON.stringify(again.graph), JSON.stringify(g), 'twice is the same');
    for (const [k, v] of Object.entries(again.changes)) assert.deepEqual(v, [], k);
    check(g, changes, g.history.slice(graph.history.length));
  };
  const q = EDITS.questions;
  const a = EDITS.answers;

  alone({ questions: { reworded: q.reworded } }, (g, c, h) => {
    const n = getNode(g, 'o261');
    assert.equal(n.question, q.reworded[0].text);
    assert.deepEqual(n.orca, { text: q.reworded[0].text });
    assert.deepEqual(h.map((x) => [x.step, x.action, x.node_ids]), [['orca', 'reword', ['o261']]]);
    assert.equal(c.reworded[0].from, getNode(graph, 'o261').question);
  });
  alone({ questions: { moved: [q.moved[0]] } }, (g, c, h) => {
    const n = getNode(g, 'c91');
    assert.deepEqual(n.parent_ids, ['o422']);
    assert.ok(getNode(graph, 'c91').relation && !('relation' in n), 'the old relation is gone');
    assert.deepEqual(n.orca, { placed: true });
    assert.deepEqual(h.map((x) => x.action), ['move']);
    assert.deepEqual(c.groups.sort(), ['o3', 'o422']);
  });
  alone({ questions: { moved: [{ id: 'o1', parent: null }] } }, (g, c) => {
    assert.deepEqual(getNode(g, 'o1').parent_ids, []);
    assert.equal(c.moved.length, 0, 'it stood at the top already');
  });
  alone({ questions: { removed: q.removed } }, (g, c, h) => {
    for (const { id } of q.removed) assert.equal(getNode(g, id).status, 'removed');
    assert.equal(h.filter((x) => x.action === 'remove').length, 6);
    assert.deepEqual(c.held, []);
  });
  alone({ questions: { added: q.added }, answers: { added: a.added } }, (g, c, h) => {
    const [group, closed] = [13384, 13385].map((e) => g.nodes.find((n) => n.orca && n.orca.edge === e));
    assert.equal(group.kind, 'open');
    assert.equal(closed.kind, 'closed', 'it has an answer and nothing beneath it');
    assert.deepEqual(closed.answers, []);
    assert.deepEqual([group.origin, group.rationale, group.orca.placed], ['person', 'Added in Orca.', true]);
    assert.deepEqual(closed.orca.answers.map((x) => x.orca), [9101]);
    assert.deepEqual(getNode(g, 'o1059').orca.answers.map((x) => x.orca), [9102]);
    assert.ok(isGap(g, group));
    assert.deepEqual(h.map((x) => x.action), ['add_open', 'add_closed', 'add_answer', 'add_answer']);
  });
  alone({ answers: { edited: a.edited } }, (g, c) => {
    const old = getNode(graph, 'c476').answers.find((x) => x.paper_id === 'arxiv-2507.12990').answer;
    const now = getNode(g, 'c476').answers.find((x) => x.paper_id === 'arxiv-2507.12990');
    assert.equal(now.answer, 'The owner corrected this answer.');
    assert.equal(now.orca.was, old);
    assert.equal(c.answers_edited.length, 1);
  });
  alone({ answers: { removed: a.removed } }, (g) => {
    assert.deepEqual(getNode(g, 'c477').orca.removed_answers, ['arxiv-2507.12990']);
    assert.ok(!getNode(g, 'c477').answers.some((x) => x.paper_id === 'arxiv-2507.12990'));
    assert.equal(getNode(g, 'c477').status, 'active', 'the question stays, also without an answer');
  });
  // Left over: filed by a run that was not imported, so Orca does not name it.
  alone({ questions: { removed: [{ id: 'o204' }, { id: 'c1906' }] } }, (g, c) => {
    assert.deepEqual(c.held.map((x) => x.id).sort(), ['c1907', 'c1910', 'c2182']);
    assert.equal(getNode(g, 'c1907').status, 'unplaced');
    assert.deepEqual(getNode(g, 'c1907').parent_ids, []);
  });
  // An id that is not in use here for another reason is skipped, with one line.
  const gone = structuredClone(graph);
  getNode(gone, 'o261').status = 'unplaced';
  const skipped = applyOrcaEdits(gone, edits({ questions: { reworded: q.reworded } }));
  assert.equal(skipped.notes.length, 1);
  assert.equal(JSON.stringify(skipped.graph), JSON.stringify(gone));

  // The whole example file, through the run folder, and an import of it.
  const dir = makeRun();
  const before = exported(dir);
  return (async () => {
    const { changes } = await follow(dir, EDITS);
    const once = graphText(dir);
    assert.deepEqual([changes.removed.length, changes.reworded.length, changes.moved.length, changes.added.length], [6, 1, 4, 2]);
    assert.deepEqual([changes.answers_added.length, changes.answers_edited.length, changes.answers_removed.length], [2, 1, 1]);
    assert.deepEqual(await follow(dir, EDITS), { changes: null });
    assert.equal(graphText(dir), once);
    exportOrca({ dir, now: AT(), logger: silent });
    const after = exported(dir);
    assert.equal(after.questions.length, before.questions.length - 6 + 2);
    assert.equal(after.answers.length, before.answers.length - 6);
    assert.deepEqual(validateOrcaImport(after), validateOrcaImport(before), 'as sound as the one before');
  })();
});

// --- 3 --------------------------------------------------------------------------

test('AA 3 a question a person added: papers are filed beneath it and answer it, and the import carries its number', async () => {
  const dir = makeRun({ waiting: true });
  // Two results from the same section: only the text before the edit tells them apart.
  const stage1File = join(runPaths(dir).stage1Dir, 'arxiv-2507.12990.stage1.json');
  const stage1 = readJson(stage1File);
  for (const q of stage1.questions) q.evidence_anchor = stage1.questions[0].evidence_anchor;
  writeJsonAtomic(stage1File, stage1);
  const prompts = [];
  const place = (i, paper, idOf) =>
    i ? { decision: 'same_as', target_id: idOf('Does a question that the owner added by hand stay known') }
      : { decision: 'place_under', target_id: idOf('How does the owner group these three questions') };
  const res = await update(dir, EDITS, { prompts, place, askRemoved: async () => 'y' });
  assert.equal(res.added, 2);
  const data = exported(dir);
  const group = data.questions.find((q) => q.orca === 13384);
  const closed = data.questions.find((q) => q.orca === 13385);
  for (const q of [group, closed]) for (const k of ['reason', 'cause', 'raised_by']) assert.ok(!(k in q), `${q.id} has no ${k}`);
  assert.ok(!('tags' in group));
  const beneath = data.questions.filter((q) => q.parent === group.id).map((q) => q.id);
  assert.equal(beneath.length, 5, 'the three that were moved there and one from each paper');
  assert.deepEqual(data.answers.filter((a) => a.question === closed.id).map((a) => a.url).sort(), ['https://arxiv.org/abs/2612.90001', 'https://arxiv.org/abs/2612.90002']);
  assert.ok(!JSON.stringify(data.answers).includes('A paper that an owner added'), "a person's answer is never exported");
  const outline = prompts.find((p) => /^# Place/m.test(p));
  assert.match(outline, /stay known\? \[answered in Orca: A paper that an owner added, 2026-12\]/);
  assert.ok(prompts.some((p) => /answered in Orca: A paper that an owner added, 2026-12\] \[now answers: /.test(p)), 'also in the list of what came since the outline');
  const edited = data.answers.find((a) => a.id === 'c476:arxiv-2507.12990');
  assert.equal(edited.comment, 'The owner corrected this answer.');
  assert.ok(edited.where);
  assert.deepEqual(edited.tags, { central: ['yes'] }, 'it is still matched with what was read from the paper');
  const report = readFileSync(join(dir, 'updates', '002', 'report.md'), 'utf8');
  assert.match(report, /## Taken over from Orca/);
  assert.match(report, /- before: Do nonlinear transport maps between context charts/);
});

// --- 4 --------------------------------------------------------------------------

test('AA 4 reworded again, moved again, brought back, and added and removed before any import', () => {
  const step = (g, part) => applyOrcaEdits(g, edits(part));
  let g = step(SLICE.graph, { questions: { reworded: [{ id: 'o261', text: 'First wording?' }], moved: [{ id: 'c91', parent: { id: 'o422' } }] } }).graph;
  let r = step(g, { questions: { reworded: [{ id: 'o261', text: 'Second wording?' }], moved: [{ id: 'c91', parent: { id: 'o16' } }] } });
  assert.deepEqual([r.changes.reworded[0].from, r.changes.reworded[0].to], ['First wording?', 'Second wording?']);
  assert.equal(getNode(r.graph, 'o261').orca.text, 'Second wording?');
  assert.deepEqual(getNode(r.graph, 'c91').parent_ids, ['o16']);

  g = step(SLICE.graph, { questions: { removed: EDITS.questions.removed } }).graph;
  r = step(g, {});
  assert.equal(r.changes.restored.length, 6);
  assert.ok(EDITS.questions.removed.every(({ id }) => getNode(r.graph, id).status === 'active' && !getNode(r.graph, id).orca.removed));
  assert.deepEqual(getNode(r.graph, 'c1906').parent_ids, ['o204']);

  // Added and removed in Orca before the run ever knew it.
  r = step(SLICE.graph, { questions: { removed: [{ orca: 99 }] } });
  assert.equal(JSON.stringify(r.graph), JSON.stringify(SLICE.graph));
  assert.deepEqual(r.notes, []);
  // Added, taken over, then removed before its first import.
  g = step(SLICE.graph, { questions: { added: [{ orca: 99, text: 'A new one?', parent: { id: 'o16' } }] } }).graph;
  r = step(g, { questions: { removed: [{ orca: 99 }] } });
  assert.equal(r.graph.nodes.find((n) => n.orca && n.orca.edge === 99).status, 'removed');
  // An answer edited twice keeps the text it had before the first change.
  const edit = (text) => ({ answers: { edited: [{ ...EDITS.answers.edited[0], text }] } });
  g = step(step(SLICE.graph, edit('One.')).graph, edit('Two.')).graph;
  const answer = getNode(g, 'c476').answers.find((a) => a.orca);
  assert.equal(answer.answer, 'Two.');
  assert.match(answer.orca.was, /^Yes\. Summing the residual SAE/);
});

// --- 5 --------------------------------------------------------------------------

test('AA 5 no step moves, groups, merges or rewords what a person decided', async () => {
  const kids = ['o563', 'o564', 'o565', 'o652', 'o674'];
  // o16 is over-full; o563 and o564 were placed by a person.
  const placed = (ids) => (g) => {
    for (const id of ids) getNode(g, id).orca = { placed: true };
  };
  const withPapers = (g) => {
    // The split's own checks need answers from two papers beneath the members.
    let n = 9000;
    for (const id of kids) {
      const from = getNode(g, n % 2 ? 'c476' : 'c91');
      g.nodes.push({ ...structuredClone(from), id: `c${(n += 1)}`, parent_ids: [id] });
    }
  };
  const IT = (member_ids) => ({ question: 'How can units be fixed by theory?', ideal: 'One theory.', relation: 'Gives the theory part.', member_ids, aspect: 'theory', rationale: 'Groups theory.' });

  // split
  const split = async (members) => {
    const dir = makeRun({ change: (g) => { withPapers(g); placed(['o563', 'o564'])(g); g.run.shape.fan_out_max = 7; } });
    const res = await splitRun({
      dir, env: ENV, onlyGoals: ['o16'], now: AT, logger: silent,
      callModelImpl: async (c, p) => (/^# Self-review/m.test(p) ? cannedModel()(c, p) : { text: JSON.stringify({ intermediates: [IT(members)] }), usage: {} })
    });
    return { g: readGraph(dir), res };
  };
  const ok = await split(['o563', 'o565', 'o652', 'o674']);
  const group = ok.g.nodes.find((n) => n.question === IT([]).question);
  assert.ok(group, 'the rest is grouped');
  assert.deepEqual(childrenOf(ok.g, group.id).map((n) => n.id).sort(), ['o565', 'o652', 'o674']);
  assert.deepEqual(getNode(ok.g, 'o563').parent_ids, ['o16']);
  const small = await split(['o563', 'o564', 'o565', 'o652']);
  assert.ok(!small.g.nodes.some((n) => n.question === IT([]).question), 'two that are left are too few');

  // tidy
  const tidy = async (proposals, change) => {
    const dir = makeRun({ change });
    const model = async (c, p) => (/^# Tidy/m.test(p) ? { text: JSON.stringify({ proposals }), usage: {} } : cannedModel()(c, p));
    const { state } = await tidyRun({ dir, env: ENV, goalIds: ['o16'], callModelImpl: model, now: AT, logger: silent });
    return { g: readGraph(dir), state };
  };
  const move = await tidy([{ kind: 'move', node_id: 'o563', new_parent_id: 'o3', relation: 'r', reason: 'y' }], placed(['o563']));
  assert.deepEqual(getNode(move.g, 'o563').parent_ids, ['o16']);
  assert.deepEqual(move.state.rejected.byReason, { 'a person placed this question': 1 });
  const ints = await tidy([{ kind: 'intermediate', ...IT(['o563', 'c1592', 'o564']), aspect: undefined }], placed(['o563']));
  assert.ok('an intermediate with fewer than three children' in ints.state.rejected.byReason);

  // match: not a candidate any more
  const g = structuredClone(SLICE.graph);
  const info = new Map(g.papers.map((p) => [p.id, p]));
  const candidates = () => computeCandidates(g, getNode(g, 'o422'), 'nobody', '2000-01', info).map((c) => c.node.id);
  assert.ok(candidates().includes('c91'));
  getNode(g, 'c91').orca = { placed: true };
  assert.ok(!candidates().includes('c91'));

  // link-named: an edited answer, and the answers of a question a person decided on
  for (const mark of [null, { placed: true }, { text: 'x' }, 'edited']) {
    const dir = makeRun({
      change: (gr) => {
        const n = getNode(gr, 'c477');
        Object.assign(n.answers[0], { answer_type: 'replication', replicates: 'Some Earlier Work (2020)' });
        if (mark === 'edited') n.answers[0].orca = { was: 'a', text: n.answers[0].answer };
        else if (mark) n.orca = mark;
      }
    });
    const res = await linkNamedRun({ dir, env: ENV, callModelImpl: async () => ({ text: '{}', usage: {} }), now: AT, logger: silent });
    const own = res.examined ?? res.stats.examined;
    if (mark === null) assert.ok(own >= 1, 'it is looked at otherwise');
    else assert.equal(own, 0, JSON.stringify(mark));
  }

  // restructure
  const re = async (proposals, change) => {
    const dir = makeRun({ change });
    await restructureRun({ dir, env: ENV, callModelImpl: cannedModel({ restructure: { proposals } }), now: AT, logger: silent });
    return readGraph(dir);
  };
  const change = placed(['o563', 'c1592']);
  const all = await re([
    { kind: 'move', node_id: 'o563', new_parent_id: 'o3', relation: 'r', rationale: 'x' },
    { kind: 'merge', source_id: 'o563', target_id: 'o565', rationale: 'x' },
    { kind: 'merge', source_id: 'o16', target_id: 'o3', rationale: 'x' },
    { kind: 'intermediate', parent_id: 'o16', child_ids: ['o563', 'c1592'], question: 'Grouped?', rationale: 'x' }
  ], change);
  const start = structuredClone(SLICE.graph);
  change(start);
  assert.deepEqual(all.nodes, start.nodes, 'nothing moved, merged or grouped');
  // Moving a larger question with everything beneath it stays allowed.
  const larger = await re([{ kind: 'move', node_id: 'o16', new_parent_id: 'o3', relation: 'r', rationale: 'x' }], change);
  assert.deepEqual(getNode(larger, 'o16').parent_ids, ['o3']);
  assert.deepEqual(getNode(larger, 'o563').parent_ids, ['o16']);
});

// --- 6 --------------------------------------------------------------------------

test('AA 6 both locks let through what came from Orca and nothing else, and the numbers leave it out', async () => {
  const ready = async () => {
    const dir = makeRun();
    const before = exported(dir);
    await follow(dir, EDITS);
    return { dir, before };
  };
  const write = (dir, more = {}) => exportOrca({ dir, now: AT(), logger: silent, ...more });
  const edit = (dir, change) => {
    const g = readGraph(dir);
    change(g);
    writeJsonAtomic(runPaths(dir).graph, g);
  };

  const { dir, before } = await ready();
  write(dir, { requireAllPriorIds: true }); // the tidy-up's lock too
  const diff = diffExport(before, exported(dir), orcaMarks(readGraph(dir)));
  for (const k of ['newQuestions', 'newAnswers', 'movedQuestions', 'questionsGone', 'answersGone', 'changedAnswers', 'reasonsChanged']) assert.equal(diff[k], 0, k);
  assert.deepEqual(diff.textChanges, []);
  const moved = exported(dir).questions.find((q) => q.id === 'c91');
  assert.deepEqual([moved.reason, moved.cause], [undefined, undefined]);
  assert.ok(!causeByNode(readGraph(dir)).has('c91'));
  assert.ok(!reasonSources(readGraph(dir)).some((s) => s.id === 'c91'));

  // The same number of things, changed by the run itself, still stops.
  for (const change of [
    (g) => (getNode(g, 'o565').question = 'Another wording?'),
    (g) => (getNode(g, 'o261').question = 'Not what the person wrote?')
  ]) {
    const r = await ready();
    edit(r.dir, change);
    assert.throws(() => write(r.dir), /text|wording/i);
  }
  for (const change of [
    (g) => (getNode(g, 'c87').status = 'removed'),
    (g) => (getNode(g, 'c1245').answers = [])
  ]) {
    const r = await ready();
    edit(r.dir, change);
    assert.throws(() => write(r.dir, { requireAllPriorIds: true }));
  }

  // The measures on the "How this graph is made" page count them for group size only.
  const own = makeRun();
  const a = computeMeasures(own);
  await follow(own, edits({ questions: { added: EDITS.questions.added }, answers: { added: EDITS.answers.added } }));
  const b = computeMeasures(own);
  const changed = Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  assert.ok(changed.every((k) => k === 'size'), `only the group size may differ: ${changed}`);
});

// --- 7 --------------------------------------------------------------------------

test('AA 6 a question that was brought back does not count as new, nor do its old answers', async () => {
  const dir = makeRun();
  const follow = (body) => followOrca({ dir, fetchImpl: orca(body), logger: silent });
  await follow(edits({ questions: { removed: [{ id: 'c166' }] } }));
  exportOrca({ dir, now: AT(), logger: silent });
  const without = exported(dir);
  assert.ok(!without.questions.some((q) => q.id === 'c166'));

  const back = await follow(edits());
  assert.equal(back.changes.restored.length, 1);
  exportOrca({ dir, now: AT(), logger: silent });
  const counts = () => {
    const d = diffExport(without, exported(dir), orcaMarks(readGraph(dir)));
    return [d.newQuestions, d.newAnswers];
  };
  assert.ok(exported(dir).answers.some((a) => a.question === 'c166'));
  assert.deepEqual(counts(), [0, 0]);

  // An answer that a paper gives it afterwards is new.
  const graph = readGraph(dir);
  const had = getNode(graph, 'c166').answers.map((a) => a.paper_id);
  const other = graph.papers.find((p) => p.processed && !had.includes(p.id));
  addAnswer(graph, 'c166', { paper_id: other.id, answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'Section 1' }, { step: 'place', reason: 'test' });
  writeJsonAtomic(runPaths(dir).graph, graph);
  exportOrca({ dir, now: AT(), logger: silent });
  assert.deepEqual(counts(), [0, 1]);
});

test('AA 7 what Orca may answer, a circle, and many removed questions', async () => {
  const say = async (fetchImpl, { address, ...more } = {}) => {
    const dir = makeRun(address === undefined ? {} : { orcaAddress: address });
    const before = graphText(dir);
    const logger = capture();
    const asked = [];
    const res = await followOrca({ dir, logger, fetchImpl: async (u) => { asked.push(u); return fetchImpl(u); }, ...more });
    return { res, text: logger.text(), same: graphText(dir) === before, asked };
  };
  const quiet = { changes: null };
  let r = await say(noNet, { address: null });
  assert.deepEqual([r.res, r.text, r.asked], [quiet, '', []]);
  const unread = 'Orca could not be read, so this run does not know what was changed there.';
  for (const f of [noNet, orca('<html>'), orca({ error: 'x' }, { status: 500 })]) {
    r = await say(f);
    assert.deepEqual([r.res, r.text, r.same], [quiet, unread, true]);
  }
  r = await say(noNet, { address: 'http://orca.example/c/x' });
  assert.deepEqual([r.text, r.asked], [unread, []], 'https only');
  r = await say(orca('Not found', { status: 404 }));
  assert.equal(r.text, 'This Orca cannot say yet what was changed there.');
  r = await say(orca({ error: 'x', code: 'no_import' }, { status: 404 }));
  assert.deepEqual([r.res, r.text], [quiet, '']);
  await assert.rejects(say(orca({ ...EDITS, source_key: 'question-extraction:another' })), /another graph/);
  r = await say(orca(edits()));
  assert.deepEqual([r.res, r.text, r.same], [quiet, '', true]);
  assert.equal(r.asked[0], `https://orca.example/api/communities/decomposition/edits?source=${encodeURIComponent(SOURCE)}`);

  // A circle: nothing is taken over, and the update stops before it spends anything.
  const circle = edits({ questions: { reworded: EDITS.questions.reworded, moved: [{ id: 'o3', parent: { id: 'o422' } }] } });
  const dir = makeRun({ waiting: true });
  const before = graphText(dir);
  const prompts = [];
  await assert.rejects(update(dir, circle, { prompts }), /What was changed in Orca does not fit this graph: /);
  assert.deepEqual([prompts.length, graphText(dir) === before, existsSync(join(dir, 'updates', '002'))], [0, true, false]);

  // More than one in ten: the slice has 41 questions, so the six of the example are.
  const question = /^In Orca, 6 of the \d+ questions of this graph are gone\. Take this over\? \(y\/n\)/;
  const asks = [];
  const put = (answer) => ({ askRemoved: async (t) => { asks.push(t); return answer; } });
  r = await say(orca(EDITS), put('y'));
  assert.ok(r.res.changes && !r.same);
  assert.match(asks[0], question);
  for (const answer of ['n', '', 'maybe']) {
    r = await say(orca(EDITS), put(answer));
    assert.deepEqual([r.res.stopped, r.same], [true, true]);
  }
  r = await say(orca(EDITS), { askRemoved: null }); // no keyboard
  assert.deepEqual([r.res.stopped, r.same], [true, true]);
  // `--yes` does not answer it, in each of the three commands.
  for (const command of [updateRun, consolidateRun, runAll]) {
    const d = makeRun({ waiting: true });
    const was = graphText(d);
    const calls = [];
    const res = await command({ dir: d, env: ENV, yes: true, interactive: false, askRemoved: null, fetchImpl: noNet, orcaFetchImpl: orca(EDITS), now: AT, logger: silent, ...implFor(model({ prompts: calls })) });
    assert.equal(res.stopped, true, command.name);
    assert.deepEqual([calls.length, graphText(d) === was], [0, true], command.name);
  }
});

// --- 8 --------------------------------------------------------------------------

test('AA 8 go from start to end with the example file, and a no that puts everything back', async () => {
  const base = temp();
  const bare = join(base, 'origin.git');
  await Git.git(['init', '--bare', '-b', 'main', bare]);
  const src = makeRun({ waiting: true, older: true }); // one of the two is late, so a tidy-up follows
  const name = SLICE.config.name;
  await publishGraph({ run: name, dir: src, address: bare, yes: true, allowAnyRemote: true, logger: silent, now: AT });

  const go = async (folder, answers) => {
    const runsDir = join(base, folder);
    mkdirSync(runsDir);
    const { dir } = await getGraph({ address: bare, runsDir, allowAnyRemote: true, logger: silent });
    await Git.git(['config', 'user.name', 'Test Owner'], { cwd: dir });
    await Git.git(['config', 'user.email', 'owner@users.noreply.github.com'], { cwd: dir });
    const before = graphText(dir);
    const importBefore = exported(dir);
    const log = capture();
    const asked = [];
    const questions = [];
    const place = (i, paper, idOf) => ({ decision: 'place_under', target_id: i ? 'o1059' : idOf('How does the owner group these three questions') });
    const impl = implFor(model({ place }));
    const fetchImpl = async (u) => (String(u).startsWith('https://orca.example') ? orca(EDITS, { asked })(u) : reply(200, { results: [] }));
    const res = await goRun({
      run: name, dir, baseEnv: ENV, interactive: true, fetchImpl, now: AT, rawLogger: log,
      ask: async (t) => { questions.push(t); return answers.shift() ?? 'n'; },
      updateImpl: (o) => updateRun({ ...o, ...impl }),
      consolidateImpl: (o) => consolidateRun({ ...o, callModelImpl: impl.callModelImpl })
    });
    return { dir, res, text: log.text(), before, importBefore, asked, questions };
  };

  // A yes to the many that are gone, then a no to the cost: everything is as it was.
  const no = await go('no', ['y', 'n']);
  assert.equal(no.res.reason, 'declined', no.text);
  assert.equal(graphText(no.dir), no.before);
  assert.deepEqual(await Git.changedTracked(no.dir, existingProjectPaths(no.dir)), []);
  assert.match(no.questions[0], /are gone\. Take this over\?/);
  // A no to the first question stops as well.
  const first = await go('first', ['n']);
  assert.equal(first.res.reason, 'removed-in-orca', first.text);
  assert.equal(graphText(first.dir), first.before);

  const yes = await go('yes', ['y', 'y']);
  assert.equal(yes.res.done, true, yes.text);
  if (process.env.QX_SHOW_GO) console.log(yes.text);
  assert.equal(yes.asked.filter((u) => u.includes('/edits?')).length, 1, 'one run asks Orca once');
  assert.equal(readJson(join(yes.dir, 'updates', '003', 'update.json')).type, 'consolidation', 'the tidy-up ran');
  assert.match(yes.text, /People changed this in Orca since the last import\. This run builds on it:\n {2}6 questions removed\n( {4}- .+\n){3} {4}and 3 more\n {2}1 question reworded\n/);
  const notes = SLICE.usage.filter((l) => l.step === 'notes').map((l) => l.cost);
  const mean = notes.reduce((a, b) => a + b, 0) / notes.length;
  const groups = Number((yes.text.match(/(\d+) groups that people changed are looked at again: about \$(\d+\.\d\d)\./) || [])[1]);
  assert.ok(groups >= 5, yes.text);
  assert.ok(yes.text.includes(`looked at again: about $${(groups * mean).toFixed(2)}.`), yes.text);
  const more = estimateUpdate(yes.dir, { graph: readGraph(yes.dir), config: SLICE.config, paperCount: 1, orcaGroups: 3 });
  assert.equal(more.orcaGroups, 3);

  // The numbers at the end are what the preview in Orca shows: only what the run added.
  const data = exported(yes.dir);
  const old = new Set(yes.importBefore.questions.map((q) => q.id));
  const fresh = data.questions.filter((q) => !old.has(q.id) && !q.orca).length;
  assert.equal(fresh, 4);
  assert.match(yes.text, new RegExp(`New questions: +${fresh}\\n +New answers: +4\\n +Moved: +0\\n`));
  assert.match(yes.text, new RegExp(`preview there should say ${fresh} new sub-questions, 4 new answers and 0 moved`));
  assert.ok(!yes.text.split('Have a look before you import')[1].includes('stay known'), 'what a person added is not shown as new');
});
