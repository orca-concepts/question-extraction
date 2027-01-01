import { existsSync, rmSync } from 'node:fs';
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
  recordRejection,
  placedByPerson,
  wordedByPerson
} from './graph.js';
import { reviewProposals } from './review.js';
import { readRunChoices } from './choices.js';
import { noteSummary, notesConfig, surprisesSinceRestructure } from './notes.js';
import { QxError } from './errors.js';

function feedbackBlock(text) {
  return text ? `## Owner guidance\n\n${text}\n` : '';
}

// The Orca app stores a question in at most 255 characters; an intermediate
// question longer than this is rejected before review (failed test `writing`).
const MAX_QUESTION_CHARS = 250;
const overLong = (q) => String(q || '').length > MAX_QUESTION_CHARS;

// The goals whose accumulated surprise has reached the threshold, highest first,
// each with its load and the surprises since it was last restructured (SPEC.md
// "Prediction and surprise > Surprise directs restructuring"). The surprise load
// counts only new aspects and conflicts (SPEC.md v0.10), and the surprises shown
// are those counted surprises since the goal was last restructured.
function surpriseBlock(graph, notes, threshold) {
  const goals = graph.nodes.filter(
    (n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n) && notes[n.id] && (notes[n.id].surprise_load || 0) >= threshold
  );
  if (!goals.length) return 'No goal has reached the surprise threshold.';
  goals.sort((a, b) => (notes[b.id].surprise_load || 0) - (notes[a.id].surprise_load || 0) || a.id.localeCompare(b.id));
  const lines = [];
  for (const g of goals) {
    const note = notes[g.id];
    const load = note.surprise_load || 0;
    lines.push(`${g.id} (surprise load ${load}): ${g.question}`);
    const since = surprisesSinceRestructure(note);
    for (const s of since) {
      lines.push(`  - ${s.outcome} on "${s.aspect}" (child ${s.child}): ${s.reason}`);
    }
  }
  return lines.join('\n');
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

// The largest restructure prompt the model is asked to handle in one call. Above
// this many estimated tokens the step skips and leaves over-full goals to the
// split step (J4). Optional in the config (`restructure.max_prompt_tokens`),
// defaulting to 150,000.
function restructureMaxPromptTokens(config) {
  const n = config && config.restructure && config.restructure.max_prompt_tokens;
  return Number.isInteger(n) && n >= 1 ? n : 150000;
}

// A rough token estimate from a prompt's character count (SPEC-independent rule
// of thumb: about four characters per token).
const estimateTokens = (text) => Math.round(String(text).length / 4);

// The set of paper ids behind an intermediate's selected closed children: the
// union of those children's answer paper ids. An intermediate whose closed
// children all come from one paper fails the Breadth test (SPEC.md "Decision
// tests > Breadth"; F1). An intermediate selecting no closed children (it groups
// open children) is not subject to this check.
function intermediatePaperIds(graph, p) {
  const closedChildren = (p.child_ids || [])
    .map((id) => getNode(graph, id))
    .filter((n) => n && n.kind === 'closed');
  if (closedChildren.length === 0) return null;
  const papers = new Set();
  for (const c of closedChildren) for (const a of c.answers || []) papers.add(a.paper_id);
  return papers;
}

// What a person decided in Orca stays (docs/FOLLOW_ORCA.md, AA3): a question they
// placed is neither moved nor grouped, and one they placed or worded is not merged.
// Takes such questions out of a grouping's members, and returns the reason when the
// whole proposal has to be turned down, else null.
function personDecided(graph, p) {
  const placed = (id) => placedByPerson(getNode(graph, id));
  const decided = (id) => placed(id) || wordedByPerson(getNode(graph, id));
  const reason = 'a person placed this question';
  if (p.kind === 'move') return placed(p.node_id) ? reason : null;
  if (p.kind === 'merge') {
    // A merge also moves everything beneath its source.
    if (childrenOf(graph, p.source_id).some((n) => placedByPerson(n))) return 'a person placed a question beneath this one';
    return [p.source_id, p.target_id].some(decided) ? 'a person placed or worded this question' : null;
  }
  const taken = p.kind === 'merge_closed' ? decided : placed;
  const all = p.child_ids || [];
  p.child_ids = all.filter((id) => !taken(id));
  const tooFew = p.kind === 'merge_closed' ? p.child_ids.length < 2 : p.child_ids.length === 0;
  return tooFew && p.child_ids.length < all.length ? reason : null;
}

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
    if (source.status !== 'active' || target.status !== 'active') return null;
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
    if (!node || !dest || dest.kind !== 'open' || dest.status !== 'active') return null;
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
// change cannot be made cleanly. Returns the ids of the goals whose child ids
// changed through the change, so their accumulated surprise can be reset (E4).
function applyRestructure(graph, p, verdict) {
  const review = { verdict: 'machine_accepted', tests: verdict.tests || [], reason: verdict.reason };
  if (p.kind === 'intermediate') {
    const remaining = childrenOf(graph, p.parent_id).filter((n) => !p.child_ids.includes(n.id));
    if (remaining.length === 0) {
      throw new QxError('an intermediate that takes all of the parent\'s children is a superfluous level');
    }
    const id = insertIntermediate(
      graph,
      { question: p.question, parentId: p.parent_id, childIds: p.child_ids, rationale: p.rationale, review },
      { step: 'restructure', reason: p.rationale }
    );
    return [p.parent_id, id];
  }
  if (p.kind === 'merge') {
    merge(graph, p.source_id, p.target_id, { step: 'restructure', reason: p.rationale });
    return [p.source_id, p.target_id];
  }
  if (p.kind === 'merge_closed') {
    const parents = [...new Set(p.child_ids.flatMap((id) => (getNode(graph, id) || { parent_ids: [] }).parent_ids))];
    mergeClosed(
      graph,
      { question: p.question, childIds: p.child_ids, rationale: p.rationale, review },
      { step: 'restructure', reason: p.rationale }
    );
    return parents;
  }
  if (p.kind === 'move') {
    const node = getNode(graph, p.node_id);
    const oldParents = node ? [...node.parent_ids] : [];
    move(graph, p.node_id, [p.new_parent_id], { step: 'restructure', reason: p.rationale, relation: p.relation });
    return [...oldParents, p.new_parent_id];
  }
  return [];
}

// qx restructure: ask the judge model to propose intermediate questions, merges
// (of near-duplicate goals or same-paper closed siblings) and moves; self-review
// each; apply the accepted ones; record the rejected ones (category: goal).
export async function restructureRun({ dir, env = process.env, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, notes: notesPath, usage: usagePath } = runPaths(dir);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const feedback = readFeedback(dir);
  const notes = readNotes(dir);
  const shape = graph.run.shape;
  const { surprise_threshold: surpriseThreshold } = notesConfig(config);
  const choices = readRunChoices(dir);

  const { text: template } = loadPromptByName('restructure', { choices });
  const prompt = fillPlaceholders(template, {
    FIELD: config.field,
    SHAPE: `fan-out ${shape.fan_out_min}–${shape.fan_out_max}, max depth ${shape.max_depth}`,
    GRAPH_OUTLINE: buildGraphOutline(graph),
    SURPRISE: surpriseBlock(graph, notes, surpriseThreshold),
    NOTES: notesBlock(graph, notes),
    FEEDBACK: feedbackBlock(feedback)
  });

  // Size guard (J4): a whole-graph restructure prompt that is too large for one
  // call is skipped; splitting handles over-full goals. Exit successfully so a
  // chain continues. Record the skip for the report; clear any stale marker when
  // the step runs normally.
  const { restructureSkip: skipPath } = runPaths(dir);
  const estTokens = estimateTokens(prompt);
  const maxPromptTokens = restructureMaxPromptTokens(config);
  if (estTokens > maxPromptTokens) {
    writeJsonAtomic(skipPath, { skipped: true, estimated_tokens: estTokens, max_prompt_tokens: maxPromptTokens, date: now().toISOString().slice(0, 10) });
    logger.log(
      `Restructure skipped: the graph is too large for one call (about ${estTokens} tokens); splitting handles over-full goals`
    );
    return { stopped: false, applied: 0, rejected: 0, skipped: true, graph };
  }
  if (existsSync(skipPath)) rmSync(skipPath, { force: true });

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
      const decided = personDecided(graph, p);
      if (decided) {
        recordRejection(graph, {
          proposedQuestion: describeProposal(p),
          failedTest: decided,
          reason: decided,
          nodeIds: nodeIdsOf(p).filter((id) => getNode(graph, id)),
          step: 'restructure',
          category: 'goal'
        });
        rejected += 1;
        return;
      }
      const rp = toReviewProposal(graph, p, ref);
      if (!rp) {
        logger.error(`Restructure proposal ${ref} (${p.kind}) references missing nodes; skipping.`);
        return;
      }
      // Writing pre-check: reject, before review, any intermediate question
      // longer than 250 characters (the Orca storage limit), as `writing`.
      if (p.kind === 'intermediate' && overLong(p.question)) {
        recordRejection(graph, {
          proposedQuestion: describeProposal(p),
          failedTest: 'writing',
          reason: `An intermediate question must be at most ${MAX_QUESTION_CHARS} characters.`,
          nodeIds: nodeIdsOf(p).filter((id) => getNode(graph, id)),
          step: 'restructure',
          category: 'goal'
        });
        rejected += 1;
        return;
      }
      // Breadth pre-check (F1): reject, before review, any intermediate whose
      // selected closed children all come from one paper (a goal named after one
      // paper). `toReviewProposal` has already normalized p.child_ids.
      if (p.kind === 'intermediate') {
        const papers = intermediatePaperIds(graph, p);
        if (papers && papers.size <= 1) {
          recordRejection(graph, {
            proposedQuestion: describeProposal(p),
            failedTest: 'breadth',
            reason: 'An intermediate over closed questions from a single paper is a goal named after that one paper.',
            nodeIds: nodeIdsOf(p).filter((id) => getNode(graph, id)),
            step: 'restructure',
            category: 'goal'
          });
          rejected += 1;
          return;
        }
      }
      reviewProps.push(rp);
      propByRef.set(ref, p);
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
      notes,
      choices
    });
    const verdictByRef = new Map(verdicts.map((v) => [v.ref, v]));

    const affected = new Set();
    for (const [ref, p] of propByRef) {
      const v = verdictByRef.get(ref);
      if (!v) continue;
      if (v.verdict === 'accept') {
        try {
          for (const id of applyRestructure(graph, p, v)) affected.add(id);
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

    // A restructure that changes a goal's children resets its accumulated
    // surprise (SPEC.md "Prediction and surprise"); the surprises list is kept as
    // history. New nodes (an intermediate) have no note yet and are skipped.
    let resetCount = 0;
    for (const id of affected) {
      if (notes[id] && (notes[id].surprise_load || 0) !== 0) {
        notes[id].surprise_load = 0;
        resetCount += 1;
      }
    }
    if (resetCount) writeJsonAtomic(notesPath, notes);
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
