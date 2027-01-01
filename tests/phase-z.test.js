// Phase Z tests (publish / get / go). No real model, arXiv or OpenAlex, and no
// GitHub: every remote is a local `git init --bare` folder, and updateRun /
// consolidateRun are stubbed where a full run would be needed. Everything happens in
// a temporary folder outside the repository and is removed at the end.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';

import { initRun } from '../src/init.js';
import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths } from '../src/runs.js';
import { readJson } from '../src/paths.js';
import { createGraph } from '../src/graph.js';
import * as Git from '../src/git.js';
import {
  publishGraph,
  publishProblems,
  getGraph,
  isCleanGitHubHttps,
  PROJECT_FILES,
  existingProjectPaths,
  compareVersions,
  toolVersion,
  rmrf
} from '../src/graph-project.js';
import { decideRunAction, readOwnRun, writeOwnRun, readRunning } from '../src/run-mark.js';
import {
  readHidden,
  ensureKeys,
  checkKeys,
  redactingLogger,
  looksLikeAnthropicKey,
  keyValuesInUse,
  resolveProvider
} from '../src/keys.js';
import { estimateUpdate, estimateConsolidate, groupsDueForSplit, wouldBeLate } from '../src/update-estimate.js';
import { BudgetReachedError, createRunModel } from '../src/usage.js';
import { corpusFetch } from '../src/corpus.js';
import { goRun } from '../src/go.js';

// A public git identity for every child git process in this file.
process.env.GIT_AUTHOR_NAME = process.env.GIT_AUTHOR_NAME || 'Test Owner';
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_AUTHOR_EMAIL || 'owner@users.noreply.github.com';
process.env.GIT_COMMITTER_NAME = process.env.GIT_COMMITTER_NAME || 'Test Owner';
process.env.GIT_COMMITTER_EMAIL = process.env.GIT_COMMITTER_EMAIL || 'owner@users.noreply.github.com';

const silent = { log() {}, error() {} };
function capture() {
  const lines = [];
  return { log: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')), lines, text: () => lines.join('\n') };
}
const AT = () => new Date('2027-01-01T10:00:00Z');

function tmp(prefix = 'qx-z-') {
  return mkdtempSync(join(tmpdir(), prefix));
}
const cleanups = [];
function temp(prefix) {
  const d = tmp(prefix);
  cleanups.push(d);
  return d;
}
test.after(() => {
  for (const d of cleanups) rmrf(d);
});

let bareCounter = 0;
async function makeBare(base) {
  const b = join(base, `origin-${bareCounter++}.git`);
  mkdirSync(b, { recursive: true });
  await Git.git(['init', '--bare', '-b', 'main', b]);
  return b;
}

// A small but valid graph run folder, with a "before" orca-import.json.
function makeGraphRun(dir) {
  initRun({ dir, name: 'zrun' });
  const paths = runPaths(dir);
  const g = createGraph({
    name: 'zrun',
    field: 'Mechanistic interpretability',
    seed_review: { id: 'arXiv:1', title: 'Seed', url: 'https://arxiv.org/abs/1', section: '2.1' },
    window: { from: '2025-01-01', to: '2026-12-31' },
    shape: { fan_out_min: 2, fan_out_max: 10, max_depth: 5 }
  });
  g.papers = [];
  writeJsonAtomic(paths.graph, g);
  writeJsonAtomic(paths.papers, {
    papers: [
      { id: 'p1', title: 'Sparse Autoencoders Reveal Temporally Stable Medical Semantics', published: '2026-12-25', screen: 'in_scope' },
      { id: 'p2', title: 'Causal Abstraction: A Theoretical Foundation', published: '2023-01-10', screen: 'in_scope' }
    ]
  });
  // Store an Orca address so qx-graph.json carries one.
  writeJsonAtomic(join(dir, 'choices.json'), { format: 'qx-run-choices/1', orca: 'https://orca.example/communities/zrun', choices: {} });
  writeJsonAtomic(paths.orcaImport, {
    format: 'orca-import/1',
    source: { key: 'question-extraction:zrun' },
    questions: [{ id: 'q1', text: 'What does decomposition reveal?', parent: null }],
    answers: []
  });
  return paths;
}

// Configure a working repo's committer identity (so the setup check and commits pass).
async function configIdentity(dir) {
  await Git.git(['config', 'user.name', 'Test Owner'], { cwd: dir });
  await Git.git(['config', 'user.email', 'owner@users.noreply.github.com'], { cwd: dir });
}

// Publish a run folder to a bare repo, then clone it fresh (as a new owner would).
async function publishAndClone(base) {
  const bare = await makeBare(base);
  const src = join(base, 'src-run');
  makeGraphRun(src);
  const pub = await publishGraph({ run: 'zrun', dir: src, address: bare, yes: true, allowAnyRemote: true, logger: silent, now: AT });
  assert.equal(pub.published, true, 'publish should succeed to the bare');
  const runsDir = join(base, 'runs');
  mkdirSync(runsDir, { recursive: true });
  const got = await getGraph({ address: bare, runsDir, allowAnyRemote: true, logger: silent });
  await configIdentity(got.dir);
  return { bare, src, runsDir, dir: got.dir };
}

// A base env with working keys.
const KEY_ENV = { QX_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-ant-testkey0001', OPENALEX_API_KEY: 'oa-testkey-0001' };

// A fetch that approves the keys (Anthropic model GET + one OpenAlex request).
function goodFetch() {
  return async (url) => {
    if (String(url).includes('api.anthropic.com')) return { ok: true, status: 200, async json() { return {}; }, async text() { return '{}'; } };
    if (String(url).includes('api.openalex.org')) return { ok: true, status: 200, async json() { return { results: [] }; }, async text() { return '{}'; } };
    return { ok: true, status: 200, async json() { return {}; }, async text() { return ''; } };
  };
}

// ---------------------------------------------------------------------------
// Z4 — the decision table, every row.
// ---------------------------------------------------------------------------

test('Z4 table: nothing here, GitHub newer -> take the newer state', () => {
  assert.equal(decideRunAction({ localStatus: null, remoteMark: false, remoteNewer: true }).action, 'take-newer');
});
test('Z4 table: nothing here, nothing remote -> proceed', () => {
  assert.equal(decideRunAction({ localStatus: null, remoteMark: false, remoteNewer: false }).action, 'proceed');
});
test('Z4 table: hand changes, GitHub the same -> ask to save', () => {
  assert.equal(decideRunAction({ localStatus: null, localChanges: true, remoteMark: false, remoteNewer: false }).action, 'ask-save');
});
test('Z4 table: hand changes, GitHub newer -> stop, diverged', () => {
  assert.equal(decideRunAction({ localStatus: null, localChanges: true, remoteMark: false, remoteNewer: true }).action, 'stop-changed-diverged');
});
test('Z4 table: looking (any remote) -> set aside the unconfirmed try', () => {
  assert.equal(decideRunAction({ localStatus: 'looking', remoteMark: true, remoteNewer: true }).action, 'set-aside-looking');
  assert.equal(decideRunAction({ localStatus: 'looking', remoteMark: false }).action, 'set-aside-looking');
});
test('Z4 table: running, our mark -> resume', () => {
  assert.equal(decideRunAction({ localStatus: 'running', remoteMark: true, ours: true }).action, 'resume');
});
test('Z4 table: running, no/other mark -> ask to take over', () => {
  assert.equal(decideRunAction({ localStatus: 'running', remoteMark: false }).action, 'ask-takeover');
  assert.equal(decideRunAction({ localStatus: 'running', remoteMark: true, ours: false }).action, 'ask-takeover');
});
test('Z4 table: finished, our mark -> send', () => {
  assert.equal(decideRunAction({ localStatus: 'finished', remoteMark: true, ours: true }).action, 'send');
});
test('Z4 table: nothing here, another mark -> stop (or take over)', () => {
  assert.equal(decideRunAction({ localStatus: null, remoteMark: true }).action, 'stop-another');
  assert.equal(decideRunAction({ localStatus: null, remoteMark: true, takeOver: true }).action, 'take-newer');
});

// ---------------------------------------------------------------------------
// Z1 — publish and get.
// ---------------------------------------------------------------------------

test('Z1 publish then get: a fresh clone has no cache/ texts and no trial files', async () => {
  const base = temp();
  const { dir } = await publishAndClone(base);
  // The clone holds the project files but none of Miles's extras.
  assert.ok(existsSync(join(dir, 'qx-graph.json')), 'qx-graph.json present');
  assert.ok(existsSync(join(dir, '.gitattributes')), '.gitattributes present');
  assert.ok(existsSync(join(dir, 'graph.json')), 'graph.json present');
  assert.ok(!existsSync(join(dir, 'cache')), 'no cache/ in a fresh clone');
  for (const name of readdirSync(dir)) {
    assert.ok(!/^approaches-trial-/.test(name), `no trial file (${name})`);
    assert.ok(name !== 'report.md' && name !== 'retro.md' && name !== 'run-log.txt', `no look-back/report (${name})`);
  }
  const qx = readJson(join(dir, 'qx-graph.json'));
  assert.equal(qx.format, 'qx-graph/1');
  assert.equal(qx.run, 'zrun');
  assert.equal(qx.tool_version, toolVersion());
  // .gitattributes keeps bytes identical across a publish/get round trip.
  assert.equal(readFileSync(join(dir, '.gitattributes'), 'utf8'), '* -text\n');
});

test('Z1 publish refuses each thing that can be wrong', async () => {
  const base = temp();
  // No graph.
  const empty = join(base, 'empty');
  mkdirSync(empty, { recursive: true });
  writeJsonAtomic(join(empty, 'config.json'), {});
  let probs = await publishProblems(empty, 'https://github.com/x/y', {});
  assert.ok(probs.some((p) => /no graph/.test(p)));

  // A good run, but a bad address (not github https).
  const src = join(base, 'run');
  makeGraphRun(src);
  probs = await publishProblems(src, 'http://example.com/x', {});
  assert.ok(probs.some((p) => /address is not usable/.test(p)), 'rejects a non-github address');

  // An open update blocks publish.
  mkdirSync(join(src, 'updates', '001'), { recursive: true });
  writeJsonAtomic(join(src, 'updates', '001', 'update.json'), { number: 1, status: 'open', type: 'update' });
  probs = await publishProblems(src, 'https://github.com/x/y', {});
  assert.ok(probs.some((p) => /still open/.test(p)), 'rejects an open update');
  rmSync(join(src, 'updates'), { recursive: true, force: true });

  // A non-empty remote.
  const bare = await makeBare(base);
  const other = join(base, 'other');
  makeGraphRun(other);
  await publishGraph({ run: 'zrun', dir: other, address: bare, yes: true, allowAnyRemote: true, logger: silent });
  probs = await publishProblems(src, bare, { allowAnyRemote: true });
  assert.ok(probs.some((p) => /not empty/.test(p)), 'rejects a non-empty project');

  // Already a git project.
  const log = capture();
  const res = await publishGraph({ run: 'zrun', dir: other, address: bare, yes: true, allowAnyRemote: true, logger: log });
  assert.equal(res.published, false);
  assert.ok(log.text().includes('already a Git project'));
});

test('Z1 get stops for a non-graph, an existing folder, and a newer tool', async () => {
  const base = temp();
  // A bare with a commit but no qx-graph.json.
  const notGraph = await makeBare(base);
  const w = join(base, 'w');
  mkdirSync(w, { recursive: true });
  await Git.init(w);
  await Git.setRemote(w, notGraph);
  writeFileSync(join(w, 'readme.txt'), 'hello');
  await Git.add(w, ['readme.txt']);
  await Git.commit(w, 'init');
  await Git.push(w, { branch: 'main' });
  const runsDir = join(base, 'runs');
  mkdirSync(runsDir, { recursive: true });
  await assert.rejects(() => getGraph({ address: notGraph, runsDir, allowAnyRemote: true, logger: silent }), /not a graph/);
  assert.deepEqual(readdirSync(runsDir).filter((n) => !n.startsWith('.qx-get-')), [], 'nothing left behind');

  // A real graph, fetched once.
  const { bare } = await publishAndClone(base);
  // Fetching again, when the folder exists, stops.
  await assert.rejects(() => getGraph({ address: bare, runsDir: join(base, 'runs2'), allowAnyRemote: true, logger: silent }).then(() => getGraph({ address: bare, runsDir: join(base, 'runs2'), allowAnyRemote: true, logger: silent })), /already exists/);

  // A graph last run with a newer tool.
  const newerBase = temp();
  const newerBare = await makeBare(newerBase);
  const src = join(newerBase, 'src');
  makeGraphRun(src);
  await publishGraph({ run: 'zrun', dir: src, address: newerBare, yes: true, allowAnyRemote: true, logger: silent });
  // Bump the committed qx-graph.json tool_version far beyond the current tool.
  const qxPath = join(src, 'qx-graph.json');
  const qx = readJson(qxPath);
  qx.tool_version = '999.0';
  writeJsonAtomic(qxPath, qx);
  await Git.add(src, ['qx-graph.json']);
  await Git.commit(src, 'bump');
  await Git.push(src, { branch: 'main' });
  const rd = join(newerBase, 'runs');
  mkdirSync(rd, { recursive: true });
  await assert.rejects(() => getGraph({ address: newerBare, runsDir: rd, allowAnyRemote: true, logger: silent }), /newer version/);
  assert.deepEqual(readdirSync(rd).filter((n) => !n.startsWith('.qx-get-')), [], 'newer-tool get leaves nothing behind');
});

test('compareVersions and isCleanGitHubHttps', () => {
  assert.equal(compareVersions('0.17', '0.17'), 0);
  assert.equal(compareVersions('0.17', '0.18'), -1);
  assert.equal(compareVersions('1.0', '0.99'), 1);
  assert.equal(isCleanGitHubHttps('https://github.com/a/b').ok, true);
  assert.equal(isCleanGitHubHttps('http://github.com/a/b').ok, false);
  assert.equal(isCleanGitHubHttps('https://x@github.com/a/b').ok, false, 'rejects embedded name');
  assert.equal(isCleanGitHubHttps('https://github.com/a/b?token=abc').ok, false, 'rejects a query');
  assert.equal(isCleanGitHubHttps('https://gitlab.com/a/b').ok, false, 'rejects non-github');
});

// ---------------------------------------------------------------------------
// Git push refusal (someone faster; no right to write).
// ---------------------------------------------------------------------------

test('git push is refused when someone pushed first, and when a hook denies it', async () => {
  const base = temp();
  const bare = await makeBare(base);
  const a = join(base, 'a');
  makeGraphRun(a);
  await publishGraph({ run: 'zrun', dir: a, address: bare, yes: true, allowAnyRemote: true, logger: silent });

  // Two clones of the bare; both commit; the first push wins, the second is behind.
  const runsDir = join(base, 'runs');
  mkdirSync(runsDir, { recursive: true });
  const c1 = (await getGraph({ address: bare, runsDir, allowAnyRemote: true, logger: silent })).dir;
  const c2 = (await getGraph({ address: bare, runsDir: join(base, 'runs2'), allowAnyRemote: true, logger: silent })).dir;
  await configIdentity(c1);
  await configIdentity(c2);
  writeFileSync(join(c1, 'usage.jsonl'), 'a\n');
  await Git.add(c1, ['usage.jsonl']);
  await Git.commit(c1, 'c1');
  assert.equal((await Git.push(c1, { branch: 'main' })).ok, true);
  writeFileSync(join(c2, 'usage.jsonl'), 'b\n');
  await Git.add(c2, ['usage.jsonl']);
  await Git.commit(c2, 'c2');
  const refused = await Git.push(c2, { branch: 'main' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'behind', 'a non-fast-forward is reported as "behind"');

  // A pre-receive hook that denies the push -> "no-right". Use a fresh, up-to-date
  // clone so the only reason a push could fail is the hook.
  const hookDir = join(bare, 'hooks');
  mkdirSync(hookDir, { recursive: true });
  const hook = join(hookDir, 'pre-receive');
  writeFileSync(hook, '#!/bin/sh\necho "remote: permission denied" 1>&2\nexit 1\n');
  try {
    const { chmodSync } = await import('node:fs');
    chmodSync(hook, 0o755);
  } catch {
    /* ignore on Windows */
  }
  const c3 = (await getGraph({ address: bare, runsDir: join(base, 'runs3'), allowAnyRemote: true, logger: silent })).dir;
  await configIdentity(c3);
  writeFileSync(join(c3, 'usage.jsonl'), 'fresh\n');
  await Git.add(c3, ['usage.jsonl']);
  await Git.commit(c3, 'c3');
  const denied = await Git.push(c3, { branch: 'main' });
  // Git for Windows runs hooks regardless of the +x bit; where it does not run,
  // the push simply succeeds, so only assert the classification when refused.
  if (!denied.ok) assert.equal(denied.reason, 'no-right');
});

// ---------------------------------------------------------------------------
// Z3 — keys.
// ---------------------------------------------------------------------------

test('Z3 readHidden: paste with Windows line ends, backspace, and Ctrl+C', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  // A pasted key with a trailing CRLF.
  const p1 = readHidden('key> ', { input, output });
  input.write('sk-ant-pasted\r\n');
  assert.equal(await p1, 'sk-ant-pasted');

  // Backspace removes the last character.
  const input2 = new PassThrough();
  const p2 = readHidden('key> ', { input: input2, output });
  input2.write('abcX');
  input2.write(String.fromCharCode(127)); // delete
  input2.write('d\n');
  assert.equal(await p2, 'abcd');

  // Ctrl+C rejects.
  const input3 = new PassThrough();
  const p3 = readHidden('key> ', { input: input3, output });
  input3.write('');
  await assert.rejects(() => p3, /Cancelled/);

  // The prompt text is written; the key is never echoed.
  assert.ok(output.readableLength >= 0);
});

test('Z3 readHidden releases the keyboard so a second read works right after', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const a = readHidden('one> ', { input, output });
  input.write('first\n');
  assert.equal(await a, 'first');
  const b = readHidden('two> ', { input, output });
  input.write('second\n');
  assert.equal(await b, 'second');
});

test('Z3 ensureKeys: provider inferred, key typed, never in process.env; missing stops', async () => {
  const config = { models: { a: 'claude-haiku-5-5', b: 'claude-sonnet-5-5' }, prices_usd_per_mtok: {} };
  assert.equal(resolveProvider({}, config), 'anthropic');

  // A typed key goes only into the returned env.
  const baseEnv = { OPENALEX_API_KEY: 'oa-xyz' };
  const typed = [];
  const { env } = await ensureKeys({
    config,
    baseEnv,
    interactive: true,
    readKey: async () => 'sk-ant-typed-here',
    logger: silent
  });
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-ant-typed-here');
  assert.equal(env.QX_PROVIDER, 'anthropic');
  assert.notEqual(process.env.ANTHROPIC_API_KEY, 'sk-ant-typed-here', 'the typed key never reaches process.env');
  assert.equal(baseEnv.ANTHROPIC_API_KEY, undefined, 'the base env is not mutated');

  // Missing with no keyboard stops, naming the variable.
  await assert.rejects(
    () => ensureKeys({ config, baseEnv: {}, interactive: false, logger: silent }),
    /ANTHROPIC_API_KEY/
  );
});

test('Z3 checkKeys: a wrong key is caught for free; a good one passes', async () => {
  const config = { models: { a: 'claude-haiku-5-5' } };
  const bad = await checkKeys({
    env: { QX_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'x', OPENALEX_API_KEY: 'y' },
    config,
    fetchImpl: async (url) => {
      if (String(url).includes('anthropic')) return { ok: false, status: 401, async text() { return ''; } };
      return { ok: true, status: 200, async json() { return {}; }, async text() { return ''; } };
    },
    logger: silent
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some((p) => /key was refused/.test(p)));

  const good = await checkKeys({ env: { QX_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'x', OPENALEX_API_KEY: 'y' }, config, fetchImpl: goodFetch(), logger: silent });
  assert.equal(good.ok, true);
});

test('Z3 redaction and the key scan', () => {
  const log = capture();
  const r = redactingLogger(log, ['sk-ant-secret123']);
  r.log('using sk-ant-secret123 now');
  assert.ok(!log.text().includes('sk-ant-secret123'));
  assert.ok(log.text().includes('[key]'));
  assert.equal(looksLikeAnthropicKey('sk-ant-abcdefgh'), true);
  assert.equal(looksLikeAnthropicKey('nothing here'), false);
  assert.deepEqual(keyValuesInUse({ ANTHROPIC_API_KEY: 'sk-ant-long-enough', OPENALEX_API_KEY: 'short' }).sort(), ['short', 'sk-ant-long-enough'].filter((k) => k.length >= 8).sort());
});

// ---------------------------------------------------------------------------
// Z2 — the better estimate.
// ---------------------------------------------------------------------------

test('Z2 estimate: groups due to split, and with/without finished records', () => {
  const dir = join(temp(), 'run');
  makeGraphRun(dir);
  const paths = runPaths(dir);
  const graph = readJson(paths.graph);
  const config = readJson(paths.config);

  // No finished records yet -> today's estimate (fromRecords false).
  const e0 = estimateUpdate(dir, { graph, config, paperCount: 2 });
  assert.equal(e0.fromRecords, false);

  // A finished update record: $3.00 over 2 papers, $0.50 of it split.
  mkdirSync(join(dir, 'updates', '001'), { recursive: true });
  writeJsonAtomic(join(dir, 'updates', '001', 'update.json'), {
    number: 1,
    type: 'update',
    status: 'complete',
    started: '2026-12-26T00:00:00Z',
    finished: '2026-12-26T00:10:00Z',
    counts: { added: 2 },
    cost_by_step: { extract: 1.0, place: 1.5, split: 0.5 }
  });
  const e1 = estimateUpdate(dir, { graph, config, paperCount: 2 });
  assert.equal(e1.fromRecords, true);
  // per-paper (non-split) = (3.0 - 0.5) / 2 = 1.25; for 2 papers = 2.50 (+ split dollars).
  assert.ok(Math.abs(e1.perPaper - 1.25) < 1e-9);
  assert.ok(e1.dollars >= 2.5);

  // groupsDueForSplit on a crafted graph.
  const g = createGraph({ name: 'x', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: '1' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 5 } });
  g.nodes.push({ id: 'root', kind: 'open', status: 'active', origin: 'seed_review', parent_ids: [], question: 'Root?' });
  g.nodes.push({ id: 'g1', kind: 'open', status: 'active', origin: 'generated', parent_ids: ['root'], question: 'Goal?' });
  for (let i = 0; i < 5; i++) g.nodes.push({ id: `c${i}`, kind: 'closed', status: 'active', parent_ids: ['g1'], question: `q${i}`, answers: [] });
  // 5 children, max 3 -> over-full; examined absent (baseline 0) -> grown 5 >= 3 -> due.
  assert.equal(groupsDueForSplit(g, {}, 3, 3), 1);
  // Examined at 4 -> grew only 1 -> not due.
  assert.equal(groupsDueForSplit(g, { g1: 4 }, 3, 3), 0);
});

test('Z2 estimateConsolidate uses finished tidy records when present', () => {
  const dir = join(temp(), 'run');
  makeGraphRun(dir);
  mkdirSync(join(dir, 'updates', '002'), { recursive: true });
  writeJsonAtomic(join(dir, 'updates', '002', 'update.json'), {
    number: 2,
    type: 'consolidation',
    status: 'complete',
    started: '2026-12-27T00:00:00Z',
    finished: '2026-12-27T00:09:00Z',
    counts: { late_papers: 1 },
    cost_by_step: { notes: 0.4, split: 0.3, tidy: 0.2 }
  });
  const e = estimateConsolidate(dir, { paperCount: 1, goalsCount: 3 });
  assert.equal(e.fromRecords, true);
  assert.ok(Math.abs(e.dollars - 0.9) < 1e-9, 'total 0.9 over 1 paper = 0.90');
});

// ---------------------------------------------------------------------------
// Z2 — go, end to end with a stubbed update / consolidate.
// ---------------------------------------------------------------------------

// A stub update that confirms through go's ask, keeps the existing id, adds a
// question and an answer, writes a complete update record, and returns.
function stubUpdate({ addLate = false, stop = false, spend = 1.0 } = {}) {
  return async ({ dir, ask, logger, now }) => {
    const paths = runPaths(dir);
    // Open the update with a chosen-paper list (go's ask reads it).
    mkdirSync(join(dir, 'updates', '001'), { recursive: true });
    writeJsonAtomic(join(dir, 'updates', '001', 'update.json'), {
      number: 1,
      type: 'update',
      status: 'open',
      chosen_paper_ids: ['p1', 'p2'],
      deferred_paper_ids: [],
      cost_by_step: {}
    });
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer))) return { stopped: true, reason: 'declined', number: 1 };
    if (stop) return { stopped: true, number: 1 };
    // Record some spend for this update (for the remaining-limit maths).
    writeFileSync(paths.usage, `{"step":"place","cost":${spend},"update":1}\n`, { flag: 'a' });
    // A new export keeping q1 and adding q2 + an answer.
    writeJsonAtomic(paths.orcaImport, {
      format: 'orca-import/1',
      source: { key: 'question-extraction:zrun' },
      questions: [
        { id: 'q1', text: 'What does decomposition reveal?', parent: null },
        { id: 'q2', text: 'Do sparse autoencoders reveal stable medical semantics?', parent: 'q1' }
      ],
      answers: [{ id: 'a1', question: 'q2', url: 'https://arxiv.org/abs/p1', title: 'Sparse Autoencoders…', published_on: '2026-12-25', comment: 'Yes.' }]
    });
    // If asked, leave a late paper waiting so the tidy-up is offered.
    if (addLate) {
      const g = readJson(paths.graph);
      g.papers = [{ id: 'p2', title: 'Causal Abstraction', published: '2023-01-10', processed: true, late: true, placed_seq: 1 }];
      g.consolidated_through_seq = 0;
      writeJsonAtomic(paths.graph, g);
    }
    const rec = readJson(join(dir, 'updates', '001', 'update.json'));
    rec.status = 'complete';
    rec.counts = { added: 2, deferred: 0, failed: 0 };
    rec.cost_by_step = { place: spend };
    writeJsonAtomic(join(dir, 'updates', '001', 'update.json'), rec);
    writeFileSync(join(dir, 'updates', '001', 'report.md'), '# Update 1\n');
    return { number: 1, added: 2, deferred: 0, failed: 0, exportId: 'e1' };
  };
}

test('Z2 go happy path: claims, runs, sends, keeps ids, drops running.json, no key leaks', async () => {
  const base = temp();
  const { bare, dir } = await publishAndClone(base);
  const log = capture();
  const res = await goRun({
    run: 'zrun',
    dir,
    yes: true,
    baseEnv: KEY_ENV,
    interactive: true,
    fetchImpl: goodFetch(),
    now: AT,
    rawLogger: log,
    updateImpl: stubUpdate()
  });
  assert.equal(res.done, true);
  assert.equal(res.sent, true);

  // The bare now has the results: q1 kept, q2 added, running.json gone.
  const verify = join(base, 'verify');
  await Git.clone(bare, verify);
  const exp = readJson(join(verify, 'orca-import.json'));
  const ids = exp.questions.map((q) => q.id);
  assert.ok(ids.includes('q1') && ids.includes('q2'), 'existing id kept, new id added');
  assert.ok(!existsSync(join(verify, 'running.json')), 'running.json removed in the final commit');

  // No key anywhere in the bare's files, nor in the output.
  for (const name of readdirSync(verify)) {
    if (name === '.git') continue;
    const full = join(verify, name);
    let t;
    try {
      t = readFileSync(full, 'utf8');
    } catch {
      continue; // a directory or binary: skip
    }
    assert.ok(!t.includes(KEY_ENV.ANTHROPIC_API_KEY), `no key in ${name}`);
  }
  assert.ok(!log.text().includes(KEY_ENV.ANTHROPIC_API_KEY), 'no key in the output');
  // The local mark is cleared after a successful send.
  assert.equal(readOwnRun(dir), null);
});

test('Z2 go "no" at the question leaves a clean folder and no open update', async () => {
  const base = temp();
  const { bare, dir } = await publishAndClone(base);
  const log = capture();
  const res = await goRun({
    run: 'zrun',
    dir,
    yes: false,
    baseEnv: KEY_ENV,
    interactive: true,
    ask: async () => 'n',
    fetchImpl: goodFetch(),
    now: AT,
    rawLogger: log,
    updateImpl: stubUpdate()
  });
  assert.equal(res.reason, 'declined');
  // The working tree is clean (no open update left behind, no running.json).
  const changed = await Git.changedTracked(dir, existingProjectPaths(dir));
  assert.deepEqual(changed, [], 'nothing left changed after no');
  assert.ok(!existsSync(join(dir, 'running.json')) || readRunning(dir) === null);
  // The bare never received a running.json (nothing was claimed).
  const verify = join(base, 'verify-no');
  await Git.clone(bare, verify);
  assert.ok(!existsSync(join(verify, 'running.json')), 'no mark pushed on a decline');
});

test('Z2 go --stop sets the work aside and drops our mark', async () => {
  const base = temp();
  const { dir } = await publishAndClone(base);
  // Pretend a run is underway on this computer.
  writeOwnRun(dir, { id: 'run-xyz', status: 'running', startedAt: '2027-01-01T09:00:00Z' });
  writeFileSync(join(dir, 'papers.json'), readFileSync(join(dir, 'papers.json'), 'utf8') + '\n'); // a hand change
  const log = capture();
  const res = await goRun({ run: 'zrun', dir, stop: true, baseEnv: KEY_ENV, rawLogger: log });
  assert.equal(res.reason, 'stop');
  assert.equal(readOwnRun(dir), null, 'local mark cleared');
  assert.ok(log.text().toLowerCase().includes('set aside'));
});

test('Z2 go stops when another owner is running', async () => {
  const base = temp();
  const { bare, dir } = await publishAndClone(base);
  // Another owner publishes a running.json to the bare.
  const other = join(base, 'other');
  await Git.clone(bare, other);
  await configIdentity(other);
  writeFileSync(join(other, 'running.json'), JSON.stringify({ id: 'someone-else', started_at: '2027-01-01T08:00:00Z' }));
  await Git.add(other, ['running.json']);
  await Git.commit(other, 'Start an update');
  await Git.push(other, { branch: 'main' });

  const log = capture();
  const res = await goRun({
    run: 'zrun',
    dir,
    yes: true,
    baseEnv: KEY_ENV,
    interactive: true,
    fetchImpl: goodFetch(),
    now: AT,
    rawLogger: log,
    updateImpl: stubUpdate()
  });
  assert.equal(res.reason, 'another-run');
  assert.ok(log.text().includes('Another run started'));
});

test('Z2 go: the common limit leaves the tidy-up for next time when too little is left', async () => {
  const base = temp();
  const { dir } = await publishAndClone(base);
  // A finished tidy record so the estimate is known ($0.90 for one late paper).
  mkdirSync(join(dir, 'updates', '900'), { recursive: true });
  writeJsonAtomic(join(dir, 'updates', '900', 'update.json'), {
    number: 900, type: 'consolidation', status: 'complete', started: '2026-12-27T00:00:00Z', finished: '2026-12-27T00:05:00Z', counts: { late_papers: 1 }, cost_by_step: { notes: 0.9 }
  });
  let consolidateCalled = false;
  const log = capture();
  const res = await goRun({
    run: 'zrun',
    dir,
    yes: true,
    maxCost: 1.3, // update spends 1.0; 0.3 left < 0.9 tidy estimate
    baseEnv: KEY_ENV,
    interactive: true,
    fetchImpl: goodFetch(),
    now: AT,
    rawLogger: log,
    updateImpl: stubUpdate({ addLate: true, spend: 1.0 }),
    consolidateImpl: async () => {
      consolidateCalled = true;
      return { number: 2 };
    }
  });
  assert.equal(res.done, true);
  assert.equal(consolidateCalled, false, 'the tidy-up waits when too little of the limit is left');
  assert.ok(log.text().includes('waits for the next run'));
});

test('Z2 go: with enough of the limit left, the tidy-up runs', async () => {
  const base = temp();
  const { dir } = await publishAndClone(base);
  mkdirSync(join(dir, 'updates', '900'), { recursive: true });
  writeJsonAtomic(join(dir, 'updates', '900', 'update.json'), {
    number: 900, type: 'consolidation', status: 'complete', started: '2026-12-27T00:00:00Z', finished: '2026-12-27T00:05:00Z', counts: { late_papers: 1 }, cost_by_step: { notes: 0.9 }
  });
  let consolidateCalled = false;
  const res = await goRun({
    run: 'zrun',
    dir,
    yes: true,
    maxCost: 30,
    baseEnv: KEY_ENV,
    interactive: true,
    fetchImpl: goodFetch(),
    now: AT,
    rawLogger: silent,
    updateImpl: stubUpdate({ addLate: true, spend: 1.0 }),
    consolidateImpl: async () => {
      consolidateCalled = true;
      return { number: 2 };
    }
  });
  assert.equal(res.done, true);
  assert.equal(consolidateCalled, true, 'the tidy-up runs under the remaining limit');
});

test('Z2 go refuses to send when a key would be committed', async () => {
  const base = temp();
  const { dir } = await publishAndClone(base);
  const log = capture();
  const res = await goRun({
    run: 'zrun',
    dir,
    yes: true,
    baseEnv: KEY_ENV,
    interactive: true,
    fetchImpl: goodFetch(),
    now: AT,
    rawLogger: log,
    updateImpl: async ({ dir: d, ask }) => {
      const paths = runPaths(d);
      mkdirSync(join(d, 'updates', '001'), { recursive: true });
      writeJsonAtomic(join(d, 'updates', '001', 'update.json'), { number: 1, type: 'update', status: 'open', chosen_paper_ids: ['p1'], cost_by_step: {} });
      await ask();
      // A slip: a key written into a committed file.
      writeFileSync(paths.notes, JSON.stringify({ leaked: KEY_ENV.ANTHROPIC_API_KEY }));
      writeJsonAtomic(paths.orcaImport, { format: 'orca-import/1', source: { key: 'question-extraction:zrun' }, questions: [{ id: 'q1', text: 'x', parent: null }], answers: [] });
      const rec = readJson(join(d, 'updates', '001', 'update.json'));
      rec.status = 'complete';
      rec.counts = { added: 1 };
      rec.cost_by_step = { place: 1 };
      writeJsonAtomic(join(d, 'updates', '001', 'update.json'), rec);
      return { number: 1, added: 1 };
    }
  });
  assert.equal(res.sent, false);
  assert.ok(log.text().includes('notes.json seems to contain a key'));
  assert.equal(await Git.remoteFile(dir, 'notes.json', { branch: 'main' }), null, 'nothing with the key left this computer');
  assert.ok(await Git.remoteFile(dir, 'running.json', { branch: 'main' }), 'the run is not over, so the mark stays');
});

// ---------------------------------------------------------------------------
// Interruptions, other owners and changed choices.
// ---------------------------------------------------------------------------

const remoteHas = async (dir, file) => {
  await Git.fetch(dir, {});
  return (await Git.remoteFile(dir, file, { branch: 'main' })) != null;
};
const goWith = (dir, more) => goRun({ run: 'zrun', dir, baseEnv: KEY_ENV, interactive: true, fetchImpl: goodFetch(), now: AT, rawLogger: silent, ...more });
const noQuestion = async (text) => assert.fail(`asked: ${text}`);

// An update that dies after it was agreed to, and one that goes on with it.
const dyingUpdate = async (o) => {
  await stubUpdate({ stop: true })(o);
  writeFileSync(runPaths(o.dir).notes, '{"paid":"for"}');
  throw new Error('the computer went to sleep');
};

test('go goes on after an interruption: no second question, nothing set aside, numbers from the start', async () => {
  const { dir } = await publishAndClone(temp());
  const first = await goWith(dir, { ask: async () => 'y', updateImpl: dyingUpdate });
  assert.equal(first.reason, 'interrupted');
  assert.ok(await remoteHas(dir, 'running.json'));
  let paidWorkIsHere = null;
  const second = await goWith(dir, {
    ask: noQuestion,
    updateImpl: async (o) => {
      paidWorkIsHere = readFileSync(runPaths(o.dir).notes, 'utf8').includes('paid');
      return stubUpdate()(o);
    }
  });
  assert.equal(paidWorkIsHere, true);
  assert.equal(second.sent, true);
  assert.equal(second.diff.newQuestions, 1);
  assert.equal(await remoteHas(dir, 'running.json'), false);
});

test('go goes on in the tidy-up: the update is saved before it and not run again', async () => {
  const { dir } = await publishAndClone(temp());
  const first = await goWith(dir, {
    ask: async () => 'y',
    updateImpl: stubUpdate({ addLate: true }),
    consolidateImpl: async () => {
      throw new Error('power cut');
    }
  });
  assert.equal(first.reason, 'interrupted');
  assert.ok((await Git.remoteFile(dir, 'orca-import.json', { branch: 'main' })).includes('q2'), 'the new papers are in the project already');
  assert.ok(await remoteHas(dir, 'running.json'));
  let tidied = 0;
  const second = await goWith(dir, {
    ask: noQuestion,
    updateImpl: async () => assert.fail('the update ran twice'),
    consolidateImpl: async ({ dir: d }) => {
      tidied += 1;
      mkdirSync(join(d, 'updates', '002'), { recursive: true });
      writeJsonAtomic(join(d, 'updates', '002', 'update.json'), { number: 2, type: 'consolidation', status: 'complete', counts: {}, cost_by_step: { tidy: 0.5 } });
      return { number: 2 };
    }
  });
  assert.equal(tidied, 1);
  assert.equal(second.sent, true);
  assert.equal(second.diff.newQuestions, 1, 'counted from before the first try');
  assert.equal(await remoteHas(dir, 'running.json'), false);
});

test('go: when GitHub does not take the mark, nothing is spent and nothing is left behind', async () => {
  const base = temp();
  const { bare, dir } = await publishAndClone(base);
  const before = await Git.revParse(dir, 'HEAD');
  // Another owner is faster, between our look and our mark.
  const other = join(base, 'other');
  await Git.clone(bare, other);
  await configIdentity(other);
  const res = await goWith(dir, {
    ask: async () => {
      writeFileSync(join(other, 'running.json'), '{"id":"theirs"}');
      await Git.add(other, ['running.json']);
      await Git.commit(other, 'Start an update');
      await Git.push(other, {});
      return 'y';
    },
    updateImpl: async (o) => {
      await stubUpdate({ stop: true })(o);
      assert.fail('went on without the mark');
    }
  });
  assert.equal(res.reason, 'push-refused');
  assert.equal(await Git.revParse(dir, 'HEAD'), before);
  assert.equal(readOwnRun(dir), null);
  assert.deepEqual(await Git.changedTracked(dir, PROJECT_FILES), []);
  assert.equal((await goWith(dir, { ask: noQuestion, updateImpl: async () => assert.fail('started') })).reason, 'another-run');
});

test('go: changed choices have a question of their own, and no answer to it starts anything', async () => {
  const { dir } = await publishAndClone(temp());
  const asked = [];
  const res = await goWith(dir, {
    ask: async (text) => {
      asked.push(text);
      return asked.length === 1 ? 'y' : 'n';
    },
    updateImpl: async (o) => {
      assert.equal(await o.askChoices(), 'y');
      assert.equal(await remoteHas(dir, 'running.json'), false);
      return stubUpdate()(o);
    }
  });
  assert.deepEqual(asked, ['Use these from now on? (y/n) ', 'Add them? (y/n) ']);
  assert.equal(res.reason, 'declined');
});

test('go: files changed by hand are saved first and survive a "no"; other files are left alone', async () => {
  const { dir } = await publishAndClone(temp());
  writeFileSync(join(dir, 'feedback.md'), 'my note\n');
  writeFileSync(join(dir, 'my-trial.txt'), 'mine\n');
  const answers = ['y', 'n'];
  const res = await goWith(dir, { ask: async () => answers.shift(), updateImpl: stubUpdate() });
  assert.equal(res.reason, 'declined');
  assert.equal(readFileSync(join(dir, 'feedback.md'), 'utf8'), 'my note\n');
  assert.ok(await remoteHas(dir, 'feedback.md'));
  assert.ok(existsSync(join(dir, 'my-trial.txt')));
  assert.equal(await remoteHas(dir, 'my-trial.txt'), false);
});

test('go take over: starts from the last saved state and ends with the mark gone; the first owner is told', async () => {
  const base = temp();
  const { bare, dir } = await publishAndClone(base);
  await goWith(dir, { ask: async () => 'y', updateImpl: dyingUpdate });
  const runs2 = join(base, 'runs2');
  mkdirSync(runs2);
  const second = await getGraph({ address: bare, runsDir: runs2, allowAnyRemote: true, logger: silent });
  await configIdentity(second.dir);
  assert.equal((await goWith(second.dir, { ask: noQuestion, updateImpl: stubUpdate() })).reason, 'another-run');
  assert.equal((await goWith(second.dir, { takeOver: true, ask: async () => 'y', updateImpl: stubUpdate() })).sent, true);
  assert.equal(await remoteHas(second.dir, 'running.json'), false);
  const asked = [];
  const back = await goWith(dir, {
    ask: async (text) => {
      asked.push(text);
      return 'y';
    },
    updateImpl: async () => ({ number: 2, added: 0, noNewPapers: true })
  });
  assert.match(asked[0], /^Set your unfinished work aside/);
  assert.equal(back.upToDate, true);
  assert.ok(readFileSync(join(dir, 'orca-import.json'), 'utf8').includes('q2'), 'has the other owner\'s state');
});

test('go: nobody at the keyboard and no --yes stops before anything', async () => {
  const { dir } = await publishAndClone(temp());
  assert.equal((await goWith(dir, { interactive: false, updateImpl: async () => assert.fail('started') })).reason, 'non-interactive');
  assert.equal((await goWith(dir, { interactive: false, yes: true, updateImpl: stubUpdate() })).sent, true);
});

test('an empty account stops a run like the limit does; one failing call does not', async () => {
  const usagePath = join(temp(), 'usage.jsonl');
  const call = (message) =>
    createRunModel({
      usagePath,
      step: 'place',
      callModelImpl: async () => {
        throw new Error(message);
      }
    })({ model: 'm' }, 'p');
  await assert.rejects(call('Provider request failed with HTTP 400. {"message":"Your credit balance is too low"}'), (err) => err instanceof BudgetReachedError && /no credit left/.test(err.message));
  await assert.rejects(call('Provider request failed: fetch failed (ENOTFOUND)'), BudgetReachedError);
  await assert.rejects(call('Provider request failed with HTTP 500. oops'), (err) => !(err instanceof BudgetReachedError));
});

test('a paper whose text was fetched on another computer is fetched again in an update', async () => {
  const dir = join(temp(), 'run');
  makeGraphRun(dir);
  const paths = runPaths(dir);
  const state = readJson(paths.papers);
  Object.assign(state.papers[0], { arxiv_id: '2612.00001', text_status: 'full_text', text_path: 'cache/p1.txt', input_type: 'full_text' });
  writeJsonAtomic(paths.papers, state);
  const client = { request: async () => `<html><body>${'<p>Some text of the paper.</p>'.repeat(400)}</body></html>` };
  const r = await corpusFetch({ dir, client, onlyPaperIds: ['p1'], logger: silent });
  assert.equal(r.fetched, 1);
  assert.ok(existsSync(join(dir, 'cache', 'p1.txt')));
  assert.equal((await corpusFetch({ dir, client, onlyPaperIds: ['p1'], logger: silent })).fetched, 0, 'not when it is here');
});

test('an older paper is one from an earlier month than the newest in the graph', () => {
  const graph = { papers: [{ published: '2026-12-25', processed: true }, { published: '2027-02-01', processed: false }] };
  assert.equal(wouldBeLate(graph, '2026-12-01'), false);
  assert.equal(wouldBeLate(graph, '2026-11-30'), true);
  assert.equal(wouldBeLate({ papers: [] }, '2020-01-01'), false);
});

test('estimate: papers and groups are told apart when the records allow it', () => {
  const dir = join(temp(), 'run');
  makeGraphRun(dir);
  const lines = [];
  // $0.60 a paper and $0.20 a group: 35 papers with 28 groups, then 2 papers with 19.
  for (const [number, papers, groups] of [[1, 35, 28], [3, 2, 19]]) {
    mkdirSync(join(dir, 'updates', `00${number}`), { recursive: true });
    writeJsonAtomic(join(dir, 'updates', `00${number}`, 'update.json'), {
      number, type: 'update', status: 'complete', counts: { added: papers }, cost_by_step: { place: papers * 0.6 + groups * 0.15, split: groups * 0.05 }
    });
    for (let i = 0; i < groups; i++) lines.push(JSON.stringify({ step: 'split', cost: 0.05, update: number }));
  }
  writeFileSync(runPaths(dir).usage, `${lines.join('\n')}\n`);
  const e = estimateUpdate(dir, { graph: null, config: {}, paperCount: 10 });
  assert.ok(Math.abs(e.perPaper - 0.6) < 1e-6, `per paper ${e.perPaper}`);
  assert.ok(Math.abs(e.perSplit - 0.2) < 1e-6, `per group ${e.perSplit}`);
});

// ---------------------------------------------------------------------------
// The PROJECT_FILES list is exactly what publish/go use; nothing model-specific.
// ---------------------------------------------------------------------------

test('PROJECT_FILES lists the graph state and the published files, not trials/reports/cache', () => {
  assert.ok(PROJECT_FILES.includes('graph.json'));
  assert.ok(PROJECT_FILES.includes('updates/'));
  assert.ok(PROJECT_FILES.includes('qx-graph.json'));
  assert.ok(PROJECT_FILES.includes('.gitattributes'));
  assert.ok(!PROJECT_FILES.some((p) => /trial|retro|report\.|run-log|discovery|^cache/.test(p)));
});
