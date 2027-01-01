import { existsSync } from 'node:fs';
import { runPaths, readGraph } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic } from './atomic.js';
import { fetchOrca, readRunChoices, runSourceKey } from './choices.js';
import { nextId, isGap } from './graph.js';
import { validateGraph } from './validate.js';
import { consolidationIntegrityProblems } from './consolidate.js';
import { QxError } from './errors.js';

// Phase AA — the next run builds on what people changed in Orca (docs/FOLLOW_ORCA.md).
// Before a run places any paper, it reads what people changed in Orca since the last
// import and takes it over into the graph: new wordings and places, removed questions,
// edited and removed answers, and the questions and answers that people added. Orca
// gives the full difference between the last import and now, not a log, so taking the
// same answer over twice changes nothing.

const STEP = 'orca';
const HELD_REASON = 'The question it was filed under was removed in Orca.';
const grouped = (n) => Number(n).toLocaleString('en-US');

// The kinds of change, in the order they are shown, with what the owner reads.
const KINDS = [
  ['removed', 'question', 'removed'],
  ['reworded', 'question', 'reworded'],
  ['moved', 'question', 'moved'],
  ['added', 'question', 'added'],
  ['answers_added', 'answer', 'added'],
  ['answers_edited', 'answer', 'edited'],
  ['answers_removed', 'answer', 'removed'],
  ['restored', 'question', 'brought back']
];

export function emptyChanges() {
  return { ...Object.fromEntries(KINDS.map(([key]) => [key, []])), held: [], groups: [] };
}

export function hasChanges(changes) {
  return Boolean(changes) && [...KINDS.map(([key]) => key), 'held'].some((key) => (changes[key] || []).length > 0);
}

// The changes of two starts of one update (the first was never confirmed), as one.
export function mergeChanges(a, b) {
  if (!a) return b;
  const out = {};
  for (const key of Object.keys(emptyChanges())) out[key] = [...(a[key] || []), ...(b[key] || [])];
  out.groups = [...new Set(out.groups)];
  return out;
}

// --- AA2. Taking it over ------------------------------------------------------

// Apply one answer from Orca to a copy of the graph. Pure: returns
// { graph, changes, notes }, where `changes` holds an entry for everything that is
// different now and `notes` a line for everything that had to be left out.
export function applyOrcaEdits(original, edits) {
  const graph = structuredClone(original);
  const changes = emptyChanges();
  const notes = [];
  const questions = edits.questions || {};
  const answers = edits.answers || {};

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const byEdge = new Map(graph.nodes.filter((n) => n.orca && n.orca.edge).map((n) => [n.orca.edge, n]));
  const isActive = (n) => Boolean(n) && n.status === 'active';
  const find = (ref) => (ref ? (ref.id !== undefined ? byId.get(ref.id) : byEdge.get(ref.orca)) || null : null);
  const nameOf = (ref) => (ref.id !== undefined ? ref.id : `number ${ref.orca}`);
  const marks = (node) => (node.orca = node.orca || {});
  const log = (action, ids, reason) => graph.history.push({ step: STEP, action, node_ids: ids, reason });
  const textOf = (id) => (id && byId.has(id) ? byId.get(id).question : null);
  const touchedParents = new Set();
  const skip = (ref, node) =>
    notes.push(`${nameOf(ref)} was changed in Orca, but it is not in use in this graph (${node ? node.status.replace('_into:', ' into ') : 'not known here'}); left out.`);

  const skipPlace = (ref, parent) =>
    notes.push(`${nameOf(ref)} stands under ${nameOf(parent)} in Orca, which is not in use in this graph; its place there was left out.`);

  // Where a question should stand: { ids } or null when that place is not in use here.
  const placeOf = (parent) => {
    if (parent == null) return { ids: [] };
    const p = find(parent);
    return isActive(p) ? { ids: [p.id] } : null;
  };
  const moveTo = (node, ids) => {
    marks(node).placed = true;
    const from = node.parent_ids[0] || null;
    const to = ids[0] || null;
    if (from === to && node.parent_ids.length === ids.length) return;
    node.parent_ids = ids;
    delete node.relation; // it speaks of the question it stood under before
    for (const p of [from, to]) if (p) touchedParents.add(p);
    log('move', [node.id], `Moved in Orca from ${from || 'the top'} to ${to || 'the top'}.`);
    changes.moved.push({ id: node.id, question: node.question, from, from_question: textOf(from), to, to_question: textOf(to) });
  };
  const reword = (node, text) => {
    marks(node).text = text;
    if (node.question === text) return;
    const from = node.question;
    node.question = text;
    log('reword', [node.id], `Reworded in Orca. Before: ${from}`);
    changes.reworded.push({ id: node.id, from, to: text });
  };

  // 1. Brought back.
  const goneNow = new Set((questions.removed || []).map(find).filter(Boolean).map((n) => n.id));
  for (const node of graph.nodes) {
    if (!node.orca || !node.orca.removed || node.status !== 'removed' || goneNow.has(node.id)) continue;
    node.status = 'active';
    delete node.orca.removed;
    if (node.parent_ids[0]) touchedParents.add(node.parent_ids[0]);
    log('restore', [node.id], 'Brought back in Orca.');
    changes.restored.push({ id: node.id, question: node.question });
  }

  // 2. Added, the ones above first.
  const added = questions.added || [];
  const answeredEdges = new Set((answers.added || []).map((a) => a.question && a.question.orca).filter(Boolean));
  const edgesAbove = new Set([...added, ...(questions.moved || [])].map((q) => q.parent && q.parent.orca).filter(Boolean));
  let waiting = [...added];
  while (waiting.length) {
    const open = new Set(waiting.map((q) => q.orca));
    const ready = waiting.filter((q) => !(q.parent && open.has(q.parent.orca)));
    // Questions that stand under each other in a circle fit no graph (AA7).
    if (!ready.length) throw new QxError(misfit([`the added questions ${waiting.map((q) => q.orca).join(', ')} stand under each other in a circle`]));
    for (const q of ready) {
      const ref = { orca: q.orca };
      const known = byEdge.get(q.orca);
      const place = placeOf(q.parent);
      if (known) {
        if (!isActive(known)) {
          if (!goneNow.has(known.id)) skip(ref, known);
          continue;
        }
        if (place) moveTo(known, place.ids);
        else skipPlace(ref, q.parent);
        reword(known, q.text);
        continue;
      }
      if (!place) {
        skipPlace(ref, q.parent);
        continue;
      }
      const kind = answeredEdges.has(q.orca) && !edgesAbove.has(q.orca) ? 'closed' : 'open';
      const node = {
        id: nextId(graph, kind),
        kind,
        question: q.text,
        parent_ids: place.ids,
        origin: 'person',
        rationale: 'Added in Orca.',
        status: 'active',
        orca: { edge: q.orca, text: q.text, placed: true }
      };
      if (kind === 'closed') node.answers = [];
      graph.nodes.push(node);
      byId.set(node.id, node);
      byEdge.set(q.orca, node);
      if (place.ids[0]) touchedParents.add(place.ids[0]);
      log(kind === 'closed' ? 'add_closed' : 'add_open', [node.id], 'Added in Orca.');
      changes.added.push({ id: node.id, orca: q.orca, question: q.text, parent: place.ids[0] || null, parent_question: textOf(place.ids[0]) });
    }
    waiting = waiting.filter((q) => !ready.includes(q));
  }

  // 3. Removed: exactly the questions listed.
  for (const ref of questions.removed || []) {
    const node = find(ref);
    if (!node && ref.id === undefined) continue; // added and removed there before this run knew it
    if (node && node.status === 'removed' && node.orca && node.orca.removed) continue;
    if (!isActive(node)) {
      skip(ref, node);
      continue;
    }
    node.status = 'removed';
    marks(node).removed = true;
    if (node.parent_ids[0]) touchedParents.add(node.parent_ids[0]);
    log('remove', [node.id], 'Removed in Orca.');
    changes.removed.push({ id: node.id, question: node.question });
  }

  // 4. Moved.
  for (const q of questions.moved || []) {
    const node = find(q);
    const place = placeOf(q.parent);
    if (!isActive(node)) skip(q, node);
    else if (!place) skipPlace(q, q.parent);
    else moveTo(node, place.ids);
  }

  // 5. Reworded.
  for (const q of questions.reworded || []) {
    const node = find(q);
    if (isActive(node)) reword(node, q.text);
    else skip(q, node);
  }

  // 6. Answers. An answer of this run is named "<question id>:<paper id>".
  const own = (id) => {
    const at = String(id).indexOf(':');
    return { node: byId.get(String(id).slice(0, at)) || null, paperId: String(id).slice(at + 1) };
  };
  for (const a of answers.removed || []) {
    const { node, paperId } = own(a.id);
    if (!isActive(node)) {
      skip(a, node);
      continue;
    }
    const gone = (node.orca && node.orca.removed_answers) || [];
    const had = (node.answers || []).some((x) => x.paper_id === paperId);
    if (had) node.answers = node.answers.filter((x) => x.paper_id !== paperId);
    if (!gone.includes(paperId)) marks(node).removed_answers = [...gone, paperId];
    if (!had) continue;
    log('remove_answer', [node.id], `The answer from ${paperId} was removed in Orca.`);
    changes.answers_removed.push({ id: a.id, question: node.question });
  }
  for (const a of answers.edited || []) {
    const { node, paperId } = own(a.id);
    const answer = isActive(node) ? (node.answers || []).find((x) => x.paper_id === paperId) : null;
    if (!answer) {
      skip(a, node);
      continue;
    }
    const before = answer.orca || null;
    const from = answer.answer;
    const next = { was: before ? before.was : answer.answer, ...given(a, ['url', 'title', 'published_on', 'publisher']), text: a.text || '' };
    if (before && JSON.stringify(before) === JSON.stringify(next)) continue;
    answer.orca = next;
    answer.answer = next.text;
    log('edit_answer', [node.id], `The answer from ${paperId} was edited in Orca.`);
    changes.answers_edited.push({ id: a.id, question: node.question, from, to: next.text });
  }
  const lists = new Map(); // question id -> the answers people added there
  for (const a of answers.added || []) {
    const node = find(a.question);
    if (!isActive(node)) {
      skip(a.question || {}, node);
      continue;
    }
    if (!lists.has(node.id)) lists.set(node.id, []);
    lists.get(node.id).push({ orca: a.orca, ...given(a, ['url', 'title', 'published_on', 'text']) });
  }
  for (const node of graph.nodes) {
    const before = (node.orca && node.orca.answers) || [];
    const next = (lists.get(node.id) || []).sort((a, b) => a.orca - b.orca);
    if (!isActive(node) || JSON.stringify(before) === JSON.stringify(next)) continue;
    if (next.length) marks(node).answers = next;
    else delete node.orca.answers;
    const fresh = next.filter((a) => !before.some((b) => b.orca === a.orca));
    const gone = before.filter((a) => !next.some((b) => b.orca === a.orca));
    const edited = next.filter((a) => before.some((b) => b.orca === a.orca && JSON.stringify(a) !== JSON.stringify(b)));
    for (const [list, action, what, key] of [
      [fresh, 'add_answer', 'added', 'answers_added'],
      [edited, 'edit_answer', 'edited', 'answers_edited'],
      [gone, 'remove_answer', 'removed', 'answers_removed']
    ]) {
      for (const a of list) {
        log(action, [node.id], `An answer that a person gave was ${what} in Orca: ${a.title || a.url || a.orca}.`);
        const entry = { id: node.id, orca: a.orca, question: node.question, title: a.title || a.url || '' };
        if (key === 'answers_edited') {
          entry.from = before.find((b) => b.orca === a.orca).text || '';
          entry.to = a.text || '';
        }
        changes[key].push(entry);
      }
    }
  }

  // 7. Left over: filed by a run that was not imported yet, so Orca does not know it,
  // under a question that is gone there. What stands beneath such a one goes with it.
  const goneHere = new Set(graph.nodes.filter((n) => n.orca && n.orca.removed).map((n) => n.id));
  for (let again = true; again; ) {
    again = false;
    for (const node of graph.nodes) {
      const parent = isActive(node) ? node.parent_ids[0] : null;
      if (!parent || !goneHere.has(parent)) continue;
      node.status = 'unplaced';
      node.parent_ids = [];
      goneHere.add(node.id);
      again = true;
      log('hold', [node.id], HELD_REASON);
      changes.held.push({ id: node.id, question: node.question, parent, parent_question: textOf(parent) });
    }
  }

  // The groups that got or lost a question: each gets a new note, which costs (AA6).
  changes.groups = [...touchedParents].filter((id) => {
    const n = byId.get(id);
    return isActive(n) && n.kind === 'open' && !isGap(graph, n);
  });
  return { graph, changes, notes };
}

// The fields of an answer that Orca gives, without the empty ones.
function given(a, keys) {
  return Object.fromEntries(keys.filter((k) => typeof a[k] === 'string' && a[k]).map((k) => [k, a[k]]));
}

function misfit(problems) {
  return `What was changed in Orca does not fit this graph: ${problems.slice(0, 5).join('; ')}. Nothing was taken over and nothing was spent.`;
}

// --- AA6. What the owner sees -------------------------------------------------

const MAX_EXAMPLES = 3;
const shorten = (text, max = 68) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max).replace(/[,;:.]$/, '')}…`;
};

// The block that is shown at the start. Empty when nothing changed.
export function changeLines(changes) {
  const lines = [];
  for (const [key, noun, verb] of KINDS) {
    const list = changes[key];
    if (!list.length) continue;
    lines.push(`  ${grouped(list.length)} ${noun}${list.length === 1 ? '' : 's'} ${verb}`);
    for (const c of list.slice(0, MAX_EXAMPLES)) lines.push(`    - ${shorten(c.question || c.to)}`);
    if (list.length > MAX_EXAMPLES) lines.push(`    and ${grouped(list.length - MAX_EXAMPLES)} more`);
  }
  if (!lines.length) return [];
  return ['People changed this in Orca since the last import. This run builds on it:', ...lines];
}

// The part "Taken over from Orca" of an update's or a tidy-up's report.
export function orcaReportLines(changes) {
  if (!hasChanges(changes)) return [];
  const lines = ['## Taken over from Orca'];
  const at = (text) => (text ? `"${text}"` : 'the top');
  const part = (key, title, line) => {
    const list = changes[key] || [];
    if (!list.length) return;
    lines.push('', `### ${title} (${list.length})`);
    for (const c of list) lines.push(line(c));
  };
  part('removed', 'Questions removed', (c) => `- ${c.question}`);
  part('reworded', 'Questions reworded', (c) => `- before: ${c.from}\n  - now: ${c.to}`);
  part('moved', 'Questions moved', (c) => `- ${c.question}\n  - before: under ${at(c.from_question)}\n  - now: under ${at(c.to_question)}`);
  part('added', 'Questions added', (c) => `- ${c.question}\n  - under ${at(c.parent_question)}`);
  part('restored', 'Questions brought back', (c) => `- ${c.question}`);
  part('answers_added', 'Answers added', (c) => `- ${c.question} — ${c.title}`);
  part('answers_edited', 'Answers edited', (c) => `- ${c.question}\n  - before: ${c.from}\n  - now: ${c.to}`);
  part('answers_removed', 'Answers removed', (c) => `- ${c.question}`);
  part('held', 'Set aside', (c) => `- ${c.question} — ${HELD_REASON}`);
  lines.push('');
  return lines;
}

// --- AA1, AA7. Reading it, and writing it once --------------------------------

// The question about many removed questions, when there is a keyboard.
export async function askOnTerminal(text) {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(text)).trim();
  } finally {
    rl.close();
  }
}

// followOrca: read what people changed in Orca since the last import and take it over.
// It does not ask, because these changes are live in Orca already, except when more
// than one question in ten is gone there. `askRemoved` puts that question; null means
// that nobody is at the keyboard. Returns { changes } (null when there is nothing),
// or { stopped: true } when that question was not answered with yes.
export async function followOrca({ dir, fetchImpl = globalThis.fetch, askRemoved = null, logger = console }) {
  const nothing = { changes: null };
  const graph = readGraph(dir);
  const { orca } = readRunChoices(dir);
  if (!orca || !graph) return nothing;

  const { orcaImport, graph: graphPath } = runPaths(dir);
  const lastExport = existsSync(orcaImport) ? readJson(orcaImport) : null;
  const source = (lastExport && lastExport.source && lastExport.source.key) || runSourceKey(dir);
  const got = await fetchOrca(orca, 'edits', { query: { source }, fetchImpl });
  const unreadable = () => {
    logger.log('Orca could not be read, so this run does not know what was changed there.');
    return nothing;
  };
  if (!got.ok) {
    if (got.status !== 404) return unreadable();
    const code = got.data && got.data.code;
    if (code === 'no_import') return nothing;
    if (code) return unreadable();
    logger.log('This Orca cannot say yet what was changed there.');
    return nothing;
  }
  const edits = got.data;
  if (edits && edits.source_key !== undefined && edits.source_key !== source) {
    throw new QxError(
      `The Orca page at ${orca} answered for another graph (its source key is "${edits.source_key}", not "${source}"). ` +
        'Fix the `orca` address in choices.json.'
    );
  }
  if (!edits || edits.source_key === undefined || !edits.questions || !edits.answers) return unreadable();

  const { graph: next, changes, notes } = applyOrcaEdits(graph, edits);
  for (const line of notes) logger.log(line);
  if (JSON.stringify(next) === JSON.stringify(graph)) return nothing;

  // Checked as a whole before anything is written or asked.
  const { valid, errors } = validateGraph(next);
  const problems = valid ? consolidationIntegrityProblems(next) : errors;
  if (problems.length) throw new QxError(misfit(problems));

  const all = lastExport && lastExport.questions ? lastExport.questions.length : graph.nodes.filter((n) => n.status === 'active').length;
  if (changes.removed.length * 10 > all) {
    const text = `In Orca, ${grouped(changes.removed.length)} of the ${grouped(all)} questions of this graph are gone. Take this over? (y/n) `;
    if (!askRemoved) {
      logger.log(text.replace(' Take this over? (y/n) ', ' Nobody is at the keyboard to say whether that is right, so nothing was started.'));
      return { changes: null, stopped: true };
    }
    if (!/^y(es)?$/i.test(String((await askRemoved(text)) ?? '').trim())) {
      logger.log('Nothing was taken over, and nothing was started.');
      return { changes: null, stopped: true };
    }
  }

  writeJsonAtomic(graphPath, next);
  if (!hasChanges(changes)) return nothing; // only a mark is new: both agree already
  for (const line of changeLines(changes)) logger.log(line);
  return { changes };
}
