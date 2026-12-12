import { readConfig, readPapers, readGraph, readStage1, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { BudgetReachedError } from './usage.js';
import { createRunModel } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import {
  getNode,
  buildGraphOutline,
  addOpen,
  addGap,
  addClosed,
  addAnswer,
  markUnplaced,
  recordRejection
} from './graph.js';
import { reviewProposals } from './review.js';
import { QxError } from './errors.js';

// Present a paper's questions with refs (C0.. for closed, S0.. for stated open).
function buildPaperQuestions(stage1) {
  const lines = [];
  (stage1.questions || []).forEach((q, i) => {
    lines.push(
      `C${i} [closed, ${q.answer_type}] ${q.question}\n` +
        `    answer: ${q.answer}\n` +
        `    scope: ${(q.scope || []).join('; ')}\n` +
        `    evidence: ${q.evidence_anchor}`
    );
  });
  (stage1.stated_open_questions || []).forEach((s, i) => {
    lines.push(
      `S${i} [stated_open, ${s.kind}] ${s.question}` +
        (s.depends_on ? `\n    depends_on: ${s.depends_on}` : '') +
        `\n    evidence: ${s.evidence_anchor}`
    );
  });
  return lines.join('\n\n') || '(this paper yielded no questions)';
}

function answerOf(paperId, q) {
  return {
    paper_id: paperId,
    answer: q.answer,
    answer_type: q.answer_type,
    evidence_anchor: q.evidence_anchor
  };
}

// Apply one paper's placement decisions to the graph (mutates it). Makes the
// place call and the self-review call; throws BudgetReachedError if a budget is
// hit (the caller discards the partial graph for this paper).
async function placePaper(graph, { paper, stage1, config, placeProvider, judgeProvider, usagePath, fetchImpl, callModelImpl, now, logger }) {
  const { text: template } = loadPromptByName('place');
  const prompt = fillPlaceholders(template, {
    GRAPH_OUTLINE: buildGraphOutline(graph),
    PAPER_ID: paper.id,
    PAPER_QUESTIONS: buildPaperQuestions(stage1)
  });
  const runModel = createRunModel({
    usagePath,
    prices: config.prices_usd_per_mtok,
    step: 'place',
    id: paper.id,
    maxCostUsd: config.budgets.max_cost_usd,
    now,
    callModelImpl
  });
  const result = await runWithRetry({
    config: placeProvider,
    basePrompt: prompt,
    mergeFields: (parsed) => parsed,
    validate: (record) => validateNamed(record, 'place'),
    fetchImpl,
    callModelImpl: runModel
  });
  if (!result.ok) {
    throw new QxError(`Place failed for ${paper.id} after retry: ${result.errors.join('; ')}`);
  }

  const byRef = new Map(result.record.decisions.map((d) => [d.ref, d]));
  const closedQs = stage1.questions || [];
  const statedQs = stage1.stated_open_questions || [];

  // Collect propose_open proposals (for closed questions) and self-review them.
  const proposals = [];
  closedQs.forEach((q, i) => {
    const d = byRef.get(`C${i}`);
    if (d && d.decision === 'propose_open' && d.question && d.parent_id && getNode(graph, d.parent_id)) {
      proposals.push({ ref: `P${i}`, decisionRef: `C${i}`, question: d.question, parentId: d.parent_id });
    }
  });
  const verdicts = await reviewProposals({
    graph,
    config,
    providerConfig: judgeProvider,
    proposals,
    usagePath,
    fetchImpl,
    callModelImpl,
    now
  });
  const verdictByDecisionRef = new Map();
  for (const proposal of proposals) {
    const v = verdicts.find((x) => x.ref === proposal.ref);
    verdictByDecisionRef.set(proposal.decisionRef, { proposal, verdict: v });
  }

  const closedIds = [];
  const rationaleFor = (d, q) => d.reason || `Answers: ${q.question}`;

  // Closed questions, in placement order.
  closedQs.forEach((q, i) => {
    const ref = `C${i}`;
    const d = byRef.get(ref) || { decision: 'unplaced', reason: 'No decision returned.' };
    const answer = answerOf(paper.id, q);

    if (d.decision === 'same_as') {
      const target = getNode(graph, d.target_id);
      if (target && target.kind === 'closed') {
        addAnswer(graph, d.target_id, answer, { step: 'place', reason: d.reason || `Same as ${d.target_id}.` });
        closedIds.push(d.target_id);
        return;
      }
    }

    if (d.decision === 'place_under') {
      const target = getNode(graph, d.target_id);
      if (target && target.kind === 'open') {
        closedIds.push(
          addClosed(
            graph,
            { question: q.question, parentIds: [d.target_id], answers: [answer], origin: 'extracted', rationale: rationaleFor(d, q) },
            { step: 'place', reason: d.reason || `Placed under ${d.target_id}.` }
          )
        );
        return;
      }
    }

    if (d.decision === 'propose_open') {
      const entry = verdictByDecisionRef.get(ref);
      const verdict = entry && entry.verdict;
      if (verdict && verdict.verdict === 'accept') {
        const openId = addOpen(
          graph,
          {
            question: d.question,
            parentIds: [d.parent_id],
            origin: 'generated',
            rationale: d.rationale || d.question,
            review: { verdict: 'machine_accepted', tests: verdict.tests || [], reason: verdict.reason }
          },
          { step: 'place', reason: 'Proposed open question accepted in self-review.' }
        );
        closedIds.push(
          addClosed(
            graph,
            { question: q.question, parentIds: [openId], answers: [answer], origin: 'extracted', rationale: rationaleFor(d, q) },
            { step: 'place' }
          )
        );
        return;
      }
      // Rejected: record it, then place under the proposed parent if it exists.
      if (verdict) {
        recordRejection(graph, {
          proposedQuestion: d.question,
          failedTest: verdict.failed_test,
          tests: verdict.tests,
          reason: verdict.reason,
          nodeIds: d.parent_id ? [d.parent_id] : [],
          step: 'place'
        });
      }
      const parent = getNode(graph, d.parent_id);
      if (parent && parent.kind === 'open') {
        closedIds.push(
          addClosed(
            graph,
            {
              question: q.question,
              parentIds: [d.parent_id],
              answers: [answer],
              origin: 'extracted',
              rationale: rationaleFor(d, q)
            },
            { step: 'place', reason: `Proposed open question rejected; placed under ${d.parent_id}.` }
          )
        );
        return;
      }
    }

    // unplaced, or any decision that could not be applied.
    closedIds.push(
      markUnplaced(
        graph,
        { question: q.question, answers: [answer], origin: 'extracted', rationale: d.reason || 'No fitting parent.' },
        { step: 'place', reason: d.reason || 'Held as unplaced.' }
      )
    );
  });

  // Stated open questions → gap questions.
  statedQs.forEach((s, i) => {
    const ref = `S${i}`;
    const d = byRef.get(ref) || { decision: 'skip', reason: 'No decision returned.' };
    if (d.decision === 'place_under') {
      const target = getNode(graph, d.target_id);
      if (target && target.kind === 'open') {
        addGap(
          graph,
          {
            question: s.question,
            parentIds: [d.target_id],
            origin: 'stated_in_paper',
            sources: [{ source_id: paper.id, anchor: s.evidence_anchor }],
            rationale: d.reason || 'Gap stated by the paper.'
          },
          { step: 'place', reason: d.reason || `Gap placed under ${d.target_id}.` }
        );
      }
    }
    // skip / unplaced / unresolved: nothing is added for a stated open question.
  });

  graph.papers.push({
    id: paper.id,
    title: paper.title ?? null,
    link: paper.url ?? null,
    published: paper.published ?? null,
    screen: paper.screen,
    processed: true,
    closed_question_ids: closedIds
  });
}

// qx place: file every processed, not-yet-placed paper's questions into the
// graph, in chronological order.
export async function placeRun({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const state = readPapers(dir);
  const { graph: graphPath, usage: usagePath } = runPaths(dir);
  let graph = readGraph(dir);
  if (!graph) {
    throw new QxError('This run has no graph.json yet. Run "qx seed" first.');
  }
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);

  // A paper is done only once it is placed successfully (processed: true in the
  // graph). Papers recorded with a place_error are retried on this invocation.
  const placedOk = new Set(graph.papers.filter((p) => p.processed).map((p) => p.id));
  const pending = state.papers
    .filter((p) => p.processed && !placedOk.has(p.id))
    .sort((a, b) => String(a.published).localeCompare(String(b.published)));

  let placedCount = 0;
  let failedCount = 0;
  for (const paper of pending) {
    const stage1 = readStage1(dir, paper.id);
    if (!stage1) {
      logger.error(`No stage 1 record for ${paper.id}; skipping.`);
      continue;
    }
    // Drop any prior record for this paper (e.g. a previous place_error) so a
    // retry neither duplicates it nor keeps a stale failure.
    graph.papers = graph.papers.filter((p) => p.id !== paper.id);
    // Work on a clone so a failed or budget-stopped paper leaves the graph as it
    // was before this paper.
    const draft = structuredClone(graph);
    try {
      await placePaper(draft, {
        paper,
        stage1,
        config,
        placeProvider,
        judgeProvider,
        usagePath,
        fetchImpl,
        callModelImpl,
        now,
        logger
      });
      graph = draft;
      writeJsonAtomic(graphPath, graph);
      placedCount += 1;
      logger.log(`Placed ${paper.id}.`);
    } catch (err) {
      if (err instanceof BudgetReachedError) {
        logger.error(err.message);
        return { stopped: true, placed: placedCount, failed: failedCount, graph };
      }
      // One paper failing must not stop the run: record the failure and continue.
      graph.papers.push({
        id: paper.id,
        title: paper.title ?? null,
        link: paper.url ?? null,
        published: paper.published ?? null,
        screen: paper.screen,
        processed: false,
        closed_question_ids: [],
        place_error: err.message
      });
      writeJsonAtomic(graphPath, graph);
      failedCount += 1;
      logger.error(`Place failed for ${paper.id}; recorded place_error and continuing: ${err.message}`);
    }
  }

  logger.log(`Placed ${placedCount} paper(s) this run; ${failedCount} failed.`);
  return { stopped: false, placed: placedCount, failed: failedCount, graph };
}
