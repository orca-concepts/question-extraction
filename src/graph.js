import { validateGraph } from './validate.js';
import { frameworkVersion } from './paths.js';
import { QxError } from './errors.js';

// The graph record (SPEC.md "Output schemas > Graph record"). Every operation
// below mutates the graph, appends a history entry, and re-validates the whole
// record against schema/graph.schema.json, throwing if the result is invalid so
// a bad change is never persisted.

// Create an empty graph for a run. `shape` must already be resolved to integers.
export function createGraph({ name, field, seed_review, window, shape }) {
  return {
    run: {
      name,
      field,
      seed_review,
      window,
      shape,
      framework_version: frameworkVersion()
    },
    nodes: [],
    papers: [],
    history: []
  };
}

export function getNode(graph, id) {
  return graph.nodes.find((n) => n.id === id) || null;
}

function requireNode(graph, id) {
  const node = getNode(graph, id);
  if (!node) throw new QxError(`No node with id "${id}" in the graph.`);
  return node;
}

// --- What people decided in Orca (docs/FOLLOW_ORCA.md, Phase AA) ---------------

// Whether a person placed this question. No step moves, groups or merges it then.
export function placedByPerson(node) {
  return Boolean(node && node.orca && node.orca.placed);
}

// Whether a person worded this question. No step rewords it then.
export function wordedByPerson(node) {
  return Boolean(node && node.orca && node.orca.text !== undefined);
}

const MAX_ORCA_ANSWERS_SHOWN = 3;

// The answers people added to a question in Orca, at most three, for the lists the
// model reads.
export function orcaAnswersShown(node) {
  return ((node && node.orca && node.orca.answers) || []).slice(0, MAX_ORCA_ANSWERS_SHOWN);
}

// The same as a marker right after a question: " [answered in Orca: <title>, <year-month>]"
// for each. Empty for every other question.
export function answeredInOrca(node) {
  return orcaAnswersShown(node)
    .map((a) => ` [answered in Orca: ${[a.title || a.url, a.published_on && a.published_on.slice(0, 7)].filter(Boolean).join(', ')}]`)
    .join('');
}

// What the export has to know about Orca: which differences from the last export come
// from there, so that the two locks let them through and the numbers leave them out.
export function orcaMarks(graph) {
  const marks = { added: new Set(), placed: new Set(), texts: new Map(), editedAnswers: new Set(), restored: new Map() };
  const gone = new Set(); // removed in Orca, or set aside because the question above was
  const removedAnswers = new Set();
  const held = new Set();
  for (const h of graph.history || []) {
    if (h.step === 'orca' && h.action === 'hold') for (const id of h.node_ids) held.add(id);
    // A question that was brought back never left Orca for good, nor did its answers:
    // only the answers it got from papers since then are new. Kept as their number.
    if (h.step === 'orca' && h.action === 'restore') for (const id of h.node_ids) marks.restored.set(id, 0);
    else if (h.step !== 'orca' && h.action === 'add_answer') {
      for (const id of h.node_ids || []) if (marks.restored.has(id)) marks.restored.set(id, marks.restored.get(id) + 1);
    }
  }
  for (const n of graph.nodes || []) {
    for (const a of n.answers || []) if (a.orca) marks.editedAnswers.add(`${n.id}:${a.paper_id}`);
    if (n.status === 'unplaced' && held.has(n.id)) gone.add(n.id);
    if (!n.orca) continue;
    if (n.orca.edge) marks.added.add(n.id);
    if (n.orca.placed) marks.placed.add(n.id);
    if (n.orca.text !== undefined) marks.texts.set(n.id, n.orca.text);
    if (n.orca.removed && n.status === 'removed') gone.add(n.id);
    for (const paperId of n.orca.removed_answers || []) removedAnswers.add(`${n.id}:${paperId}`);
  }
  marks.questionGone = (id) => gone.has(id);
  marks.answerGone = (answer) => gone.has(answer.question) || removedAnswers.has(answer.id);
  return marks;
}

// How the lists name a gap: who asked it.
export function gapAuthor(node) {
  if (node.origin === 'stated_in_paper') return 'stated';
  return node.origin === 'person' ? 'asked by a person' : 'generated';
}

// The next stable id for a kind: "o"/"c" + one past the current maximum.
export function nextId(graph, kind) {
  const prefix = kind === 'open' ? 'o' : 'c';
  let max = 0;
  for (const node of graph.nodes) {
    if (node.id[0] === prefix) {
      const n = Number(node.id.slice(1));
      if (n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}

function commit(graph, entry) {
  graph.history.push(entry);
  const { valid, errors } = validateGraph(graph);
  if (!valid) {
    throw new QxError(`Graph operation produced an invalid graph:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  }
}

function makeOpen({ id, question, parentIds, origin, sources, rationale, relation, ideal, gapType, grounds, dependsOn, review, status }) {
  const node = {
    id,
    kind: 'open',
    question,
    parent_ids: parentIds,
    origin,
    rationale,
    status
  };
  if (sources && sources.length) node.sources = sources;
  if (relation) node.relation = relation;
  if (ideal) node.ideal = ideal;
  if (gapType) node.gap_type = gapType;
  if (grounds && grounds.length) node.grounds = grounds;
  if (dependsOn) node.depends_on = dependsOn;
  if (review) node.review = review;
  return node;
}

// Add an open (goal) question node. `ideal` is one sentence on what fully
// achieving the goal would look like (SPEC.md "Goal notes").
export function addOpen(
  graph,
  { question, parentIds = [], origin, sources = [], rationale, relation, ideal, review = null, status = 'active' },
  { step = 'place', reason } = {}
) {
  const id = nextId(graph, 'open');
  graph.nodes.push(makeOpen({ id, question, parentIds, origin, sources, rationale, relation, ideal, review, status }));
  commit(graph, { step, action: 'add_open', node_ids: [id], reason: reason || rationale });
  return id;
}

// Add a gap question: an open question with no children and no answers, placed
// under a parent to state a gap (SPEC.md "Terminology"). Stated in a paper or
// generated.
export function addGap(
  graph,
  { question, parentIds, origin, sources = [], rationale, relation, gapType, grounds, dependsOn, review = null, status = 'active' },
  { step = 'place', reason } = {}
) {
  const id = nextId(graph, 'open');
  graph.nodes.push(makeOpen({ id, question, parentIds, origin, sources, rationale, relation, gapType, grounds, dependsOn, review, status }));
  commit(graph, { step, action: 'add_gap', node_ids: [id], reason: reason || rationale });
  return id;
}

// Add a closed (leaf) question node, with its first answer.
export function addClosed(
  graph,
  { question, parentIds = [], answers = [], origin = 'extracted', rationale, relation, review = null, status = 'active' },
  { step = 'place', reason } = {}
) {
  const id = nextId(graph, 'closed');
  const node = {
    id,
    kind: 'closed',
    question,
    parent_ids: parentIds,
    origin,
    answers,
    rationale,
    status
  };
  if (relation) node.relation = relation;
  if (review) node.review = review;
  graph.nodes.push(node);
  commit(graph, { step, action: 'add_closed', node_ids: [id], reason: reason || rationale });
  return id;
}

// Hold a closed question as unplaced (no parent fits). It is kept in the graph
// and reported (SPEC.md "Graph shape > Roots").
export function markUnplaced(
  graph,
  { question, answers = [], origin = 'extracted', rationale },
  { step = 'place', reason } = {}
) {
  const id = nextId(graph, 'closed');
  graph.nodes.push({
    id,
    kind: 'closed',
    question,
    parent_ids: [],
    origin,
    answers,
    rationale,
    status: 'unplaced'
  });
  commit(graph, { step, action: 'add_closed', node_ids: [id], reason: reason || 'Held as unplaced.' });
  return id;
}

// Add a paper's answer to an existing closed question (a shared question).
export function addAnswer(graph, closedId, answer, { step = 'place', reason } = {}) {
  const node = requireNode(graph, closedId);
  if (node.kind !== 'closed') throw new QxError(`Cannot add an answer to non-closed node "${closedId}".`);
  node.answers = node.answers || [];
  node.answers.push(answer);
  commit(graph, { step, action: 'add_answer', node_ids: [closedId], reason: reason || `Answer from ${answer.paper_id}.` });
}

// Insert an intermediate open question between a parent and some of its children.
// `relation` is one sentence on the partial answer the intermediate gives the
// parent's goal (stored on the node when supplied; SPEC.md "Splitting over-full
// goals").
export function insertIntermediate(
  graph,
  { question, parentId, childIds, rationale, ideal, relation, review = null },
  { step = 'restructure', reason } = {}
) {
  requireNode(graph, parentId);
  const id = nextId(graph, 'open');
  graph.nodes.push(
    makeOpen({ id, question, parentIds: [parentId], origin: 'restructure', sources: [], rationale, relation, ideal, review, status: 'active' })
  );
  for (const childId of childIds) {
    const child = requireNode(graph, childId);
    child.parent_ids = child.parent_ids.map((p) => (p === parentId ? id : p));
  }
  commit(graph, { step, action: 'insert_intermediate', node_ids: [id, ...childIds], reason: reason || rationale });
  return id;
}

// Merge a near-duplicate open question into another: move its children and mark
// it merged.
export function merge(graph, sourceId, targetId, { step = 'restructure', reason } = {}) {
  const source = requireNode(graph, sourceId);
  requireNode(graph, targetId);
  for (const node of graph.nodes) {
    if (node.parent_ids.includes(sourceId)) {
      node.parent_ids = node.parent_ids.map((p) => (p === sourceId ? targetId : p));
    }
  }
  source.status = `merged_into:${targetId}`;
  commit(graph, { step, action: 'merge', node_ids: [sourceId, targetId], reason: reason || `Merged into ${targetId}.` });
}

// Merge several same-paper closed siblings into one closed question (SPEC.md
// divergence test, applied against the actual graph). The new node carries the
// rewritten question under the union of the merged nodes' parents, keeps one
// answer entry per paper (answers from the same paper combined), and marks each
// merged node `merged_into` the new one. Records the merge in history.
export function mergeClosed(graph, { question, childIds, rationale, review = null }, { step = 'restructure', reason } = {}) {
  const children = childIds.map((id) => requireNode(graph, id));
  for (const c of children) {
    if (c.kind !== 'closed') throw new QxError(`mergeClosed: node "${c.id}" is not a closed question.`);
  }
  const parentIds = [...new Set(children.flatMap((c) => c.parent_ids))];
  const byPaper = new Map();
  for (const c of children) {
    for (const a of c.answers || []) {
      if (!byPaper.has(a.paper_id)) {
        byPaper.set(a.paper_id, { ...a });
      } else {
        const existing = byPaper.get(a.paper_id);
        existing.answer = `${existing.answer} ${a.answer}`.trim();
      }
    }
  }
  const id = nextId(graph, 'closed');
  const node = {
    id,
    kind: 'closed',
    question,
    parent_ids: parentIds,
    origin: 'restructure',
    answers: [...byPaper.values()],
    rationale,
    status: 'active'
  };
  if (review) node.review = review;
  graph.nodes.push(node);
  for (const c of children) c.status = `merged_into:${id}`;
  commit(graph, { step, action: 'merge', node_ids: [id, ...childIds], reason: reason || rationale || `Merged ${childIds.join(', ')}.` });
  return id;
}

// Move a node to new parents, optionally updating its relation to the new parent
// (SPEC.md: a move must state the corrected relation).
export function move(graph, nodeId, newParentIds, { step = 'restructure', reason, relation } = {}) {
  const node = requireNode(graph, nodeId);
  node.parent_ids = newParentIds;
  if (relation) node.relation = relation;
  commit(graph, { step, action: 'move', node_ids: [nodeId], reason: reason || `Moved under ${newParentIds.join(', ')}.` });
}

// Mark a node removed (status `removed`), with a history entry. Used by
// `qx link-named` when a closed question's only answer has moved to the earlier
// question it names, leaving it empty (SPEC.md "Definition of a closed question").
export function removeNode(graph, nodeId, { step = 'link_named', reason } = {}) {
  const node = requireNode(graph, nodeId);
  node.status = 'removed';
  commit(graph, { step, action: 'remove', node_ids: [nodeId], reason: reason || `Removed ${nodeId}.` });
}

// Remove one paper's answer from a closed node (it has moved elsewhere). Mutates
// in place; the caller commits the surrounding change (e.g. the `add_answer` on
// the destination node re-validates the whole graph).
export function removeAnswer(graph, nodeId, paperId, anchor) {
  const node = requireNode(graph, nodeId);
  node.answers = (node.answers || []).filter(
    (a) => !(a.paper_id === paperId && (anchor === undefined || a.evidence_anchor === anchor))
  );
}

// Record a relation between two closed questions in different branches: each gets
// a `relations` entry naming the other, the relation (`conflict`, `qualifies` or
// `scope_gap`) and the one-sentence statement (SPEC.md "Relations across
// branches"). Idempotent per direction and relation, so a rerun does not duplicate
// the link.
export function linkRelation(graph, idA, idB, relation, statement, { step = 'conflicts', reason } = {}) {
  const a = requireNode(graph, idA);
  const b = requireNode(graph, idB);
  if (a.kind !== 'closed' || b.kind !== 'closed') {
    throw new QxError('linkRelation: both nodes must be closed questions.');
  }
  const addLink = (node, otherId) => {
    node.relations = node.relations || [];
    if (!node.relations.some((r) => r.id === otherId && r.relation === relation)) {
      node.relations.push({ id: otherId, relation, statement });
    }
  };
  addLink(a, idB);
  addLink(b, idA);
  commit(graph, { step, action: 'link_relation', node_ids: [idA, idB], reason: reason || statement });
}

// Record a rejected proposal in history only (SPEC.md: rejected proposals stay
// in history but not in nodes).
export function recordRejection(
  graph,
  { proposedQuestion, failedTest, tests = [], reason, nodeIds = [], step = 'place', category }
) {
  const entry = { step, action: 'reject', node_ids: nodeIds, reason };
  if (proposedQuestion) entry.proposed_question = proposedQuestion;
  if (failedTest) entry.failed_test = failedTest;
  if (tests.length) entry.tests = tests;
  if (category) entry.category = category;
  commit(graph, entry);
}

// Children of a node (active nodes whose parent_ids include id).
export function childrenOf(graph, id) {
  return graph.nodes.filter((n) => n.status === 'active' && n.parent_ids.includes(id));
}

// A gap question is a childless open node stated in a paper, generated, or asked by a
// person in Orca.
export function isGap(graph, node) {
  return (
    node.kind === 'open' &&
    (node.origin === 'stated_in_paper' || node.origin === 'generated' || node.origin === 'person') &&
    childrenOf(graph, node.id).length === 0
  );
}

// A node's depth, counting the root as 1 (follows the first parent chain).
export function depthOf(graph, node) {
  let depth = 1;
  let current = node;
  const seen = new Set();
  while (current.parent_ids[0] && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = getNode(graph, current.parent_ids[0]);
    if (!parent) break;
    depth += 1;
    current = parent;
  }
  return depth;
}

// The placed papers in placement order (SPEC.md v0.11 "Late papers > Recording
// order"): by `placed_seq` when every placed paper has one; otherwise (a
// pre-v0.11 graph, which has no positions) by publication date, then id — which
// is how those papers were in fact placed. Returns an array of paper ids.
export function placementOrder(graph) {
  const placed = (graph.papers || []).filter((p) => p.processed);
  const allHaveSeq = placed.length > 0 && placed.every((p) => Number.isInteger(p.placed_seq));
  if (allHaveSeq) {
    return [...placed].sort((a, b) => a.placed_seq - b.placed_seq).map((p) => p.id);
  }
  return [...placed]
    .sort((a, b) => String(a.published || '').localeCompare(String(b.published || '')) || a.id.localeCompare(b.id))
    .map((p) => p.id);
}

// An indented-tree outline of the graph for the place prompt (and Phase C
// reuse). Each line is `id · kind · child count · question`; children are
// indented under their parent, and a node with several parents appears under
// each; gap questions are marked `[gap]`; a question a paper raised
// (`stated_in_paper`) is marked `[raised by <paper>, <month>]`, so placement can
// file an answer beneath it (SPEC.md v0.10, "Building a graph" step 4.2); closed
// questions show their answer types. Unplaced nodes are listed separately.
//
// `asOfMonth` is the placing paper's publication month (YYYY-MM). A raised
// question whose raising paper is published after it is not yet a target for this
// paper (SPEC.md v0.11 "Late papers", step 4.2), so it is shown as an ordinary
// `[gap]` rather than `[raised by …]`. With no `asOfMonth` every raised question
// is shown as raised (the chronological default).
export function buildGraphOutline(graph, { asOfMonth = null } = {}) {
  const monthOf = (pid) => {
    const p = pid ? (graph.papers || []).find((x) => x.id === pid) : null;
    return p && p.published ? String(p.published).slice(0, 7) : '?';
  };
  const outlineLine = (node) => {
    const count = childrenOf(graph, node.id).length;
    const childCount = `${count} ${count === 1 ? 'child' : 'children'}`;
    if (node.kind === 'closed') {
      const types = (node.answers || []).map((a) => a.answer_type).join(', ');
      return `${node.id} · closed · ${childCount} · ${node.question}${answeredInOrca(node)}${types ? ` [answers: ${types}]` : ''}`;
    }
    let marker = '';
    if (node.origin === 'stated_in_paper') {
      const pid = node.sources && node.sources[0] && node.sources[0].source_id;
      const rm = monthOf(pid);
      // A raised question raised after the placing paper is not a target yet; show
      // it as a plain gap (SPEC.md v0.11 "Late papers", step 4.2).
      if (asOfMonth && rm !== '?' && rm > asOfMonth) {
        marker = ' [gap]';
      } else {
        marker = ` [raised by ${pid || '?'}, ${rm}]`;
      }
    } else if (isGap(graph, node)) {
      marker = ' [gap]';
    }
    return `${node.id} · open · ${childCount} · ${node.question}${answeredInOrca(node)}${marker}`;
  };

  const lines = [];
  const render = (node, depth, ancestry) => {
    lines.push(`${'  '.repeat(depth)}- ${outlineLine(node)}`);
    // Show an open question's ideal on its own indented line, shortened to one line.
    if (node.kind === 'open' && node.ideal) {
      lines.push(`${'  '.repeat(depth + 1)}ideal: ${String(node.ideal).replace(/\s+/g, ' ').trim()}`);
    }
    if (ancestry.has(node.id)) return; // guard against an accidental cycle
    const next = new Set(ancestry).add(node.id);
    for (const child of childrenOf(graph, node.id)) render(child, depth + 1, next);
  };

  const roots = graph.nodes.filter((n) => n.status === 'active' && n.parent_ids.length === 0);
  for (const root of roots) render(root, 0, new Set());
  let body = lines.length ? lines.join('\n') : '(the graph has no nodes yet)';

  const unplaced = graph.nodes.filter((n) => n.status === 'unplaced');
  if (unplaced.length) {
    body += '\n\nUnplaced (fit no goal yet):';
    for (const n of unplaced) body += `\n- ${n.id} · ${n.kind} · ${n.question}`;
  }
  return body;
}
