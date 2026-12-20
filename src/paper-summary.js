import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readGraph, readStage1, runPaths } from './runs.js';
import { writeFileAtomic } from './atomic.js';
import { getNode, childrenOf, isGap } from './graph.js';
import { plainTitle } from './text.js';
import { QxError } from './errors.js';

// The path from a node up to its root, as "root › … › parent" (most general
// first), following the first parent chain.
function pathAbove(graph, node) {
  const names = [];
  let current = node;
  const seen = new Set();
  while (current.parent_ids[0] && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = getNode(graph, current.parent_ids[0]);
    if (!parent) break;
    names.unshift(parent.question);
    current = parent;
  }
  return names;
}

// Gap questions (stated or generated) directly under a goal, tagged by origin.
function gapsUnder(graph, goalId) {
  return childrenOf(graph, goalId)
    .filter((k) => isGap(graph, k))
    .map((k) => ({ question: k.question, origin: k.origin === 'stated_in_paper' ? 'stated' : 'generated' }));
}

// Build the plain-text summary of one placed paper, for an author email: its
// title, its closed questions (central first) with answers, the goal each sits
// under and the path above it, the gap questions under those goals (stated or
// generated), and a placeholder link to the graph position (SPEC.md D8).
export function buildPaperSummary(graph, stage1, paperRecord) {
  const title = plainTitle((paperRecord && paperRecord.title) || (stage1 && stage1.paper_doi) || paperRecord.id);
  const L = [];
  L.push(`Paper: ${title}`);
  if (paperRecord && paperRecord.link) L.push(`Link: ${paperRecord.link}`);
  L.push('');
  L.push('Questions this paper answers in the graph:');
  L.push('');

  // Closed nodes this paper answers, central question first (central is the
  // paper's first stage 1 question).
  const paperId = paperRecord.id;
  const answersPaper = (node) => (node.answers || []).some((a) => a.paper_id === paperId);
  const closedNodes = graph.nodes.filter((n) => n.kind === 'closed' && n.status === 'active' && answersPaper(n));
  const centralQ = (stage1 && (stage1.questions || []).find((q) => q.central)) || null;
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  closedNodes.sort((a, b) => {
    const ac = centralQ && norm(a.question) === norm(centralQ.question) ? 0 : 1;
    const bc = centralQ && norm(b.question) === norm(centralQ.question) ? 0 : 1;
    return ac - bc;
  });

  const goalsSeen = new Map(); // goalId -> goal node, to list gaps once
  let n = 1;
  for (const node of closedNodes) {
    const isCentral = centralQ && norm(node.question) === norm(centralQ.question);
    const answer = (node.answers.find((a) => a.paper_id === paperId) || {}).answer || '';
    L.push(`${n}. ${node.question}${isCentral ? '  [central]' : ''}`);
    L.push(`   Answer: ${answer}`);
    const goal = node.parent_ids[0] ? getNode(graph, node.parent_ids[0]) : null;
    if (goal) {
      if (!goalsSeen.has(goal.id)) goalsSeen.set(goal.id, goal);
      const path = [...pathAbove(graph, goal), goal.question];
      L.push(`   Goal: ${goal.question}`);
      L.push(`   Path: ${path.join(' › ')}`);
    } else {
      L.push('   Goal: (held as unplaced — fits no goal yet)');
    }
    L.push('');
    n += 1;
  }
  if (closedNodes.length === 0) L.push('(no closed questions placed for this paper yet)\n');

  // Gaps under the goals this paper's questions serve.
  L.push('Open gaps under those goals:');
  L.push('');
  let anyGap = false;
  for (const goal of goalsSeen.values()) {
    const gaps = gapsUnder(graph, goal.id);
    if (!gaps.length) continue;
    anyGap = true;
    L.push(`Under "${goal.question}":`);
    for (const g of gaps) L.push(`  - [${g.origin}] ${g.question}`);
    L.push('');
  }
  if (!anyGap) L.push('(no gap questions under those goals yet)\n');

  L.push(`Graph position: <link to ${paperId} in the graph>`);
  return L.join('\n') + '\n';
}

// qx paper-summary: print one paper's summary, or with `all`, write one text file
// per placed paper into runs/<name>/summaries/.
export function paperSummary({ dir, paperId, all = false, logger = console }) {
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx place" first.');

  if (all) {
    const outDir = join(dir, 'summaries');
    mkdirSync(outDir, { recursive: true });
    const placed = graph.papers.filter((p) => p.processed);
    for (const p of placed) {
      const text = buildPaperSummary(graph, readStage1(dir, p.id), p);
      writeFileAtomic(join(outDir, `${p.id}.txt`), text);
    }
    logger.log(`Wrote ${placed.length} paper summary file(s) to ${outDir}.`);
    return { written: placed.length };
  }

  if (!paperId) throw new QxError('paper-summary needs a <paper-id> (or --all).');
  const paperRecord = graph.papers.find((p) => p.id === paperId);
  if (!paperRecord) throw new QxError(`No placed paper with id "${paperId}" in the graph.`);
  const text = buildPaperSummary(graph, readStage1(dir, paperId), paperRecord);
  logger.log(text);
  return { text };
}
