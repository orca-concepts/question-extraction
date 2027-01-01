import { createRunModel, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, depthOf } from './graph.js';
import { noteSummary } from './notes.js';

function describeNode(node) {
  if (node.kind === 'closed') {
    const types = (node.answers || []).map((a) => a.answer_type).join(', ');
    return `(${node.id}) [closed${types ? `, answers: ${types}` : ''}] ${node.question}`;
  }
  return `(${node.id}) [open goal] ${node.question}`;
}

// The context block shown to the reviewer for one proposal: its parent, the
// parent's depth and the run's shape bounds (for the Shape test), the parent's
// children, the parent's own parent, and any gaps already there. The proposing
// model's reasoning is deliberately not included.
function buildProposalBlock(graph, p, shape, notes = {}) {
  // A match proposal moves a closed question beneath an open question a paper
  // raised, because the closed question answers it (SPEC.md "Matching raised
  // questions to later answers"). Show the raised question, the paper that raised
  // it and its date, and the candidate answer, so the reviewer can judge fit and
  // grounding.
  // A relation proposal (conflict, qualifies or scope_gap) claims that two closed
  // questions, under different goals and from different papers, have answers that
  // relate (SPEC.md "Relations across branches"). Show both questions, their
  // answers, papers and dates, and the statement, so the reviewer can judge
  // grounding (the answers really relate as claimed) and, for a conflict, scope.
  if (p.kind === 'conflict' || p.kind === 'qualifies' || p.kind === 'scope_gap') {
    const c = p.conflict || {};
    const a = c.a || {};
    const b = c.b || {};
    return [
      `ref: ${p.ref}`,
      `proposal kind: ${p.kind}`,
      `relation statement: ${c.statement || p.question || ''}`,
      'question A:',
      `  - (${a.id}) ${a.question}`,
      `    answer: ${a.answer} [${a.paper || '?'}, ${a.date || 'date unknown'}]`,
      'question B:',
      `  - (${b.id}) ${b.question}`,
      `    answer: ${b.answer} [${b.paper || '?'}, ${b.date || 'date unknown'}]`
    ].join('\n');
  }
  if (p.kind === 'match') {
    const m = p.match || {};
    return [
      `ref: ${p.ref}`,
      'proposal kind: match',
      `raised question (${p.parentId}): ${p.question}`,
      `raised by: ${p.raisedPaper || p.raisedPaperId || '(unknown)'} [${p.raisedPaperId || '?'}, ${p.raisedDate || 'date unknown'}]`,
      'candidate answer to move beneath it:',
      `  - (${m.id}) ${m.question}`,
      `    answer: ${m.answer} [${m.paper || '?'}, ${m.date || 'date unknown'}]`,
      `    relation (partial answer to the raised question): ${p.relation || m.relation || ''}`
    ].join('\n');
  }
  // A raised question (S2) waiting on a goal proposed in this same answer: its
  // parent is that proposed goal, not an existing node, so name the goal (ref and
  // text) and the other questions that would go under it, instead of a parent's
  // existing children (SPEC.md v0.14 S2 "Review").
  if (p.kind === 'gap' && p.proposedGoal) {
    const lines = [
      `ref: ${p.ref}`,
      'proposal kind: gap',
      `proposed gap question: ${p.question}`,
      'its parent would be a goal proposed in this same answer:',
      `  (${p.proposedGoal.ref}) ${p.proposedGoal.question}`
    ];
    if (p.relation) lines.push(`relation (partial answer to that proposed goal): ${p.relation}`);
    if (Array.isArray(p.cofiled) && p.cofiled.length) {
      lines.push('other questions that would go under that proposed goal:');
      for (const q of p.cofiled) lines.push(`  - ${q}`);
    }
    return lines.join('\n');
  }
  const lines = [`ref: ${p.ref}`, `proposal kind: ${p.kind || 'goal'}`, `proposed open question: ${p.question}`];
  // The proposal's own relation to its parent (its stated partial answer), and —
  // for a goal — the member closed questions with their own relations, so the
  // reviewer can judge Fit from what is shown (SPEC.md "Decision tests > Fit").
  if (p.relation) lines.push(`relation (partial answer to the parent's goal): ${p.relation}`);
  if (Array.isArray(p.members) && p.members.length) {
    lines.push('questions that would go under this proposal:');
    for (const m of p.members) lines.push(`  - ${m.question}${m.relation ? ` — relation: ${m.relation}` : ''}`);
  }
  // For a generated gap: its type and the nodes or papers it rests on, each with
  // its text, so the Grounding test can be applied (SPEC.md "Decision tests").
  if (p.gapType) lines.push(`gap type: ${p.gapType}`);
  if (Array.isArray(p.grounds) && p.grounds.length) {
    lines.push('grounds:');
    for (const id of p.grounds) {
      const node = getNode(graph, id);
      const paper = node ? null : graph.papers.find((pp) => pp.id === id);
      const text = node ? node.question : paper ? paper.title || '(untitled paper)' : '(unknown id)';
      lines.push(`  - ${id}: ${text}`);
    }
  }
  const parent = getNode(graph, p.parentId);
  if (!parent) {
    lines.push(`(the proposed parent id ${p.parentId} is not in the graph)`);
    return lines.join('\n');
  }
  lines.push(`parent (${parent.id}): ${parent.question}`);
  lines.push(
    `parent depth: ${depthOf(graph, parent)} (root is depth 1); ` +
      `fan-out band: ${shape.fan_out_min}–${shape.fan_out_max}; max depth: ${shape.max_depth}`
  );
  const grandparentId = parent.parent_ids[0];
  const grandparent = grandparentId ? getNode(graph, grandparentId) : null;
  if (grandparent) lines.push(`parent's parent (${grandparent.id}): ${grandparent.question}`);
  const kids = childrenOf(graph, parent.id);
  if (kids.length) {
    lines.push("parent's existing children:");
    for (const k of kids) lines.push(`  - ${describeNode(k)}`);
  } else {
    lines.push('parent has no children yet.');
  }
  // The parent's goal note, when one has been written (SPEC.md "Goal notes").
  const summary = noteSummary(notes[parent.id]);
  if (summary) lines.push(`parent's goal note:\n${summary}`);
  // Restructure and gap proposals supply extra context (which children a merge
  // or intermediate takes, where a move comes from, and so on).
  if (p.context) lines.push(p.context);
  return lines.join('\n');
}

// Self-review a batch of proposed open questions (SPEC.md "Generated questions
// and self-review"). A separate judge call per parent. Returns one verdict per
// proposal: { ref, verdict, tests, failed_test, reason }.
export async function reviewProposals({
  graph,
  config,
  providerConfig,
  proposals,
  usagePath,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  feedbackText = '',
  notes = {},
  choices = null,
  budget
}) {
  if (proposals.length === 0) return [];
  const { text: template } = loadPromptByName('review', { choices });
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);

  // Batch proposals for the same parent into one review call.
  const groups = new Map();
  for (const p of proposals) {
    if (!groups.has(p.parentId)) groups.set(p.parentId, []);
    groups.get(p.parentId).push(p);
  }

  const shape = graph.run.shape;
  const verdicts = [];
  for (const [parentId, group] of groups) {
    const proposalsText = group.map((p) => buildProposalBlock(graph, p, shape, notes)).join('\n\n');
    const prompt = fillPlaceholders(template, {
      FEEDBACK: feedbackText ? `## Owner guidance\n\n${feedbackText}\n` : '',
      PROPOSALS: proposalsText
    });
    const runModel = createRunModel({
      usagePath,
      prices: config.prices_usd_per_mtok,
      step: 'review',
      id: parentId,
      maxCostUsd,
      updateNumber,
      now,
      callModelImpl
    });
    const result = await runWithRetry({
      config: providerConfig,
      basePrompt: prompt,
      mergeFields: (parsed) => parsed,
      validate: (record) => validateNamed(record, 'review'),
      fetchImpl,
      callModelImpl: runModel
    });

    if (!result.ok) {
      for (const p of group) {
        verdicts.push({
          ref: p.ref,
          verdict: 'reject',
          tests: [],
          failed_test: 'review_error',
          reason: 'Self-review response was invalid after retry.'
        });
      }
      continue;
    }
    const byRef = new Map(result.record.reviews.map((r) => [r.ref, r]));
    for (const p of group) {
      const r = byRef.get(p.ref);
      if (r) {
        verdicts.push({
          ref: p.ref,
          verdict: r.verdict,
          tests: r.tests,
          failed_test: r.failed_test || '',
          reason: r.reason
        });
      } else {
        verdicts.push({
          ref: p.ref,
          verdict: 'reject',
          tests: [],
          failed_test: 'review_error',
          reason: 'No review was returned for this proposal.'
        });
      }
    }
  }
  return verdicts;
}
