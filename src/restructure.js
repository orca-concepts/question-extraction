import { readConfig, readGraph, readFeedback, readNotes, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import {
  getNode,
  childrenOf,
  isGap,
  buildGraphOutline,
  insertIntermediate,
  merge,
  mergeClosed,
  move,
  recordRejection
} from './graph.js';
import { reviewProposals } from './review.js';
import { noteSummary } from './notes.js';
import { QxError } from './errors.js';

function feedbackBlock(text) {
  return text ? `## Owner guidance\n\n${text}\n` : '';
}

// A block of the goal notes written so far, for the restructure prompt, so it can
// prefer intermediates that gather the alternatives attacking one aspect.
function notesBlock(graph, notes) {
  const goals = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n) && notes[n.id]);
  if (!goals.length) return '';
  const lines = ['## Goal notes', ''];
  for (const g of goals) {
    lines.push(`### ${g.id}: ${g.question}`);
    lines.push(noteSummary(notes[g.id]));
    lines.push('');
  }
  return lines.join('\n');
}

const quote = (node) => (node ? `"${node.question}"` : '(missing)');

// Turn a restructure proposal into a self-review proposal, or null if the ids it
// references are not in the graph (such a proposal is skipped, not reviewed).
function toReviewProposal(graph, p, ref) {
  if (p.kind === 'intermediate') {
    const parent = getNode(graph, p.parent_id);
    if (!parent || parent.kind !== 'open' || !p.question) return null;
    const kids = childrenOf(graph, parent.id).map((n) => n.id);
    const childIds = (p.child_ids || []).filter((id) => kids.includes(id));
    if (childIds.length === 0) return null;
    p.child_ids = childIds;
    const context =
      `this intermediate would group these existing children of ${parent.id} under a new goal:\n` +
      childIds.map((id) => `  - ${quote(getNode(graph, id))}`).join('\n');
    return { ref, kind: 'intermediate', question: p.question, parentId: parent.id, context };
  }
  if (p.kind === 'merge') {
    const source = getNode(graph, p.source_id);
    const target = getNode(graph, p.target_id);
    if (!source || !target || source.kind !== 'open' || target.kind !== 'open') return null;
    const parentId = target.parent_ids[0] || target.id;
    const context = `merge open ${source.id} ${quote(source)} into ${target.id} ${quote(target)}; the source's children move to the target.`;
    return { ref, kind: 'merge', question: target.question, parentId, context };
  }
  if (p.kind === 'merge_closed') {
    const parent = getNode(graph, p.parent_id);
    if (!parent || !p.question) return null;
    const children = (p.child_ids || []).map((id) => getNode(graph, id)).filter(Boolean);
    if (children.length < 2 || children.some((c) => c.kind !== 'closed')) return null;
    p.child_ids = children.map((c) => c.id);
    const context =
      `merge these same-paper closed siblings under ${parent.id} into one closed question:\n` +
      children.map((c) => `  - ${quote(c)} [answers: ${(c.answers || []).map((a) => a.answer_type).join(', ')}]`).join('\n');
    return { ref, kind: 'merge_closed', question: p.question, parentId: parent.id, context };
  }
  if (p.kind === 'move') {
    const node = getNode(graph, p.node_id);
    const dest = getNode(graph, p.new_parent_id);
    if (!node || !dest || dest.kind !== 'open') return null;
    const context =
      `move ${node.id} from its current parent(s) [${node.parent_ids.join(', ') || 'none'}] to ${dest.id} ${quote(dest)}.` +
      (p.relation ? `\ncorrected relation to the new parent: ${p.relation}` : '');
    return { ref, kind: 'move', question: node.question, parentId: dest.id, relation: p.relation, context };
  }
  return null;
}

function nodeIdsOf(p) {
  if (p.kind === 'intermediate') return [p.parent_id, ...(p.child_ids || [])];
  if (p.kind === 'merge') return [p.source_id, p.target_id];
  if (p.kind === 'merge_closed') return [p.parent_id, ...(p.child_ids || [])];
  if (p.kind === 'move') return [p.node_id, p.new_parent_id];
  return [];
}

function describeProposal(p) {
  if (p.question) return p.question;
  if (p.kind === 'merge') return `merge ${p.source_id} into ${p.target_id}`;
  if (p.kind === 'move') return `move ${p.node_id} to ${p.new_parent_id}`;
  return `${p.kind} proposal`;
}

// Apply one accepted restructure proposal. Throws (and is logged, skipped) if the
// change cannot be made cleanly.
function applyRestructure(graph, p, verdict) {
  const review = { verdict: 'machine_accepted', tests: verdict.tests || [], reason: verdict.reason };
  if (p.kind === 'intermediate') {
    const remaining = childrenOf(graph, p.parent_id).filter((n) => !p.child_ids.includes(n.id));
    if (remaining.length === 0) {
      throw new QxError('an intermediate that takes all of the parent\'s children is a superfluous level');
    }
    insertIntermediate(
      graph,
      { question: p.question, parentId: p.parent_id, childIds: p.child_ids, rationale: p.rationale, review },
      { step: 'restructure', reason: p.rationale }
    );
  } else if (p.kind === 'merge') {
    merge(graph, p.source_id, p.target_id, { step: 'restructure', reason: p.rationale });
  } else if (p.kind === 'merge_closed') {
    mergeClosed(
      graph,
      { question: p.question, childIds: p.child_ids, rationale: p.rationale, review },
      { step: 'restructure', reason: p.rationale }
    );
  } else if (p.kind === 'move') {
    move(graph, p.node_id, [p.new_parent_id], { step: 'restructure', reason: p.rationale, relation: p.relation });
  }
}

// qx restructure: ask the judge model to propose intermediate questions, merges
// (of near-duplicate goals or same-paper closed siblings) and moves; self-review
// each; apply the accepted ones; record the rejected ones (category: goal).
export async function restructureRun({ dir, env = process.env, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, usage: usagePath } = runPaths(dir);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const feedback = readFeedback(dir);
  const notes = readNotes(dir);
  const shape = graph.run.shape;

  const { text: template } = loadPromptByName('restructure');
  const prompt = fillPlaceholders(template, {
    FIELD: config.field,
    SHAPE: `fan-out ${shape.fan_out_min}–${shape.fan_out_max}, max depth ${shape.max_depth}`,
    GRAPH_OUTLINE: buildGraphOutline(graph),
    NOTES: notesBlock(graph, notes),
    FEEDBACK: feedbackBlock(feedback)
  });
  const runModel = createRunModel({
    usagePath,
    prices: config.prices_usd_per_mtok,
    step: 'restructure',
    id: config.name,
    maxCostUsd: config.budgets.max_cost_usd,
    now,
    callModelImpl
  });

  let applied = 0;
  let rejected = 0;
  try {
    const result = await runWithRetry({
      config: judgeProvider,
      basePrompt: prompt,
      mergeFields: (parsed) => parsed,
      validate: (record) => validateNamed(record, 'restructure'),
      fetchImpl,
      callModelImpl: runModel
    });
    if (!result.ok) {
      logger.error(`Restructure proposal call failed after retry: ${result.errors.join('; ')}`);
      return { stopped: false, applied, rejected };
    }
    const proposals = result.record.proposals || [];
    const reviewProps = [];
    const propByRef = new Map();
    proposals.forEach((p, i) => {
      const ref = `R${i}`;
      const rp = toReviewProposal(graph, p, ref);
      if (rp) {
        reviewProps.push(rp);
        propByRef.set(ref, p);
      } else {
        logger.error(`Restructure proposal ${ref} (${p.kind}) references missing nodes; skipping.`);
      }
    });

    const verdicts = await reviewProposals({
      graph,
      config,
      providerConfig: judgeProvider,
      proposals: reviewProps,
      usagePath,
      fetchImpl,
      callModelImpl,
      now,
      feedbackText: feedback,
      notes
    });
    const verdictByRef = new Map(verdicts.map((v) => [v.ref, v]));

    for (const [ref, p] of propByRef) {
      const v = verdictByRef.get(ref);
      if (!v) continue;
      if (v.verdict === 'accept') {
        try {
          applyRestructure(graph, p, v);
          applied += 1;
        } catch (err) {
          logger.error(`Restructure ${ref} (${p.kind}) could not be applied: ${err.message}`);
        }
      } else {
        recordRejection(graph, {
          proposedQuestion: describeProposal(p),
          failedTest: v.failed_test,
          tests: v.tests,
          reason: v.reason,
          nodeIds: nodeIdsOf(p).filter((id) => getNode(graph, id)),
          step: 'restructure',
          category: 'goal'
        });
        rejected += 1;
      }
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(graphPath, graph);
      logger.error(err.message);
      return { stopped: true, applied, rejected, graph };
    }
    throw err;
  }

  writeJsonAtomic(graphPath, graph);
  logger.log(`Restructure: applied ${applied} change(s), rejected ${rejected}.`);
  return { stopped: false, applied, rejected, graph };
}
