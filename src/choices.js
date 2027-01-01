import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { rootDir, readJson } from './paths.js';
import { runPaths, readGraph, readPapers } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { validateConfig } from './validate.js';
import { QxError } from './errors.js';

// Phase X — Choices from Orca (docs/CHOICES.md). An owner changes how the graph is
// made on Orca's "How this graph is made" page; the next run reads the change,
// works by it, and its export keeps Orca's numbers up to date.

// --- The two files -----------------------------------------------------------

// tool-choices.json in the repository root: which choices this tool makes, in the
// page's order, and what can be changed. The same for every run.
export function readToolChoices() {
  const path = join(rootDir, 'tool-choices.json');
  if (!existsSync(path)) throw new QxError(`Missing ${path}; the choices table is part of the tool.`);
  return readJson(path);
}

// The set of choice keys this tool knows (for validating prompt choice marks and
// incoming changes). Cached, since tool-choices.json never changes within a run.
let cachedKeys = null;
export function toolChoiceKeys() {
  if (!cachedKeys) cachedKeys = new Set(readToolChoices().choices.map((c) => c.key));
  return cachedKeys;
}

// The tool-choices entry for a key, or undefined.
export function toolChoiceFor(tool, key) {
  return (tool.choices || []).find((c) => c.key === key);
}

// A plain local date YYYY-MM-DD (its own copy, so this module does not import the
// exporter and create a cycle).
export function localDate(now = new Date()) {
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

// A number the way Orca's page shows it: 2263 -> "2,263".
function grouped(n) {
  return Number(n).toLocaleString('en-US');
}

// Read a raw config.json without readConfig's in-memory additions (readConfig adds
// the reach sentence to scope; writing that back would leak it into the file).
function readRawConfig(dir) {
  const { config } = runPaths(dir);
  if (!existsSync(config)) throw new QxError(`No config.json in ${dir}.`);
  return readJson(config);
}

// The value at a dotted config path ("shape.fan_out_max").
function atPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

// Set the value at a dotted config path, creating objects on the way.
function setAtPath(obj, path, value) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (o[parts[i]] == null || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = value;
}

// A setting's value the way Orca's page writes it: a date in words and a model by
// its label. Orca makes the same sentence when the change is saved, so the two agree.
function shownValue(kind, value) {
  if (kind === 'date') return longDate(value);
  if (kind === 'pick') return (readToolChoices().model_labels || {})[value] || String(value);
  return String(value);
}

// Render a setting's `here` sentence from its change.text and a value, handling
// list ({count}), the zero text, and the plain {value} case.
function renderSettingHere(choice, value) {
  const ch = choice.change || {};
  if (ch.kind === 'list') {
    const count = Array.isArray(value) ? value.length : Number(value) || 0;
    return String(ch.text || choice.here).replace('{count}', grouped(count));
  }
  if (ch.kind === 'number' && Number(value) === 0 && ch.text_zero) return ch.text_zero;
  if (ch.text) return ch.text.replace('{value}', () => shownValue(ch.kind, value));
  return choice.here;
}

// readRunChoices(dir): the state of one run (runs/<run>/choices.json). A run with
// no such file works as before — the defaults from tool-choices.json, with the
// settings' sentences filled from config.json. Returns { format, orca, choices }.
export function readRunChoices(dir) {
  const tool = readToolChoices();
  const { dir: runDir } = runPaths(dir);
  const file = join(runDir, 'choices.json');
  const stored = existsSync(file) ? readJson(file) : null;
  const choices = {};
  let config = null;
  try {
    config = readRawConfig(dir);
  } catch {
    config = null;
  }
  for (const choice of tool.choices) {
    if (stored && stored.choices && stored.choices[choice.key]) {
      choices[choice.key] = stored.choices[choice.key];
      continue;
    }
    // Default (unchanged): the tool's `here`, filled from config for a setting.
    let here = choice.here;
    const cfgPath = choice.change && choice.change.config;
    if (cfgPath && config) {
      const v = atPath(config, cfgPath);
      if (v !== undefined) here = renderSettingHere(choice, v);
    }
    choices[choice.key] = { here };
  }
  return {
    format: (stored && stored.format) || 'qx-run-choices/1',
    orca: stored ? stored.orca ?? null : null,
    choices
  };
}

// A choice is "changed" when it carries an owner override: words for a worded
// choice, or a value for a setting. A reset keeps `followed` but removes both, so a
// reset choice reads as unchanged again (and gets its `way` back).
export function isChanged(entry) {
  return Boolean(entry && (typeof entry.words === 'string' || entry.value !== undefined));
}

// The owner's words for a changed worded choice, or null. Used by the prompt loader.
export function changedWordsFor(runChoices, key) {
  const e = runChoices && runChoices.choices && runChoices.choices[key];
  return e && typeof e.words === 'string' ? e.words : null;
}

// The owner_choices stamp for a stage 1 record (X5): for each of `length` and
// `split` that is changed, the number of the change it follows. {} when neither is
// changed.
export function ownerChoiceStamp(runChoices) {
  const out = {};
  for (const key of ['length', 'split']) {
    const e = runChoices && runChoices.choices && runChoices.choices[key];
    if (e && typeof e.followed === 'number' && typeof e.words === 'string') out[key] = e.followed;
  }
  return out;
}

// --- Prompt choice marks (X3) ------------------------------------------------

// The rule text put in place of a marked passage for a changed worded choice.
// The owner's words are text, not a template: "{{"/"}}" become "{"/"}" and line
// breaks become spaces before they are inserted (X3).
export function ruleText(words) {
  const plain = String(words).replace(/\{\{/g, '{').replace(/\}\}/g, '}').replace(/[\r\n]+/g, ' ');
  return `The owner of this graph has decided: “${plain}”`;
}

const OPEN_MARK = /<!--\s*choice:([A-Za-z_]+)\s*(?:\|([\s\S]*?))?-->/;
const ANY_MARK = /<!--\s*choice:([A-Za-z_]+)\s*(?:\|[\s\S]*?)?-->|<!--\s*\/choice\s*-->/g;
const FULL_MARK = /<!--\s*choice:([A-Za-z_]+)\s*(?:\|([\s\S]*?))?-->([\s\S]*?)<!--\s*\/choice\s*-->/g;

// Validate that a prompt's choice marks are well formed: every mark names a known
// choice, is closed, and none nest. Throws a QxError naming the problem. Checked on
// the original text, before any owner words are inserted, so owner words that
// themselves contain "<!-- /choice -->" never trip the check (X3, the special
// characters note).
function validateMarks(text, name) {
  const keys = toolChoiceKeys();
  let depth = 0;
  let m;
  ANY_MARK.lastIndex = 0;
  while ((m = ANY_MARK.exec(text))) {
    const isOpen = m[0] !== '<!-- /choice -->' && /choice:/.test(m[0]);
    if (isOpen) {
      if (depth !== 0) throw new QxError(`Prompt ${name}: choice marks must not nest (near "${m[0]}").`);
      if (!keys.has(m[1])) throw new QxError(`Prompt ${name}: choice mark names unknown choice "${m[1]}".`);
      depth = 1;
    } else {
      if (depth !== 1) throw new QxError(`Prompt ${name}: a closing choice mark has no opening mark.`);
      depth = 0;
    }
  }
  if (depth !== 0) throw new QxError(`Prompt ${name}: a choice mark is not closed.`);
}

// Resolve every choice mark in a prompt. Without `choices` (or for an unchanged
// choice) the mark disappears and the passage stays, byte for byte. For a changed
// worded choice the passage is replaced by what stands behind the bar with {rule}
// filled in; without a bar it is replaced by {rule} alone; with a bar and nothing
// behind it the passage is left out (X3).
export function applyChoiceMarks(text, choices, name = 'prompt') {
  if (!/<!--\s*choice:/.test(text)) return text; // fast path: no marks
  validateMarks(text, name);
  return text.replace(FULL_MARK, (_m, key, template, body) => {
    const words = changedWordsFor(choices, key);
    if (words == null) return body; // unchanged: keep the passage verbatim
    const rule = ruleText(words);
    if (template === undefined) return rule; // no bar: the rule alone
    if (template.trim() === '') return ''; // a bar with nothing behind it: left out
    // The one space on each side of "| … " belongs to the mark, not to the prompt.
    const inner = template.replace(/^ /, '').replace(/ $/, '');
    // A function replacer inserts the rule literally, so "$&" or quotes in the
    // owner's words change nothing else.
    return inner.replace(/\{rule\}/g, () => rule);
  });
}

// --- Numbers (X7) ------------------------------------------------------------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2025-01-01" -> "January 2025".
function monthYear(date) {
  const m = String(date || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return String(date || '');
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

// Read every stage 1 record for a run, each tagged with its filesystem paper id
// (the stage1/<id>.stage1.json name), which is the id a graph answer carries.
function readAllStage1(dir) {
  const { stage1Dir } = runPaths(dir);
  if (!existsSync(stage1Dir)) return [];
  return readdirSync(stage1Dir)
    .filter((f) => f.endsWith('.stage1.json'))
    .map((f) => {
      try {
        const rec = readJson(join(stage1Dir, f));
        rec.__paperId = f.slice(0, -'.stage1.json'.length);
        return rec;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

// The active children count for every node id in a graph.
function childrenCountMap(graph) {
  const map = new Map();
  for (const n of graph.nodes) {
    if (n.status !== 'active') continue;
    for (const p of n.parent_ids || []) map.set(p, (map.get(p) || 0) + 1);
  }
  return map;
}

// The number of the change a paper was read by for a worded choice (length/split),
// from provenance.owner_choices. null when the paper carries none.
function ownerChoiceNumber(record, key) {
  const oc = record && record.provenance && record.provenance.owner_choices;
  return oc && Number.isInteger(oc[key]) ? oc[key] : null;
}

// Compute all eight counted sentences (X7) from a run's own files. `runChoices`
// carries each choice's `followed` number, used for the length/split "since the
// change" sentences. Returns { key: sentence-or-null }.
export function computeMeasures(dir, runChoices = null) {
  const graph = readGraph(dir);
  if (!graph) return {};
  const papers = (() => {
    try {
      return readPapers(dir).papers || [];
    } catch {
      return [];
    }
  })();
  const config = (() => {
    try {
      return readRawConfig(dir);
    } catch {
      return {};
    }
  })();
  const records = readAllStage1(dir);
  // Questions that a person added in Orca count for the size of groups and for nothing
  // else (AA5): they say how large a group is, not how this tool works.
  const active = graph.nodes.filter((n) => n.status === 'active');
  const childCount = childrenCountMap(graph);
  const own = active.filter((n) => n.origin !== 'person');
  const ownChildCount = childrenCountMap({ nodes: own });
  const out = {};

  // sources
  out.sources = `${grouped(papers.length)} works found, ${grouped(papers.filter((p) => p.screen === 'in_scope').length)} kept.`;

  // age
  const from = (config.window && config.window.from) || '';
  const processedGraph = (graph.papers || []).filter((p) => p.processed);
  const fromOn = processedGraph.filter((p) => String(p.published || '') >= from).length;
  out.age = `Papers from ${monthYear(from)} on: ${grouped(fromOn)} of the ${grouped(processedGraph.length)}.`;

  // split (and its "since the change" variant)
  const splitEntry = runChoices && runChoices.choices && runChoices.choices.split;
  const splitFollowed = isChanged(splitEntry) ? splitEntry.followed : null;
  const splitRecords = splitFollowed
    ? records.filter((r) => ownerChoiceNumber(r, 'split') === splitFollowed)
    : records;
  out.split = splitSentence(splitRecords, Boolean(splitFollowed));

  // same
  const activeClosed = own.filter((n) => n.kind === 'closed');
  const sameMulti = activeClosed.filter((n) => new Set((n.answers || []).map((a) => a.paper_id)).size > 1).length;
  out.same = `${grouped(sameMulti)} of ${grouped(activeClosed.length)} questions have answers from more than one paper.`;

  // raised
  const activeStated = active.filter((n) => n.kind === 'open' && n.origin === 'stated_in_paper');
  const raisedDenom = records.reduce((a, r) => a + (r.stated_open_questions || []).length, 0);
  const takenUp = activeStated.filter((n) => (ownChildCount.get(n.id) || 0) > 0).length;
  const scopeExt = records.reduce((a, r) => a + (r.stated_open_questions || []).filter((q) => q.kind === 'scope_extension').length, 0);
  out.raised =
    `${grouped(activeStated.length)} of ${grouped(raisedDenom)} kept, and later papers have taken up ${grouped(takenUp)} of them. ` +
    `Left out, among others: ${grouped(scopeExt)} that ask whether the paper’s result holds more widely.`;

  // length (and its "since the change" variant)
  const lengthEntry = runChoices && runChoices.choices && runChoices.choices.length;
  const lengthFollowed = isChanged(lengthEntry) ? lengthEntry.followed : null;
  out.length = lengthFollowed ? lengthSinceSentence(activeClosed, records, lengthFollowed) : lengthSentence(activeClosed);

  // check
  let verdicts = 0;
  let corrected = 0;
  for (const r of records) for (const v of r.verification || []) { verdicts += 1; if (v.status === 'corrected') corrected += 1; }
  out.check = `${grouped(corrected)} of ${grouped(verdicts)} answers corrected.`;

  // size
  const limit = (graph.run && graph.run.shape && graph.run.shape.fan_out_max) || (config.shape && config.shape.fan_out_max) || 10;
  const groups = active.filter((n) => n.kind === 'open' && (childCount.get(n.id) || 0) > 0);
  const over = groups.filter((n) => (childCount.get(n.id) || 0) > limit).length;
  const largest = groups.reduce((mx, n) => Math.max(mx, childCount.get(n.id) || 0), 0);
  out.size = `${grouped(over)} of ${grouped(groups.length)} groups are larger than ${numberWord(limit)}, the largest has ${grouped(largest)}.`;

  return out;
}

// Ten is written "ten" (X7); other limits as digits.
function numberWord(n) {
  return n === 10 ? 'ten' : grouped(n);
}

function splitStats(records) {
  const counts = records.map((r) => (r.questions || []).length);
  const sum = counts.reduce((a, b) => a + b, 0);
  return {
    n: counts.length,
    avg: counts.length ? sum / counts.length : 0,
    min: counts.length ? Math.min(...counts) : 0,
    max: counts.length ? Math.max(...counts) : 0
  };
}

// "1 paper", "10 papers".
function paperCount(n) {
  return `${grouped(n)} paper${n === 1 ? '' : 's'}`;
}

function splitSentence(records, since) {
  const s = splitStats(records);
  if (since && s.n === 0) return null;
  const body = `${s.avg.toFixed(1)} questions a paper on average, from ${s.min} to ${s.max}.`;
  return since ? `Since the change, ${paperCount(s.n)}: ${body}` : body;
}

function lengthStats(nodes) {
  let total = 0;
  let count = 0;
  let over = 0;
  for (const n of nodes) {
    for (const a of n.answers || []) {
      const w = String(a.answer || '').split(' ').filter(Boolean).length;
      total += w;
      count += 1;
      if (w > 40) over += 1;
    }
  }
  return { avg: count ? Math.round(total / count) : 0, over, count };
}

function lengthSentence(activeClosed) {
  const s = lengthStats(activeClosed);
  return `${s.avg} words on average. ${grouped(s.over)} of ${grouped(s.count)} answers go over 40.`;
}

// "Since the change, N papers: X words on average." — answers of active closed
// questions whose answer paper was read by the change (provenance.owner_choices).
// An answer's paper_id is the graph paper id; a record's paper_doi may differ, so
// match a record to a paper id by either the doi or the paper id field.
function lengthSinceSentence(activeClosed, records, followed) {
  const sincePaperIds = new Set();
  for (const r of records) {
    if (ownerChoiceNumber(r, 'length') === followed) {
      if (r.__paperId) sincePaperIds.add(r.__paperId);
      if (r.paper_doi) sincePaperIds.add(r.paper_doi);
    }
  }
  let total = 0;
  let count = 0;
  const seenPapers = new Set();
  for (const n of activeClosed) {
    for (const a of n.answers || []) {
      if (!sincePaperIds.has(a.paper_id)) continue;
      seenPapers.add(a.paper_id);
      total += String(a.answer || '').split(' ').filter(Boolean).length;
      count += 1;
    }
  }
  if (count === 0) return null;
  return `Since the change, ${paperCount(seenPapers.size)}: ${Math.round(total / count)} words on average.`;
}

// --- The way (GitHub link, X6) -----------------------------------------------

// The newest commit of this branch that is also on origin/main, so a link points
// at code that has been pushed; "main" when git cannot answer.
let cachedCommit;
export function wayCommit() {
  if (cachedCommit !== undefined) return cachedCommit;
  try {
    cachedCommit = execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: rootDir, encoding: 'utf8' }).trim() || 'main';
  } catch {
    cachedCommit = 'main';
  }
  return cachedCommit;
}

// SPEC.md's version (its "Version X.Y." line), for orca-choices source.version.
// Reimplemented here so this module never imports the exporter (which imports it).
function specVersion() {
  const text = readFileSync(join(rootDir, 'SPEC.md'), 'utf8');
  const m = text.match(/Version\s+([\d]+(?:\.[\d]+)*)/);
  return m ? m[1] : '0';
}

// The export source key a run's graph carries (question-extraction:<run name>).
export function runSourceKey(dir) {
  const graph = readGraph(dir);
  const name = (graph && graph.run && graph.run.name) || 'run';
  return `question-extraction:${name}`;
}

// "2026-12-31" -> "December 31, 2026" (for a stored result's "Counted …" suffix).
function longDate(date) {
  const m = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(date || '');
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

// --- X6. The choices file Orca gets ------------------------------------------

// The model options for a pick choice: the config's priced models, with their
// labels from tool-choices. [] when none have a price.
function pricedModelOptions(tool, config) {
  const prices = (config && config.prices_usd_per_mtok) || {};
  const labels = tool.model_labels || {};
  return Object.keys(prices).map((m) => ({ value: m, label: labels[m] || m }));
}

// Build the `change` block for a choice in the sheet (X6). For start/code only the
// kind; otherwise the text fields, the current value, options, and — after a change
// — `own` and `followed`.
function sheetChange(tool, choice, entry, config) {
  const ch = choice.change || {};
  if (ch.kind === 'start' || ch.kind === 'code') return { kind: ch.kind };
  const out = { kind: ch.kind };
  for (const k of ['text', 'text_zero', 'min', 'max', 'applies', 'note']) if (ch[k] !== undefined) out[k] = ch[k];
  if (ch.config) {
    const v = atPath(config || {}, ch.config);
    if (v !== undefined) out.value = v;
  }
  if (ch.kind === 'pick') out.options = pricedModelOptions(tool, config);
  if (isChanged(entry)) {
    out.own = ch.kind === 'words' ? (entry.own && entry.own.here) : (entry.own && entry.own.value);
  }
  // Also after "Back to the tool's own way": Orca closes a waiting change only when
  // its number comes back.
  if (Number.isInteger(entry.followed)) out.followed = entry.followed;
  return out;
}

// The `way` (GitHub link) for a choice, or undefined for a changed choice (the link
// stands for the tool's own way, which the owner has overridden).
function sheetWay(tool, choice, entry) {
  if (isChanged(entry)) return undefined;
  const w = choice.way;
  if (!w || !w.path) return undefined;
  const url = tool.tool && tool.tool.url;
  if (!url) return undefined;
  // A `version` names the last one that holds the file: the graph's settings left this
  // repository in January 2027. The address itself must stay, because Orca joins a
  // choice with the other graphs' ways by its path and name.
  return `${url}/blob/${w.version || wayCommit()}/${w.path}#${w.name}`;
}

// The `result` sentence for a choice in the sheet (X6): a measured choice shows the
// counted sentence (X7) and then its note; an unmeasured one shows the stored
// result, with a "Counted …" suffix when its count is older than today. After a
// change, what was said about the old way is left out.
function sheetResult(choice, entry, measures, today) {
  if (choice.measure) {
    const sentence = measures[choice.measure];
    if (!sentence) return undefined; // e.g. a length/split change with no new paper yet
    if (!isChanged(entry) && entry.note) return `${sentence} ${entry.note}`;
    return sentence;
  }
  if (isChanged(entry)) return undefined; // the stored result describes the old way
  if (!entry.result) return undefined;
  let r = entry.result;
  if (entry.counted_on && entry.counted_on !== today) r = `${r} Counted ${longDate(entry.counted_on)}.`;
  return r;
}

// buildChoicesSheet({ dir }): { tool, choices, basics } in the IMPORT_FORMAT "The
// choices file" shape (X6), built from tool-choices.json, the run's choices.json
// and the counted numbers. `qx export orca` nests it under `choices_sheet`; `qx
// choices` writes it as its own orca-choices/1 file.
export function buildChoicesSheet({ dir, now = () => new Date() }) {
  const tool = readToolChoices();
  const runChoices = readRunChoices(dir);
  const config = (() => {
    try {
      return readRawConfig(dir);
    } catch {
      return {};
    }
  })();
  const measures = computeMeasures(dir, runChoices);
  const today = localDate(now());

  const choices = tool.choices.map((choice) => {
    const entry = runChoices.choices[choice.key] || { here: choice.here };
    const out = {
      key: choice.key,
      group: choice.group,
      question: choice.question,
      here: entry.here
    };
    if (entry.example) out.example = entry.example;
    const result = sheetResult(choice, entry, measures, today);
    if (result) out.result = result;
    const way = sheetWay(tool, choice, entry);
    if (way) out.way = way;
    out.change = sheetChange(tool, choice, entry, config);
    return out;
  });

  return { tool: tool.tool, choices, basics: tool.basics };
}

// --- X2. Taking up changes ---------------------------------------------------

// Default interactive confirm (X2 step 5). Tests inject `ask`/`interactive`.
async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Use these from now on? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// The address of one of a community's pages for this tool ("how" or "edits"), from
// the community's link. Returns { url, protocolOk }.
function orcaAddress(orcaUrl, page, query) {
  const u = new URL(orcaUrl);
  const slug = u.pathname.split('/').filter(Boolean).pop() || '';
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  const protocolOk = u.protocol === 'https:' || (u.protocol === 'http:' && local);
  return { url: `${u.origin}/api/communities/${slug}/${page}${query ? `?${new URLSearchParams(query)}` : ''}`, protocolOk };
}

// Read GET <origin>/api/communities/<slug>/<page>, for the choices (X2 step 2) and for
// what people changed (Phase AA). Never throws for a network problem, a non-2xx status
// or non-JSON: returns { ok: false, problem } with, for a status, also `status` and the
// answer's JSON as `data` (null when it has none), so the run can go on. 20-second
// timeout, no key, no login.
export async function fetchOrca(orcaUrl, page, { query = null, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  let address;
  try {
    address = orcaAddress(orcaUrl, page, query);
  } catch {
    return { ok: false, problem: `Orca address "${orcaUrl}" is not a valid URL` };
  }
  if (!address.protocolOk) return { ok: false, problem: `Orca address must be https (got "${orcaUrl}")` };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(address.url, { signal: controller.signal, headers: { accept: 'application/json' } });
    const answer = async () => {
      try {
        return JSON.parse(await res.text());
      } catch {
        return null;
      }
    };
    if (!res.ok) return { ok: false, status: res.status, data: await answer(), problem: `Orca page answered ${res.status}` };
    const text = await res.text();
    try {
      return { ok: true, data: JSON.parse(text) };
    } catch {
      return { ok: false, problem: 'Orca page did not answer with JSON' };
    }
  } catch (err) {
    return { ok: false, problem: `Orca page could not be read (${err.message})` };
  } finally {
    clearTimeout(timer);
  }
}

// Validate and classify one incoming change against a tool choice and the config.
// Returns { ok: true, kind, value|words, reset } or { ok: false, reason }.
function classifyChange(change, choice, config) {
  const ch = choice.change || {};
  if (change.reset === true) return { ok: true, reset: true, kind: ch.kind };
  if (ch.kind === 'start' || ch.kind === 'code') return { ok: false, reason: `choice "${choice.key}" cannot be changed` };
  if (ch.kind === 'words') {
    if (typeof change.words !== 'string') return { ok: false, reason: `choice "${choice.key}" needs words` };
    if (change.words.length > 500) return { ok: false, reason: `words for "${choice.key}" are over 500 characters` };
    return { ok: true, kind: 'words', words: change.words };
  }
  const value = change.value;
  if (ch.kind === 'number') {
    if (!Number.isInteger(value)) return { ok: false, reason: `value for "${choice.key}" must be a whole number` };
    if (ch.min !== undefined && value < ch.min) return { ok: false, reason: `value for "${choice.key}" is below ${ch.min}` };
    if (ch.max !== undefined && value > ch.max) return { ok: false, reason: `value for "${choice.key}" is above ${ch.max}` };
    return { ok: true, kind: 'number', value };
  }
  if (ch.kind === 'date') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
      return { ok: false, reason: `value for "${choice.key}" must be a YYYY-MM-DD date` };
    }
    return { ok: true, kind: 'date', value };
  }
  if (ch.kind === 'pick') {
    const prices = (config && config.prices_usd_per_mtok) || {};
    if (typeof value !== 'string' || !prices[value]) return { ok: false, reason: `model "${value}" for "${choice.key}" has no price in config.json` };
    return { ok: true, kind: 'pick', value };
  }
  if (ch.kind === 'list') {
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return { ok: false, reason: `value for "${choice.key}" must be a list of phrases` };
    return { ok: true, kind: 'list', value };
  }
  return { ok: false, reason: `choice "${choice.key}" has an unknown change kind` };
}

// The state an `own` snapshot keeps of a choice before its first change (X1).
function captureOwn(entry, oldValue) {
  const own = {};
  for (const k of ['here', 'result', 'counted_on', 'note', 'example']) if (entry[k] !== undefined) own[k] = entry[k];
  if (oldValue !== undefined) own.value = oldValue;
  return own;
}

// Write runs/<run>/choices.json.
export function writeRunChoices(dir, runChoices) {
  writeJsonAtomic(join(runPaths(dir).dir, 'choices.json'), runChoices);
}

// takeUpChoices (X2): read the owner's changes from Orca, show the applicable ones,
// confirm once, and store them — worded choices into choices.json, settings into
// config.json (and graph.json for group size), all or nothing. Never stops a run
// for a network problem; stops only when the address belongs to another graph, or
// when a setting change would make config.json invalid. Returns a summary.
export async function takeUpChoices({
  dir,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl = globalThis.fetch,
  resuming = false,
  now = () => new Date(),
  logger = console
}) {
  const stored = readRunChoices(dir);
  if (!stored.orca) return { applied: [], reason: 'no-orca' };
  // A confirmed update being resumed keeps its one set of choices (X2 "When").
  if (resuming) {
    logger.log('Changes made in Orca since then are used from the next update on.');
    return { applied: [], reason: 'resuming' };
  }

  const tool = readToolChoices();
  const config = readRawConfig(dir);
  const how = await fetchOrca(stored.orca, 'how', { fetchImpl });
  if (!how.ok) {
    logger.log(`${how.problem}; using the stored choices.`);
    return { applied: [], reason: 'unreachable' };
  }
  const data = how.data || {};
  const sourceKey = runSourceKey(dir);
  if (data.sourceKey != null && data.sourceKey !== sourceKey) {
    throw new QxError(
      `The Orca page at ${stored.orca} belongs to another graph (its source key is "${data.sourceKey}", not "${sourceKey}"). ` +
        'Fix the `orca` address in choices.json.'
    );
  }

  const byKey = new Map(tool.choices.map((c) => [c.key, c]));
  const applicable = [];
  // Orca lists the page's choices; a change that waits stands in `pending` of its
  // choice: { id, words, value, reset, here, since }, the unused ones null.
  const waiting = (Array.isArray(data.choices) ? data.choices : [])
    .filter((c) => c && c.pending && Number.isInteger(c.pending.id))
    .map((c) => ({ ...c.pending, key: c.key }));
  for (const change of waiting) {
    const choice = byKey.get(change.key);
    if (!choice) {
      logger.log(`  · skipped "${change.key}": this tool has no such choice.`);
      continue;
    }
    const current = stored.choices[change.key] || { here: choice.here };
    // Already taken: the stored change number matches.
    if (typeof current.followed === 'number' && current.followed === change.id) continue;
    const c = classifyChange(change, choice, config);
    if (!c.ok) {
      logger.log(`  · skipped "${change.key}": ${c.reason}.`);
      continue;
    }
    applicable.push({ change, choice, current, c });
  }

  if (!applicable.length) return { applied: [], reason: 'nothing-new' };

  // Show what is left (X2 step 5, X8): the question, the old and the new sentence,
  // and what the change applies to.
  const describe = (item) => {
    const { choice, current, c } = item;
    const now_ = current.here;
    let next;
    if (c.reset) next = (current.own || current).here || choice.here;
    else if (c.kind === 'words') next = ruleSentence(c.words);
    else next = renderSettingHere(choice, c.value);
    return { key: choice.key, question: choice.question, now: now_, new: next, applies: (choice.change || {}).applies || '' };
  };
  const shown = applicable.map(describe);
  logger.log(`${shown.length} choice${shown.length === 1 ? ' was' : 's were'} changed in Orca:\n`);
  for (const s of shown) {
    logger.log(`  ${s.question}`);
    logger.log(`    now:  ${s.now}`);
    logger.log(`    new:  ${s.new}`);
    if (s.applies) logger.log(`    ${s.applies}`);
    logger.log('');
  }

  if (!yes) {
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; the changes are left for later.');
      return { applied: [], pending: shown, reason: 'not-confirmed' };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      logger.log('Left the changes for later.');
      return { applied: [], pending: shown, reason: 'declined' };
    }
  }

  // Store, all or nothing. Build the new choices, the new config and the new group
  // size; validate the config before writing anything (X4).
  const today = localDate(now());
  const newChoices = structuredClone(stored);
  const newConfig = structuredClone(config);
  let newGroupSize = null;

  for (const item of applicable) {
    const { choice, current, c, change } = item;
    const cfgPath = (choice.change || {}).config;
    if (c.reset) {
      const own = current.own || captureOwn(current); // nothing to put back: stays as it is
      const reset = {};
      for (const k of ['here', 'result', 'counted_on', 'note', 'example']) if (own[k] !== undefined) reset[k] = own[k];
      reset.followed = change.id; // keeps followed; words/value/own removed
      newChoices.choices[choice.key] = reset;
      if (cfgPath && own.value !== undefined) setAtPath(newConfig, cfgPath, own.value);
      if (choice.key === 'size' && own.value !== undefined) newGroupSize = own.value;
      continue;
    }
    const oldValue = cfgPath ? atPath(config, cfgPath) : undefined;
    const own = current.own || captureOwn(current, oldValue);
    if (c.kind === 'words') {
      newChoices.choices[choice.key] = { here: ruleSentence(c.words), words: c.words, followed: change.id, changed_on: today, own };
    } else {
      setAtPath(newConfig, cfgPath, c.value);
      if (choice.key === 'size') newGroupSize = c.value;
      newChoices.choices[choice.key] = { here: renderSettingHere(choice, c.value), value: c.value, followed: change.id, changed_on: today, own };
    }
  }

  const check = validateConfig(newConfig);
  if (!check.valid) {
    throw new QxError(
      `Taking up the Orca changes would make config.json invalid; nothing was changed:\n${check.errors.map((e) => `  - ${e}`).join('\n')}`
    );
  }

  // Write config first, then the group size into graph.json, then choices.json.
  const { config: configPath, graph: graphPath } = runPaths(dir);
  writeJsonAtomic(configPath, newConfig);
  if (newGroupSize != null) {
    const graph = readGraph(dir);
    if (graph && graph.run && graph.run.shape) {
      graph.run.shape.fan_out_max = newGroupSize;
      writeJsonAtomic(graphPath, graph);
    }
  }
  writeRunChoices(dir, newChoices);

  logger.log(`Took up ${shown.length} change${shown.length === 1 ? '' : 's'} from Orca.`);
  return { applied: shown, reason: 'applied' };
}

// The worded sentence stored as a choice's `here` after a change: the owner's words,
// normalized (line breaks to spaces) but shown with their own punctuation.
function ruleSentence(words) {
  return String(words).replace(/[\r\n]+/g, ' ').trim();
}

// qx choices <run>: take up the owner's changes (unless --no-fetch), then write
// runs/<run>/orca-choices.json (X2, X6). `--link` stores the address first.
export async function choicesCommand({ dir, link = null, noFetch = false, yes = false, fetchImpl, now = () => new Date(), logger = console, interactive }) {
  if (link) {
    const stored = readRunChoices(dir);
    stored.orca = link;
    writeRunChoices(dir, stored);
    logger.log(`Stored the Orca address ${link}.`);
  }
  if (!noFetch) {
    await takeUpChoices({ dir, yes, fetchImpl, now, logger, ...(interactive !== undefined ? { interactive } : {}) });
  }
  const sheet = buildChoicesSheet({ dir, now });
  const out = {
    format: 'orca-choices/1',
    source: {
      key: runSourceKey(dir),
      name: 'question-extraction',
      version: specVersion(),
      generated_on: localDate(now())
    },
    ...sheet
  };
  const path = join(runPaths(dir).dir, 'orca-choices.json');
  writeJsonAtomic(path, out);
  logger.log(`Wrote ${path}`);
  return { path, data: out };
}
