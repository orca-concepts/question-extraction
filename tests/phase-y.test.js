// Phase Y tests: the new export fields (Y2), the measured tag group (Y4), dates
// (Y1), code links (Y3) and keeping them current in an update (Y5). No real API;
// network (arXiv/GitHub) is always mocked.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { runPaths, readGraph, readPapers, readCodeLinks } from '../src/runs.js';
import { createGraph, addOpen, addClosed, addGap, insertIntermediate, move } from '../src/graph.js';
import { initRun } from '../src/init.js';
import { makeRun } from './fixtures/run-fixtures.js';
import { updateRun } from '../src/update.js';
import { latestUpdate } from '../src/update-runs.js';
import {
  whereFor,
  namesFor,
  drawnFromFor,
  causeByNode,
  approachesFor,
  codeUrlFor,
  measuredFor,
  buildProvides,
  hashQuestion,
  cutAtWord,
  MEASURED_GROUP
} from '../src/export-fields.js';
import { validateGraph } from '../src/validate.js';
import { buildOrcaImport, validateOrcaImport } from '../src/export-orca.js';
import { normalizeCodeUrl, findCodeLinks, chooseCodeLink, checkExists, codeRun, CODE_RULE } from '../src/code-links.js';
import { needsArxivRedate, arxivRedate, corpusRedate } from '../src/corpus.js';

const silent = { log() {}, error() {} };

function temp(prefix = 'qx-y-') {
  const base = mkdtempSync(join(tmpdir(), prefix));
  return base;
}

// ---------------------------------------------------------------------------
// Y2. where, names, drawn_from, cause, approaches.
// ---------------------------------------------------------------------------

test('Y2 whereFor: trims, collapses line breaks, caps at 200, drops empty', () => {
  assert.equal(whereFor({ evidence_anchor: '  Section 5.1,\n Table 4  ' }), 'Section 5.1, Table 4');
  assert.equal(whereFor({ evidence_anchor: '' }), undefined);
  assert.equal(whereFor({}), undefined);
  const long = 'x'.repeat(250);
  assert.equal(whereFor({ evidence_anchor: long }).length, 200);
});

test('Y2 namesFor: text only when unresolved, url+title when exactly one other paper', () => {
  const papers = [
    { id: 'arxiv-self', title: 'Self', link: 'https://arxiv.org/abs/self' },
    { id: 'arxiv-2409.14507', title: 'A is for Absorption', link: 'https://arxiv.org/abs/2409.14507' }
  ];
  // A dispute that names no resolvable work: text only.
  const d = namesFor({ stage1Question: { disputes: 'Earlier work (Braun et al., 2024) found X.' }, answerType: 'dispute', paperId: 'arxiv-self', papers });
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, 'disputes');
  assert.ok(d[0].url === undefined && d[0].title === undefined);
  // A replication naming a single other paper by arXiv id: url and title added.
  const r = namesFor({ stage1Question: { replicates: 'Repeats 2409.14507 exactly.' }, answerType: 'replication', paperId: 'arxiv-self', papers });
  assert.equal(r[0].kind, 'replicates');
  assert.equal(r[0].url, 'https://arxiv.org/abs/2409.14507');
  assert.equal(r[0].title, 'A is for Absorption');
  // A paper that names only itself resolves to nothing: no url.
  const self = namesFor({ stage1Question: { disputes: 'see 2409.14507' }, answerType: 'dispute', paperId: 'arxiv-2409.14507', papers });
  assert.equal(self[0].url, undefined);
  // A direct answer, or no disputes/replicates: undefined.
  assert.equal(namesFor({ stage1Question: { disputes: 'x' }, answerType: 'direct', paperId: 'p', papers }), undefined);
  assert.equal(namesFor({ stage1Question: {}, answerType: 'dispute', paperId: 'p', papers }), undefined);
});

test('Y2 drawnFromFor: generated only, other-file ids, deduped, self excluded, capped at 20', () => {
  const exported = new Set(['o1', 'o2', 'c3']);
  const node = { id: 'o9', origin: 'generated', grounds: ['o1', 'o9', 'o2', 'o1', 'missing', 'c3'] };
  assert.deepEqual(drawnFromFor(node, exported), ['o1', 'o2', 'c3']);
  assert.equal(drawnFromFor({ id: 'o9', origin: 'extracted', grounds: ['o1'] }, exported), undefined);
  assert.equal(drawnFromFor({ id: 'o9', origin: 'generated', grounds: ['o9'] }, exported), undefined);
  const many = { id: 'o9', origin: 'generated', grounds: Array.from({ length: 30 }, (_, i) => `o${i}`) };
  const big = new Set(many.grounds);
  assert.equal(drawnFromFor(many, big).length, 20);
});

test('Y2 causeByNode: step mapping, insert_intermediate new question only, last wins', () => {
  const g = createGraph({ name: 'd', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'root?', origin: 'seed_review', rationale: 'r' }, { step: 'seed' }); // seed -> tidy_up
  const c1 = addClosed(g, { question: 'a closed under the root?', parentIds: [o1], answers: [{ paper_id: 'p', answer: 'x', answer_type: 'direct', evidence_anchor: 'e' }], origin: 'extracted', rationale: 'r' }, { step: 'place' }); // place -> new_work
  const c2 = addClosed(g, { question: 'another closed under the root?', parentIds: [o1], answers: [{ paper_id: 'p', answer: 'y', answer_type: 'direct', evidence_anchor: 'e' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  const inter = insertIntermediate(g, { question: 'an intermediate grouping two children?', parentId: o1, childIds: [c1, c2], rationale: 'r' }, { step: 'split' }); // split -> tidy_up, new question only
  const causes = causeByNode(g);
  assert.equal(causes.get(o1), 'tidy_up'); // seed
  assert.equal(causes.get(inter), 'tidy_up'); // split, the new intermediate
  assert.equal(causes.get(c1), 'new_work'); // its add_closed (place); the insert_intermediate move does not count for it
  // A later move overrides the earlier add.
  move(g, c1, [inter], { step: 'consolidate', reason: 'tidied' });
  assert.equal(causeByNode(g).get(c1), 'tidy_up');
});

test('Y2 approachesFor: normal, held, gone children, fewer-than-two, too-long cut and warned', () => {
  const kids = new Set(['c1', 'c2', 'c3', 'c4']);
  const isChild = (id) => kids.has(id);
  const entry = {
    rivals: true,
    kind: 'approaches',
    choice: 'Which training signal the papers here use.',
    approaches: [
      { id: 'a1', name: 'First', description: 'The first line of work here.', children: ['c1', 'c2'] },
      { id: 'a2', name: 'Second', description: 'The second line of work here.', children: ['c3', 'c4'] }
    ]
  };
  const ok = approachesFor(entry, isChild);
  assert.equal(ok.approaches.items.length, 2);
  assert.deepEqual(ok.approaches.items[0].questions, ['c1', 'c2']);
  assert.equal(ok.warnings.length, 0);

  // held: not exported at all.
  assert.equal(approachesFor({ ...entry, held: 'kept back after review' }, isChild).approaches, undefined);
  // rivals false: not exported.
  assert.equal(approachesFor({ rivals: false, why: 'no rivals' }, isChild).approaches, undefined);

  // Children gone: an approach left with none is dropped; if under two remain, none.
  const gone = approachesFor({ ...entry, approaches: [{ id: 'a1', name: 'First', description: 'd here now.', children: ['c1'] }, { id: 'a2', name: 'Second', description: 'gone here.', children: ['x9', 'x8'] }] }, isChild);
  assert.equal(gone.approaches, undefined); // a2 emptied -> only one approach -> none

  // Too-long choice/name/description are cut at a word and warned.
  const longName = 'Name ' + 'word '.repeat(20);
  const longDesc = 'Desc ' + 'word '.repeat(60);
  const longChoice = 'Choice ' + 'word '.repeat(60);
  const cut = approachesFor({ rivals: true, kind: 'approaches', choice: longChoice, approaches: [
    { id: 'a1', name: longName, description: 'The first line here.', children: ['c1', 'c2'] },
    { id: 'a2', name: 'Second', description: longDesc, children: ['c3', 'c4'] }
  ] }, isChild);
  assert.ok(cut.approaches.choice.length <= 160);
  assert.ok(cut.approaches.items[0].name.length <= 50);
  assert.ok(cut.approaches.items[1].description.length <= 160);
  assert.ok(cut.warnings.length >= 3);
});

test('Y2 buildProvides gates approaches and code_url on their files', () => {
  assert.deepEqual(buildProvides({}), ['where', 'names', 'drawn_from']);
  assert.deepEqual(buildProvides({ hasApproaches: true }), ['where', 'names', 'drawn_from', 'approaches']);
  assert.deepEqual(buildProvides({ hasApproaches: true, hasCodeLinks: true }), ['where', 'names', 'drawn_from', 'approaches', 'code_url']);
});

test('Y2 cutAtWord cuts at a word boundary with no ellipsis', () => {
  assert.equal(cutAtWord('one two three', 7), 'one two');
  assert.equal(cutAtWord('short', 20), 'short');
});

// ---------------------------------------------------------------------------
// Y4. measured.
// ---------------------------------------------------------------------------

test('Y4 measuredFor maps criteria, drops other, ignores a stale hash', () => {
  const node = { id: 'c1', question: 'Q?' };
  const ct = { c1: { hash: hashQuestion('Q?'), objects: [], criteria: ['interpretability or monosemanticity', 'other', 'causal effect', 'sparsity'] } };
  assert.deepEqual(measuredFor(node, ct), ['interpretability', 'causal', 'sparsity']);
  // A stale hash (the wording changed) yields nothing.
  assert.deepEqual(measuredFor({ id: 'c1', question: 'Changed?' }, ct), []);
  assert.deepEqual(measuredFor(node, {}), []);
});

test('Y4 MEASURED_GROUP has the right shape', () => {
  assert.equal(MEASURED_GROUP.key, 'measured');
  assert.equal(MEASURED_GROUP.name, 'What was measured');
  assert.equal(MEASURED_GROUP.applies_to, 'question');
  assert.equal(MEASURED_GROUP.multi, true);
  assert.equal(MEASURED_GROUP.show_on_cards, false);
  assert.equal(MEASURED_GROUP.values.length, 11);
});

// ---------------------------------------------------------------------------
// Y3. code links.
// ---------------------------------------------------------------------------

test('Y3 normalizeCodeUrl: hosts, owner/repo, .git and trailing dot trimmed, others rejected', () => {
  assert.equal(normalizeCodeUrl('https://github.com/openai/sparse_autoencoder'), 'https://github.com/openai/sparse_autoencoder');
  assert.equal(normalizeCodeUrl('http://www.github.com/a/b/tree/main/x'), 'https://github.com/a/b');
  assert.equal(normalizeCodeUrl('https://github.com/a/b.git'), 'https://github.com/a/b');
  assert.equal(normalizeCodeUrl('https://github.com/a/b.'), 'https://github.com/a/b');
  assert.equal(normalizeCodeUrl('https://gitlab.com/a/b'), 'https://gitlab.com/a/b');
  assert.equal(normalizeCodeUrl('https://bitbucket.org/a/b'), 'https://bitbucket.org/a/b');
  assert.equal(normalizeCodeUrl('https://huggingface.co/a/b'), null);
  assert.equal(normalizeCodeUrl('https://anonymous.4open.science/r/abc'), null);
  assert.equal(normalizeCodeUrl('https://github.com/justowner'), null);
});

test('Y3 chooseCodeLink: library-only is not taken; a code word before, or the first 5%, counts; the first counting link wins', () => {
  // A library used (no code word within 110 chars before, not in the first 5%).
  const lib = 'x'.repeat(500) + ' provided in the dictionary_learning library https://github.com/saprmarks/dictionary_learning which we use.';
  assert.equal(chooseCodeLink(lib).taken, null);
  // A code word just before it counts.
  const own = 'x'.repeat(500) + ' Our code is available at https://github.com/me/mine and more.';
  assert.equal(chooseCodeLink(own).taken.url, 'https://github.com/me/mine');
  // A link in the first 5% of the text counts even without a word.
  const head = 'See https://github.com/me/early ' + 'y'.repeat(2000);
  assert.equal(chooseCodeLink(head).taken.url, 'https://github.com/me/early');
  // Two links: the first that counts is taken (the library one is skipped).
  const two = 'x'.repeat(400) + ' uses https://github.com/lib/used as a base; our code: https://github.com/me/ours.';
  assert.equal(chooseCodeLink(two).taken.url, 'https://github.com/me/ours');
});

test('Y3 chooseCodeLink: code the paper built on is not taken, even beside a code word or in the first 5%', () => {
  const openai = 'x'.repeat(4000) + ' We train all dictionaries based on the implementation of OpenAI https://github.com/openai/sparse_autoencoder with small changes.';
  assert.equal(chooseCodeLink(openai).taken, null);
  const adapted = 'Our code is adapted from https://github.com/other/theirs . ' + 'x'.repeat(4000) + ' Our code is available at https://github.com/me/ours .';
  assert.equal(chooseCodeLink(adapted).taken.url, 'https://github.com/me/ours');
  const mine = 'x'.repeat(4000) + ' An implementation of our method is available at https://github.com/me/method .';
  assert.equal(chooseCodeLink(mine).taken.url, 'https://github.com/me/method');
});

test('Y3 chooseCodeLink: work the paper only used is not taken (the five real cases)', () => {
  const pad = 'x'.repeat(4000);
  for (const before of [
    'we use the default hyperparameter values provided in the code repository. 5 5 5 ',
    'Our implementation extends the dictionary learning codebase from Marks et al. [2024b] 1 1 1 ',
    'We trained TopK Sparse Autoencoders (SAEs) from the EleutherAI/sparsify GitHub repository ( ',
    'UCI Machine Learning Repository [29–32]. The dSprites dataset is publicly available at ',
    'the released setup and implementation, 5 5 5 We follow the released ICA baseline at '
  ]) {
    assert.equal(chooseCodeLink(`${pad} ${before}https://github.com/other/theirs . ${pad}`).taken, null, before);
  }
  const own = `${pad} Code and the dataset recipe are released at https://github.com/me/ours . ${pad}`;
  assert.equal(chooseCodeLink(own).taken.url, 'https://github.com/me/ours');
});

test('Y3 codeRun: a record of an older rule is looked at again, without asking about the same link twice', async () => {
  const dir = codeRunDir([
    { id: 'arxiv-own', text: 'x'.repeat(400) + ' Our code is released at https://github.com/me/mine for review.' },
    { id: 'arxiv-used', text: 'x'.repeat(400) + ' the default values provided in the code repository. 5 https://github.com/other/theirs We observe.' }
  ]);
  const now = () => new Date('2026-12-31');
  await codeRun({ dir, fetchImpl: async () => ({ status: 200 }), now, logger: silent });
  const p = join(dir, 'code_links.json');
  const store = readCodeLinks(dir);
  delete store['arxiv-own'].rule;
  delete store['arxiv-used'].rule;
  store['arxiv-used'] = { ...store['arxiv-used'], url: 'https://github.com/other/theirs', status: 200, dead: false, recheck: false };
  writeFileSync(p, JSON.stringify(store));
  let asked = 0;
  const res = await codeRun({ dir, fetchImpl: async () => { asked += 1; return { status: 200 }; }, now, logger: silent });
  const after = readCodeLinks(dir);
  assert.equal(res.looked, 2);
  assert.equal(asked, 0);
  assert.equal(after['arxiv-own'].url, 'https://github.com/me/mine');
  assert.equal(after['arxiv-own'].status, 200);
  assert.equal(after['arxiv-used'].url, null);
  assert.equal(after['arxiv-own'].rule, CODE_RULE);
});

test('Y3 checkExists: 404/410 dead, 200 live, other trouble and network errors ask again', async () => {
  const ok = await checkExists('https://github.com/a/b', async () => ({ status: 200 }));
  assert.deepEqual([ok.dead, ok.recheck], [false, false]);
  const gone = await checkExists('https://github.com/a/b', async () => ({ status: 404 }));
  assert.deepEqual([gone.dead, gone.recheck], [true, false]);
  const gone410 = await checkExists('https://github.com/a/b', async () => ({ status: 410 }));
  assert.equal(gone410.dead, true);
  const err500 = await checkExists('https://github.com/a/b', async () => ({ status: 500 }));
  assert.deepEqual([err500.dead, err500.recheck], [false, true]);
  const neterr = await checkExists('https://github.com/a/b', async () => { throw new Error('ECONNRESET'); });
  assert.deepEqual([neterr.dead, neterr.recheck], [false, true]);
});

// A minimal run dir with a graph, papers.json and cache texts, for codeRun.
function codeRunDir(papersWithText) {
  const dir = join(temp('qx-ycode-'), 'run');
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  mkdirSync(paths.cacheDir, { recursive: true });
  const graph = createGraph({ name: 'run', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  graph.papers = papersWithText.map((p) => ({ id: p.id, title: p.id, link: `https://arxiv.org/abs/${p.id}`, published: '2025-01-01', screen: 'in_scope', processed: true }));
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: papersWithText.map((p) => ({ id: p.id, title: p.id, published: '2025-01-01', screen: 'in_scope', processed: true })) });
  for (const p of papersWithText) writeFileSync(join(paths.cacheDir, `${p.id}.txt`), p.text);
  return dir;
}

test('Y3 codeRun: takes an own link, keeps a 404 out of the export, never an anonymous copy, skips unchanged text', async () => {
  const dir = codeRunDir([
    { id: 'arxiv-own', text: 'x'.repeat(400) + ' Our code is released at https://github.com/me/mine for review.' },
    { id: 'arxiv-lib', text: 'x'.repeat(400) + ' built on the dictionary_learning https://github.com/saprmarks/dictionary_learning base.' },
    { id: 'arxiv-dead', text: 'x'.repeat(400) + ' code available: https://github.com/me/gone here.' },
    { id: 'arxiv-anon', text: 'Our code: https://anonymous.4open.science/r/secret-1234 (anonymous).' }
  ]);
  const fetchImpl = async (url) => ({ status: url.includes('/me/gone') ? 404 : 200 });
  const res = await codeRun({ dir, fetchImpl, now: () => new Date('2026-12-31'), logger: silent });
  const store = readCodeLinks(dir);
  assert.equal(store['arxiv-own'].url, 'https://github.com/me/mine');
  assert.equal(store['arxiv-own'].dead, false);
  assert.equal(codeUrlFor('arxiv-own', store), 'https://github.com/me/mine'); // exported
  assert.equal(store['arxiv-lib'].url, null); // library only -> not taken
  assert.equal(store['arxiv-dead'].dead, true);
  assert.equal(codeUrlFor('arxiv-dead', store), undefined); // dead -> not exported
  assert.equal(store['arxiv-anon'].url, null); // anonymous copy -> never a code link
  assert.ok(res.taken >= 1 && res.dead >= 1);

  // A second run over unchanged text looks at nothing.
  const res2 = await codeRun({ dir, fetchImpl, now: () => new Date('2026-12-31'), logger: silent });
  assert.equal(res2.looked, 0);
});

// ---------------------------------------------------------------------------
// Y1. dates.
// ---------------------------------------------------------------------------

test('Y1 needsArxivRedate: later month qualifies; same or earlier, already-sourced, non-arXiv do not', () => {
  assert.equal(needsArxivRedate({ arxiv_id: '2406.04093', published: '2025-05-01' }), true); // conference, much later
  assert.equal(needsArxivRedate({ arxiv_id: '2406.04093', published: '2024-06-15' }), false); // same month
  assert.equal(needsArxivRedate({ arxiv_id: '2406.04093', published: '2024-05-31' }), false); // the month before
  assert.equal(needsArxivRedate({ arxiv_id: '2406.04093', published: '2025-05-01', published_source: '2025-05-01' }), false); // already sourced
  assert.equal(needsArxivRedate({ published: '2025-05-01' }), false); // no arxiv id
});

// A fake arXiv client that serves an id_list feed with a given published date.
function fakeArxivForRedate(publishedById) {
  return {
    async request(url) {
      const m = /id_list=([^&]+)/.exec(url);
      const ids = m ? decodeURIComponent(m[1]).split(',') : [];
      const entries = ids
        .map((id) => {
          const pub = publishedById[id];
          if (!pub) return '';
          return `<entry><id>http://arxiv.org/abs/${id}</id><title>T</title><summary>s</summary><published>${pub}T00:00:00Z</published><author><name>A</name></author></entry>`;
        })
        .join('');
      return `<feed>${entries}</feed>`;
    }
  };
}

test('Y1 arxivRedate moves the old date to published_source and names the unanswered', async () => {
  const records = [
    { id: 'arxiv-2406.04093', arxiv_id: '2406.04093', published: '2025-05-01' }, // conference date -> redate
    { id: 'arxiv-2501.00001', arxiv_id: '2501.00001', published: '2025-01-10' }, // fine, untouched
    { id: 'arxiv-2407.00002', arxiv_id: '2407.00002', published: '2025-03-01' } // qualifies but arXiv has no answer
  ];
  const client = fakeArxivForRedate({ '2406.04093': '2024-06-10' });
  const res = await arxivRedate({ records, client, logger: silent });
  assert.equal(res.changed.length, 1);
  assert.deepEqual(res.changed[0], { id: 'arxiv-2406.04093', from: '2025-05-01', to: '2024-06-10' });
  assert.equal(records[0].published, '2024-06-10');
  assert.equal(records[0].published_source, '2025-05-01');
  assert.deepEqual(res.missing, ['arxiv-2407.00002']);
  assert.equal(records[1].published, '2025-01-10'); // untouched
  assert.equal(records[2].published, '2025-03-01'); // unanswered, unchanged
});

test('Y1 corpusRedate writes the corrected date into papers.json and graph.json', async () => {
  const dir = join(temp('qx-yredate-'), 'run');
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-2406.04093', arxiv_id: '2406.04093', title: 'T', published: '2025-05-01', screen: 'in_scope', processed: true }] });
  const graph = createGraph({ name: 'run', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  graph.papers = [{ id: 'arxiv-2406.04093', title: 'T', link: 'l', published: '2025-05-01', screen: 'in_scope', processed: true, closed_question_ids: [] }];
  writeJsonAtomic(paths.graph, graph);
  const client = fakeArxivForRedate({ '2406.04093': '2024-06-10' });
  const res = await corpusRedate({ dir, client, logger: silent });
  assert.equal(res.changed.length, 1);
  assert.equal(readPapers(dir).papers[0].published, '2024-06-10');
  assert.equal(readPapers(dir).papers[0].published_source, '2025-05-01');
  const gp = readGraph(dir).papers[0];
  assert.equal(gp.published, '2024-06-10');
  assert.equal(gp.published_source, '2025-05-01');
  // The graph must stay one that papers can be added to (January 1, 2027: it did not).
  assert.deepEqual(validateGraph(readGraph(dir)).errors || [], []);
});

test('update and consolidate refuse a graph that breaks its own rules before anything is spent', async () => {
  const dir = join(temp('qx-ybad-'), 'run');
  runWithFullGoal(dir);
  const g = readGraph(dir);
  g.papers[0].not_a_field = 1;
  writeJsonAtomic(runPaths(dir).graph, g);
  let calls = 0;
  const callModelImpl = async () => { calls += 1; throw new Error('no model call expected'); };
  await assert.rejects(updateRun({ dir, env: ENV, yes: true, client: combinedClient([NORMAL_ENTRY], {}), callModelImpl, now: AT, logger: silent }), /not valid, so nothing was started/);
  assert.equal(calls, 0);
  assert.equal(existsSync(join(dir, 'updates', '001', 'update.json')), false);
});

test('Y5 an approach keeps its color by its name when the model does not say which one it was, and the cost counts for the update', async () => {
  const dir = join(temp('qx-ycolor-'), 'run');
  const before = { o2: { source_hash: 'old', model: 'm', prompt_version: '0.3', rivals: true, kind: 'approaches', choice: 'x', approaches: [
    { id: 'a3', name: 'Second line of  work', description: 'd', children: [] },
    { id: 'a7', name: 'First Line of work', description: 'd', children: [] }
  ], shared: [], other: [], other_choice: null, id_seq: 7 } };
  runWithFullGoal(dir, { approachesFile: JSON.stringify(before) });
  await updateRun({ dir, env: ENV, yes: true, client: combinedClient([NORMAL_ENTRY], {}), webFetchImpl: async () => ({ status: 200 }), callModelImpl: y5Model(), now: AT, logger: silent });
  const o2 = JSON.parse(readFileSync(runPaths(dir).approaches, 'utf8')).o2;
  const idOf = Object.fromEntries(o2.approaches.map((a) => [a.name, a.id]));
  assert.deepEqual(idOf, { 'First line of work': 'a7', 'Second line of work': 'a3' });
  const lines = readFileSync(runPaths(dir).usage, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.step === 'approaches');
  assert.ok(lines.length >= 1 && lines.every((l) => l.update === 1), 'the cost is counted for update 1');
});

test('a paper placed only on a rerun is still compared with the earlier open questions', async () => {
  const dir = join(temp('qx-yretry-'), 'run');
  runWithFullGoal(dir);
  const model = y5Model();
  let refusePlacement = true;
  const callModelImpl = async (config, prompt) => {
    if (refusePlacement && prompt.includes('# Place')) return { text: 'not json', usage: { inputTokens: 1, outputTokens: 1 } };
    return model(config, prompt);
  };
  const run = () => updateRun({ dir, env: ENV, yes: true, client: combinedClient([NORMAL_ENTRY], {}), webFetchImpl: async () => ({ status: 200 }), callModelImpl, now: AT, logger: silent });
  const rec = () => JSON.parse(readFileSync(join(dir, 'updates', '001', 'update.json'), 'utf8'));
  await run();
  // Put the record back to the state of a run that broke off after the comparison.
  const done = join(dir, 'updates', '001', 'match_done.json');
  writeJsonAtomic(done, ['o-compared-with-nothing']);
  writeJsonAtomic(join(dir, 'updates', '001', 'update.json'), { ...rec(), status: 'open', finished: null });
  refusePlacement = false;
  const res = await run();
  assert.equal(res.added, 1);
  assert.ok(rec().matched_node_ids.length >= 1, 'the new questions are noted');
  const after = existsSync(done) ? JSON.parse(readFileSync(done, 'utf8')) : [];
  assert.ok(!after.includes('o-compared-with-nothing'), 'the old list was dropped');
});

// ---------------------------------------------------------------------------
// buildOrcaImport: a run without the new files exports as before apart from the
// new fields and provides; held and gone approaches.
// ---------------------------------------------------------------------------

function smallGraph() {
  const g = createGraph({ name: 'demo', field: 'f', seed_review: { id: 'i', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'ok' };
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', review }, { step: 'seed' });
  for (let i = 0; i < 4; i += 1) {
    addClosed(g, { question: `Does method ${i} recover features?`, parentIds: [o2], answers: [{ paper_id: 'arxiv-aa', answer: 'Yes.', answer_type: 'direct', evidence_anchor: `Section ${i}` }], origin: 'extracted', rationale: 'leaf', relation: 'r' }, { step: 'place' });
  }
  g.papers.push({ id: 'arxiv-aa', title: 'Paper AA', link: 'https://arxiv.org/abs/2409.14507', published: '2024-09-01', screen: 'in_scope', processed: true });
  return g;
}
const PAPERS_AA = [{ id: 'arxiv-aa', arxiv_id: '2409.14507', title: 'Paper AA', url: 'https://arxiv.org/abs/2409.14507', published: '2024-09-01' }];

test('buildOrcaImport without the new files: provides has only the always-on kinds, no approaches/code_url on items, but cause/where are present', () => {
  const { data, counts } = buildOrcaImport({ graph: smallGraph(), papers: PAPERS_AA, version: '0.9', generatedOn: '2026-12-31' });
  assert.deepEqual(data.provides, ['where', 'names', 'drawn_from']);
  assert.ok(!data.questions.some((q) => q.approaches));
  assert.ok(!data.answers.some((a) => a.code_url));
  assert.ok(data.answers.every((a) => a.where)); // every answer has an evidence anchor here
  assert.ok(data.questions.every((q) => q.cause)); // cause always applied
  assert.equal(validateOrcaImport(data).length, 0);
  assert.equal(counts.cause.new_work + counts.cause.tidy_up, data.questions.length);
});

test('buildOrcaImport with approaches.json: a held page is not exported; a current page is, with its stored ids', () => {
  const g = smallGraph();
  const o2 = g.nodes.find((n) => n.question === 'How can activations be decomposed?').id;
  const kids = g.nodes.filter((n) => n.kind === 'closed').map((n) => n.id);
  const approaches = {
    [o2]: {
      rivals: true,
      kind: 'approaches',
      choice: 'Which way the papers here recover features.',
      approaches: [
        { id: 'a3', name: 'One way', description: 'The first way here.', children: kids.slice(0, 2) },
        { id: 'a7', name: 'Another way', description: 'The second way here.', children: kids.slice(2) }
      ]
    }
  };
  const { data } = buildOrcaImport({ graph: g, papers: PAPERS_AA, version: '0.9', generatedOn: '2026-12-31', approaches });
  assert.deepEqual(data.provides, ['where', 'names', 'drawn_from', 'approaches']);
  const q = data.questions.find((x) => x.id === o2);
  assert.equal(q.approaches.items.length, 2);
  assert.deepEqual(q.approaches.items.map((i) => i.id), ['a3', 'a7']); // stored colours, not recomputed
  assert.equal(validateOrcaImport(data).length, 0);

  // Held: the page gets no approaches.
  const held = { [o2]: { ...approaches[o2], held: 'a person kept it back' } };
  const { data: data2 } = buildOrcaImport({ graph: g, papers: PAPERS_AA, version: '0.9', generatedOn: '2026-12-31', approaches: held });
  assert.equal(data2.questions.find((x) => x.id === o2).approaches, undefined);
});

test('validateOrcaImport rejects malformed new fields', () => {
  const base = buildOrcaImport({ graph: smallGraph(), papers: PAPERS_AA, version: '0.9', generatedOn: '2026-12-31' }).data;
  const bad = JSON.parse(JSON.stringify(base));
  bad.questions[0].cause = 'nonsense';
  bad.questions[0].drawn_from = [bad.questions[0].id]; // self-reference
  bad.answers[0].where = 'x'.repeat(201);
  bad.answers[0].code_url = 'ftp://x';
  bad.answers[0].names = [{ kind: 'other', text: '' }];
  const errs = validateOrcaImport(bad);
  assert.ok(errs.some((e) => /cause/.test(e)));
  assert.ok(errs.some((e) => /drawn_from/.test(e)));
  assert.ok(errs.some((e) => /where/.test(e)));
  assert.ok(errs.some((e) => /code_url/.test(e)));
  assert.ok(errs.some((e) => /names/.test(e)));
});

// ---------------------------------------------------------------------------
// Y5. Keeping the fields current in a whole qx update.
// ---------------------------------------------------------------------------

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const AT = () => new Date('2026-12-26T00:00:00Z');

// A combined fake client: search entries, an arXiv id_list feed for re-dating, and
// an HTML body per paper carrying the paper's own code link.
function combinedClient(entries, redatedPublished = {}) {
  return {
    async searchPage(q, { start = 0 } = {}) {
      return start > 0 ? { totalResults: entries.length, entries: [] } : { totalResults: entries.length, entries };
    },
    async request(url) {
      if (url.includes('/html/')) {
        const m = /\/html\/([^/?#]+)/.exec(url);
        const id = m ? m[1] : 'x';
        return `<html><body><main><p>${'word '.repeat(2000)} Our code is available at https://github.com/me/${id.replace(/\W/g, '')} for review. ${'word '.repeat(500)}</p></main></body></html>`;
      }
      const m = /id_list=([^&]+)/.exec(url);
      if (m) {
        const ids = decodeURIComponent(m[1]).split(',');
        const body = ids
          .map((id) => (redatedPublished[id] ? `<entry><id>http://arxiv.org/abs/${id}</id><title>T</title><summary>s</summary><published>${redatedPublished[id]}T00:00:00Z</published><author><name>A</name></author></entry>` : ''))
          .join('');
        return `<feed>${body}</feed>`;
      }
      return '<feed></feed>';
    },
    async requestBytes() { throw new Error('no pdf needed'); }
  };
}

// One model for every step an update runs, including the Phase Y5 compare-tags and
// approaches prompts.
function y5Model({ approaches } = {}) {
  return async (config, prompt) => {
    const usage = { inputTokens: 5, outputTokens: 5 };
    if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'a decomposition method' }), usage };
    if (prompt.includes('Stage 1 — Extract')) return { text: JSON.stringify({ goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false }, questions: [{ question: `Does method ${prompt.length % 97} recover sparse features well?`, answer: 'Yes.', central: true, answer_type: 'direct', evidence_anchor: 'Section 4', confidence: 'high', review_status: 'proposed' }], stated_open_questions: [] }), usage };
    if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
    if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'shows one route works', reason: 'a decomposition result' }] }), usage };
    if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
    if (prompt.includes('Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
    if (prompt.includes('# Self-review')) { const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]); return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage }; }
    if (prompt.includes('stage: compare-tags') || prompt.includes('comparison tag')) {
      const refs = [...prompt.matchAll(/ref:\s*(Q\d+)/g)].map((m) => m[1]);
      return { text: JSON.stringify({ tags: refs.map((ref) => ({ ref, objects: ['sparse autoencoder'], criteria: ['interpretability or monosemanticity'] })) }), usage };
    }
    if (prompt.includes('rival approaches among')) {
      if (approaches === 'none') return { text: JSON.stringify({ rivals: false, why: 'These children are complementary parts, not rival routes here.' }), usage };
      // Build a valid two-approach grouping from the children shown in the context.
      const ids = [...prompt.matchAll(/^- ([oc]\d+) \(/gm)].map((m) => m[1]);
      const half = Math.ceil(ids.length / 2);
      return { text: JSON.stringify({ rivals: true, kind: 'approaches', choice: 'Which line of work the papers here follow on the shared question.', approaches: [
        { name: 'First line of work', description: 'These papers follow one line of work on the shared question.', children: ids.slice(0, half) },
        { name: 'Second line of work', description: 'These papers follow another line of work on the shared question.', children: ids.slice(half) }
      ], shared: [], other: [], other_choice: null }), usage };
    }
    throw new Error('y5Model: unexpected prompt: ' + prompt.slice(0, 70).replace(/\n/g, ' '));
  };
}

// A finished run whose goal o2 already has `n` closed children from one paper, so it
// qualifies for approaches once the update adds more beneath it.
function runWithFullGoal(dir, { n = 4, approachesFile = '{}' } = {}) {
  makeRun(dir, {
    build: (g) => {
      const ids = [];
      for (let i = 0; i < n; i += 1) {
        ids.push(addClosed(g, { question: `Does existing method ${i} recover features?`, parentIds: ['o2'], answers: [{ paper_id: 'arxiv-existing', answer: 'Known.', answer_type: 'direct', evidence_anchor: `Section ${i}` }], origin: 'extracted', rationale: 'r' }, { step: 'place' }));
      }
      g.papers = [{ id: 'arxiv-existing', title: 'Existing paper', link: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: ids, placed_seq: 1, late: false }];
    }
  });
  writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'arxiv-existing', arxiv_id: '2501.09999', title: 'Existing paper', url: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-existing.txt', char_count: 9000, processed: true }] });
  if (approachesFile != null) writeFileAtomic(runPaths(dir).approaches, approachesFile);
}

const CONF_ENTRY = { arxiv_id: '2506.00002', title: 'A conference paper', abstract: 'x', authors: ['C. Author'], published: '2025-09-01', primary_category: 'cs.LG', url: 'https://arxiv.org/abs/2506.00002' };
const NORMAL_ENTRY = { arxiv_id: '2606.00003', title: 'A normal paper', abstract: 'x', authors: ['N. Author'], published: '2026-06-01', primary_category: 'cs.LG', url: 'https://arxiv.org/abs/2606.00003' };

test('Y5 a whole update adds two papers (one conference-dated) and ends with dates, code, measured tags and approaches', async () => {
  const dir = join(temp('qx-y5-'), 'run');
  runWithFullGoal(dir);
  const client = combinedClient([CONF_ENTRY, NORMAL_ENTRY], { '2506.00002': '2025-06-15' });
  const webFetchImpl = async () => ({ status: 200 }); // GitHub says the repos exist
  const res = await updateRun({ dir, env: ENV, yes: true, client, webFetchImpl, callModelImpl: y5Model(), now: AT, logger: silent });
  assert.equal(res.added, 2, 'both papers were added');

  // Y1: the conference paper's date was corrected everywhere, old date kept.
  const papers = readPapers(dir).papers;
  const conf = papers.find((p) => p.id === 'arxiv-2506.00002');
  assert.equal(conf.published, '2025-06-15');
  assert.equal(conf.published_source, '2025-09-01');
  const confGraph = readGraph(dir).papers.find((p) => p.id === 'arxiv-2506.00002');
  assert.equal(confGraph.published, '2025-06-15', 'graph.json carries the corrected date');

  // Y3: code links for the two added papers, exported.
  const codeLinks = readCodeLinks(dir);
  assert.ok(codeLinks['arxiv-2506.00002'] && codeLinks['arxiv-2506.00002'].url, 'a code link was found for the conference paper');
  assert.ok(codeLinks['arxiv-2606.00003'] && codeLinks['arxiv-2606.00003'].url);

  // Y4: compare tags for the new answered questions.
  const compareTags = JSON.parse(readFileSync(runPaths(dir).compareTags, 'utf8'));
  assert.ok(Object.keys(compareTags).length >= 2, 'the new questions were tagged');

  // Approaches: o2 qualifies (4 existing + 2 new children) and was examined.
  const approaches = JSON.parse(readFileSync(runPaths(dir).approaches, 'utf8'));
  assert.ok(approaches.o2 && approaches.o2.rivals === true, 'o2 got rival approaches');

  // The export carries the new kinds.
  const orca = JSON.parse(readFileSync(runPaths(dir).orcaImport, 'utf8'));
  assert.ok(orca.provides.includes('approaches') && orca.provides.includes('code_url'), 'provides lists approaches and code_url');
  assert.ok(orca.answers.some((a) => a.code_url), 'an answer carries code_url');
  assert.ok(orca.questions.some((q) => q.tags && q.tags.measured), 'a question carries a measured tag');
  assert.ok(orca.questions.some((q) => q.id === 'o2' && q.approaches), 'o2 carries approaches in the export');
  assert.equal(validateOrcaImport(orca).length, 0, 'the export is valid');

  // The report names the three steps.
  const report = readFileSync(join(dir, 'updates', '001', 'report.md'), 'utf8');
  assert.ok(/Keeping the new fields current/.test(report));
  assert.ok(/Code:/.test(report) && /What was measured/.test(report) && /Approaches:/.test(report));
});

test('Y5 the approaches step stops at the update budget and a rerun finishes it', async () => {
  // Two qualifying pages; approachesRun is the step the update runs, with the
  // update's remaining budget. A tiny limit stops it after one page; a larger one
  // finishes the rest, repeating nothing.
  const { approachesRun } = await import('../src/approaches.js');
  const dir = join(temp('qx-y5r-'), 'run');
  makeRun(dir, {
    build: (g) => {
      for (const goal of ['o2', 'o3']) for (let i = 0; i < 4; i += 1) {
        addClosed(g, { question: `Does ${goal} method ${i} recover features?`, parentIds: [goal], answers: [{ paper_id: 'arxiv-x', answer: 'Yes.', answer_type: 'direct', evidence_anchor: `S${i}` }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
      }
      g.papers = [{ id: 'arxiv-x', title: 'X', link: 'l', published: '2025-02-01', screen: 'in_scope', processed: true }];
    }
  });
  // Give the place model a price and make each call cost 1.0, so a $1 limit allows
  // exactly one page before the next is stopped.
  const paths = runPaths(dir);
  const config = JSON.parse(readFileSync(paths.config, 'utf8'));
  const placeModel = config.models.place;
  config.prices_usd_per_mtok = { ...(config.prices_usd_per_mtok || {}), [placeModel]: { input: 1, output: 0 } };
  writeJsonAtomic(paths.config, config);
  const model = async () => ({ text: JSON.stringify({ rivals: false, why: 'These are complementary parts, not rival routes here.' }), usage: { inputTokens: 1_000_000, outputTokens: 0 } });

  const first = await approachesRun({ dir, env: ENV, maxCost: 1, yes: true, interactive: false, callModelImpl: model, now: AT, logger: silent });
  assert.equal(first.examined, 1, 'stopped after one page at the $1 limit');
  assert.equal(first.stopped, true);

  const second = await approachesRun({ dir, env: ENV, maxCost: 10, yes: true, interactive: false, callModelImpl: model, now: AT, logger: silent });
  assert.equal(second.examined, 1, 'the rerun examined only the remaining page');
  assert.equal(second.stopped, false);
});
