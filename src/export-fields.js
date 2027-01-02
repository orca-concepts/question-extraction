import { createHash } from 'node:crypto';
import { resolveNamedWork } from './named-work.js';
import { plainTitle } from './text.js';
import { placedByPerson } from './graph.js';

// Phase Y2/Y4: the fields every export now carries, taken from the run's own
// files without any model call (docs/NEW_FIELDS.md). Everything here is a pure
// function of the graph, papers.json, the stage 1 records and the side files
// (approaches.json, code_links.json, compare_tags.json); the exporter
// (src/export-orca.js) wires them in.

const MAX_WHERE = 200; // IMPORT_FORMAT: where is 1–200 characters after trimming.
const MAX_NAMES_TEXT = 400; // IMPORT_FORMAT: names[].text is 1–400 characters.
const MAX_DRAWN_FROM = 20; // IMPORT_FORMAT: drawn_from is 1–20 ids.
const MAX_CHOICE = 160; // IMPORT_FORMAT: approaches.choice is 1–160.
const MAX_NAME = 50; // IMPORT_FORMAT: an approach name is 1–50.
const MAX_DESC = 160; // IMPORT_FORMAT: an approach description is 1–160.

// Collapse whitespace to single spaces and trim.
function oneLine(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

// Cut a text to at most `max` characters at a word boundary, with no ellipsis
// (approaches texts are "cut at a word and named in the warnings"; Y2).
export function cutAtWord(text, max) {
  const s = String(text);
  if (s.length <= max) return s;
  let slice = s.slice(0, max);
  // If the next character is a space, the slice already ends on a whole word; else
  // back up to the last space so a partial word is not left dangling.
  if (s[max] !== ' ') {
    const lastSpace = slice.lastIndexOf(' ');
    if (lastSpace > 0) slice = slice.slice(0, lastSpace);
  }
  return slice.replace(/[\s.,;:–—-]+$/, '');
}

// ---------------------------------------------------------------------------
// Y2. `where`, `names`, `drawn_from`, `cause`, `approaches`.
// ---------------------------------------------------------------------------

// `where` (answer): the answer's evidence_anchor, trimmed, line breaks as spaces,
// at most 200 characters. Undefined when empty, so the field is left out.
export function whereFor(answer) {
  const s = oneLine(answer && answer.evidence_anchor);
  if (!s) return undefined;
  return s.length > MAX_WHERE ? s.slice(0, MAX_WHERE).trim() : s;
}

// `names` (answer): the earlier work a replication/dispute names, from the stage 1
// question's `replicates`/`disputes` string. Returns a one-item array of
// { kind, text, url?, title? } or undefined. `url`/`title` are added only when
// `resolveNamedWork` resolves the text to exactly one *other* corpus paper.
export function namesFor({ stage1Question, answerType, paperId, papers = [] }) {
  const named =
    answerType === 'replication'
      ? stage1Question && stage1Question.replicates
      : answerType === 'dispute'
        ? stage1Question && stage1Question.disputes
        : null;
  if (!named) return undefined;
  let text = oneLine(named);
  if (!text) return undefined;
  if (text.length > MAX_NAMES_TEXT) text = cutAtWord(text, MAX_NAMES_TEXT);
  const kind = answerType === 'replication' ? 'replicates' : 'disputes';
  const item = { kind, text };
  // resolveNamedWork already excludes the naming paper itself, so a single hit is
  // a different corpus paper.
  const hits = resolveNamedWork(named, papers, paperId);
  if (hits.length === 1) {
    const p = papers.find((pp) => pp.id === hits[0]);
    if (p) {
      const url = p.link || p.url;
      if (url) item.url = url;
      const title = plainTitle(p.title || '');
      if (title) item.title = title;
    }
  }
  return [item];
}

// `drawn_from` (question): a generated question's `grounds`, keeping only ids of
// other questions actually in the export, each once, at most 20. Undefined when
// the node is not generated or has no such grounds.
export function drawnFromFor(node, exportedQuestionIds) {
  if (!node || node.origin !== 'generated') return undefined;
  const out = [];
  const seen = new Set();
  for (const g of node.grounds || []) {
    if (g === node.id) continue; // never self
    if (!exportedQuestionIds.has(g)) continue; // only questions in the file
    if (seen.has(g)) continue;
    seen.add(g);
    out.push(g);
    if (out.length >= MAX_DRAWN_FROM) break;
  }
  return out.length ? out : undefined;
}

// The history actions that add or move a question. `insert_intermediate` adds its
// new question (node_ids[0]) and moves the rest; the rule counts it only for that
// new question (Y2).
const ADD_MOVE_ACTIONS = new Set(['add_closed', 'add_gap', 'add_open', 'move']);
// The steps whose additions/moves count as tidying up rather than new work (Y2).
const TIDY_STEPS = new Set(['split', 'consolidate', 'seed']);

// `cause` for every node, from the last history entry that added or moved it.
// Returns a Map id -> "tidy_up" | "new_work". Orca applies `cause` like `reason`
// (not gated by `provides`), so every question that has such an entry gets one.
export function causeByNode(graph) {
  const map = new Map();
  for (const h of graph.history || []) {
    if (h.step === 'orca') continue; // what people did in Orca has no cause here (AA5)
    const cause = TIDY_STEPS.has(h.step) ? 'tidy_up' : 'new_work';
    if (h.action === 'insert_intermediate') {
      const newId = (h.node_ids || [])[0];
      if (newId) map.set(newId, cause); // its new question only; later wins
    } else if (ADD_MOVE_ACTIONS.has(h.action)) {
      for (const id of h.node_ids || []) map.set(id, cause); // later wins
    }
  }
  // A question stands where a person put it, whatever a step did before (AA5).
  for (const n of graph.nodes || []) if (placedByPerson(n)) map.delete(n.id);
  return map;
}

// `approaches` (question) for a page, from its approaches.json entry. Returns
// { approaches, warnings }: `approaches` is the import object (or undefined when
// the page has no usable rivals). `isExportedChild(id)` is true when `id` is a
// question in the export whose parent is this page (IMPORT_FORMAT requires every
// listed question to have this page as its parent).
//
// A page is skipped when it has no stored rivals or when its entry is `held` (a
// page kept back after a person read it; Y2). An entry whose page has since
// changed is still exported with the children that remain, because leaving it out
// would take the colours off the page. Approach ids are the stored colours and are
// never recomputed here.
export function approachesFor(entry, isExportedChild) {
  const warnings = [];
  if (!entry || entry.rivals !== true || entry.held) return { approaches: undefined, warnings };
  const items = [];
  for (const a of entry.approaches || []) {
    const questions = (a.children || []).filter((id) => isExportedChild(id));
    if (!questions.length) continue; // an approach with no exported child is left out
    let name = oneLine(a.name);
    if (name.length > MAX_NAME) {
      const cut = cutAtWord(name, MAX_NAME);
      warnings.push(`approach ${a.id} name was ${name.length} characters; cut to "${cut}".`);
      name = cut;
    }
    let description = oneLine(a.description);
    if (description.length > MAX_DESC) {
      const cut = cutAtWord(description, MAX_DESC);
      warnings.push(`approach ${a.id} description was ${description.length} characters; cut to "${cut}".`);
      description = cut;
    }
    items.push({ id: a.id, name, description, questions });
  }
  if (items.length < 2) return { approaches: undefined, warnings }; // fewer than two: no colours
  let choice = oneLine(entry.choice);
  if (choice.length > MAX_CHOICE) {
    const cut = cutAtWord(choice, MAX_CHOICE);
    warnings.push(`the choice of a page was ${choice.length} characters; cut to "${cut}".`);
    choice = cut;
  }
  const kind = entry.kind === 'positions' ? 'positions' : 'approaches';
  return { approaches: { kind, choice, items }, warnings };
}

// `code_url` (answer) for a paper, from code_links.json. Exported only when the
// paper has a taken link that is not dead (404/410 are kept in the file but not
// exported; Y3). Undefined otherwise.
export function codeUrlFor(paperId, codeLinks = {}) {
  const rec = codeLinks[paperId];
  if (!rec || !rec.url || rec.dead) return undefined;
  return rec.url;
}

// ---------------------------------------------------------------------------
// AB1. `bears_on`: later work that changes how an earlier answer reads.
// ---------------------------------------------------------------------------

const MAX_BEARS_ON = 20; // IMPORT_FORMAT: bears_on is 1–20 items.
const MAX_BEARS_ON_TEXT = 400; // IMPORT_FORMAT: bears_on[].text is 1–400 characters.
const LATER_KINDS = new Set(['qualifies', 'scope_gap']);

// What an answer says today: a person's correction in Orca counts.
export const answerText = (answer) => (answer.orca && answer.orca.text) || answer.answer || '';

// What a reading covers: the sentence and both answers. When one of them changes, the
// reading no longer counts and the link stays out until it is read again.
export function laterWorkHash(statement, earlier, later) {
  return createHash('sha1')
    .update(JSON.stringify([statement, answerText(earlier), answerText(later)]))
    .digest('hex')
    .slice(0, 16);
}

// The answer of a question with the earliest date, or null when none has a date.
function firstDated(node, dateOf) {
  let best = null;
  for (const answer of node.answers || []) {
    const date = dateOf(answer.paper_id);
    if (date && (!best || date < best.date)) best = { node, answer, date };
  }
  return best;
}

// One relation between two questions, put in order by the dates of their papers:
// { key, kind, statement, earlier: {node, answer, date}, later: {…}, hash }. Null when
// there are no two different dates, because then nothing is later.
export function inOrder(nodeA, nodeB, kind, rawStatement, dateOf) {
  const a = firstDated(nodeA, dateOf);
  const b = firstDated(nodeB, dateOf);
  if (!a || !b || a.date === b.date) return null;
  const [earlier, later] = a.date < b.date ? [a, b] : [b, a];
  const statement = oneLine(rawStatement);
  return {
    key: `${earlier.node.id}|${later.node.id}|${kind}`,
    kind,
    statement,
    earlier,
    later,
    hash: laterWorkHash(statement, earlier.answer, later.answer)
  };
}

// Every relation `qx conflicts` or `qx later-work` recorded between two active questions, once, with
// the earliest dated answer of each side, the earlier side first. `dateOf(paperId)`
// gives a date or ''. A pair without two different dates has no "later" and is left
// out. Returns [{ key, kind, statement, earlier: {node, answer}, later: {…}, hash }].
export function laterWorkPairs(graph, dateOf) {
  const active = new Map(graph.nodes.filter((n) => n.status === 'active').map((n) => [n.id, n]));
  const out = new Map();
  for (const node of active.values()) {
    for (const rel of node.relations || []) {
      const other = active.get(rel.id);
      if (!other || !LATER_KINDS.has(rel.relation)) continue;
      const pair = inOrder(node, other, rel.relation, rel.statement, dateOf);
      if (pair && !out.has(pair.key)) out.set(pair.key, pair); // it is recorded on both questions
    }
  }
  return [...out.values()];
}

// `bears_on` by the later answer's id in the export, holding only the relations that
// were read and held up (`show`). Returns { byAnswer, shown, unread }: `unread` is how
// many have no reading, or one from before something changed.
export function bearsOnFor(graph, dateOf, readings = {}) {
  const byAnswer = new Map();
  let shown = 0;
  let unread = 0;
  for (const p of laterWorkPairs(graph, dateOf)) {
    const r = readings[p.key];
    if (!r || r.hash !== p.hash) {
      unread += 1;
      continue;
    }
    if (!r.show) continue;
    const text = cutAtWord(oneLine(r.text || p.statement), MAX_BEARS_ON_TEXT);
    const id = `${p.later.node.id}:${p.later.answer.paper_id}`;
    const items = byAnswer.get(id) || [];
    const answer = `${p.earlier.node.id}:${p.earlier.answer.paper_id}`;
    if (!text || items.length >= MAX_BEARS_ON || items.some((it) => it.answer === answer)) continue;
    items.push({ answer, kind: p.kind, text });
    byAnswer.set(id, items);
    shown += 1;
  }
  return { byAnswer, shown, unread };
}

// ---------------------------------------------------------------------------
// AB3. `sentences`: a sentence or two above a section of "What changed".
// ---------------------------------------------------------------------------

export const SENTENCE_SECTIONS = ['disagreements', 'new_angles', 'first_answers', 'new_questions'];
export const MAX_SENTENCES = 400; // PHASE_91_SENTENCES: at most 400 entries.
export const MAX_SENTENCE_TEXT = 400; // PHASE_91_SENTENCES: text is 1–400 characters.
export const MAX_SENTENCE_QUESTIONS = 3; // PHASE_91_SENTENCES: 1–3 questions.

// What a sentence rests on: its text and the answers it was written from, each as
// { id: "<question>:<paper>", text }.
export function sentenceHash(text, answers) {
  return createHash('sha1')
    .update(JSON.stringify([text, ...answers.map((a) => [a.id, a.text])]))
    .digest('hex')
    .slice(0, 16);
}

// The sentences of sentences.json that may go into the export, in the file's order.
// `answers` maps the id of every answer in the export to what it says. One is left
// out when a question it cites has no answer in the file any more, or when an answer it
// was written from is gone or says something else. An entry without a list of `answers`
// rests on every answer of the questions it cites. Returns { items, leftOut }.
export function exportedSentences(store, answers) {
  const byQuestion = new Map();
  for (const id of answers.keys()) {
    const q = id.slice(0, id.indexOf(':'));
    byQuestion.set(q, [...(byQuestion.get(q) || []), id]);
  }
  const items = [];
  let leftOut = 0;
  for (const s of store || []) {
    if (!s || !s.text) continue; // a section that has no sentence
    const text = oneLine(s.text);
    const questions = [...new Set(s.questions || [])];
    const usable =
      SENTENCE_SECTIONS.includes(s.section) &&
      text.length <= MAX_SENTENCE_TEXT &&
      questions.length >= 1 &&
      questions.length <= MAX_SENTENCE_QUESTIONS &&
      questions.every((q) => byQuestion.has(q)) &&
      items.length < MAX_SENTENCES;
    const ids = s.answers || questions.flatMap((q) => byQuestion.get(q) || []);
    const stands =
      usable &&
      ids.every((id) => answers.has(id)) &&
      sentenceHash(s.text, ids.map((id) => ({ id, text: answers.get(id) }))) === s.hash;
    if (stands) items.push({ section: s.section, text, questions });
    else leftOut += 1;
  }
  return { items, leftOut };
}

// ---------------------------------------------------------------------------
// Y4. The "What was measured" tag group.
// ---------------------------------------------------------------------------

// Each `criteria` value compare_tags.json records maps to one tag value; `other`
// is not exported (Y4).
const MEASURED_MAP = new Map([
  ['interpretability or monosemanticity', 'interpretability'],
  ['downstream use (probing, steering, detection)', 'downstream'],
  ['causal effect', 'causal'],
  ['reconstruction or fidelity', 'reconstruction'],
  ['faithfulness to model computation', 'faithfulness'],
  ['stability across seeds, layers or models', 'stability'],
  ['theory or optimization behavior', 'theory'],
  ['generalization across settings or modalities', 'generalization'],
  ['sparsity', 'sparsity'],
  ['scaling and compute cost', 'scaling'],
  ['feature splitting, absorption or composition', 'splitting']
]);

// The tag group shipped for "What was measured" (Y4): a multi-value question group,
// not shown on cards.
export const MEASURED_GROUP = {
  key: 'measured',
  name: 'What was measured',
  applies_to: 'question',
  multi: true,
  show_on_cards: false,
  values: [
    { key: 'interpretability', label: 'Interpretability' },
    { key: 'downstream', label: 'Downstream use' },
    { key: 'causal', label: 'Causal effect' },
    { key: 'reconstruction', label: 'Reconstruction' },
    { key: 'faithfulness', label: 'Faithfulness to the model' },
    { key: 'stability', label: 'Stability' },
    { key: 'theory', label: 'Theory and optimization' },
    { key: 'generalization', label: 'Generalization' },
    { key: 'sparsity', label: 'Sparsity' },
    { key: 'scaling', label: 'Scaling and cost' },
    { key: 'splitting', label: 'Splitting and absorption' }
  ]
};

// The short, stable hash of a question's wording, matching `qx conflicts` so a
// cached comparison tag is used only while the question is unchanged (Y4).
export function hashQuestion(q) {
  return createHash('sha1').update(String(q || '')).digest('hex').slice(0, 16);
}

// The `measured` tag value keys for a closed question, from its compare_tags entry
// — but only while that entry's hash still fits the question's current wording, and
// only its mapped (non-`other`) criteria. Returns an array ([] when none apply).
// Only closed questions get it (the caller passes closed nodes).
export function measuredFor(node, compareTags = {}) {
  const entry = compareTags[node.id];
  if (!entry || entry.hash !== hashQuestion(node.question)) return [];
  const keys = [];
  const seen = new Set();
  for (const c of entry.criteria || []) {
    const key = MEASURED_MAP.get(c);
    if (key && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

// The `provides` array (Y2): where, names and drawn_from always; approaches when
// approaches.json is present; code_url when code_links.json is present; bears_on when
// later_work.json is present (AB1); sentences when sentences.json is present (AB3). For a kind
// listed here Orca treats the file as the whole truth, so a run without a file must
// not list its kind.
export function buildProvides({ hasApproaches = false, hasCodeLinks = false, hasLaterWork = false, hasSentences = false } = {}) {
  const provides = ['where', 'names', 'drawn_from'];
  if (hasApproaches) provides.push('approaches');
  if (hasCodeLinks) provides.push('code_url');
  if (hasLaterWork) provides.push('bears_on');
  if (hasSentences) provides.push('sentences');
  return provides;
}
