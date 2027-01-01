// Phase X — Choices from Orca (docs/CHOICES.md). No real model or Orca: a fake
// local HTTP server answers /how, and a mock model drives the update.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { applyChoiceMarks, readRunChoices, takeUpChoices, buildChoicesSheet, computeMeasures } from '../src/choices.js';
import { loadPromptByName, fillPlaceholders } from '../src/prompts.js';
import { validateOrcaImport, exportOrca } from '../src/export-orca.js';
import { validateRecord } from '../src/validate.js';
import { initRun } from '../src/init.js';
import { runPaths, readGraph, readConfig, readConfigRaw, readStage1 } from '../src/runs.js';
import { createGraph, addOpen, addClosed } from '../src/graph.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { updateRun } from '../src/update.js';
import { consolidateRun } from '../src/consolidate.js';
import { maxGeneratedGaps } from '../src/gaps.js';

const silent = { log() {}, error() {} };
const rootDir = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PROMPTS = readdirSync(join(rootDir, 'prompts')).filter((f) => f.endsWith('.md'));
const HASHES = JSON.parse(readFileSync(join(rootDir, 'tests/fixtures/prompt-hashes.json'), 'utf8'));
const temp = () => join(mkdtempSync(join(tmpdir(), 'qx-x-')), 'run');

// A fake Orca: answers GET /api/communities/<slug>/how with whatever `reply`
// returns ({ status, json } or { status, body }). Returns { url, close }.
async function fakeOrca(reply) {
  const server = http.createServer((req, res) => {
    const r = reply(req);
    res.statusCode = r.status || 200;
    if (r.json !== undefined) {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(r.json));
    } else {
      res.end(r.body != null ? r.body : '');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}/c/myslug`, close: () => new Promise((r) => server.close(r)) };
}

// What Orca answers: the page's choices, each with its waiting change in `pending` or
// null. The shape is the one in fixtures/orca-how.json, which is a real answer.
function howPage(sourceKey, changes) {
  const choice = (key, pending) => ({ key, group: 'g', question: 'q', here: 'h', change: { kind: 'words' }, pending });
  return {
    sourceKey,
    state: 'full',
    choices: [
      choice('order', null),
      ...changes.map(({ key, ...c }) => choice(key, { words: null, value: null, reset: false, here: 'h', since: '2026-12-31', ...c }))
    ]
  };
}

function miniRun(dir, { orca = null, shape = { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } } = {}) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  const cfg = JSON.parse(readFileSync(paths.config, 'utf8'));
  cfg.shape = shape;
  cfg.budgets.max_generated_gaps = 1;
  cfg.search.terms = ['sparse autoencoder'];
  cfg.window = { from: '2025-01-01', to: '2026-12-31' };
  writeJsonAtomic(paths.config, cfg);
  const graph = createGraph({ name: 'run', field: 'MI', seed_review: { id: 'arXiv:1', title: 'T', url: 'u', section: '2' }, window: cfg.window, shape });
  addOpen(graph, { question: 'root?', origin: 'seed_review', rationale: 'r', review: { verdict: 'machine_accepted', tests: [], reason: 's' } }, { step: 'seed' });
  writeJsonAtomic(paths.graph, graph);
  writeJsonAtomic(paths.papers, { papers: [] });
  if (orca !== null) writeJsonAtomic(join(dir, 'choices.json'), { format: 'qx-run-choices/1', orca, choices: {} });
  return paths;
}

// ===========================================================================
// X3 — byte for byte, and every mark closed and named
// ===========================================================================
test('every prompt strips its choice marks back to the byte-for-byte original', () => {
  for (const f of PROMPTS) {
    const raw = readFileSync(join(rootDir, 'prompts', f), 'utf8');
    const stripped = applyChoiceMarks(raw, null, f);
    const h = createHash('sha256').update(stripped, 'utf8').digest('hex');
    assert.equal(h, HASHES[f], `${f} stripped must equal the recorded original`);
  }
});

test('every choice mark names a known choice and is closed (no load throws)', () => {
  for (const f of PROMPTS) {
    const raw = readFileSync(join(rootDir, 'prompts', f), 'utf8');
    assert.doesNotThrow(() => applyChoiceMarks(raw, null, f), `${f} has a well-formed set of marks`);
  }
});

test('an unclosed or unknown choice mark is an error at load', () => {
  assert.throws(() => applyChoiceMarks('a <!-- choice:length -->x', null, 'p'), /not closed/);
  assert.throws(() => applyChoiceMarks('a <!-- choice:nope -->x<!-- /choice -->', null, 'p'), /unknown choice/);
});

// ===========================================================================
// X3 — the six worded choices: a change reaches each concerned prompt only
// ===========================================================================
const WORDED = {
  length: { prompts: [['stage1', 'two sentences and about 40 words'], ['verify', 'two sentences and about 40 words']], others: ['place', 'gaps'] },
  split: { prompts: [['stage1', 'the core rule'], ['stage1', 'Too coarse'], ['stage1', 'so they stay separate']], others: ['verify', 'place'] },
  same: { prompts: [['place', 'compatible scope'], ['review', 'compatible scope'], ['link-named', 'same meaning and compatible scope']], others: ['stage1', 'gaps'] },
  under: { prompts: [['place', 'answering it contributes'], ['review', "contribute to* the parent's goal"], ['place', 'kind-of), which you state'], ['review', 'is not fit**']], others: ['gaps', 'seed', 'match'] },
  conflict: { prompts: [['review', 'really conflict on the']], others: ['place', 'match'] }
};

for (const [key, info] of Object.entries(WORDED)) {
  test(`worded choice "${key}": a change reaches each concerned prompt and no other`, () => {
    const words = `OWNER RULE FOR ${key}.`;
    const choices = { choices: { [key]: { words, followed: 9 } } };
    const rule = `The owner of this graph has decided: “${words}”`;
    for (const [p, old] of info.prompts) {
      const changed = loadPromptByName(p, { choices }).text;
      const base = loadPromptByName(p).text;
      assert.ok(changed.includes(rule), `${key} rule should appear in ${p}`);
      assert.ok(base.includes(old), `the old ${key} passage "${old}" should be in ${p} unchanged`);
      assert.ok(!changed.includes(old), `the old ${key} passage "${old}" should be gone from changed ${p}`);
    }
    for (const p of info.others) {
      assert.equal(loadPromptByName(p, { choices }).text, loadPromptByName(p).text, `${p} must be untouched by a ${key} change`);
    }
  });
}

test('what stands around the owner\'s rule does not say the opposite', () => {
  const rule = (key) => ({ choices: { choices: { [key]: { words: 'R.', followed: 1 } } } });
  const text = (name, key) => loadPromptByName(name, rule(key)).text.replace(/\s+/g, ' ');
  const said = 'The owner of this graph has decided: “R.”';
  // place_under is for a question that is NOT the same by the rule.
  assert.ok(text('place', 'same').includes(`${said} When it is **not** the same question by this rule, use \`place_under\` instead`));
  assert.ok(text('link-named', 'same').includes(`"Same" means what this rule says. ${said}`));
  assert.ok(text('review', 'same').includes(`judge it by this rule: ${said} Accept it only if it meets the rule; otherwise reject it`));
  assert.ok(text('review', 'under').includes('judge Fit from it and the rule above. **When no relation'));
  // The names of the relations are the output format: they stay explained.
  const conflicts = text('conflicts', 'conflict');
  for (const name of ['conflict', 'qualifies', 'scope_gap']) assert.ok(conflicts.includes(`- **\`${name}\`** —`), name);
  assert.ok(conflicts.includes(said) && conflicts.indexOf(said) > conflicts.indexOf('- **`unrelated`**'));
  // A later clean-up must not merge what the owner wants split; that needs no rule text.
  assert.ok(text('restructure', 'split').includes('**leave them where they are**: the owner of this graph has decided how finely a paper is split.'));
  assert.ok(!text('restructure', 'split').includes('divergence test'));
});

test('owner words come out as plain text: {{ }} become { }, newlines become spaces, and $&, quotes and a /choice marker pass through', () => {
  const tricky = 'Keep {{PAPER_TEXT}} and $& and "quotes" and <!-- /choice --> and\na newline.';
  const choices = { choices: { length: { words: tricky, followed: 1 } } };
  const text = loadPromptByName('stage1', { choices }).text;
  assert.ok(text.includes('“Keep {PAPER_TEXT} and $& and "quotes" and <!-- /choice --> and a newline.”'), 'special characters are preserved literally, {{ }} collapsed, the newline spaced');
  // fillPlaceholders must still fill the real placeholders once and leave the rule intact.
  const filled = fillPlaceholders(text, { INPUT_TYPE: 'full_text', SEED_REVIEW: 'x', PAPER_TEXT: 'P' });
  assert.ok(filled.includes('Keep {PAPER_TEXT} and') && filled.includes('<!-- /choice -->'));
});

// ===========================================================================
// X3 — reach adds to scope in memory, and seed never writes it back
// ===========================================================================
test('a changed reach choice is added to config.scope in memory but never to the file', () => {
  const dir = temp();
  try {
    const paths = miniRun(dir, { orca: null });
    const cfg = JSON.parse(readFileSync(paths.config, 'utf8'));
    cfg.scope = 'Base scope.';
    writeJsonAtomic(paths.config, cfg);
    writeJsonAtomic(join(dir, 'choices.json'), {
      format: 'qx-run-choices/1',
      orca: null,
      choices: { reach: { here: 'x', words: 'Only steering papers count.', followed: 3, own: { here: 'y' } } }
    });
    const withReach = readConfig(dir);
    assert.ok(withReach.scope.includes('The owner of this graph has decided how far the topic reaches.'));
    assert.ok(withReach.scope.includes('Only steering papers count.'));
    // The raw file is untouched.
    assert.equal(readConfigRaw(dir).scope, 'Base scope.');
    assert.equal(JSON.parse(readFileSync(paths.config, 'utf8')).scope, 'Base scope.');
  } finally {
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

// ===========================================================================
// X4 — the six settings: each change lands where its step reads it
// ===========================================================================
test('each setting change lands at its config path, and group size in graph.json too', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [
    { key: 'sources', id: 1, value: ['a', 'b', 'c'] },
    { key: 'age', id: 2, value: '2024-06-01' },
    { key: 'check', id: 3, value: 'claude-haiku-5-5' },
    { key: 'judge', id: 4, value: 'claude-opus-5-5' },
    { key: 'gaps', id: 5, value: 0 },
    { key: 'size', id: 6, value: 15 }
  ]) }));
  try {
    miniRun(dir, { orca: orca.url });
    await takeUpChoices({ dir, yes: true, logger: silent, now: () => new Date('2027-01-09T12:00:00Z') });
    const cfg = readConfigRaw(dir);
    assert.deepEqual(cfg.search.terms, ['a', 'b', 'c']);
    assert.equal(cfg.window.from, '2024-06-01');
    assert.equal(cfg.models.verify, 'claude-haiku-5-5');
    assert.equal(cfg.models.judge, 'claude-opus-5-5');
    assert.equal(cfg.budgets.max_generated_gaps, 0);
    assert.equal(cfg.shape.fan_out_max, 15);
    // Group size is read from graph.json by split/consolidate: written there too.
    assert.equal(readGraph(dir).run.shape.fan_out_max, 15);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('a real answer from Orca: every waiting change is taken up, and both sides write the same sentence', async () => {
  const page = JSON.parse(readFileSync(join(rootDir, 'tests/fixtures/orca-how.json'), 'utf8'));
  const waiting = page.choices.filter((c) => c.pending);
  assert.equal(waiting.length, 7);
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: { ...page, sourceKey: 'question-extraction:run' } }));
  try {
    miniRun(dir, { orca: orca.url });
    const res = await takeUpChoices({ dir, yes: true, logger: silent, now: () => new Date('2027-01-09T12:00:00Z') });
    assert.deepEqual(res.applied.map((a) => a.key).sort(), waiting.map((c) => c.key).sort());
    const sheet = Object.fromEntries(buildChoicesSheet({ dir }).choices.map((c) => [c.key, c]));
    for (const c of waiting) {
      assert.equal(sheet[c.key].here, c.pending.here, `${c.key}: the sentence`);
      assert.equal(sheet[c.key].change.followed, c.pending.id, `${c.key}: the number`);
    }
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('no AI-written questions: a cap of 0 means none, not "no limit"', () => {
  assert.equal(maxGeneratedGaps({ budgets: { max_generated_gaps: 0 } }), 0);
  assert.equal(maxGeneratedGaps({ budgets: { max_generated_gaps: 2 } }), 2);
  assert.equal(maxGeneratedGaps({ budgets: {} }), Infinity);
});

// ===========================================================================
// X2 — takeUpChoices behaviours
// ===========================================================================
test('takeUpChoices: a confirmed update being resumed does not pick up new changes', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [{ key: 'length', id: 9, words: 'x' }]) }));
  const lines = [];
  try {
    miniRun(dir, { orca: orca.url });
    const res = await takeUpChoices({ dir, yes: true, resuming: true, logger: { log: (m) => lines.push(String(m)), error() {} } });
    assert.equal(res.reason, 'resuming');
    assert.equal(res.applied.length, 0);
    assert.ok(lines.some((l) => l.includes('used from the next update on')));
    assert.ok(!readRunChoices(dir).choices.length.words, 'nothing was stored');
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('takeUpChoices: no orca address does nothing', async () => {
  const dir = temp();
  try {
    miniRun(dir, { orca: null });
    const res = await takeUpChoices({ dir, yes: true, logger: silent });
    assert.equal(res.reason, 'no-orca');
  } finally {
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('takeUpChoices: yes applies; interactive "n" declines; non-interactive without --yes leaves them', async () => {
  const change = { json: howPage('question-extraction:run', [{ key: 'length', id: 1, words: 'One short sentence.' }]) };
  for (const mode of ['yes', 'decline', 'leave']) {
    const dir = temp();
    const orca = await fakeOrca(() => change);
    try {
      miniRun(dir, { orca: orca.url });
      const opts = { dir, logger: silent, now: () => new Date('2027-01-09T12:00:00Z') };
      let res;
      if (mode === 'yes') res = await takeUpChoices({ ...opts, yes: true });
      else if (mode === 'decline') res = await takeUpChoices({ ...opts, yes: false, interactive: true, ask: async () => 'n' });
      else res = await takeUpChoices({ ...opts, yes: false, interactive: false });
      const stored = readRunChoices(dir);
      if (mode === 'yes') {
        assert.equal(res.applied.length, 1);
        assert.equal(stored.choices.length.words, 'One short sentence.');
      } else {
        assert.equal(res.applied.length, 0);
        assert.ok(!stored.choices.length.words, `${mode} must not store the change`);
      }
    } finally {
      await orca.close();
      rmSync(join(dir, '..'), { recursive: true, force: true });
    }
  }
});

test('takeUpChoices: unreachable, 404, 500 and non-JSON all go on with the stored choices', async () => {
  // Unreachable: a closed server's port.
  const closed = await fakeOrca(() => ({ json: {} }));
  const deadUrl = closed.url;
  await closed.close();
  const cases = [
    { name: 'unreachable', orca: null, deadUrl },
    { name: '404', reply: () => ({ status: 404, body: 'no' }) },
    { name: '500', reply: () => ({ status: 500, body: 'err' }) },
    { name: 'non-json', reply: () => ({ status: 200, body: 'not json' }) }
  ];
  for (const c of cases) {
    const dir = temp();
    let orca = null;
    try {
      if (c.deadUrl) miniRun(dir, { orca: c.deadUrl });
      else {
        orca = await fakeOrca(c.reply);
        miniRun(dir, { orca: orca.url });
      }
      const res = await takeUpChoices({ dir, yes: true, logger: silent });
      assert.equal(res.applied.length, 0, `${c.name} applies nothing`);
      assert.ok(['unreachable'].includes(res.reason) || res.reason === 'unreachable', `${c.name} is a soft skip`);
    } finally {
      if (orca) await orca.close();
      rmSync(join(dir, '..'), { recursive: true, force: true });
    }
  }
});

test('takeUpChoices: an address that belongs to another graph stops with a clear message', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:other', []) }));
  try {
    miniRun(dir, { orca: orca.url });
    await assert.rejects(() => takeUpChoices({ dir, yes: true, logger: silent }), /belongs to another graph/);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('takeUpChoices: an unknown key, an out-of-range value, and a model without a price are each skipped', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [
    { key: 'nope', id: 1, value: 1 },
    { key: 'size', id: 2, value: 999 },
    { key: 'check', id: 3, value: 'no-such-model' },
    { key: 'length', id: 4, words: 'x'.repeat(501) }
  ]) }));
  try {
    miniRun(dir, { orca: orca.url });
    const lines = [];
    const res = await takeUpChoices({ dir, yes: true, logger: { log: (m) => lines.push(String(m)), error() {} } });
    assert.equal(res.applied.length, 0);
    assert.equal(res.reason, 'nothing-new');
    for (const key of ['nope', 'size', 'check', 'length']) assert.ok(lines.some((l) => l.includes(`skipped "${key}"`)), `${key} is named`);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('takeUpChoices: a second run with nothing new applies nothing', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [{ key: 'length', id: 1, words: 'One short sentence.' }]) }));
  try {
    miniRun(dir, { orca: orca.url });
    const first = await takeUpChoices({ dir, yes: true, logger: silent, now: () => new Date('2027-01-09T12:00:00Z') });
    assert.equal(first.applied.length, 1);
    const second = await takeUpChoices({ dir, yes: true, logger: silent, now: () => new Date('2027-01-10T12:00:00Z') });
    assert.equal(second.applied.length, 0);
    assert.equal(second.reason, 'nothing-new');
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('takeUpChoices: all or nothing when the config would become invalid', async () => {
  const dir = temp();
  // An invalid calendar date passes the YYYY-MM-DD shape check but fails config's
  // date format, so the whole batch (including the valid size change) is rolled back.
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [
    { key: 'size', id: 1, value: 15 },
    { key: 'age', id: 2, value: '2025-02-30' }
  ]) }));
  try {
    miniRun(dir, { orca: orca.url });
    await assert.rejects(() => takeUpChoices({ dir, yes: true, logger: silent }), /invalid/i);
    // Nothing was written: neither the valid size change nor the config.
    assert.equal(readConfigRaw(dir).shape.fan_out_max, 3);
    assert.ok(!readRunChoices(dir).choices.size.words && readRunChoices(dir).choices.size.value === undefined);
    assert.equal(readGraph(dir).run.shape.fan_out_max, 3);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('takeUpChoices: reset puts the value back and restores the choice way', async () => {
  const dir = temp();
  let stage = 0;
  const orca = await fakeOrca(() => {
    if (stage === 0) return { json: howPage('question-extraction:run', [{ key: 'size', id: 1, value: 15 }]) };
    return { json: howPage('question-extraction:run', [{ key: 'size', id: 2, reset: true }]) };
  });
  try {
    miniRun(dir, { orca: orca.url });
    await takeUpChoices({ dir, yes: true, logger: silent, now: () => new Date('2027-01-09T12:00:00Z') });
    assert.equal(readConfigRaw(dir).shape.fan_out_max, 15);
    stage = 1;
    await takeUpChoices({ dir, yes: true, logger: silent, now: () => new Date('2027-01-10T12:00:00Z') });
    const cfg = readConfigRaw(dir);
    assert.equal(cfg.shape.fan_out_max, 3, 'the old value is put back');
    const entry = readRunChoices(dir).choices.size;
    assert.equal(entry.value, undefined, 'value removed');
    assert.equal(entry.own, undefined, 'own removed');
    assert.equal(entry.followed, 2, 'followed kept');
    // way returns in the sheet (a reset choice is not "changed").
    const sheet = buildChoicesSheet({ dir, now: () => new Date('2026-12-31T00:00:00Z') });
    const size = sheet.choices.find((c) => c.key === 'size');
    assert.ok(size.way && size.way.includes('split.md'), 'the size choice gets its way back');
    assert.equal(size.change.followed, 2, 'Orca hears that the change back was followed');
    assert.equal(size.change.own, undefined);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

// ===========================================================================
// X6 — the choices sheet passes the repo's own orca-import/1 check
// ===========================================================================
test('an export carrying choices_sheet still passes validateOrcaImport', () => {
  // Build a minimal valid orca-import object and attach a sheet; the importer
  // ignores unknown top-level fields, so validation still passes.
  const dir = temp();
  try {
    miniRun(dir, { orca: null });
    writeJsonAtomic(join(dir, 'choices.json'), { format: 'qx-run-choices/1', orca: null, choices: {} });
    const sheet = buildChoicesSheet({ dir, now: () => new Date('2026-12-31T00:00:00Z') });
    const data = {
      format: 'orca-import/1',
      source: { key: 'question-extraction:run', name: 'question-extraction', version: '1', generated_on: '2026-12-31' },
      tag_groups: [],
      questions: [],
      answers: [],
      choices_sheet: sheet
    };
    assert.deepEqual(validateOrcaImport(data), []);
  } finally {
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

// ===========================================================================
// X — a whole qx update with a fake model and a fake Orca
// ===========================================================================
const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const AT = () => new Date('2026-12-26T12:00:00Z');

function e2eClient(meta = {}) {
  return {
    async searchPage() { return { totalResults: 0, entries: [] }; },
    async request(url) {
      const m = /id_list=([^&]+)/.exec(url);
      if (m) {
        const id = decodeURIComponent(m[1]);
        const d = meta[id];
        if (!d) return '<feed></feed>';
        return `<feed><entry><id>http://arxiv.org/abs/${id}</id><title>${d.title}</title><summary>${d.abstract || 'abs'}</summary><published>${d.published}T00:00:00Z</published><author><name>A. Author</name></author></entry></feed>`;
      }
      if (url.includes('/html/')) return `<html><body><main><p>${'word '.repeat(3000)}</p></main></body></html>`;
      return '<feed></feed>';
    },
    async requestBytes() { throw new Error('no pdf'); }
  };
}

function e2eModel() {
  return async (config, prompt) => {
    const usage = { inputTokens: 5, outputTokens: 5 };
    if (prompt.includes('Relevance screen')) return { text: JSON.stringify({ in_scope: true, reason: 'decomposition' }), usage };
    if (prompt.includes('Stage 1 — Extract')) {
      return { text: JSON.stringify({ goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false }, questions: [{ question: 'Does this new method decompose a small transformer cleanly?', answer: 'Yes, across several sizes and baselines under the reported settings.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }], stated_open_questions: [] }), usage };
    }
    if (prompt.includes('Verify — check')) return { text: JSON.stringify({ verifications: [{ ref: 'C0', status: 'faithful' }] }), usage };
    if (prompt.includes('# Place')) return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', relation: 'r', reason: 'r' }] }), usage };
    if (prompt.includes('Goal note')) return { text: JSON.stringify({ ideal: 'i', aspects: [], thread: '', disputes: '', dependencies: '', checks: [] }), usage };
    if (prompt.includes('Match raised')) return { text: JSON.stringify({ matches: [] }), usage };
    if (prompt.includes('Split an over-full')) return { text: JSON.stringify({ intermediates: [] }), usage };
    if (prompt.includes('# Self-review')) {
      const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((x) => x[1]);
      return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
    }
    if (prompt.includes('Reword why a question')) {
      const ids = [...prompt.matchAll(/^Item (\w+) \(/gm)].map((x) => x[1]);
      return { text: JSON.stringify({ reasons: ids.map((id) => ({ id, text: 'These examine closely related things and so belong near one another.' })) }), usage };
    }
    throw new Error('unexpected prompt: ' + prompt.slice(0, 60));
  };
}

function finishedRunWithExisting(dir, orca) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  const cfg = JSON.parse(readFileSync(paths.config, 'utf8'));
  cfg.shape = { fan_out_min: 2, fan_out_max: 3, max_depth: 4 };
  cfg.window = { from: '2025-01-01', to: '2026-12-31' };
  cfg.search = { ...(cfg.search || {}), source: 'openalex', terms: ['sparse autoencoder'] };
  cfg.export = { include_relations: true };
  writeJsonAtomic(paths.config, cfg);

  const graph = createGraph({ name: 'run', field: 'MI', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: cfg.window, shape: cfg.shape });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };
  const o1 = addOpen(graph, { question: 'How can a neural network be decomposed?', origin: 'seed_review', rationale: 'root', review }, { step: 'seed' });
  const o2 = addOpen(graph, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'child', review }, { step: 'seed' });
  const c1 = addClosed(graph, { question: 'an existing result?', parentIds: [o2], answers: [{ paper_id: 'arxiv-existing', answer: 'Known.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' }, { step: 'place' });
  graph.papers = [{ id: 'arxiv-existing', title: 'Existing paper', link: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [c1], placed_seq: 1, late: false }];
  writeJsonAtomic(paths.graph, graph);

  writeJsonAtomic(paths.papers, { papers: [{ id: 'arxiv-existing', arxiv_id: '2501.09999', title: 'Existing paper', url: 'https://arxiv.org/abs/existing', published: '2025-02-01', screen: 'in_scope', text_status: 'full_text', input_type: 'full_text', text_path: 'cache/arxiv-existing.txt', char_count: 9000, processed: true }] });
  const existingStage1 = {
    paper_doi: 'arXiv:2501.09999', input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.9', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'none', stated_motivation: { statement: 'x', cites_seed_review: false },
    questions: [{ question: 'an existing result?', answer: 'Known.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: [], verification: [{ question: 'an existing result?', status: 'faithful' }]
  };
  writeFileAtomic(join(paths.stage1Dir, 'arxiv-existing.stage1.json'), JSON.stringify(existingStage1, null, 2) + '\n');
  // cached text for the existing paper (not re-read, but present).
  writeFileAtomic(join(dir, 'cache', 'arxiv-existing.txt'), 'word '.repeat(3000));
  writeJsonAtomic(paths.sources, [{ arxiv_id: '2501.00050' }, { arxiv_id: '2501.00051' }]);
  writeJsonAtomic(join(dir, 'choices.json'), { format: 'qx-run-choices/1', orca, choices: {} });
  return { paths, existingStage1 };
}

test('a whole update takes up one worded and one setting change, adds two papers, and exports a choices sheet', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [
    { key: 'length', id: 12, words: 'An answer is one sentence of at most 25 words.' },
    { key: 'size', id: 13, value: 15 }
  ]) }));
  const lines = [];
  const logger = { log: (m) => lines.push(String(m)), error: () => {} };
  try {
    const { paths, existingStage1 } = finishedRunWithExisting(dir, orca.url);
    const arxivClient = e2eClient({
      '2501.00050': { title: 'New paper A', published: '2025-06-01', abstract: 'abs' },
      '2501.00051': { title: 'New paper B', published: '2025-07-01', abstract: 'abs' }
    });
    const res = await updateRun({ dir, env: ENV, yes: true, client: e2eClient(), arxivClient, callModelImpl: e2eModel(), now: AT, logger });
    assert.ok(res.added >= 2, `two new papers were added (got ${res.added})`);

    // The old paper's stage 1 record and its questions are unchanged.
    assert.deepEqual(readStage1(dir, 'arxiv-existing'), existingStage1);

    // Only the new papers carry owner_choices, and it names the change (12).
    for (const id of ['arxiv-2501.00050', 'arxiv-2501.00051']) {
      const s1 = readStage1(dir, id);
      assert.ok(s1, `${id} was extracted`);
      assert.deepEqual(s1.provenance.owner_choices, { length: 12 }, `${id} records the length change`);
      assert.equal(validateRecord(s1, 1).valid, true, `${id} is a valid stage 1 record`);
    }
    assert.equal(readStage1(dir, 'arxiv-existing').provenance.owner_choices, undefined, 'the old paper has no owner_choices');

    // Group size reached config and graph.
    assert.equal(readConfigRaw(dir).shape.fan_out_max, 15);
    assert.equal(readGraph(dir).run.shape.fan_out_max, 15);

    // The terminal opened with the changes, as X8 requires.
    assert.ok(lines.some((l) => l.includes('2 choices were changed in Orca:')), 'terminal announced the changes');

    // update.md has the choices section.
    const updFolder = readdirSync(paths.updatesDir).filter((n) => /\d/.test(n)).sort().pop();
    const updateMd = readFileSync(join(paths.updatesDir, updFolder, 'report.md'), 'utf8');
    assert.ok(updateMd.includes('## Choices changed with this update'), 'update.md lists the changes');

    // The export carries a valid choices sheet: the changed choices have a followed
    // number and no way; the length result is the "since the change" sentence.
    const exportData = JSON.parse(readFileSync(paths.orcaImport, 'utf8'));
    assert.ok(exportData.choices_sheet, 'the export carries choices_sheet');
    assert.deepEqual(validateOrcaImport(exportData), [], 'the export still validates against orca-import/1');
    const byKey = Object.fromEntries(exportData.choices_sheet.choices.map((c) => [c.key, c]));
    assert.equal(byKey.length.change.followed, 12);
    assert.equal(byKey.length.way, undefined, 'a changed choice has no way');
    assert.equal(byKey.size.change.value, 15);
    assert.equal(byKey.size.way, undefined);
    assert.ok(/^Since the change, 2 papers:/.test(byKey.length.result || ''), `length result is the since-change sentence (got "${byKey.length.result}")`);
    // An unchanged measured choice keeps its GitHub way.
    assert.ok(byKey.check.way && byKey.check.way.includes('verify.md'));
    // The settings file left the tool's repository, so its link names the last version
    // that holds it; the path and name, which Orca joins by, stay.
    assert.match(byKey.sources.way, /\/blob\/58c7b17[0-9a-f]{33}\/runs\/mechinterp-decomposition\/config\.json#sources-search-phrases$/);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('an update that took up a change, was not confirmed and then ran still names the change in its report', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', [{ key: 'size', id: 13, value: 15 }]) }));
  try {
    const { paths } = finishedRunWithExisting(dir, orca.url);
    const arxivClient = e2eClient({ '2501.00050': { title: 'New paper A', published: '2025-06-01', abstract: 'abs' }, '2501.00051': { title: 'New paper B', published: '2025-07-01', abstract: 'abs' } });
    const answers = ['y', 'n']; // yes to the change, no to the cost
    const common = { dir, env: ENV, client: e2eClient(), arxivClient, callModelImpl: e2eModel(), now: AT, logger: silent };
    await updateRun({ ...common, yes: false, interactive: true, ask: async () => answers.shift() });
    assert.equal(answers.length, 0, 'both questions were asked');
    await updateRun({ ...common, yes: true });
    const folder = readdirSync(paths.updatesDir).filter((n) => /\d/.test(n)).sort().pop();
    const report = readFileSync(join(paths.updatesDir, folder, 'report.md'), 'utf8');
    assert.ok(report.includes('## Choices changed with this update') && report.includes('passes 15 questions'));
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('a dry run of a consolidation takes up nothing', async () => {
  const dir = temp();
  let asked = 0;
  const orca = await fakeOrca(() => { asked += 1; return { json: howPage('question-extraction:run', [{ key: 'size', id: 13, value: 15 }]) }; });
  try {
    finishedRunWithExisting(dir, orca.url);
    await consolidateRun({ dir, env: ENV, dryRun: true, yes: true, callModelImpl: e2eModel(), now: AT, logger: silent });
    assert.equal(asked, 0);
    assert.equal(readConfigRaw(dir).shape.fan_out_max, 3);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('the same update without a choices.json writes no choices_sheet', async () => {
  const dir = temp();
  const orca = await fakeOrca(() => ({ json: howPage('question-extraction:run', []) }));
  try {
    const { paths } = finishedRunWithExisting(dir, orca.url);
    rmSync(join(dir, 'choices.json')); // no run choices at all
    const arxivClient = e2eClient({ '2501.00050': { title: 'New paper A', published: '2025-06-01', abstract: 'abs' }, '2501.00051': { title: 'New paper B', published: '2025-07-01', abstract: 'abs' } });
    await updateRun({ dir, env: ENV, yes: true, client: e2eClient(), arxivClient, callModelImpl: e2eModel(), now: AT, logger: silent });
    const exportData = JSON.parse(readFileSync(paths.orcaImport, 'utf8'));
    assert.equal(exportData.choices_sheet, undefined, 'no choices.json means no choices_sheet');
    assert.deepEqual(validateOrcaImport(exportData), []);
    // New papers read without a change carry no owner_choices.
    assert.equal(readStage1(dir, 'arxiv-2501.00050').provenance.owner_choices, undefined);
  } finally {
    await orca.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

export { fakeOrca, miniRun };
