import { createHash } from 'node:crypto';
import { readConfig, readGraph, readNotes, readApproaches, readApproachesTrial, readApproachesExpected, approachesTrialPaths, runPaths } from './runs.js';
import { writeJsonAtomic, writeFileAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, costFor } from './usage.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { parseModelJson } from './response.js';
import { validateNamed } from './validate.js';
import { getNode, orcaAnswersShown, answeredInOrca } from './graph.js';
import { reasonTextProblem } from './reasons.js';
import { QxError } from './errors.js';

// qx approaches <run>: for each goal question that has at least four children,
// decide whether its children hold rival approaches to one shared choice, and if
// so group them (SPEC.md "Aspects and alternatives"; docs/APPROACHES.md, Phase W).
// This is a trial: it writes runs/<run>/approaches.json and never touches the
// graph, the goal notes or the export. `--trial` runs a fixed 20-question sample
// twice with each of the place and judge models and measures the result (W3, W4).

// Children follow first parents only (docs/APPROACHES.md W1), so a node with
// several parents is a child of its first parent alone.
const firstParent = (n) => (n && n.parent_ids && n.parent_ids[0]) || null;

// Map of parent id -> its active first-children, in graph (creation) order.
export function firstChildIndex(graph) {
  const index = new Map();
  for (const n of graph.nodes) {
    if (n.status !== 'active') continue;
    const p = firstParent(n);
    if (!p) continue;
    if (!index.has(p)) index.set(p, []);
    index.get(p).push(n);
  }
  return index;
}

// The goal questions that qualify: active, open, with at least four first-children.
export function qualifyingPages(graph, index = firstChildIndex(graph)) {
  const pages = [];
  for (const n of graph.nodes) {
    if (n.status === 'active' && n.kind === 'open' && (index.get(n.id) || []).length >= 4) pages.push(n.id);
  }
  return pages;
}

// Every active descendant of a node, following first parents, in order.
function descendantsOf(graph, index, id) {
  const out = [];
  const seen = new Set();
  const walk = (nid) => {
    for (const c of index.get(nid) || []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push(c);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

// How many questions a child stands for (W4a point 2): the child itself plus every
// active question beneath it, open or closed. So an unanswered child counts as one,
// and two of them can form an approach.
function questionWeight(graph, index, id) {
  const node = getNode(graph, id);
  if (!node) return 0;
  return 1 + descendantsOf(graph, index, id).length;
}

// ---------------------------------------------------------------------------
// The answer key (W4). Each `missing_comparison` gap names, in its `grounds`, the
// questions that are alternatives never compared. When those grounds lead (up the
// first-parent chain) to at least two different children of the gap's own parent —
// and that parent is a qualifying page — the gap supplies an answer key for that
// page: those children should end up in different approaches. The model never sees
// the gap_type, grounds or rationale.
// ---------------------------------------------------------------------------

export function answerKey(graph, index = firstChildIndex(graph)) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const pageSet = new Set(qualifyingPages(graph, index));
  // The direct child of `page` that is the ancestor-or-self of `id`, or null.
  const childUnder = (page, id) => {
    let x = byId.get(id);
    while (x) {
      const p = firstParent(x);
      if (p === page) return x.id;
      if (!p) return null;
      x = byId.get(p);
    }
    return null;
  };
  const key = new Map(); // page id -> { pairs:Set<"a|b">, children:Set, mcIds:Set }
  for (const m of graph.nodes) {
    if (m.status !== 'active' || m.gap_type !== 'missing_comparison') continue;
    const page = firstParent(m);
    if (!pageSet.has(page)) continue;
    const kids = new Set();
    for (const gr of m.grounds || []) {
      const c = childUnder(page, gr);
      if (c) kids.add(c);
    }
    if (kids.size < 2) continue;
    if (!key.has(page)) key.set(page, { pairs: new Set(), children: new Set(), mcIds: new Set() });
    const entry = key.get(page);
    entry.mcIds.add(m.id);
    const arr = [...kids];
    for (const k of arr) entry.children.add(k);
    for (let i = 0; i < arr.length; i += 1) {
      for (let j = i + 1; j < arr.length; j += 1) {
        const [a, b] = [arr[i], arr[j]].sort();
        entry.pairs.add(`${a}|${b}`);
      }
    }
  }
  return key;
}

// ---------------------------------------------------------------------------
// The trial's fixed 20 pages (W3): o8 and o15; 8 more with an answer key (other
// than o8); 10 others with at least four children. Chosen by a seeded shuffle, so
// every trial uses the same ones.
// ---------------------------------------------------------------------------

const TRIAL_SEED = 0x5713c0de;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(arr, seed) {
  const a = [...arr];
  const rnd = mulberry32(seed);
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const idNum = (id) => Number(String(id).slice(1));
const byIdNum = (a, b) => idNum(a) - idNum(b);

export function trialPages(graph, index = firstChildIndex(graph), expected = null) {
  const pages = qualifyingPages(graph, index);
  const pageSet = new Set(pages);
  // W4b point 8: when an approaches-expected.json is given, use exactly its pages,
  // in its order, and stop (naming the page) if one does not qualify.
  if (expected && expected.pages && Object.keys(expected.pages).length) {
    const chosen = Object.keys(expected.pages);
    for (const p of chosen) {
      if (!pageSet.has(p)) {
        throw new QxError(`approaches-expected.json lists "${p}", which is not a question with at least four children. Remove it or fix the file.`);
      }
    }
    return chosen;
  }
  const key = answerKey(graph, index);
  const chosen = [];
  const add = (id) => {
    if (pageSet.has(id) && !chosen.includes(id)) chosen.push(id);
  };
  add('o8');
  add('o15');
  const keyPages = [...key.keys()].filter((p) => !chosen.includes(p)).sort(byIdNum);
  for (const p of seededShuffle(keyPages, TRIAL_SEED).slice(0, 8)) add(p);
  const others = pages.filter((p) => !key.has(p) && !chosen.includes(p)).sort(byIdNum);
  for (const p of seededShuffle(others, TRIAL_SEED + 1).slice(0, 10)) add(p);
  return chosen;
}

// ---------------------------------------------------------------------------
// Building the context shown to the model.
// ---------------------------------------------------------------------------

const truncate = (s, n) => {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
};

// The children of a page shown to the model: its active first-children, minus any
// gap that supplies the page's answer key (excluded in the trial only; W4).
export function shownChildren(graph, pageId, { index = firstChildIndex(graph), excludeIds = new Set() } = {}) {
  return (index.get(pageId) || []).filter((n) => !excludeIds.has(n.id));
}

// One child's line. A closed child shows its first answer (<=200 chars); an open
// child shows how many questions sit beneath it and up to four of its direct
// children, each cut to 150 characters (W4a point 3), skipping any that are left
// out as the answer key in the trial (`excludeIds`). A `generated` child is marked
// "(not studied yet)" and shows no answer. No gap_type, grounds or rationale.
function childLine(graph, index, node, excludeIds = new Set()) {
  const gen = node.origin === 'generated';
  // Answers people added in Orca are shown like a paper's own (AA4).
  const added = orcaAnswersShown(node).filter((a) => a.text).map((a) => `    answer in Orca: ${truncate(a.text, 200)}`);
  if (node.kind === 'closed') {
    const first = (node.answers || [])[0];
    const base = `- ${node.id} (closed${gen ? '; not studied yet' : ''}): ${node.question}${answeredInOrca(node)}`;
    const own = !gen && first && first.answer ? [`    answer: ${truncate(first.answer, 200)}`] : [];
    return [base, ...own, ...added].join('\n');
  }
  const beneath = descendantsOf(graph, index, node.id).length;
  const sitLabel = `${beneath} ${beneath === 1 ? 'question' : 'questions'} beneath`;
  const lines = [`- ${node.id} (open, ${sitLabel}${gen ? '; not studied yet' : ''}): ${node.question}${answeredInOrca(node)}`, ...added];
  const sub = (index.get(node.id) || []).filter((c) => !excludeIds.has(c.id)).slice(0, 4);
  for (const c of sub) lines.push(`    • ${truncate(c.question, 150)}`);
  return lines.join('\n');
}

// The full context string for one page (W1). `excludeIds` drops the answer-key gaps
// in the trial. `notes` supplies the goal's working-note hints. Never emits a
// question's gap_type, grounds or rationale — W4 keeps those as the answer key.
export function buildContext(graph, pageId, { index = firstChildIndex(graph), notes = {}, excludeIds = new Set() } = {}) {
  if (!getNode(graph, pageId)) throw new QxError(`No question "${pageId}" in the graph.`);
  const children = shownChildren(graph, pageId, { index, excludeIds });
  return buildContextFromChildren(graph, pageId, children, { index, notes, excludeIds });
}

// Every free-text the model is shown for one page, joined, with none of the labels
// the code adds (W4a point 5): the goal question, each child's question, closed
// children's answers, the shown sub-questions of open children, and the note's
// aspects, routes and disputes. Used as the context for the wording check, so a
// field's own term ("attribution graph", a "parent" feature) is allowed in a name
// or description when it appears here, while the arrangement words never are.
function wordingContext(graph, index, pageId, children, notes = {}, excludeIds = new Set()) {
  const page = getNode(graph, pageId);
  const parts = [page ? page.question : ''];
  const note = notes[pageId];
  if (note) {
    for (const a of Array.isArray(note.aspects) ? note.aspects : []) {
      if (a.aspect) parts.push(a.aspect);
      for (const r of Array.isArray(a.routes) ? a.routes : []) parts.push(r);
    }
    if (note.disputes) parts.push(String(note.disputes));
  }
  for (const c of children) {
    parts.push(c.question);
    for (const a of orcaAnswersShown(c)) parts.push(a.title || '', a.text || '');
    if (c.kind === 'closed') {
      for (const an of c.answers || []) if (an.answer) parts.push(an.answer);
    } else if (c.kind === 'open') {
      for (const sub of (index.get(c.id) || []).filter((s) => !excludeIds.has(s.id)).slice(0, 4)) parts.push(sub.question);
    }
  }
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// The source hash (W2): covers the question, its children's ids and questions, and
// the prompt version, so a page is re-asked only when one of these changes.
// ---------------------------------------------------------------------------

export function sourceHash(graph, pageId, promptVersion, index = firstChildIndex(graph)) {
  const page = getNode(graph, pageId);
  const kids = (index.get(pageId) || []).map((n) => ({ id: n.id, q: n.question }));
  return createHash('sha256')
    .update(JSON.stringify({ q: page ? page.question : null, kids, v: promptVersion }))
    .digest('hex');
}

// Whether a page needs (re-)asking: no entry, a stale hash, or a recorded failure
// (only re-asked under --retry-failed).
export function needsApproaches(graph, pageId, stored, promptVersion, { retryFailed = false, index } = {}) {
  const entry = stored[pageId];
  if (!entry) return true;
  if (entry.source_hash !== sourceHash(graph, pageId, promptVersion, index)) return true;
  if (entry.failed) return retryFailed;
  return false;
}

// ---------------------------------------------------------------------------
// The checks in code (W1). Returns the list of every problem found (W4a point 6),
// at most ten; an empty list means the answer passes. `childIds` is the set of
// children shown on the page; `notes`/`excludeIds` give the wording check the full
// page text (W4a point 5).
// ---------------------------------------------------------------------------

export function checkApproaches(graph, index, pageId, childIds, parsed, { notes = {}, excludeIds = new Set() } = {}) {
  const children = [...childIds].map((id) => getNode(graph, id)).filter(Boolean);
  const ctx = wordingContext(graph, index, pageId, children, notes, excludeIds);
  const problems = [];
  const cap = (arr) => arr.slice(0, 10);
  const nameOf = (a) => (a && a.name && String(a.name).trim() ? String(a.name) : '(unnamed)');

  if (parsed.rivals === false) {
    if (!parsed.why || !String(parsed.why).trim()) problems.push('rivals is false but no "why" sentence was given');
    return cap(problems);
  }

  const approaches = parsed.approaches || [];
  if (approaches.length < 2) problems.push('there are fewer than 2 approaches');
  if (approaches.length > 8) problems.push('there are more than 8 approaches');

  const choiceProblem = reasonTextProblem(parsed.choice || '', ctx);
  if (choiceProblem) problems.push(`the "choice" is not usable: ${choiceProblem}`);

  // Names and descriptions.
  const names = new Set();
  for (const a of approaches) {
    const name = a && a.name ? String(a.name) : '';
    if (!name.trim()) {
      problems.push('an approach has no name');
    } else {
      if (name.length > 50) problems.push(`the approach name "${name}" is longer than 50 characters`);
      const np = reasonTextProblem(name, ctx, { minLength: 3 });
      if (np) problems.push(`the approach name "${name}" is not usable: ${np}`);
      const nameKey = name.trim().toLowerCase();
      if (names.has(nameKey)) problems.push(`two approaches share the name "${name}"`);
      names.add(nameKey);
    }
    const desc = a && a.description ? String(a.description) : '';
    if (!desc.trim()) {
      problems.push(`approach "${nameOf(a)}" has no description`);
    } else {
      if (desc.length > 160) problems.push(`the description of "${nameOf(a)}" is longer than 160 characters`);
      const dp = reasonTextProblem(desc, ctx);
      if (dp) problems.push(`the description of "${nameOf(a)}" is not usable: ${dp}`);
    }
  }

  // Placement: record where each id was put.
  const place = new Map(); // id -> { app:0, shared:false, other:false }
  const at = (id) => {
    if (!place.has(id)) place.set(id, { app: 0, shared: false, other: false });
    return place.get(id);
  };
  for (const a of approaches) {
    for (const id of a.children || []) {
      if (!childIds.has(id)) problems.push(`approach "${nameOf(a)}" names "${id}", which is not a child of this question`);
      else at(id).app += 1;
    }
  }
  for (const id of parsed.shared || []) {
    if (!childIds.has(id)) problems.push(`"shared" names "${id}", which is not a child of this question`);
    else at(id).shared = true;
  }
  for (const id of parsed.other || []) {
    if (!childIds.has(id)) problems.push(`"other" names "${id}", which is not a child of this question`);
    else at(id).other = true;
  }

  // Every child is placed.
  for (const id of childIds) {
    const r = place.get(id);
    if (!r || (r.app === 0 && !r.shared && !r.other)) problems.push(`child "${id}" is not placed in any approach, "shared" or "other"`);
  }
  // No id in both an approach and shared/other, or in both shared and other.
  for (const [id, r] of place) {
    if (r.app > 0 && (r.shared || r.other)) problems.push(`child "${id}" is in an approach and also in "shared" or "other"`);
    if (r.shared && r.other) problems.push(`child "${id}" is in both "shared" and "other"`);
  }

  // No minimum number of questions per approach (W4b point 1): an approach may
  // stand on a single question when it is a clearly different route.
  return cap(problems);
}

// ---------------------------------------------------------------------------
// Stable approach ids (W2). An approach the model re-tags with an earlier id keeps
// that id; a new approach gets the next id past every id ever used on this page, so
// an id is never reused.
// ---------------------------------------------------------------------------

function maxSeq(carry) {
  if (!carry) return 0;
  if (Number.isInteger(carry.id_seq)) return carry.id_seq;
  let m = 0;
  for (const a of carry.approaches || []) {
    const n = idNum(a.id);
    if (Number.isFinite(n) && n > m) m = n;
  }
  return m;
}

// The id bookkeeping carried from a stored entry regardless of its state (W4a
// point 7): the highest id ever used and the last-known approaches, so ids are
// never reused and the earlier approaches are shown again even after a page was
// judged to have no rivals, or failed.
function carryOf(entry) {
  if (!entry) return { id_seq: 0, approaches: [] };
  if (entry.rivals && Array.isArray(entry.approaches)) return { id_seq: maxSeq(entry), approaches: entry.approaches };
  return { id_seq: Number.isInteger(entry.id_seq) ? entry.id_seq : 0, approaches: entry.earlier_approaches || [] };
}

function assignIds(approaches, carry) {
  const earlier = carry && carry.approaches ? carry.approaches : [];
  const prevIds = new Set(earlier.map((a) => a.id));
  let seq = maxSeq(carry);
  const used = new Set();
  for (const a of approaches) {
    if (a.id && prevIds.has(a.id) && !used.has(a.id)) used.add(a.id);
    else delete a.id;
  }
  // An approach with the name of an earlier one is that one, also when the model did
  // not say so: an id is a color, and a color must not change without a reason.
  const nameKey = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const a of approaches) {
    if (a.id) continue;
    const same = earlier.find((e) => nameKey(e.name) === nameKey(a.name) && !used.has(e.id));
    if (same) {
      a.id = same.id;
      used.add(a.id);
    }
  }
  for (const a of approaches) {
    if (!a.id) {
      seq += 1;
      a.id = `a${seq}`;
      used.add(a.id);
    }
  }
  return seq;
}

// Turn a passing parsed answer into the stored result, assigning stable ids and
// sorting approaches by question count, largest first, then by name. `carry` holds
// the earlier id_seq and approaches; a "no rivals" answer carries both forward.
function finalize(graph, index, parsed, carry) {
  if (parsed.rivals === false) {
    return { rivals: false, why: String(parsed.why).trim(), id_seq: carry.id_seq, earlier_approaches: carry.approaches };
  }
  const approaches = parsed.approaches.map((a) => ({
    id: a.id,
    name: String(a.name).trim(),
    description: String(a.description).trim(),
    children: [...(a.children || [])]
  }));
  const seq = assignIds(approaches, carry);
  approaches.sort((a, b) => {
    const wa = a.children.reduce((s, id) => s + questionWeight(graph, index, id), 0);
    const wb = b.children.reduce((s, id) => s + questionWeight(graph, index, id), 0);
    if (wb !== wa) return wb - wa;
    return a.name.localeCompare(b.name);
  });
  return {
    rivals: true,
    choice: String(parsed.choice).trim(),
    kind: parsed.kind,
    approaches,
    shared: [...(parsed.shared || [])],
    other: [...(parsed.other || [])],
    other_choice: parsed.other_choice == null ? null : String(parsed.other_choice).trim(),
    id_seq: seq
  };
}

// Render the earlier approaches for the prompt, or a "(none)" line.
function renderEarlier(approaches) {
  if (!approaches || !approaches.length) {
    return '(none — this is the first time this question is examined)';
  }
  return approaches.map((a) => `- ${a.id}: ${a.name} — ${a.description}`).join('\n');
}

// ---------------------------------------------------------------------------
// Ask one page, with the single allowed retry (W1). `priced` runs the model and
// returns { text, usage, cost }. Returns { result } on success or { failed } after
// two tries, plus the total cost spent.
// ---------------------------------------------------------------------------

async function askPage({ graph, index, pageId, children, earlier, excludeIds = new Set(), template, provider, priced, fetchImpl, notes }) {
  const carry = earlier || { id_seq: 0, approaches: [] };
  // The caller has already restricted `children` (the trial omits answer-key gaps),
  // so build the context from exactly those; the same exclusion hides those gaps
  // among an open child's sub-questions.
  const shownContext = buildContextFromChildren(graph, pageId, children, { index, notes, excludeIds });
  const childIds = new Set(children.map((c) => c.id));
  const base = fillPlaceholders(template, { CONTEXT: shownContext, EARLIER: renderEarlier(carry.approaches) });

  let cost = 0;
  const attempt = async (prompt) => {
    const r = await priced(provider, prompt, { fetchImpl });
    cost += r.cost || 0;
    let parsed;
    try {
      parsed = parseModelJson(r.text);
    } catch {
      return { raw: r.text, problems: ['the response was not valid JSON'] };
    }
    const { valid, errors } = validateNamed(parsed, 'approaches');
    if (!valid) return { parsed, raw: r.text, problems: [`the response did not match the schema: ${errors.join('; ')}`] };
    const problems = checkApproaches(graph, index, pageId, childIds, parsed, { notes, excludeIds });
    return problems.length ? { parsed, raw: r.text, problems } : { parsed };
  };

  const first = await attempt(base);
  if (!first.problems) return { result: finalize(graph, index, first.parsed, carry), cost };

  // One retry (W4a point 6): report every problem found and show the previous answer.
  const previous = first.parsed ? JSON.stringify(first.parsed, null, 2) : first.raw;
  const retryPrompt =
    `${base}\n\n## Try again\n\n` +
    'Your previous answer did not pass these checks:\n' +
    first.problems.map((p) => `- ${p}`).join('\n') +
    '\n\nYour previous answer was:\n\n```\n' +
    `${previous}\n` +
    '```\n\nReturn a single corrected JSON object that fixes every problem above and follows every rule.\n';
  const second = await attempt(retryPrompt);
  if (!second.problems) return { result: finalize(graph, index, second.parsed, carry), cost };

  return { failed: second.problems.join('; '), cost };
}

// Context built from an explicit child list (used so the trial can omit the
// answer-key gaps without re-deriving them). Mirrors buildContext's layout.
function buildContextFromChildren(graph, pageId, children, { index, notes, excludeIds = new Set() }) {
  const page = getNode(graph, pageId);
  const lines = [`Goal question: ${page.question}${answeredInOrca(page)}`, ''];
  const note = notes[pageId];
  const aspects = note && Array.isArray(note.aspects) ? note.aspects : [];
  if (aspects.length || (note && note.disputes)) {
    lines.push('Hints from the goal\'s working note (these mix complementary aspects and rival routes — treat them only as hints):');
    for (const a of aspects) {
      const routes = Array.isArray(a.routes) && a.routes.length ? ` — routes tried: ${a.routes.join('; ')}` : '';
      lines.push(`- aspect "${a.aspect}"${routes}`);
    }
    if (note && note.disputes && String(note.disputes).trim()) {
      lines.push(`- disputes among the children: ${String(note.disputes).trim()}`);
    }
    lines.push('');
  }
  lines.push(`Children to place (${children.length}; place every one):`);
  for (const c of children) lines.push(childLine(graph, index, c, excludeIds));
  return lines.join('\n');
}

// W4b point 11: 3 characters per token (not 4), 500 output tokens (not 400), and
// 10% added for the chance of a retry.
const estTokens = (text) => Math.round(String(text).length / 3);
const OUTPUT_TOKENS_GUESS = 500;
const RETRY_FACTOR = 1.1;

// Rough cost of one page's prompt at a model's price (input + a guess of output).
function estimatePageCost(prompt, price) {
  const inputPrice = price.input ?? 0;
  const outputPrice = price.output ?? 0;
  const perCall = (estTokens(prompt) / 1_000_000) * inputPrice + (OUTPUT_TOKENS_GUESS / 1_000_000) * outputPrice;
  return perCall * RETRY_FACTOR;
}

// Default interactive confirm, as `qx reasons` uses.
async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// ---------------------------------------------------------------------------
// The command.
// ---------------------------------------------------------------------------

export async function approachesRun(opts) {
  if (opts.trial) return trialRun(opts);
  return fullRun(opts);
}

async function fullRun({
  dir,
  env = process.env,
  model = 'place',
  maxCost = 10,
  dryRun = false,
  yes = false,
  retryFailed = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  updateNumber = null, // an update's number, so that the cost is counted there
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Build a graph before "qx approaches".');
  const notes = readNotes(dir);
  const { approaches: approachesPath, usage: usagePath } = runPaths(dir);
  const { text: template, version } = loadPromptByName('approaches');
  const index = firstChildIndex(graph);

  const modelName = model === 'judge' ? config.models.judge : config.models.place;
  if (!modelName) throw new QxError(`No "${model}" model in config.models.`);

  const pages = qualifyingPages(graph, index);
  const pageSet = new Set(pages);

  // Load and prune existing entries for pages that no longer qualify.
  let stored = readApproaches(dir);
  let pruned = false;
  for (const id of Object.keys(stored)) {
    if (!pageSet.has(id)) {
      delete stored[id];
      pruned = true;
    }
  }

  const pending = pages.filter((p) => needsApproaches(graph, p, stored, version, { retryFailed, index }));
  const price = (config.prices_usd_per_mtok || {})[modelName] || {};
  let estimate = 0;
  for (const p of pending) {
    const children = shownChildren(graph, p, { index });
    const prompt = fillPlaceholders(template, {
      CONTEXT: buildContextFromChildren(graph, p, children, { index, notes }),
      EARLIER: renderEarlier(carryOf(stored[p]).approaches)
    });
    estimate += estimatePageCost(prompt, price);
  }

  if (dryRun) {
    logger.log(`Approaches (dry run) for "${graph.run.name}" with the ${model} model (${modelName}):`);
    logger.log(`  Questions with at least four children: ${pages.length}`);
    logger.log(`  Still need examining: ${pending.length}`);
    logger.log(`  Estimated cost: about $${estimate.toFixed(2)} (approximate).`);
    return { dryRun: true, total: pages.length, pending: pending.length, estimate };
  }

  if (pruned) writeJsonAtomic(approachesPath, stored);

  if (!pending.length) {
    logger.log(`Approaches: nothing to do; ${pages.length} question(s) already current.`);
    return { examined: 0, failed: 0, total: pages.length, pending: 0 };
  }

  if (!yes) {
    logger.log(
      `Approaches for "${graph.run.name}" with the ${model} model (${modelName}): ${pages.length} question(s), ` +
        `${pending.length} to examine. Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`
    );
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping. Nothing was examined.');
      return { stopped: true, reason: 'non-interactive' };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      logger.log('Stopped; nothing was examined.');
      return { stopped: true, reason: 'declined' };
    }
  }

  const provider = getRunProviderConfig(env, modelName);
  const prices = config.prices_usd_per_mtok || {};

  let examined = 0;
  let failed = 0;
  let spent = 0;
  let stopped = false;

  for (const pageId of pending) {
    if (maxCost != null && spent >= maxCost) {
      stopped = true;
      logger.log(`Approaches stopped at its spending limit ($${maxCost}). Re-run "qx approaches" to finish, or raise --max-cost.`);
      break;
    }
    const logged = createRunModel({ usagePath, prices, step: 'approaches', id: pageId, updateNumber, now, callModelImpl });
    const priced = async (cfg, prompt, cfgOpts) => {
      const r = await logged(cfg, prompt, cfgOpts);
      const c = costFor(prices, cfg.model, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheWriteTokens, r.usage.cacheReadTokens) || 0;
      spent += c;
      return { ...r, cost: c };
    };
    const children = shownChildren(graph, pageId, { index });
    const earlier = carryOf(stored[pageId]);
    const { result, failed: fail } = await askPage({ graph, index, pageId, children, earlier, template, provider, priced, fetchImpl, notes });
    const base = { source_hash: sourceHash(graph, pageId, version, index), model: modelName, prompt_version: version };
    if (result) {
      stored[pageId] = { ...base, ...result };
      examined += 1;
    } else {
      // A failure keeps the carried id_seq and earlier approaches, so ids are never
      // reused and the earlier approaches are shown the next time (W4a point 7).
      stored[pageId] = { ...base, failed: fail || 'no answer was produced', id_seq: earlier.id_seq, earlier_approaches: earlier.approaches };
      failed += 1;
    }
    writeJsonAtomic(approachesPath, stored);
  }

  logger.log(
    `Approaches: examined ${examined}, failed ${failed}${stopped ? ' (stopped at the limit; re-run to finish)' : ''}; ${pages.length} question(s) total.`
  );
  if (failed > 0) logger.log(`Run "qx approaches ${graph.run.name} --retry-failed" to examine the ${failed} that failed again.`);
  return { examined, failed, total: pages.length, stopped };
}

// ---------------------------------------------------------------------------
// The trial (W3, W4).
// ---------------------------------------------------------------------------

async function trialRun({
  dir,
  env = process.env,
  maxCost = 4,
  dryRun = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Build a graph before "qx approaches".');
  const notes = readNotes(dir);
  const { usage: usagePath } = runPaths(dir);
  const { text: template, version } = loadPromptByName('approaches');
  // A new prompt means a new trial, so the version is in the file names (W4a point 8).
  const { json: trialPath, md: trialMdPath } = approachesTrialPaths(dir, version);
  const index = firstChildIndex(graph);
  const key = answerKey(graph, index);
  // W4b point 8: the hand-set pages and their labels, if any. The labels never
  // reach a prompt — they are used only for the measures and the page table.
  const expected = readApproachesExpected(dir);
  const labels = (expected && expected.pages) || {};

  const pages = trialPages(graph, index, expected);
  const models = {
    place: config.models.place,
    judge: config.models.judge
  };
  if (!models.place || !models.judge) throw new QxError('The trial needs both a place and a judge model in config.models.');

  // The excluded answer-key gap for each page (trial only).
  const excludeFor = (pageId) => (key.has(pageId) ? key.get(pageId).mcIds : new Set());

  const prices = config.prices_usd_per_mtok || {};
  // The estimated cost of this trial, per model (two calls per page).
  const estTrialCost = { place: 0, judge: 0 };
  for (const pageId of pages) {
    const children = shownChildren(graph, pageId, { index, excludeIds: excludeFor(pageId) });
    const prompt = fillPlaceholders(template, {
      CONTEXT: buildContextFromChildren(graph, pageId, children, { index, notes, excludeIds: excludeFor(pageId) }),
      EARLIER: renderEarlier([])
    });
    for (const m of ['place', 'judge']) estTrialCost[m] += 2 * estimatePageCost(prompt, prices[models[m]] || {});
  }
  const estimate = estTrialCost.place + estTrialCost.judge;

  // The estimated cost of a one-shot full run over every qualifying page, per model
  // (W4b point 11): the "all pages" figure scales this by real/estimated trial cost,
  // because the trial's pages are larger than average.
  const estAllPages = { place: 0, judge: 0 };
  for (const pageId of qualifyingPages(graph, index)) {
    const children = shownChildren(graph, pageId, { index });
    const prompt = fillPlaceholders(template, {
      CONTEXT: buildContextFromChildren(graph, pageId, children, { index, notes }),
      EARLIER: renderEarlier([])
    });
    for (const m of ['place', 'judge']) estAllPages[m] += estimatePageCost(prompt, prices[models[m]] || {});
  }

  if (dryRun) {
    logger.log(`Approaches trial (dry run) for "${graph.run.name}":`);
    logger.log(`  Pages chosen: ${pages.length}${expected ? ' (from approaches-expected.json, in its order)' : ''}`);
    logger.log(`  The pages: ${pages.join(', ')}`);
    if (expected) {
      const byLabel = (lab) => pages.filter((p) => labels[p] === lab).join(', ') || '(none)';
      logger.log(`  rivals: ${byLabel('rivals')}`);
      logger.log(`  none: ${byLabel('none')}`);
      logger.log(`  unclear: ${byLabel('unclear')}`);
    }
    logger.log(`  With an answer key: ${pages.filter((p) => key.has(p)).join(', ') || '(none)'}`);
    logger.log(`  ${pages.length * 4} calls (each page twice with place and twice with judge).`);
    logger.log(`  Estimated cost: about $${estimate.toFixed(2)} (approximate).`);
    return { dryRun: true, pages, estimate };
  }

  let stored = readApproachesTrial(dir, version);
  if (!stored || !stored.results) stored = { pages, results: {} };
  stored.pages = pages;

  if (!yes) {
    logger.log(
      `Approaches trial for "${graph.run.name}": ${pages.length} pages, 80 calls. ` +
        `Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`
    );
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping. Nothing was examined.');
      return { stopped: true, reason: 'non-interactive' };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      logger.log('Stopped; nothing was examined.');
      return { stopped: true, reason: 'declined' };
    }
  }

  let spent = 0;
  let stopped = false;

  outer: for (const pageId of pages) {
    const children = shownChildren(graph, pageId, { index, excludeIds: excludeFor(pageId) });
    const result = stored.results[pageId] || (stored.results[pageId] = {});
    for (const m of ['place', 'judge']) {
      const modelName = models[m];
      const provider = getRunProviderConfig(env, modelName);
      const slot = result[m] || (result[m] = [null, null]);
      for (let i = 0; i < 2; i += 1) {
        if (slot[i]) continue; // already done (resume)
        if (maxCost != null && spent >= maxCost) {
          stopped = true;
          logger.log(`Approaches trial stopped at its spending limit ($${maxCost}). Re-run "qx approaches --trial" to finish, or raise --max-cost.`);
          break outer;
        }
        const logged = createRunModel({ usagePath, prices, step: 'approaches', id: `trial:${pageId}:${m}:${i}`, now, callModelImpl });
        const priced = async (cfg, prompt, cfgOpts) => {
          const r = await logged(cfg, prompt, cfgOpts);
          const c = costFor(prices, cfg.model, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheWriteTokens, r.usage.cacheReadTokens) || 0;
          spent += c;
          return { ...r, cost: c };
        };
        const { result: res, failed, cost } = await askPage({ graph, index, pageId, children, earlier: null, excludeIds: excludeFor(pageId), template, provider, priced, fetchImpl, notes });
        slot[i] = res ? { ok: true, cost, result: res } : { ok: false, cost, failed: failed || 'no answer was produced' };
        writeJsonAtomic(trialPath, stored);
      }
    }
  }

  // The measures and report are written from whatever is stored so far.
  const measures = {};
  for (const m of ['place', 'judge']) {
    measures[m] = trialMeasures({ graph, index, pages, key, model: m, stored, expected: labels, estAllPages: estAllPages[m], estTrialCost: estTrialCost[m] });
  }
  writeFileAtomic(trialMdPath, renderTrialMd({ graph, index, pages, key, stored, measures, models, expected: labels }));

  logger.log(
    `Approaches trial: ${stopped ? 'stopped at the limit; re-run to finish' : 'complete'}. ` +
      `Wrote ${trialMdPath}.`
  );
  return { pages, measures, stopped };
}

// ---------------------------------------------------------------------------
// W4 measures, computed from the stored trial results for one model.
// ---------------------------------------------------------------------------

// The approach an answer puts a child in, or null when the child is not in exactly
// one approach (shared, other, several approaches or absent).
function approachOfChild(answer, id) {
  if (!answer || !answer.rivals) return null;
  const hits = (answer.approaches || []).filter((a) => (a.children || []).includes(id));
  return hits.length === 1 ? hits[0].id : null;
}

const okResult = (slot) => (slot && slot.ok ? slot.result : null);

export function trialMeasures({ graph, index = firstChildIndex(graph), pages, key, model, stored, expected = {}, estAllPages = null, estTrialCost = null }) {
  const answersOf = (pageId) => {
    const slot = (stored.results[pageId] || {})[model] || [null, null];
    return [okResult(slot[0]), okResult(slot[1])];
  };
  const failedOf = (pageId) => {
    const slot = (stored.results[pageId] || {})[model] || [null, null];
    return slot.filter((s) => s && s.ok === false).length;
  };

  // The two label measures (W4b point 9). On a page labelled `rivals`, every
  // examined answer should find rivals; on a page labelled `none`, every examined
  // answer should find none. A failed answer counts as a miss on both kinds; an
  // `unclear` page counts in neither.
  let labelRivalsHit = 0;
  let labelRivalsTotal = 0;
  let labelNoneHit = 0;
  let labelNoneTotal = 0;
  for (const p of pages) {
    const label = expected[p];
    if (label !== 'rivals' && label !== 'none') continue;
    const slot = (stored.results[p] || {})[model] || [null, null];
    for (const s of slot) {
      if (!s) continue; // not examined yet
      const found = s.ok ? Boolean(s.result && s.result.rivals) : null; // null = failed
      if (label === 'rivals') {
        labelRivalsTotal += 1;
        if (found === true) labelRivalsHit += 1;
      } else {
        labelNoneTotal += 1;
        if (found === false) labelNoneHit += 1;
      }
    }
  }

  const pagesWithKey = pages.filter((p) => key.has(p));

  // 1. Answers on an answer-key page judged to have rivals. Both answers count,
  // because only nine pages have a key (W4a point 9).
  let keyAnswers = 0;
  let keyRivalAnswers = 0;
  for (const p of pagesWithKey) {
    for (const a of answersOf(p)) {
      if (!a) continue;
      keyAnswers += 1;
      if (a.rivals) keyRivalAnswers += 1;
    }
  }

  // 2. Answer-key pairs that ended in different approaches, over both answers of
  // each key page that found rivals; a pair with a child not in a single approach
  // is left out and counted (W4a point 9).
  let pairsConsidered = 0;
  let pairsSeparated = 0;
  let pairsLeftOut = 0;
  for (const p of pagesWithKey) {
    for (const a of answersOf(p)) {
      if (!a || !a.rivals) continue;
      for (const pair of key.get(p).pairs) {
        const [x, y] = pair.split('|');
        const ax = approachOfChild(a, x);
        const ay = approachOfChild(a, y);
        if (ax == null || ay == null) {
          pairsLeftOut += 1;
          continue;
        }
        pairsConsidered += 1;
        if (ax !== ay) pairsSeparated += 1;
      }
    }
  }

  // 3. Pages where both answers agree on whether there are rivals (both present).
  let agreePages = 0;
  let agreeDenom = 0;
  for (const p of pages) {
    const [a1, a2] = answersOf(p);
    if (!a1 || !a2) continue;
    agreeDenom += 1;
    if (Boolean(a1.rivals) === Boolean(a2.rivals)) agreePages += 1;
  }

  // 4. Pairs of children both answers agree on (together or apart), on pages where
  // both answers found rivals.
  let pairAgree = 0;
  let pairAgreeDenom = 0;
  for (const p of pages) {
    const [a1, a2] = answersOf(p);
    if (!a1 || !a2 || !a1.rivals || !a2.rivals) continue;
    const kids = shownChildren(graph, p, { index, excludeIds: key.has(p) ? key.get(p).mcIds : new Set() }).map((n) => n.id);
    for (let i = 0; i < kids.length; i += 1) {
      for (let j = i + 1; j < kids.length; j += 1) {
        const x = kids[i];
        const y = kids[j];
        const a1x = approachOfChild(a1, x);
        const a1y = approachOfChild(a1, y);
        const a2x = approachOfChild(a2, x);
        const a2y = approachOfChild(a2, y);
        if (a1x == null || a1y == null || a2x == null || a2y == null) continue;
        pairAgreeDenom += 1;
        const together1 = a1x === a1y;
        const together2 = a2x === a2y;
        if (together1 === together2) pairAgree += 1;
      }
    }
  }

  // 5. Failed pages, average approaches, share of children in an approach, cost.
  let failedPages = 0;
  let approachSum = 0;
  let approachPages = 0;
  let childrenInApproach = 0;
  let childrenTotal = 0;
  let firstCost = 0;
  let firstCostPages = 0;
  for (const p of pages) {
    if (failedOf(p) > 0) failedPages += 1;
    const [a1] = answersOf(p);
    const slot = (stored.results[p] || {})[model] || [];
    if (slot[0]) {
      firstCost += slot[0].cost || 0;
      firstCostPages += 1;
    }
    if (a1 && a1.rivals) {
      approachSum += (a1.approaches || []).length;
      approachPages += 1;
      const kids = shownChildren(graph, p, { index, excludeIds: key.has(p) ? key.get(p).mcIds : new Set() }).map((n) => n.id);
      for (const id of kids) {
        childrenTotal += 1;
        if ((a1.approaches || []).some((ap) => (ap.children || []).includes(id))) childrenInApproach += 1;
      }
    }
  }
  const costPerPage = firstCostPages ? firstCost / firstCostPages : 0;
  const allPages = qualifyingPages(graph, index).length;

  // Estimated cost for a one-shot full run (W4b point 11). When the estimate inputs
  // are given, scale the estimate for every qualifying page by this model's real
  // trial cost over its estimated trial cost, since the trial's pages are larger
  // than average; otherwise fall back to the average real page cost over all pages.
  let realTrialCost = 0;
  for (const p of pages) {
    for (const s of (stored.results[p] || {})[model] || []) if (s) realTrialCost += s.cost || 0;
  }
  const estimatedAllPages =
    estAllPages != null && estTrialCost ? estAllPages * (realTrialCost / estTrialCost) : costPerPage * allPages;

  return {
    labelRivalsHit,
    labelRivalsTotal,
    labelRivalsRate: labelRivalsTotal ? labelRivalsHit / labelRivalsTotal : null,
    labelNoneHit,
    labelNoneTotal,
    labelNoneRate: labelNoneTotal ? labelNoneHit / labelNoneTotal : null,
    realTrialCost,
    pagesWithKey: pagesWithKey.length,
    keyAnswers,
    keyRivalAnswers,
    keyRivalsRate: keyAnswers ? keyRivalAnswers / keyAnswers : null,
    pairsConsidered,
    pairsSeparated,
    pairsLeftOut,
    pairSeparatedRate: pairsConsidered ? pairsSeparated / pairsConsidered : null,
    agreePages,
    agreeDenom,
    agreeRate: agreeDenom ? agreePages / agreeDenom : null,
    pairAgree,
    pairAgreeDenom,
    pairAgreeRate: pairAgreeDenom ? pairAgree / pairAgreeDenom : null,
    failedPages,
    avgApproaches: approachPages ? approachSum / approachPages : null,
    childrenInApproachShare: childrenTotal ? childrenInApproach / childrenTotal : null,
    costPerPage,
    estimatedAllPages
  };
}

// ---------------------------------------------------------------------------
// The trial report (W3).
// ---------------------------------------------------------------------------

const pct = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);

function measureTable(measures) {
  const lines = [];
  lines.push('| Measure | place | judge | hope |');
  lines.push('|---|---|---|---|');
  const row = (label, f, hope) => lines.push(`| ${label} | ${f('place')} | ${f('judge')} | ${hope} |`);
  // The two label measures come first (W4b point 9).
  row('Answers that found rivals on "rivals" pages', (m) => `${measures[m].labelRivalsHit}/${measures[m].labelRivalsTotal} (${pct(measures[m].labelRivalsRate)})`, '80%+');
  row('Answers that found none on "none" pages', (m) => `${measures[m].labelNoneHit}/${measures[m].labelNoneTotal} (${pct(measures[m].labelNoneRate)})`, '85%+');
  // The old answer-key row stays, now without a target (W4b point 9).
  row('Answer-key answers that found rivals (both answers)', (m) => `${measures[m].keyRivalAnswers}/${measures[m].keyAnswers} (${pct(measures[m].keyRivalsRate)})`, '');
  row('Answer-key pairs put in different approaches', (m) => `${measures[m].pairsSeparated}/${measures[m].pairsConsidered} (${pct(measures[m].pairSeparatedRate)}), ${measures[m].pairsLeftOut} left out`, '75%+');
  row('Pages where both answers agree on rivals', (m) => `${measures[m].agreePages}/${measures[m].agreeDenom} (${pct(measures[m].agreeRate)})`, '85%+');
  row('Pairs both answers agree on (where both found rivals)', (m) => `${measures[m].pairAgree}/${measures[m].pairAgreeDenom} (${pct(measures[m].pairAgreeRate)})`, '80%+');
  row('Failed pages', (m) => `${measures[m].failedPages}`, '');
  row('Average approaches per page', (m) => (measures[m].avgApproaches == null ? 'n/a' : measures[m].avgApproaches.toFixed(1)), '');
  row('Share of children in an approach', (m) => pct(measures[m].childrenInApproachShare), '');
  row('Cost for a page', (m) => `$${measures[m].costPerPage.toFixed(4)}`, '');
  row('Estimated cost for all pages', (m) => `$${measures[m].estimatedAllPages.toFixed(2)}`, '');
  return lines.join('\n');
}

function renderAnswerFull(graph, index, pageId, key, answer) {
  const lines = [];
  if (!answer) {
    lines.push('  (no answer stored)');
    return lines.join('\n');
  }
  if (!answer.rivals) {
    lines.push(`  No rivals: ${answer.why}`);
    return lines.join('\n');
  }
  lines.push(`  Choice: ${answer.choice} (${answer.kind})`);
  const qText = (id) => {
    const n = getNode(graph, id);
    return n ? n.question : '(unknown)';
  };
  for (const a of answer.approaches) {
    lines.push(`  • ${a.id} ${a.name}: ${a.description}`);
    for (const id of a.children) lines.push(`      - ${id}: ${qText(id)}`);
  }
  if ((answer.shared || []).length) {
    lines.push('  shared:');
    for (const id of answer.shared) lines.push(`      - ${id}: ${qText(id)}`);
  }
  if ((answer.other || []).length) {
    lines.push('  other:');
    for (const id of answer.other) lines.push(`      - ${id}: ${qText(id)}`);
  }
  if (answer.other_choice) lines.push(`  other choice: ${answer.other_choice}`);
  return lines.join('\n');
}

// One line on how the second answer differed from the first.
function secondDiff(a1, a2) {
  if (!a2) return 'second answer: (none stored)';
  if (!a1) return 'second answer stored but not the first';
  if (Boolean(a1.rivals) !== Boolean(a2.rivals)) {
    return `second answer disagreed on whether there are rivals (${a1.rivals ? 'rivals then none' : 'none then rivals'})`;
  }
  if (!a1.rivals) return 'second answer also found no rivals';
  const n1 = (a1.approaches || []).length;
  const n2 = (a2.approaches || []).length;
  return `second answer found ${n2} approach(es) vs ${n1}`;
}

// One page's four answers for the per-page table: number of approaches, "none" or
// "failed" for place[0], place[1], judge[0], judge[1], or "–" if not examined.
function answerCell(slot) {
  if (!slot) return '–';
  if (!slot.ok) return 'failed';
  return slot.result && slot.result.rivals ? String((slot.result.approaches || []).length) : 'none';
}

// A line per page: its label and the four answers (W4b point 10).
function pageTable({ pages, stored, expected }) {
  const lines = [];
  lines.push('| Page | Label | place 1 | place 2 | judge 1 | judge 2 |');
  lines.push('|---|---|---|---|---|---|');
  for (const p of pages) {
    const place = (stored.results[p] || {}).place || [null, null];
    const judge = (stored.results[p] || {}).judge || [null, null];
    lines.push(`| ${p} | ${expected[p] || ''} | ${answerCell(place[0])} | ${answerCell(place[1])} | ${answerCell(judge[0])} | ${answerCell(judge[1])} |`);
  }
  return lines.join('\n');
}

function renderTrialMd({ graph, index, pages, key, stored, measures, models, expected = {} }) {
  const lines = ['# Approaches trial', ''];
  lines.push(`${pages.length} pages, each asked twice with the place model (${models.place}) and twice with the judge model (${models.judge}).`, '');
  lines.push(measureTable(measures), '');
  lines.push('These targets are a first guess; a miss is a reason to look, not proof of a mistake.', '');
  lines.push(pageTable({ pages, stored, expected }), '');
  for (const pageId of pages) {
    const page = getNode(graph, pageId);
    const tags = [expected[pageId] ? `labelled ${expected[pageId]}` : null, key.has(pageId) ? 'has an answer key' : null].filter(Boolean);
    lines.push(`## ${pageId}${tags.length ? ` (${tags.join('; ')})` : ''}`);
    lines.push(page ? page.question : '(unknown)', '');
    for (const m of ['place', 'judge']) {
      const slot = (stored.results[pageId] || {})[m] || [null, null];
      const a1 = okResult(slot[0]);
      const a2 = okResult(slot[1]);
      lines.push(`### ${m} (${models[m]})`);
      if (!slot[0]) lines.push('  (not examined yet)');
      else if (!a1) lines.push(`  first answer failed: ${slot[0].failed}`);
      else lines.push(renderAnswerFull(graph, index, pageId, key, a1));
      lines.push(`  ${secondDiff(a1, a2)}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}
