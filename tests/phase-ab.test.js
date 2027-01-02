// Phase AB tests (docs/LATER_WORK.md): later work that changes how an earlier answer
// reads (`bears_on`), exported from later_work.json (AB1) and found for new papers
// (AB2), and the sentences for "What changed" (AB3). No network and no model.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGraph, addOpen, addClosed, addGap, getNode, linkRelation } from '../src/graph.js';
import { buildOrcaImport, validateOrcaImport, diffExport, exportOrca } from '../src/export-orca.js';
import { laterWorkPairs, laterWorkHash, bearsOnFor, hashQuestion, sentenceHash, exportedSentences } from '../src/export-fields.js';
import { PROJECT_FILES, keepIgnoreList } from '../src/graph-project.js';
import { laterWorkRun, laterWorkReportLines, linkTextProblem, pairsToExamine, scoreTrial } from '../src/later-work.js';
import { sentencesRun, sectionEntries, sentenceProblem } from '../src/sentences.js';
import { updateRun } from '../src/update.js';
import { latestUpdate, newUpdateRecord, readUpdate, updatePaths, writeUpdate } from '../src/update-runs.js';
import { loadPromptByName } from '../src/prompts.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { readGraph } from '../src/runs.js';
import { appendUsage, readUsageLines } from '../src/usage.js';
import { makeRun } from './fixtures/run-fixtures.js';

const PAPERS = [
  { id: 'p-old', title: 'The earlier paper', link: 'https://arxiv.org/abs/2501.00001', published: '2025-01-01' },
  { id: 'p-new', title: 'The later paper', link: 'https://arxiv.org/abs/2601.00001', published: '2026-01-01' },
  { id: 'p-same', title: 'A paper of the same day', link: 'https://arxiv.org/abs/2501.00002', published: '2025-01-01' }
];
const dateOf = (id) => (PAPERS.find((p) => p.id === id) || {}).published || '';

// Two goals, an earlier and a later answer, and the relation recorded on both.
function make({ relation = 'qualifies', statement = 'The later result narrows the earlier one.' } = {}) {
  const graph = createGraph({
    name: 'demo',
    field: 'f',
    seed_review: { id: 'i', title: 't', url: 'u', section: 's' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 3, fan_out_max: 10, max_depth: 6 }
  });
  graph.papers.push(...PAPERS.map((p) => ({ ...p, screen: 'in_scope', processed: true, closed_question_ids: [] })));
  const goal = (question, parentIds) => addOpen(graph, { question, parentIds, origin: 'seed_review', rationale: 'r' });
  const ans = (paper_id, answer) => ({ paper_id, answer, answer_type: 'direct', evidence_anchor: 'Section 1' });
  const root = goal('How does it all work?', []);
  const a = goal('How does one part work?', [root]);
  const b = goal('How does the other part work?', [root]);
  const laterId = addClosed(graph, { question: 'Is it stable?', parentIds: [a], answers: [ans('p-new', 'Only in part.')], rationale: 'r', relation: 'r' });
  const earlierId = addClosed(graph, { question: 'Is it found again?', parentIds: [b], answers: [ans('p-old', 'Yes, always.')], rationale: 'r', relation: 'r' });
  linkRelation(graph, laterId, earlierId, relation, statement, { step: 'conflicts', reason: statement });
  const [later, earlier] = [getNode(graph, laterId), getNode(graph, earlierId)];
  return { graph, earlier, later, a };
}
const build = (graph, extra = {}) =>
  buildOrcaImport({ graph, papers: PAPERS, version: '0.0', generatedOn: '2027-01-01', includeRelations: false, ...extra });
const reading = (graph, r) => Object.fromEntries(laterWorkPairs(graph, dateOf).map((p) => [p.key, { hash: p.hash, ...r }]));

test('AB1: a relation that held up is a field of the later answer, once, and the file is valid', () => {
  const { graph, earlier, later } = make();
  const { data, counts } = build(graph, { laterWork: reading(graph, { show: true }) });
  assert.ok(data.provides.includes('bears_on'));
  const on = data.answers.filter((a) => a.bears_on);
  assert.equal(on.length, 1);
  assert.equal(on[0].id, `${later.id}:p-new`);
  assert.deepEqual(on[0].bears_on, [{ answer: `${earlier.id}:p-old`, kind: 'qualifies', text: 'The later result narrows the earlier one.' }]);
  assert.equal(counts.bears_on, 1);
  assert.equal(counts.bears_on_unread, 0);
  assert.deepEqual(validateOrcaImport(data), []);
});

test('AB1: without later_work.json nothing changes, and the kind is not listed', () => {
  const { graph } = make();
  const { data } = build(graph);
  assert.ok(!data.provides.includes('bears_on'));
  assert.ok(data.answers.every((a) => a.bears_on === undefined));
});

test('AB1: held back, never read, or read before something changed: it stays out and is counted', () => {
  const { graph, earlier } = make();
  const held = build(graph, { laterWork: reading(graph, { show: false, why: 'too far apart' }) });
  assert.deepEqual([held.counts.bears_on, held.counts.bears_on_unread], [0, 0]);
  assert.ok(held.data.provides.includes('bears_on'), 'an empty set is still the whole truth');
  assert.equal(build(graph, { laterWork: {} }).counts.bears_on_unread, 1);
  const before = reading(graph, { show: true });
  earlier.answers[0].orca = { text: 'The owner corrected this answer.' };
  const after = build(graph, { laterWork: before });
  assert.deepEqual([after.counts.bears_on, after.counts.bears_on_unread], [0, 1]);
});

test('AB1: a wording for readers replaces the recorded sentence, cut to 400 characters', () => {
  const { graph } = make();
  const long = 'word '.repeat(120).trim();
  const { byAnswer } = bearsOnFor(graph, dateOf, reading(graph, { show: true, text: long }));
  const [item] = [...byAnswer.values()][0];
  assert.ok(item.text.startsWith('word') && item.text.length <= 400);
});

test('AB1: two papers of one day have no later one, and a conflict is not later work', () => {
  const { graph, later } = make();
  later.answers[0].paper_id = 'p-same';
  assert.equal(laterWorkPairs(graph, dateOf).length, 0);
  assert.equal(laterWorkPairs(make({ relation: 'conflict' }).graph, dateOf).length, 0);
});

test('AB1: the links do not let the questions out that an AI drew from the same relations', () => {
  const { graph, earlier, later, a } = make();
  const gap = addGap(graph, { question: 'Does it still hold?', parentIds: [a], origin: 'generated', rationale: 'r', gapType: 'qualified_result', grounds: [earlier.id, later.id] }, { step: 'conflicts', reason: 'x' });
  const { data, counts } = build(graph, { laterWork: reading(graph, { show: true }) });
  assert.equal(counts.bears_on, 1);
  assert.equal(counts.relation_gaps_held_back, 1);
  assert.ok(!data.questions.some((q) => q.id === gap));
});

test('AB1: links alone are no change of an answer, also where relations are exported', () => {
  const { graph } = make();
  const was = build(graph).data;
  const now = build(graph, { laterWork: reading(graph, { show: true }) }).data;
  const d = diffExport(was, now);
  assert.deepEqual([d.changedAnswers, d.newAnswers, d.movedQuestions], [0, 0, 0]);
  const both = build(graph, { laterWork: reading(graph, { show: true }), includeRelations: true }).data;
  assert.ok(both.answers.every((x) => !/Later work bearing/.test(x.comment)), 'not also as text in the answer');
});

test('AB1: the validation names a wrong link, and the graph project saves the file', () => {
  const { graph, later } = make();
  const { data } = build(graph, { laterWork: reading(graph, { show: true }) });
  const a = data.answers.find((x) => x.id === `${later.id}:p-new`);
  a.bears_on = [{ answer: 'c99:nobody', kind: 'other', text: '' }, { answer: a.id, kind: 'qualifies', text: 'x' }];
  assert.equal(validateOrcaImport(data).filter((e) => e.includes('bears_on')).length, 4);
  assert.ok(PROJECT_FILES.includes('later_work.json'));
});

test('AB1: a project published before later_work.json existed takes it at the next save', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qx-ab-'));
  try {
    const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    const old = ['# Only the files of the graph belong to this project.', '/*', '!/graph.json', '!/.gitignore', '*.tmp-*', ''].join('\n');
    writeFileSync(join(dir, '.gitignore'), old);
    for (const f of ['graph.json', 'later_work.json', 'private.txt']) writeFileSync(join(dir, f), '{}\n');
    assert.throws(() => execFileSync('git', ['add', '-A', '--', 'later_work.json'], { cwd: dir, stdio: 'pipe' }), 'Git refuses it today');
    assert.equal(keepIgnoreList(dir), true);
    git('add', '-A', '--', '.gitignore', 'graph.json', 'later_work.json');
    assert.deepEqual(git('ls-files').trim().split('\n'), ['.gitignore', 'graph.json', 'later_work.json']);
    assert.throws(() => execFileSync('git', ['add', '--', 'private.txt'], { cwd: dir, stdio: 'pipe' }), 'other files stay out');
    assert.ok(readFileSync(join(dir, '.gitignore'), 'utf8').endsWith('*.tmp-*\n'));
    assert.equal(keepIgnoreList(dir), false, 'the second time there is nothing to do');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// =============================================================================
// AB2 (qx later-work) and AB3 (qx sentences). Every model answer is made up.
// tests/fixtures/later-work.json holds ten real links, and the three sentences of
// January 1 with the answers that they rest on.
// =============================================================================

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/later-work.json', import.meta.url), 'utf8'));
const ENV = { QX_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' };
const AT = () => new Date('2027-01-05T12:00:00Z');
const silent = { log() {}, error() {} };
const capture = () => {
  const lines = [];
  return { log: (l) => lines.push(String(l)), error: (l) => lines.push(String(l)), text: () => lines.join('\n') };
};
const dirs = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'qx-ab-'));
  dirs.push(d);
  return join(d, 'run');
};
test.after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const CONFLICTS = loadPromptByName('conflicts').version;
const refs = (p, re) => [...p.matchAll(re)].map((m) => m[1]);
const GOOD = 'The later test finds that this holds only in toy models, which limits the earlier broad claim.';

// `n` earlier questions under one goal and `n` later ones under another. Question i has
// one partner on the other side, so there are n pairs. The later paper is the one that
// update 1 added. Returns { dir, paths, old, fresh }.
// Words of its own for every answer, so that no two questions pair up by their words.
const filler = (side, i) => Array.from({ length: 12 }, (_, k) => `${side}${'abcdefghijklmnop'[i]}${'abcdefghijklmnop'[k]}word`.replace(/\d/, '')).join(' ').replaceAll('o', side === 'o2' ? 'x' : 'y');
function linkRun({ n = 1, laterWork = {}, spentBefore = 0, sameDay = false } = {}) {
  const dir = temp();
  const old = [];
  const fresh = [];
  const tags = {};
  const { paths } = makeRun(dir, {
    build: (g) => {
      for (let i = 0; i < n; i++) {
        for (const [list, goal, paper] of [[old, 'o2', 'p-old'], [fresh, 'o3', 'p-new']]) {
          const question = `${goal === 'o2' ? 'Earlier' : 'Later'} question ${'abcdefghijklmnop'[i]}?`;
          const id = addClosed(g, { question, parentIds: [goal], origin: 'extracted', rationale: 'r', relation: 'r', answers: [{ paper_id: paper, answer: `${goal === 'o2' ? 'Earlier' : 'Later'} answer ${'abcdefghijklmnop'[i]}, 15% of cases. ${filler(goal, i)}`, answer_type: 'direct', evidence_anchor: 'R1' }] });
          list.push(id);
          tags[id] = { hash: hashQuestion(question), objects: [`thing ${i}`, `other ${i}`], criteria: [] };
        }
      }
      const published = { 'p-old': '2025-01-01', 'p-new': sameDay ? '2025-01-01' : '2026-01-01' };
      g.papers = Object.keys(published).map((id, i) => ({ id, title: `Paper ${id}`, link: `https://arxiv.org/abs/250${i + 1}.00001`, published: published[id], screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: i + 1, late: false }));
    }
  });
  writeJsonAtomic(paths.compareTags, tags);
  if (laterWork) writeJsonAtomic(paths.laterWork, laterWork);
  writeUpdate(dir, { ...newUpdateRecord({ number: 1, started: '2026-12-31T00:00:00Z', nodeIdsAtStart: old }), status: 'complete', chosen_paper_ids: ['p-new'], counts: { added: 1 } });
  if (spentBefore) appendUsage(paths.usage, { step: 'place', model: 'x', cost: spentBefore });
  return { dir, paths, old, fresh };
}

// A model for both steps of later-work. `find(ref, i)` gives a verdict, `read(ref, call)`
// a reading. Every call costs the same.
function linkModel({ find = () => ({ relation: 'qualifies' }), read = () => ({ show: true, text: GOOD }), calls = [] } = {}) {
  let reads = 0;
  const usage = { inputTokens: 1000, outputTokens: 100 };
  return async (cfg, prompt) => {
    if (prompt.includes('# Find relations across branches')) {
      calls.push({ kind: 'find', model: cfg.model, prompt });
      const verdicts = refs(prompt, /^ref: (P\d+)$/gm).map((ref, i) => {
        const v = find(ref, i, prompt);
        return KINDS.has(v.relation)
          ? { ref, statement: 'The later paper limits the earlier claim.', gap: { question: 'Does the earlier result still hold?', goal_id: 'o2' }, ...v }
          : { ref, ...v };
      });
      return { text: JSON.stringify({ verdicts }), usage };
    }
    if (prompt.includes('# Would the later answer change')) {
      calls.push({ kind: 'read', model: cfg.model, prompt });
      const call = reads++;
      const list = refs(prompt, /^ref: (REL\d+)$/gm).map((ref, i) => ({ ref, ...read(ref, call, i) }));
      return { text: JSON.stringify({ readings: list }), usage };
    }
    throw new Error(`unexpected prompt: ${prompt.slice(0, 80)}`);
  };
}
const KINDS = new Set(['conflict', 'qualifies', 'scope_gap']);
const later = (dir, more = {}) => laterWorkRun({ dir, env: ENV, yes: true, now: AT, logger: silent, ...more });
const inUpdate = { budget: { updateNumber: 2, maxCostUsd: 30 }, paperIds: ['p-new'] };

// --- Finding and saving ---------------------------------------------------------

test('AB2: a link is found, read in the order of the dates, and saved with its reading; the question it proposes is ignored', async () => {
  const { dir, paths, old, fresh } = linkRun();
  writeJsonAtomic(paths.notes, { o2: { ideal: 'i' }, o3: { ideal: 'i' } });
  const before = json(paths.graph);
  const calls = [];
  const r = await later(dir, { callModelImpl: linkModel({ calls }) });
  assert.deepEqual([r.examined, r.found, r.shown, r.held], [1, 1, 1, 0]);

  const { models } = json(paths.config);
  assert.deepEqual(calls.map((c) => [c.kind, c.model]), [['find', models.place], ['read', models.judge]]);
  const read = calls[1].prompt.slice(calls[1].prompt.lastIndexOf('ref: REL1'));
  assert.match(read, /EARLIER, from "Paper p-old", 2025-01-01\n\s+question: Earlier question a\?\n\s+answer: Earlier answer a[\s\S]*LATER, from "Paper p-new", 2026-01-01\n\s+question: Later question a\?\n\s+answer: Later answer a[\s\S]*proposal: The later paper limits/);

  const graph = readGraph(dir);
  const pair = laterWorkPairs(graph, (id) => graph.papers.find((p) => p.id === id).published)[0];
  assert.deepEqual(json(paths.laterWork), { [`${old[0]}|${fresh[0]}|qualifies`]: { hash: pair.hash, show: true, text: GOOD, by: models.judge, day: '2027-01-05' } });
  assert.equal(graph.nodes.length, before.nodes.length, 'no question was added');
  assert.deepEqual(json(paths.notes), { o2: { ideal: 'i' }, o3: { ideal: 'i' } }, 'no note was marked');
  assert.ok(graph.history.every((h) => h.action !== 'add_gap' && h.action !== 'reject'));
  assert.equal(json(paths.conflictsDone)[[old[0], fresh[0]].sort().join('|')], CONFLICTS);

  const { data } = exportOrca({ dir, now: AT(), logger: silent });
  assert.deepEqual(data.answers.find((a) => a.bears_on).bears_on, [{ answer: `${old[0]}:p-old`, kind: 'qualifies', text: GOOD }]);
});

test('AB2: only `qualifies` is taken; what is held back is linked and kept with its reason', async () => {
  const { dir, paths } = linkRun({ n: 4 });
  const kinds = ['conflict', 'scope_gap', 'qualifies', 'unrelated'];
  const r = await later(dir, { callModelImpl: linkModel({ find: (_r, i) => ({ relation: kinds[i] }), read: () => ({ show: false, why: 'Too far apart.' }) }) });
  assert.deepEqual([r.examined, r.found, r.shown, r.held], [4, 1, 0, 1]);
  assert.deepEqual(Object.values(json(paths.laterWork)).map((x) => [x.show, x.why, x.text]), [[false, 'Too far apart.', undefined]]);
  assert.deepEqual(readGraph(dir).nodes.flatMap((n) => (n.relations || []).map((x) => x.relation)), ['qualifies', 'qualifies']);
  assert.equal(Object.keys(json(paths.conflictsDone)).length, 4);
});

test('AB2: only pairs with an answer from the given papers, and none that was examined under this version', () => {
  const { dir, paths, old, fresh } = linkRun({ n: 3 });
  const graph = readGraph(dir);
  const tags = new Map(Object.entries(json(paths.compareTags)));
  const key = (i) => [old[i], fresh[i]].sort().join('|');
  const keys = (papers, done) => pairsToExamine(graph, tags, new Set(papers), done, CONFLICTS).map((p) => p.key).sort();
  assert.equal(keys(['p-new'], {}).length, 3);
  assert.equal(keys(['p-other'], {}).length, 0);
  assert.deepEqual(keys(['p-new'], { [key(0)]: CONFLICTS, [key(1)]: '0.1' }), [key(1), key(2)].sort(), 'an older version counts as not examined');
});

test('AB2: two papers of one day have no later one: the link is recorded, and nothing is read', async () => {
  const { dir, paths } = linkRun({ sameDay: true });
  const calls = [];
  const r = await later(dir, { callModelImpl: linkModel({ calls }) });
  assert.deepEqual([r.found, r.undated, calls.length], [1, 1, 1]);
  assert.deepEqual(json(paths.laterWork), {});
});

test('AB2: an answer that a person corrected in Orca is read as they wrote it', async () => {
  const { dir, paths } = linkRun();
  const g = json(paths.graph);
  const node = g.nodes.find((n) => n.question === 'Earlier question a?');
  node.answers[0].orca = { was: node.answers[0].answer, text: 'The owner corrected this.' };
  writeJsonAtomic(paths.graph, g);
  const calls = [];
  await later(dir, { callModelImpl: linkModel({ calls }) });
  for (const c of calls) assert.ok(c.prompt.includes('The owner corrected this.') && !c.prompt.includes('Earlier answer a'), c.kind);
  assert.equal(readGraph(dir).nodes.find((n) => n.id === node.id).answers[0].answer, node.answers[0].answer, 'the graph keeps both');
});

// --- The checks on the sentence -------------------------------------------------

test('AB2: every code check on the sentence for readers', () => {
  const side = (question, answer) => ({ node: { question }, answer: { answer } });
  const p = { earlier: side('Does pruning a graph help?', 'It kept 2,000 of 9% of features.'), later: side('And in toy models?', 'Only 14–23% remain.') };
  const ok = (t) => assert.equal(linkTextProblem(t, p), null, t);
  const bad = (t, re) => assert.match(linkTextProblem(t, p) || 'no problem', re, t);
  ok(GOOD);
  ok('A later test finds that only 14% remain in toy models. This limits the 2000 features reported earlier.');
  ok('The pruned graph of the later work keeps less, which limits the earlier claim about features.');
  bad('Too short.', /shorter than 40/);
  bad(`The later result ${'really '.repeat(40)}limits it.`, /longer than 240/);
  bad('The later result limits it. It does so in toy models. That is all there is to it.', /more than 2 sentences/);
  bad('The later result in c38 limits what the earlier test found in toy models.', /internal id/);
  bad('The later result in REL1 limits what the earlier test found in toy models.', /ref/);
  bad('A predicts that features stay, whereas the later work finds that they do not.', /"A" or "B"/);
  bad('The later work finds the opposite of what A found in toy models last year.', /"A" or "B"/);
  bad('The later work finds the opposite of what B found in toy models last year.', /"A" or "B"/);
  bad('The later work finds only 31% of them, which limits the earlier broad claim.', /number 31 does not stand/);
  bad('The later work puts this goal in doubt, which limits the earlier broad claim.', /building word "goal"/);
  bad('The later work puts this branch in doubt, which limits the earlier broad claim.', /building word "branch"/);
});

test('AB2: a sentence that fails is tried once more with the problem named, then held back', async () => {
  const { dir, paths } = linkRun({ n: 2 });
  const calls = [];
  const read = (_ref, call, i) => (call === 0 ? { show: true, text: i === 0 ? GOOD : 'Too short.' } : { show: true, text: GOOD });
  await later(dir, { callModelImpl: linkModel({ calls, read }) });
  assert.equal(calls.length, 3);
  assert.match(calls[2].prompt, /## Try again[\s\S]*REL1: the text is shorter than 40 characters/);
  assert.equal(refs(calls[2].prompt, /^ref: (REL\d+)$/gm).length, 1, 'only the one that failed is asked again');
  assert.ok(Object.values(json(paths.laterWork)).every((x) => x.show));

  const second = linkRun();
  await later(second.dir, { callModelImpl: linkModel({ read: () => ({ show: true, text: 'Too short.' }) }) });
  const [held] = Object.values(json(second.paths.laterWork));
  assert.deepEqual([held.show, held.why, held.text], [false, 'The sentence could not be written.', undefined]);
});

// --- Read again, limits, breaking off ---------------------------------------------

test('AB2: a reading that no longer fits is made again, and one that fits is left alone', async () => {
  const { dir, paths, old, fresh } = linkRun({ n: 2 });
  const g = readGraph(dir);
  for (const i of [0, 1]) linkRelation(g, old[i], fresh[i], 'qualifies', 'An earlier sentence.');
  writeJsonAtomic(paths.graph, g);
  writeJsonAtomic(paths.conflictsDone, Object.fromEntries([0, 1].map((i) => [[old[i], fresh[i]].sort().join('|'), CONFLICTS])));
  const [a, b] = laterWorkPairs(g, (id) => g.papers.find((p) => p.id === id).published);
  const mine = { hash: a.hash, show: true, by: 'Claude, read in chat', day: '2027-01-01' };
  writeJsonAtomic(paths.laterWork, { [a.key]: mine, [b.key]: { ...mine, hash: 'before' } });
  const calls = [];
  const r = await later(dir, { ...inUpdate, callModelImpl: linkModel({ calls }) });
  assert.deepEqual([r.reread, calls.length, calls[0].kind], [1, 1, 'read']);
  const now = json(paths.laterWork);
  assert.deepEqual(now[a.key], mine);
  assert.deepEqual([now[b.key].hash, now[b.key].text], [b.hash, GOOD]);
});

test('AB2: the limit is that of the update, not of the whole run; what is done stays, and the next run does the rest', async () => {
  const { dir, paths } = linkRun({ n: 10, spentBefore: 9999 });
  const first = [];
  // Every call costs something: the third one is no longer allowed.
  const price = json(paths.config).prices_usd_per_mtok;
  const one = (m) => (1000 * price[m].input + 100 * price[m].output) / 1e6;
  const { place, judge } = json(paths.config).models;
  const r = await later(dir, { ...inUpdate, budget: { updateNumber: 2, maxCostUsd: one(place) + one(judge) }, callModelImpl: linkModel({ calls: first }) });
  assert.deepEqual([r.stopped, r.examined, first.length], [true, 8, 2]);
  assert.equal(Object.keys(json(paths.laterWork)).length, 8);
  assert.equal(Object.keys(json(paths.conflictsDone)).length, 8);
  assert.ok(readUsageLines(paths.usage).filter((l) => l.step === 'later-work').every((l) => l.update === 2));

  const second = [];
  const again = await later(dir, { ...inUpdate, callModelImpl: linkModel({ calls: second }) });
  assert.deepEqual([again.stopped, again.examined, second.length], [false, 2, 2]);
  assert.equal(Object.keys(json(paths.laterWork)).length, 10);
});

test('AB2: on its own the command has its own limit', async () => {
  const { dir } = linkRun({ n: 10, spentBefore: 9999 });
  const calls = [];
  const r = await later(dir, { maxCost: 0.000001, callModelImpl: linkModel({ calls }) });
  assert.deepEqual([r.stopped, calls.length], [true, 1]);
});

test('AB2: when the reading fails or breaks off, its pairs are not marked and nothing of them is saved', async () => {
  for (const read of [() => { throw new Error('the line was cut'); }, () => ({ show: 'maybe' })]) {
    const { dir, paths } = linkRun();
    const graph = readFileSync(paths.graph, 'utf8');
    const run = later(dir, { callModelImpl: linkModel({ read }) });
    if (read.toString().includes('throw')) await assert.rejects(run, /the line was cut/);
    else assert.equal((await run).failed, 1);
    assert.equal(readFileSync(paths.graph, 'utf8'), graph);
    assert.ok(!existsSync(paths.conflictsDone));
    const after = await later(dir, { callModelImpl: linkModel() });
    assert.deepEqual([after.examined, after.shown], [1, 1]);
  }
});

test('AB2: --dry-run says how many pairs and what they cost, calls no model and writes nothing', async () => {
  const { dir, paths } = linkRun({ n: 3, laterWork: null });
  const log = capture();
  const r = await later(dir, { dryRun: true, logger: log, callModelImpl: async () => assert.fail('a model was called') });
  assert.deepEqual([r.pairs, r.papers], [3, 1]);
  assert.ok(r.estimate > 0);
  assert.match(log.text(), /3 pair\(s\) to examine/);
  assert.ok(!existsSync(paths.laterWork) && !existsSync(paths.usage));
  await later(dir, { callModelImpl: linkModel({ find: () => ({ relation: 'agree' }) }) });
  assert.deepEqual(json(paths.laterWork), {}, 'the first real run makes the file, also when nothing was found');
});

// --- The trial --------------------------------------------------------------------

// The ten real links as a run. `copies` repeats them, to reach the 70 that a trial needs.
function trialRun(copies = 1) {
  const dir = temp();
  const { paths } = makeRun(dir, {
    build: (g) => {
      g.papers = [];
      for (let c = 0; c < copies; c++) {
        for (const link of FIXTURE.links) {
          const ids = ['earlier', 'later'].map((s, i) => {
            const x = link[s];
            if (!g.papers.some((p) => p.id === x.paper)) g.papers.push({ id: x.paper, title: x.title, link: 'https://arxiv.org/abs/2501.00001', published: x.date, screen: 'in_scope', processed: true, closed_question_ids: [] });
            return addClosed(g, { question: x.question, parentIds: [i ? 'o2' : 'o3'], origin: 'extracted', rationale: 'r', relation: 'r', answers: [{ paper_id: x.paper, answer: x.answer, answer_type: x.answer_type, evidence_anchor: 'R1' }] });
          });
          linkRelation(g, ids[0], ids[1], link.kind, link.statement);
        }
      }
    }
  });
  const graph = readGraph(dir);
  const published = new Map(graph.papers.map((p) => [p.id, p.published]));
  const pairs = laterWorkPairs(graph, (id) => published.get(id));
  const real = new Map(FIXTURE.links.map((l) => [l.statement, l.reading]));
  writeJsonAtomic(paths.laterWork, Object.fromEntries(pairs.map((p) => [p.key, { ...real.get(p.statement), hash: p.hash }])));
  return { dir, paths, pairs, real };
}
const holds = (prompt, i) => {
  const statement = refs(prompt, /^ {2}proposal: (.+)$/gm)[i];
  return FIXTURE.links.find((l) => l.statement === statement).reading.show;
};
const trialModel = ({ flip = () => false, prompts = [] } = {}) => async (_cfg, prompt) => {
  prompts.push(prompt);
  const list = refs(prompt, /^ref: (REL\d+)$/gm).map((ref, i) =>
    holds(prompt, i) !== flip(i) ? { ref, show: true, text: GOOD } : { ref, show: false, why: 'Not about the same thing.' });
  return { text: JSON.stringify({ readings: list }), usage: { inputTokens: 1000, outputTokens: 100 } };
};

test('AB2: ten real links: six hold, four do not, and their readings fit what is exported', () => {
  assert.deepEqual([FIXTURE.links.filter((l) => l.reading.show).length, FIXTURE.links.filter((l) => !l.reading.show).length], [6, 4]);
  for (const l of FIXTURE.links) {
    assert.equal(l.reading.hash, laterWorkHash(l.statement, l.earlier, l.later), l.key);
    assert.ok(l.earlier.date < l.later.date);
  }
});

test('AB2: --trial reads without showing what Claude said, writes only its two files, and prints every difference', async () => {
  const { dir, paths, pairs } = trialRun();
  const before = [paths.graph, paths.laterWork].map((f) => readFileSync(f, 'utf8'));
  const prompts = [];
  const r = await later(dir, { trial: true, callModelImpl: trialModel({ prompts, flip: (i) => i === 0 }) });
  assert.deepEqual([r.links, r.unread, prompts.length, r.passed], [10, 0, 2, false]);
  assert.ok(prompts.every((p) => !p.includes('Claude') && FIXTURE.links.every((l) => !l.reading.why || !p.includes(l.reading.why))));
  assert.deepEqual([paths.graph, paths.laterWork].map((f) => readFileSync(f, 'utf8')), before);
  assert.ok(!existsSync(paths.conflictsDone));
  const md = readFileSync(join(dir, 'later-work-trial.md'), 'utf8');
  const claude = json(paths.laterWork);
  const mine = Object.values(json(join(dir, 'later-work-trial.json')))[0].readings;
  const differ = pairs.filter((p) => mine[p.key].show !== claude[p.key].show);
  assert.equal(differ.length, 2, 'the first of each of the two calls');
  for (const p of differ) for (const text of [p.statement, p.earlier.answer.answer, p.later.node.question]) assert.ok(md.includes(text));
  assert.equal((md.match(/\*\*The trial:\*\*/g) || []).length, 2);

  const again = [];
  await later(dir, { trial: true, callModelImpl: trialModel({ prompts: again }) });
  assert.equal(again.length, 0, 'what was read is not paid for twice');
});

test('AB2: a trial has passed with 9 in 10 right and at least 70 shown', async () => {
  const { dir } = trialRun(12); // 72 hold, 48 do not
  assert.equal((await later(dir, { trial: true, callModelImpl: trialModel() })).passed, true);
  const item = (i) => ({ key: String(i), hash: 'h' });
  const score = (right, wrong, held = 0) => {
    const items = Array.from({ length: right + wrong + held }, (_, i) => item(i));
    const claude = Object.fromEntries(items.map((p, i) => [p.key, { show: i < right }]));
    const readings = Object.fromEntries(items.map((p, i) => [p.key, { hash: 'h', show: i < right + wrong }]));
    return scoreTrial(items, claude, readings);
  };
  assert.equal(score(63, 7).passed, true);
  assert.equal(score(62, 8).passed, false, '62 of 70 are fewer than 9 in 10');
  assert.equal(score(69, 0, 20).passed, false, 'too few are shown');
  const open = scoreTrial([item(0), item(1)], { 0: { show: true }, 1: { show: true } }, { 0: { hash: 'h', show: true } });
  assert.deepEqual([open.complete, open.unread, open.passed], [false, 1, false]);
});

test('AB2: the two pairs that were missed are asked three times in the trial', async () => {
  const { dir, paths } = trialRun();
  const g = json(paths.graph);
  // Give three questions the numbers that the document names.
  const ids = g.nodes.filter((n) => n.kind === 'closed').slice(0, 3).map((n) => n.id);
  let text = JSON.stringify(g);
  ids.forEach((id, i) => { text = text.replaceAll(`"${id}"`, `"${['c45', 'c1908', 'c1906'][i]}"`); });
  writeJsonAtomic(paths.graph, JSON.parse(text));
  const pairs = laterWorkPairs(readGraph(dir), (id) => g.papers.find((p) => p.id === id).published);
  writeJsonAtomic(paths.laterWork, Object.fromEntries(pairs.map((p) => [p.key, { hash: p.hash, show: true, by: 'Claude, read in chat', day: '2027-01-01' }])));
  const asked = [];
  const reading = trialModel();
  await later(dir, {
    trial: true,
    callModelImpl: async (cfg, prompt) => {
      if (!prompt.includes('# Find relations')) return reading(cfg, prompt);
      asked.push(prompt);
      return { text: JSON.stringify({ verdicts: [{ ref: 'P0', relation: 'unrelated' }, { ref: 'P1', relation: 'agree' }] }), usage: { inputTokens: 1, outputTokens: 1 } };
    }
  });
  assert.equal(asked.length, 3);
  assert.match(readFileSync(join(dir, 'later-work-trial.md'), 'utf8'), /3\. c45 with c1906: agree/);
});

// --- AB3: which results, and the checks ---------------------------------------------

const CITED = Object.entries(FIXTURE.cited).map(([id, c]) => ({ id, question: c.question, answers: c.answers.map((a) => ({ id: `${id}:${a.paper}`, text: a.text, paper: a.paper })) }));

test('AB3: the three sentences of January 1 pass every code check', () => {
  assert.equal(FIXTURE.sentences.length, 3);
  for (const s of FIXTURE.sentences) assert.equal(sentenceProblem(s.text, s.questions, CITED), null, s.section);
});

test('AB3: every code check on a text', () => {
  const entry = (id, paper, text) => ({ id, question: `Question ${id}?`, answers: [{ id: `${id}:${paper}`, paper, text }] });
  const entries = [entry('c1', 'p1', 'It falls to 12% in toy models.'), entry('c2', 'p1', 'It falls there too.'), entry('c3', 'p2', 'It falls as well.'), entry('c4', 'p3', 'Nothing of 99.')];
  const problem = (text, questions = ['c1']) => sentenceProblem(text, questions, entries) || 'no problem';
  const fine = 'The effect falls to 12% in toy models, and nothing here shows what happens in larger ones.';
  assert.equal(problem(fine), 'no problem');
  assert.match(problem(fine, []), /one to three entries/);
  assert.match(problem(fine, ['c1', 'c2', 'c3', 'c4']), /one to three entries/);
  assert.match(problem(fine, ['c1', 'c1']), /more than once/);
  assert.match(problem(fine, ['c9']), /not one of the entries/);
  assert.match(problem('The effect falls in toy models.'), /shorter than 60/);
  assert.match(problem(`The effect ${'really '.repeat(50)}falls.`), /longer than 320/);
  assert.match(problem('The effect falls. It does. It does so again. And it does so in toy models as well.'), /more than 3 sentences/);
  assert.match(problem('The effect in c1 falls in toy models, and nothing here shows what happens elsewhere.'), /internal id/);
  assert.match(problem('The effect falls to 99 in toy models, and nothing here shows what happens elsewhere.'), /number 99/, 'the number stands only in an answer that is not cited');
  assert.match(problem('This goal is out of reach in toy models, and nothing here shows what happens elsewhere.'), /building word/);
  for (const count of ['12 papers', '12 new questions', '12 of the results']) assert.match(problem(`In ${count} the effect falls in toy models, and nothing here shows what happens elsewhere.`), /it counts/);
});

test('AB3: "several papers" needs answers from different papers, also when two questions are cited', () => {
  const s = FIXTURE.sentences.find((x) => x.section === 'new_questions');
  assert.match(sentenceProblem(s.text, [s.questions[0]], CITED), /"Several new papers", but what it cites comes from only one paper/);
  const disputes = FIXTURE.sentences.find((x) => x.section === 'disagreements').questions;
  assert.equal(disputes.length, 2);
  const text = 'Several papers dispute that single neurons are hard to interpret, and find that most of them have one main job.';
  assert.match(sentenceProblem(text, disputes, CITED), /only one paper/, 'two questions, but both answered by the same paper');
});

// An update that added `n` questions to a goal, for the sentences.
function sentenceRun({ n = 3, type = 'direct', change = () => {} } = {}) {
  const dir = temp();
  const ids = [];
  const { paths } = makeRun(dir, {
    build: (g) => {
      const add = (paper, i) => addClosed(g, { question: `Question ${'abcdefgh'[i]}?`, parentIds: ['o2'], origin: 'extracted', rationale: 'r', relation: 'r', answers: [{ paper_id: paper, answer: `Answer ${'abcdefgh'[i]}, in toy models.`, answer_type: type, evidence_anchor: 'R1' }] });
      ids.push(add('p-old', 7));
      for (let i = 0; i < n; i++) ids.push(add(`p-${i}`, i));
      g.papers = ['p-old', ...Array.from({ length: n }, (_, i) => `p-${i}`)].map((id, i) => ({ id, title: `Paper ${id}`, link: `https://arxiv.org/abs/2501.0000${i}`, published: `2026-01-0${i + 1}`, screen: 'in_scope', processed: true, closed_question_ids: [], placed_seq: i + 1, late: false }));
      change(g, ids);
    }
  });
  writeUpdate(dir, { ...newUpdateRecord({ number: 1, started: '2026-12-31T00:00:00Z', nodeIdsAtStart: ['o1', 'o2', 'o3', ids[0]] }), status: 'complete', chosen_paper_ids: Array.from({ length: n }, (_, i) => `p-${i}`), counts: { added: n } });
  return { dir, paths, ids };
}
const sections = (dir, notes = {}) => {
  const g = readGraph(dir);
  const e = sectionEntries(g, notes, readUpdate(dir, 1), new Map(g.papers.map((p) => [p.id, p])));
  return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v.map((x) => x.id)]));
};
const TEXT = 'Several new results point the same way: the effect is there in toy models. None of them shows it in a larger one.';

test('AB3: the four sections, and what a person added in Orca is not among them', () => {
  const { dir, ids } = sentenceRun({
    n: 4,
    change: (g, all) => {
      getNode(g, all[1]).answers[0].answer_type = 'dispute';
      getNode(g, all[4]).origin = 'person';
      getNode(g, all[4]).orca = { edge: 5, placed: true };
      // An older question that had no answer, one that had one already, and one that a
      // person had answered in Orca.
      for (const q of ['Old and unanswered?', 'Old and answered?', 'Old and answered by a person?']) {
        addClosed(g, { question: q, parentIds: ['o3'], origin: 'extracted', rationale: 'r', relation: 'r', answers: [{ paper_id: 'p-0', answer: 'Now it has one.', answer_type: 'direct', evidence_anchor: 'R2' }] });
      }
      const at = (q) => g.nodes.find((n) => n.question === q);
      at('Old and answered?').answers.push({ paper_id: 'p-old', answer: 'It had one.', answer_type: 'direct', evidence_anchor: 'R3' });
      at('Old and answered by a person?').orca = { answers: [{ url: 'https://x.org', title: 'T', text: 'By hand.' }] };
    }
  });
  const u = readUpdate(dir, 1);
  const g = readGraph(dir);
  const olds = g.nodes.filter((n) => n.question.startsWith('Old')).map((n) => n.id);
  writeUpdate(dir, { ...u, node_ids_at_start: [...u.node_ids_at_start, ...olds] });
  const notes = { o2: { surprises: [{ child: ids[2], outcome: 'new_aspect', aspect: 'A side of it.' }] } };
  assert.deepEqual(sections(dir, notes), { disagreements: [ids[1]], new_angles: [ids[2]], first_answers: [olds[0]], new_questions: [ids[1], ids[2], ids[3]] });
});

// --- AB3: writing, checking, saving ---------------------------------------------------

function sentenceModel({ write, check = () => [{ claim: 'x', supported: true, reason: 'The first answer.' }], calls = [] } = {}) {
  const count = { write: 0, check: 0 };
  return async (cfg, prompt) => {
    const kind = prompt.includes('# Write what these new results') ? 'write' : prompt.includes('# Check a short text') ? 'check' : null;
    if (!kind) throw new Error(`unexpected prompt: ${prompt.slice(0, 80)}`);
    calls.push({ kind, prompt, model: cfg.model });
    const i = count[kind]++;
    return { text: JSON.stringify(kind === 'write' ? write(i, prompt) : { claims: check(i) }), usage: { inputTokens: 1000, outputTokens: 100 } };
  };
}
const write = (dir, more = {}) => sentencesRun({ dir, env: ENV, yes: true, now: AT, logger: silent, ...more });

test('AB3: a text is written, checked with only what it cites, saved and exported; fewer than three entries get none', async () => {
  const { dir, paths, ids } = sentenceRun({ n: 4 });
  const cite = [ids[2], ids[1]];
  const calls = [];
  const r = await write(dir, { callModelImpl: sentenceModel({ calls, write: () => ({ text: TEXT, questions: cite }) }) });
  assert.deepEqual([r.written, r.none], [1, 3]);
  assert.deepEqual(calls.map((c) => [c.kind, c.model]), ['write', 'check'].map((k) => [k, json(paths.config).models.judge]));
  assert.ok(['a', 'b', 'c', 'd'].every((x) => calls[0].prompt.includes(`Answer ${x}, in toy`)) && !calls[0].prompt.includes('Answer h'));
  assert.ok(calls[1].prompt.includes(TEXT) && calls[1].prompt.includes('Answer b') && !calls[1].prompt.includes('Answer c,'));

  const store = json(paths.sentences);
  assert.deepEqual(store.map((s) => s.section), ['disagreements', 'new_angles', 'first_answers', 'new_questions']);
  assert.ok(store.slice(0, 3).every((s) => s.none === 'Fewer than 3 entries.' && !s.text));
  const { hash, ...mine } = store[3];
  assert.match(hash, /^[0-9a-f]{16}$/);
  assert.deepEqual(mine, { update: 1, section: 'new_questions', text: TEXT, questions: cite, answers: [`${ids[2]}:p-1`, `${ids[1]}:p-0`], by: json(paths.config).models.judge, day: '2027-01-05' });

  const { data } = exportOrca({ dir, now: AT(), logger: silent });
  assert.deepEqual(data.sentences, [{ section: 'new_questions', text: TEXT, questions: cite }]);
  assert.ok(data.provides.includes('sentences'));

  const none = [];
  await write(dir, { callModelImpl: sentenceModel({ calls: none, write: () => ({}) }) });
  assert.equal(none.length, 0, 'a second run has nothing to do');
});

test('AB3: two papers are not enough entries, and nothing is asked', async () => {
  const { dir, paths } = sentenceRun({ n: 2, type: 'dispute' });
  await write(dir, { callModelImpl: async () => assert.fail('a model was called') });
  assert.ok(json(paths.sentences).every((s) => s.none));
});

test('AB3: nothing worth saying is a good answer', async () => {
  const { dir, paths } = sentenceRun();
  const calls = [];
  await write(dir, { callModelImpl: sentenceModel({ calls, write: () => ({ text: '', questions: [], why: 'They have nothing in common.' }) }) });
  assert.equal(calls.length, 1);
  assert.equal(json(paths.sentences)[3].none, 'They have nothing in common.');
});

test('AB3: an objection, by code or by the second call, gives one new try; then there is no sentence', async () => {
  const good = (ids) => ({ text: TEXT, questions: [ids[1], ids[2]] });
  const objection = [{ claim: 'the effect is there', supported: false, reason: 'The answer says only in part.' }];

  const a = sentenceRun();
  const calls = [];
  await write(a.dir, { callModelImpl: sentenceModel({ calls, write: () => good(a.ids), check: (i) => (i === 0 ? objection : [{ claim: 'x', supported: true, reason: 'y' }]) }) });
  assert.deepEqual(calls.map((c) => c.kind), ['write', 'check', 'write', 'check']);
  assert.match(calls[2].prompt, /## Try again[\s\S]*The answer says only in part/);
  assert.equal(json(a.paths.sentences)[3].text, TEXT);

  const b = sentenceRun();
  const second = [];
  await write(b.dir, { callModelImpl: sentenceModel({ calls: second, write: (i) => (i === 0 ? { text: TEXT, questions: ['c99'] } : good(b.ids)), check: () => objection }) });
  assert.deepEqual(second.map((c) => c.kind), ['write', 'write', 'check']);
  const held = json(b.paths.sentences)[3];
  assert.equal(held.text, undefined);
  assert.match(held.none, /No text passed the checks.*only in part/);
});

test('AB3: the limit is that of the update; a section that was not reached is written by the next run', async () => {
  const { dir, paths, ids } = sentenceRun({ type: 'dispute' });
  appendUsage(paths.usage, { step: 'place', model: 'x', cost: 9999 });
  const model = (calls) => sentenceModel({ calls, write: () => ({ text: TEXT, questions: [ids[1], ids[2]] }) });
  const { judge } = json(paths.config).models;
  const price = json(paths.config).prices_usd_per_mtok[judge];
  const two = (2 * (1000 * price.input + 100 * price.output)) / 1e6;
  const first = [];
  const r = await write(dir, { budget: { updateNumber: 1, maxCostUsd: two }, callModelImpl: model(first) });
  assert.deepEqual([r.stopped, r.written, first.length], [true, 1, 2]);
  assert.deepEqual(json(paths.sentences).filter((s) => s.text).map((s) => s.section), ['disagreements']);
  const second = [];
  const again = await write(dir, { budget: { updateNumber: 1, maxCostUsd: 30 }, callModelImpl: model(second) });
  assert.deepEqual([again.stopped, again.written, second.length], [false, 1, 2]);
  assert.deepEqual(json(paths.sentences).filter((s) => s.text).map((s) => s.section), ['disagreements', 'new_questions']);
});

test('AB3: --dry-run calls no model and writes nothing', async () => {
  const { dir, paths } = sentenceRun();
  const r = await write(dir, { dryRun: true, callModelImpl: async () => assert.fail('a model was called') });
  assert.deepEqual(r.sections, ['new_questions']);
  assert.ok(!existsSync(paths.sentences) && !existsSync(paths.usage));
});

// --- AB3: the export --------------------------------------------------------------------

test('AB3: a sentence goes when a cited answer says something else, is gone, or its question is; a new answer beside it changes nothing', async () => {
  const { dir, paths, ids } = sentenceRun();
  await write(dir, { callModelImpl: sentenceModel({ write: () => ({ text: TEXT, questions: [ids[1], ids[2]] }) }) });
  const original = json(paths.graph);
  const shownAfter = (change) => {
    const g = structuredClone(original);
    change(g.nodes.find((n) => n.id === ids[1]), g);
    return buildOrcaImport({ graph: g, version: '0.0', generatedOn: '2027-01-01', sentences: json(paths.sentences) });
  };
  assert.equal(shownAfter(() => {}).data.sentences.length, 1);
  assert.equal(shownAfter((n) => n.answers.push({ ...n.answers[0], paper_id: 'p-old', answer: 'Another.' })).data.sentences.length, 1);
  assert.equal(shownAfter((n) => { n.question = 'Another wording?'; }).data.sentences.length, 1);
  for (const change of [
    (n) => { n.answers[0].orca = { was: n.answers[0].answer, text: 'The owner says the opposite.' }; },
    (n) => { n.answers[0].answer = 'Something else.'; },
    (n) => { n.answers = []; },
    (n) => { n.status = 'removed'; }
  ]) {
    const { data, counts } = shownAfter(change);
    assert.deepEqual([data.sentences, counts.sentences_left_out], [[], 1]);
    assert.ok(data.provides.includes('sentences'), 'an empty list is still the whole truth');
    assert.deepEqual(validateOrcaImport(data), []);
  }
});

test('AB3: all updates keep their sentences, newest first; without the file there is no field', () => {
  const { graph, earlier, later: newer } = make();
  const answers = new Map([[`${earlier.id}:p-old`, 'Yes, always.'], [`${newer.id}:p-new`, 'Only in part.']]);
  const entry = (update, section, q, paper) => {
    const id = `${q.id}:${paper}`;
    return { update, section, text: `Sentence of update ${update}.`, questions: [q.id], answers: [id], hash: sentenceHash(`Sentence of update ${update}.`, [{ id, text: answers.get(id) }]) };
  };
  const store = [entry(5, 'new_questions', newer, 'p-new'), { update: 5, section: 'new_angles', none: 'Nothing.' }, entry(3, 'new_questions', earlier, 'p-old')];
  assert.deepEqual(build(graph, { sentences: store }).data.sentences.map((s) => s.text), ['Sentence of update 5.', 'Sentence of update 3.']);
  const { data } = build(graph);
  assert.ok(!('sentences' in data) && !data.provides.includes('sentences'));
  const without = store.map(({ answers: _a, ...s }) => s);
  assert.equal(exportedSentences(without, answers).items.length, 2, 'an entry without a list rests on every answer of its questions');
});

test('AB3: the validation names what is wrong with a sentence, and the graph project saves the file', () => {
  const { graph, earlier, a } = make();
  const { data } = build(graph, { sentences: [] });
  const errors = (s) => validateOrcaImport({ ...data, sentences: [s] }).filter((e) => e.includes('sentence'));
  const good = { section: 'new_angles', text: 'x', questions: [earlier.id] };
  assert.deepEqual(errors(good), []);
  assert.match(errors({ ...good, section: 'other' })[0], /section must be one of/);
  assert.match(errors({ ...good, text: '  ' })[0], /1–400 characters/);
  assert.match(errors({ ...good, text: 'x'.repeat(401) })[0], /1–400 characters/);
  assert.match(errors({ ...good, questions: [] })[0], /1–3 question ids/);
  assert.match(errors({ ...good, questions: [earlier.id, earlier.id] })[0], /more than once/);
  assert.match(errors({ ...good, questions: ['c99'] })[0], /not a question in the file/);
  assert.match(errors({ ...good, questions: [a] })[0], /no answer in the file/);
  assert.match(validateOrcaImport({ ...data, sentences: 'x' })[0], /array of at most 400/);
  assert.ok(PROJECT_FILES.includes('sentences.json'));
});

// --- Inside an update -----------------------------------------------------------------------

// A finished graph with one paper, and a new one with three answers that the search finds.
function updatable({ laterWork = {} } = {}) {
  const dir = temp();
  let old;
  const { paths } = makeRun(dir, {
    build: (g) => {
      old = addClosed(g, { question: 'Do sparse dictionaries recover stable features in toy models?', parentIds: ['o3'], origin: 'extracted', rationale: 'r', relation: 'r', answers: [{ paper_id: 'arxiv-old', answer: 'Yes, always.', answer_type: 'direct', evidence_anchor: 'R1' }] }, { step: 'place' });
      g.papers = [{ id: 'arxiv-old', title: 'The earlier paper', link: 'https://arxiv.org/abs/2501.09999', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [old], placed_seq: 1, late: false }];
    }
  });
  writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-old', arxiv_id: '2501.09999', title: 'The earlier paper', url: 'https://arxiv.org/abs/2501.09999', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-old.txt', char_count: 9000, processed: true }] });
  if (laterWork) writeJsonAtomic(paths.laterWork, laterWork);
  appendUsage(paths.usage, { step: 'place', model: 'x', cost: 9999 }); // past the lifetime limit
  return { dir, paths, old };
}
const paperEntry = (n) => ({ arxiv_id: `2506.1111${n}`, title: `New paper ${n}`, abstract: 'A method.', authors: ['N. Author'], published: `2026-06-0${n}`, primary_category: 'cs.LG', url: `https://arxiv.org/abs/2506.1111${n}` });
const searchFor = (entries) => ({
  searchPage: async (_q, { start = 0 } = {}) => ({ totalResults: entries.length, entries: start ? [] : entries }),
  request: async (url) => (url.includes('/html/') ? `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>` : '<feed></feed>'),
  requestBytes: async () => { throw new Error('no pdf needed'); }
});
function updateModel({ link = linkModel(), sentence, seen = [] } = {}) {
  const QUESTIONS = ['Do sparse dictionaries recover stable features in large models?', 'Is pruning cheap?', 'Does a probe find it?'];
  return async (cfg, prompt) => {
    const title = (prompt.match(/^# (.+)$/m) || [])[1] || '?';
    seen.push(title);
    if (/^Find relations|^Would the later/.test(title)) return link(cfg, prompt);
    if (/^Write what these|^Check a short/.test(title)) {
      if (sentence) return sentence(cfg, prompt);
      const cite = refs(prompt, /^id: (c\d+)$/gm).slice(0, 2);
      return sentenceModel({ write: () => ({ text: TEXT.replace('Several new', 'The new'), questions: cite }) })(cfg, prompt);
    }
    const answer = () => {
      if (/^Relevance screen/.test(title)) return { in_scope: true, reason: 'In scope.' };
      if (/^Stage 1/.test(title)) return { goal_link: 'none', stated_motivation: { statement: 'A method.', cites_seed_review: false }, stated_open_questions: [], questions: QUESTIONS.map((question, i) => ({ question, answer: `Only in part, in case ${'abc'[i]}.`, central: i === 0, answer_type: 'direct', evidence_anchor: `R${i}`, confidence: 'high', review_status: 'proposed' })) };
      if (/^Verify/.test(title)) return { verifications: [0, 1, 2].map((i) => ({ ref: `C${i}`, status: 'faithful' })) };
      if (/^Place/.test(title)) return { decisions: [0, 1, 2].map((i) => ({ ref: `C${i}`, decision: 'place_under', target_id: 'o2', relation: 'One part.', reason: 'Fits.' })) };
      if (/^Self-review/.test(title)) return { reviews: refs(prompt, /ref:\s*([A-Za-z]+\d+)/g).map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) };
      if (/^Goal note/.test(title)) return { ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] };
      if (/^Match raised/.test(title)) return { matches: [] };
      if (/^Split/.test(title)) return { intermediates: [] };
      if (/^Tag what/.test(title)) return { tags: refs(prompt, /^ref: (Q\d+)$/gm).map((ref) => ({ ref, objects: ['sparse dictionary'], criteria: ['stability across seeds, layers or models'] })) };
      throw new Error(`no stand-in for: ${title}`);
    };
    return { text: JSON.stringify(answer()), usage: { inputTokens: 5, outputTokens: 5 } };
  };
}
const update = (dir, { n = 1, logger = silent, ...model } = {}) =>
  updateRun({ dir, env: ENV, yes: true, client: searchFor(Array.from({ length: n }, (_, i) => paperEntry(i + 1))), webFetchImpl: async () => { throw new Error('no network'); }, callModelImpl: updateModel(model), now: AT, logger });
const reportOf = (dir, n) => readFileSync(updatePaths(dir, n).reportMd, 'utf8');

test('AB: an update looks for the links, writes the sentences and then exports, in this order and inside its own limit', async () => {
  const { dir, paths, old } = updatable();
  const seen = [];
  const r = await update(dir, { seen });
  assert.ok(r.exportId);
  const at = (t) => seen.findIndex((x) => x.startsWith(t));
  assert.ok(seen.lastIndexOf('Goal note') < at('Find relations') && at('Find relations') < at('Would the later') && at('Would the later') < at('Write what these'));
  const u = latestUpdate(dir);
  assert.equal(u.later_work.finished && u.sentences.finished, true);
  assert.ok(u.later_work.keys.length >= 1 && u.later_work.keys.every((k) => k.startsWith(`${old}|`)));
  assert.ok(u.cost_by_step['later-work'] > 0 && u.cost_by_step.sentences > 0);
  const data = json(paths.orcaImport);
  assert.ok(data.answers.some((a) => a.bears_on) && data.sentences.length === 1);
  const report = reportOf(dir, 1);
  assert.match(report, /## Later work that changes an earlier answer[\s\S]*shown: \d+; held back: 0\.\n- The later test finds/);
  assert.match(report, /- new_questions: The new results point the same way/);
});

test('AB: the report shows at most five links in full', () => {
  const { dir, paths, old, fresh } = linkRun({ n: 7 });
  const g = readGraph(dir);
  old.forEach((id, i) => linkRelation(g, id, fresh[i], 'qualifies', 'A sentence.'));
  writeJsonAtomic(paths.graph, g);
  const pairs = laterWorkPairs(g, (id) => g.papers.find((p) => p.id === id).published);
  writeJsonAtomic(paths.laterWork, Object.fromEntries(pairs.map((p, i) => [p.key, { hash: p.hash, show: i > 0, text: `Link ${i}.`, why: 'w' }])));
  const text = laterWorkReportLines({ keys: pairs.map((p) => p.key), examined: 9, finished: true }, dir).join('\n');
  assert.match(text, /Links read: 7; shown: 6; held back: 1/);
  assert.equal((text.match(/^- Link \d\.$/gm) || []).length, 5);
  assert.match(text, /And 1 more/);
});

test('AB: without later_work.json an update does not look, and one line says so', async () => {
  const { dir, paths } = updatable({ laterWork: null });
  const seen = [];
  const log = capture();
  await update(dir, { seen, logger: log });
  assert.ok(!seen.some((t) => t.startsWith('Find relations')));
  assert.ok(!existsSync(paths.laterWork));
  assert.equal((log.text().match(/No later_work\.json yet/g) || []).length, 1);
  assert.match(reportOf(dir, 1), /Not looked for: this graph has no later_work\.json yet/);
});

test('AB: a failed step never stops an update, and the next update does what is missing', async () => {
  const { dir, paths } = updatable();
  const broken = async () => { throw new Error('the line was cut'); };
  const r = await update(dir, { link: broken, sentence: broken });
  assert.ok(r.exportId, 'the export was written');
  assert.equal(latestUpdate(dir).status, 'complete');
  assert.match(reportOf(dir, 1), /The step failed \(the line was cut\); the next update tries again/);
  assert.deepEqual(json(paths.laterWork), {});
  assert.ok(json(paths.sentences).every((s) => s.none));

  await update(dir, { n: 2 });
  assert.equal(latestUpdate(dir).number, 2);
  assert.ok(Object.keys(json(paths.laterWork)).some((k) => readGraph(dir).nodes.find((n) => n.id === k.split('|')[1]).answers[0].paper_id === 'arxiv-2506.11111'), 'the first paper was made up for');
  assert.deepEqual(json(paths.sentences).filter((s) => s.text).map((s) => s.update), [2, 1]);
});

test('AB: an update that reaches its limit in these steps still writes its export', async () => {
  const { dir, paths } = updatable();
  const link = linkModel();
  // The finding call uses the whole limit up.
  const costly = async (cfg, prompt) => ({ ...(await link(cfg, prompt)), usage: { inputTokens: 1e9, outputTokens: 1 } });
  const r = await update(dir, { link: costly });
  assert.ok(r.exportId);
  const u = latestUpdate(dir);
  assert.deepEqual([u.status, u.later_work.finished, u.sentences.finished], ['complete', false, false]);
  assert.match(reportOf(dir, 1), /did not finish; the next update goes on from here[\s\S]*did not finish; the next update writes what is missing/);
  assert.ok(existsSync(paths.orcaImport));
});

// --- From the review ------------------------------------------------------------------

test('AB: a model such as ViT-B/32 or GPT-2 is no paper called "B" and no unknown number', () => {
  const side = (question, answer) => ({ node: { question }, answer: { answer } });
  const p = { earlier: side('Does it hold in GPT-2?', 'Yes, always.'), later: side('And in CLIP ViT-B/32?', 'No.') };
  for (const ok of [
    'In CLIP ViT-B/32 it does not hold, so the earlier result may be one of GPT-2 alone.',
    'A test on another model finds the opposite, so the earlier result may not be general.',
    'A later measure finds the opposite, so the earlier result may not be general.'
  ]) assert.equal(linkTextProblem(ok, p), null, ok);
  for (const bad of [
    'B finds the opposite, so the earlier result may not be general.',
    'A finds that it holds, and the later result limits this to one model.',
    'The result of A holds only in one model, as the later answer shows.'
  ]) assert.match(linkTextProblem(bad, p), /"A" or "B"/, bad);
  assert.match(linkTextProblem('In 7 of the models it does not hold, so the earlier result is not general.', p), /number 7/);
  const entries = [{ id: 'c1', question: 'Does it hold in GPT-2?', answers: [{ id: 'c1:p', paper: 'p', text: 'Yes, in every layer.' }] }];
  assert.equal(sentenceProblem('In GPT-2 the effect is there in every layer that was looked at.', ['c1'], entries), null);
});

test('AB3: for a new angle the writer is told what is new, and of which question', async () => {
  const { dir, paths, ids } = sentenceRun({ n: 3 });
  writeJsonAtomic(paths.notes, { o2: { surprises: ids.slice(1).map((child) => ({ child, outcome: 'new_aspect', aspect: `The side of ${child}.` })) } });
  const calls = [];
  await sentencesRun({ dir, env: ENV, yes: true, logger: silent, callModelImpl: sentenceModel({ write: () => ({ text: '', questions: [], why: 'Nothing.' }), calls }) });
  const of = readGraph(dir).nodes.find((n) => n.id === 'o2').question;
  const [angles, rest] = [calls.find((c) => c.prompt.includes('opened up a side')), calls.find((c) => c.prompt.includes('Every question that this update added'))];
  assert.ok(angles.prompt.includes(`new side: The side of ${ids[1]}.\n  of the question: ${of}`));
  assert.ok(!rest.prompt.includes('new side:'));
});
