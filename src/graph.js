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

// The next stable id for a kind: "o"/"c" + one past the current maximum.
function nextId(graph, kind) {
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

function makeOpen({ id, question, parentIds, origin, sources, rationale, review, status }) {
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
  if (review) node.review = review;
  return node;
}

// Add an open (goal) question node.
export function addOpen(
  graph,
  { question, parentIds = [], origin, sources = [], rationale, review = null, status = 'active' },
  { step = 'place', reason } = {}
) {
  const id = nextId(graph, 'open');
  graph.nodes.push(makeOpen({ id, question, parentIds, origin, sources, rationale, review, status }));
  commit(graph, { step, action: 'add_open', node_ids: [id], reason: reason || rationale });
  return id;
}

// Add a gap question: an open question with no children and no answers, placed
// under a parent to state a gap (SPEC.md "Terminology"). Stated in a paper or
// generated.
export function addGap(
  graph,
  { question, parentIds, origin, sources = [], rationale, review = null, status = 'active' },
  { step = 'place', reason } = {}
) {
  const id = nextId(graph, 'open');
  graph.nodes.push(makeOpen({ id, question, parentIds, origin, sources, rationale, review, status }));
  commit(graph, { step, action: 'add_gap', node_ids: [id], reason: reason || rationale });
  return id;
}

// Add a closed (leaf) question node, with its first answer.
export function addClosed(
  graph,
  { question, parentIds = [], answers = [], origin = 'extracted', rationale, review = null, status = 'active' },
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
export function insertIntermediate(
  graph,
  { question, parentId, childIds, rationale, review = null },
  { step = 'restructure', reason } = {}
) {
  requireNode(graph, parentId);
  const id = nextId(graph, 'open');
  graph.nodes.push(
    makeOpen({ id, question, parentIds: [parentId], origin: 'restructure', sources: [], rationale, review, status: 'active' })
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

// Move a node to new parents.
export function move(graph, nodeId, newParentIds, { step = 'restructure', reason } = {}) {
  const node = requireNode(graph, nodeId);
  node.parent_ids = newParentIds;
  commit(graph, { step, action: 'move', node_ids: [nodeId], reason: reason || `Moved under ${newParentIds.join(', ')}.` });
}

// Record a rejected proposal in history only (SPEC.md: rejected proposals stay
// in history but not in nodes).
export function recordRejection(
  graph,
  { proposedQuestion, failedTest, tests = [], reason, nodeIds = [], step = 'place' }
) {
  const entry = { step, action: 'reject', node_ids: nodeIds, reason };
  if (proposedQuestion) entry.proposed_question = proposedQuestion;
  if (failedTest) entry.failed_test = failedTest;
  if (tests.length) entry.tests = tests;
  commit(graph, entry);
}

// Children of a node (active nodes whose parent_ids include id).
export function childrenOf(graph, id) {
  return graph.nodes.filter((n) => n.status === 'active' && n.parent_ids.includes(id));
}
