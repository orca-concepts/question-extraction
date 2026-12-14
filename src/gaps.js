import { readConfig, readGraph, readFeedback, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, isGap, addGap, recordRejection } from './graph.js';
import { reviewProposals } from './review.js';
import { QxError } from './errors.js';

function feedbackBlock(text) {
  return text ? `## Owner guidance\n\n${text}\n` : '';
}

// A readable context block for one goal: the goal, its parent, its children with
// answer types, and any gaps already placed there. Shared by gaps and sourcing.
export function buildGoalContext(graph, goal) {
  const lines = [`goal (${goal.id}): ${goal.question}`];
  const parent = goal.parent_ids[0] ? getNode(graph, goal.parent_ids[0]) : null;
  if (parent) lines.push(`its parent (${parent.id}): ${parent.question}`);
  const kids = childrenOf(graph, goal.id);
  if (kids.length) {
    lines.push('children:');
    for (const k of kids) {
      if (k.kind === 'closed') {
        lines.push(`  - ${k.question} [answers: ${(k.answers || []).map((a) => a.answer_type).join(', ')}]`);
      } else if (isGap(graph, k)) {
        lines.push(`  - [gap] ${k.question}`);
      } else {
        lines.push(`  - [open goal] ${k.question}`);
      }
    }
  } else {
    lines.push('children: none yet.');
  }
  return lines.join('\n');
}

// qx gaps: for each active goal, generate candidate gap questions, self-review
// them, and keep at most `max_generated_gaps` accepted per goal. Rejected gaps are
// recorded (category: generated_gap); goals already at the cap are skipped.
export async function gapsRun({ dir, env = process.env, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, usage: usagePath } = runPaths(dir);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const feedback = readFeedback(dir);
  const maxGaps = config.budgets.max_generated_gaps;
  const { text: template } = loadPromptByName('gaps');

  const goals = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n));

  let generated = 0;
  let rejected = 0;
  let skipped = 0;
  try {
    for (const goal of goals) {
      const existing = childrenOf(graph, goal.id).filter(
        (c) => c.kind === 'open' && c.origin === 'generated' && isGap(graph, c)
      ).length;
      if (existing >= maxGaps) {
        skipped += 1;
        continue;
      }
      const prompt = fillPlaceholders(template, {
        MAX_GENERATED_GAPS: String(maxGaps),
        CONTEXT: buildGoalContext(graph, goal),
        FEEDBACK: feedbackBlock(feedback)
      });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'gaps',
        id: goal.id,
        maxCostUsd: config.budgets.max_cost_usd,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: judgeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'gaps'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Gap generation for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
        continue;
      }
      const candidates = result.record.gaps || [];
      if (candidates.length === 0) continue;

      const proposals = candidates.map((g, i) => ({ ref: `GG${i}`, kind: 'gap', question: g.question, parentId: goal.id }));
      const verdicts = await reviewProposals({
        graph,
        config,
        providerConfig: judgeProvider,
        proposals,
        usagePath,
        fetchImpl,
        callModelImpl,
        now,
        feedbackText: feedback
      });
      const verdictByRef = new Map(verdicts.map((v) => [v.ref, v]));

      let acceptedHere = existing;
      candidates.forEach((g, i) => {
        const v = verdictByRef.get(`GG${i}`);
        if (!v) return;
        if (v.verdict === 'accept') {
          if (acceptedHere >= maxGaps) return; // passed review but over the cap: dropped, not rejected
          addGap(
            graph,
            {
              question: g.question,
              parentIds: [goal.id],
              origin: 'generated',
              rationale: g.rationale || g.question,
              review: { verdict: 'machine_accepted', tests: v.tests || [], reason: v.reason }
            },
            { step: 'gaps', reason: 'Generated gap accepted in self-review.' }
          );
          acceptedHere += 1;
          generated += 1;
        } else {
          recordRejection(graph, {
            proposedQuestion: g.question,
            failedTest: v.failed_test,
            tests: v.tests,
            reason: v.reason,
            nodeIds: [goal.id],
            step: 'gaps',
            category: 'generated_gap'
          });
          rejected += 1;
        }
      });
      writeJsonAtomic(graphPath, graph);
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(graphPath, graph);
      logger.error(err.message);
      return { stopped: true, generated, rejected, skipped, graph };
    }
    throw err;
  }

  writeJsonAtomic(graphPath, graph);
  logger.log(`Gaps: generated ${generated}, rejected ${rejected}; ${skipped} goal(s) already at the cap.`);
  return { stopped: false, generated, rejected, skipped, graph };
}
