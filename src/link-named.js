import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readGraph, readPapers, readNotes, readStage1, readLinkNamedDone, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, addAnswer, removeNode, removeAnswer, placedByPerson, wordedByPerson, orcaAnswersShown } from './graph.js';
import { resolveNamedWork } from './named-work.js';
import { readRunChoices } from './choices.js';
import { QxError } from './errors.js';

// Match a graph answer back to its stage 1 question (by evidence anchor and answer
// text, then by either alone), so the step can read `replicates`/`disputes` and
// rewrite the record. Mirrors the matcher the exporter uses.
function matchStage1Question(stage1, answer) {
  if (!stage1 || !Array.isArray(stage1.questions)) return null;
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const both = stage1.questions.filter((q) => q.evidence_anchor === answer.evidence_anchor && norm(q.answer) === norm(answer.answer));
  if (both.length === 1) return both[0];
  const byAnswer = stage1.questions.filter((q) => norm(q.answer) === norm(answer.answer));
  if (byAnswer.length === 1) return byAnswer[0];
  const byAnchor = stage1.questions.filter((q) => q.evidence_anchor === answer.evidence_anchor);
  if (byAnchor.length === 1) return byAnchor[0];
  return null;
}

// The paper's cached full text, or its abstract if no text is cached (for the
// relabel call, which needs the paper's own words around the evidence).
function paperTextFor(dir, paper) {
  const path = paper && paper.text_path ? join(dir, paper.text_path) : null;
  if (path && existsSync(path)) return readFileSync(path, 'utf8');
  return (paper && paper.abstract) || '(no cached text or abstract available)';
}

// Build the candidate block for the link call: each named paper's closed
// questions, with id, question, answer and paper.
function buildCandidatesBlock(cands) {
  return cands
    .map((c) => {
      const a = (c.node.answers || [])[0];
      const ans = a ? ` — answer: ${a.answer}` : '';
      return `(${c.node.id}) [${c.paperId}] ${c.node.question}${ans}`;
    })
    .join('\n');
}

// qx link-named: link this graph's replications and disputes to the papers they
// name (SPEC.md "Definition of a closed question"). For each replication with no
// named study, a Sonnet call recovers the study or relabels the answer; for each
// replication/dispute whose named work is a placed paper, a Sonnet call proposes
// the same closed question and Opus self-review decides. Resumable via
// link_named_done.json; respects max_cost_usd.
export async function linkNamedRun({ dir, env = process.env, budget, donePath = null, updatePaperIds = null, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { graph: graphPath, notes: notesPath, usage: usagePath, linkNamedDone: defaultDonePath, stage1Dir } = runPaths(dir);
  const choices = readRunChoices(dir);
  const sonnet = getRunProviderConfig(env, config.models.place);
  const judge = getRunProviderConfig(env, config.models.judge);
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);
  const notes = readNotes(dir);
  const state = readPapers(dir);
  const papersJson = state.papers;
  const paperById = new Map(papersJson.map((p) => [p.id, p]));
  const placed = new Set(graph.papers.filter((p) => p.processed).map((p) => p.id));

  // In an update (Phase R8), examine this update's own replications and disputes,
  // and re-examine earlier ones — even when marked done in the base run — whose
  // named work now resolves to a paper added in this update. Resume is tracked in
  // the update's own done file (`donePath`).
  const effectiveDonePath = donePath || defaultDonePath;
  const updateMode = Array.isArray(updatePaperIds);
  const updateSet = updateMode ? new Set(updatePaperIds) : null;

  const stage1Cache = new Map();
  const getStage1Cached = (id) => {
    if (!stage1Cache.has(id)) stage1Cache.set(id, readStage1(dir, id));
    return stage1Cache.get(id);
  };
  const writeStage1 = (id, record) => {
    writeFileAtomic(join(stage1Dir, `${id}.stage1.json`), JSON.stringify(record, null, 2) + '\n');
    stage1Cache.set(id, record);
  };

  const done = new Set(
    updateMode
      ? (existsSync(effectiveDonePath) ? (Array.isArray(readJson(effectiveDonePath)) ? readJson(effectiveDonePath) : []) : [])
      : readLinkNamedDone(dir)
  );

  // The named earlier work for a replication/dispute answer: from the graph answer
  // if recorded there, else from the paper's stage 1 record.
  const namedWorkFor = (node, answer) => {
    if (answer.answer_type === 'replication' && answer.replicates) return answer.replicates;
    if (answer.answer_type === 'dispute' && answer.disputes) return answer.disputes;
    const s1q = matchStage1Question(getStage1Cached(answer.paper_id), answer);
    if (!s1q) return null;
    return answer.answer_type === 'replication' ? s1q.replicates : s1q.disputes;
  };
  // In update mode, whether an answer's named work resolves to a paper added now.
  const namesANewPaper = (node, answer) => {
    const named = namedWorkFor(node, answer);
    if (!named) return false;
    return resolveNamedWork(named, papersJson, answer.paper_id).some((pid) => updateSet.has(pid));
  };

  // The replication and dispute answers to consider, in a stable order.
  const targets = [];
  for (const node of graph.nodes) {
    if (node.status !== 'active' || node.kind !== 'closed') continue;
    if (placedByPerson(node) || wordedByPerson(node)) continue; // a person decided on it (AA3)
    for (const answer of node.answers || []) {
      if (answer.orca) continue; // a person edited it in Orca (AA3)
      if (answer.answer_type !== 'replication' && answer.answer_type !== 'dispute') continue;
      const key = `${node.id}:${answer.paper_id}`;
      if (done.has(key)) continue;
      // In an update, only this update's own answers, plus earlier answers whose
      // named work now resolves to a newly added paper.
      if (updateMode && !updateSet.has(answer.paper_id) && !namesANewPaper(node, answer)) continue;
      targets.push({ node, answer, key });
    }
  }
  targets.sort((a, b) => a.key.localeCompare(b.key));

  const stats = { examined: 0, relabeled: 0, resolved: 0, proposed: 0, accepted: 0, removed: 0, rejected_by_test: {} };
  const changedGoals = new Set();

  const persist = () => {
    writeJsonAtomic(graphPath, graph);
    writeJsonAtomic(effectiveDonePath, [...done]);
  };
  const flagNotes = () => {
    let touched = false;
    for (const id of changedGoals) if (notes[id]) { notes[id].needs_refresh = true; touched = true; }
    if (touched) writeJsonAtomic(notesPath, notes);
  };

  const runModel = (step, id) =>
    createRunModel({ usagePath, prices: config.prices_usd_per_mtok, step, id, maxCostUsd, updateNumber, now, callModelImpl });

  try {
    for (const t of targets) {
      stats.examined += 1;
      const { node, answer, key } = t;
      const paper = paperById.get(answer.paper_id) || {};
      const stage1 = getStage1Cached(answer.paper_id);
      const s1q = matchStage1Question(stage1, answer);
      let answerType = answer.answer_type;
      // The named work: from the stage 1 record, or already recorded on the graph
      // answer by a previous run.
      let namedWork =
        answerType === 'replication'
          ? (s1q && s1q.replicates) || answer.replicates
          : (s1q && s1q.disputes) || answer.disputes;

      // --- Phase 2: a replication that names no study. -----------------------
      if (answerType === 'replication' && !namedWork) {
        const { text: template } = loadPromptByName('relabel-replication');
        const prompt = fillPlaceholders(template, {
          QUESTION: node.question,
          ANSWER: answer.answer,
          ANCHOR: answer.evidence_anchor,
          PAPER_TEXT: paperTextFor(dir, paper)
        });
        const result = await runWithRetry({
          config: sonnet,
          basePrompt: prompt,
          mergeFields: (parsed) => parsed,
          validate: (record) => validateNamed(record, 'relabel'),
          fetchImpl,
          callModelImpl: runModel('link_named', node.id)
        });
        if (!result.ok) {
          logger.error(`Relabel call for ${key} failed after retry: ${result.errors.join('; ')}`);
          continue; // leave undone so a rerun retries it
        }
        stats.relabeled += 1;
        const rel = result.record;
        if (rel.answer_type === 'replication' && rel.replicates) {
          namedWork = rel.replicates;
          answer.replicates = rel.replicates;
          if (s1q) {
            s1q.replicates = rel.replicates;
            writeStage1(answer.paper_id, stage1);
          }
          persist();
        } else {
          // Not a replication under SPEC: relabel to the correct type, keeping the
          // original (like a verification correction), on both record and node.
          const newType = ['direct', 'partial', 'null'].includes(rel.answer_type) ? rel.answer_type : 'direct';
          answer.answer_type = newType;
          if (s1q) {
            const original = s1q.answer_type;
            delete s1q.replicates;
            s1q.answer_type = newType;
            stage1.verification = Array.isArray(stage1.verification) ? stage1.verification : [];
            stage1.verification.push({
              question: s1q.question,
              status: 'corrected',
              reason: `answer_type relabeled from ${original} to ${newType} by link-named (no earlier study named).`
            });
            writeStage1(answer.paper_id, stage1);
          }
          done.add(key);
          persist();
          continue;
        }
      }

      if (!namedWork) {
        done.add(key);
        persist();
        continue; // a dispute that names nothing cannot be linked
      }

      // --- Phase 3: resolve the named work to placed papers. -----------------
      const candidatePapers = resolveNamedWork(namedWork, papersJson, answer.paper_id).filter((pid) => placed.has(pid));
      const cands = [];
      for (const pid of candidatePapers) {
        const gp = graph.papers.find((p) => p.id === pid);
        if (!gp) continue;
        for (const cid of gp.closed_question_ids || []) {
          const cn = getNode(graph, cid);
          if (cn && cn.status === 'active' && cn.kind === 'closed' && cn.id !== node.id) cands.push({ node: cn, paperId: pid });
        }
      }
      if (!cands.length) {
        done.add(key);
        persist();
        continue;
      }

      // The link call: which candidate (if any) is the same closed question.
      const { text: linkTemplate } = loadPromptByName('link-named', { choices });
      const linkPrompt = fillPlaceholders(linkTemplate, {
        ANSWER_TYPE: answerType,
        NAMED_WORK: namedWork,
        QUESTION: node.question,
        ANSWER: answer.answer,
        CANDIDATES: buildCandidatesBlock(cands)
      });
      const linkResult = await runWithRetry({
        config: sonnet,
        basePrompt: linkPrompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'link'),
        fetchImpl,
        callModelImpl: runModel('link_named', node.id)
      });
      if (!linkResult.ok) {
        logger.error(`Link call for ${key} failed after retry: ${linkResult.errors.join('; ')}`);
        continue;
      }
      const chosenId = linkResult.record.same_question_id;
      if (!chosenId || !cands.some((c) => c.node.id === chosenId)) {
        done.add(key);
        persist();
        continue; // none matched, or an invalid id
      }
      stats.resolved += 1;
      stats.proposed += 1;

      // --- Self-review (Opus) the proposed link. -----------------------------
      const earlier = getNode(graph, chosenId);
      const earlierAnswer = (earlier.answers || [])[0];
      const proposalsText = [
        'ref: L0',
        `earlier question (${earlier.id}): ${earlier.question}`,
        `earlier answer: ${earlierAnswer ? earlierAnswer.answer : '(none)'} [${earlierAnswer ? earlierAnswer.paper_id : '?'}]`,
        `this paper's question (${node.id}): ${node.question}`,
        `this paper's answer [${answer.paper_id}, ${answerType}]: ${answer.answer}`,
        `names as its earlier work: ${namedWork}`
      ].join('\n');
      const { text: reviewTemplate } = loadPromptByName('link-review');
      const reviewPrompt = fillPlaceholders(reviewTemplate, { PROPOSALS: proposalsText });
      const reviewResult = await runWithRetry({
        config: judge,
        basePrompt: reviewPrompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'review'),
        fetchImpl,
        callModelImpl: runModel('link_named', node.id)
      });
      if (!reviewResult.ok) {
        logger.error(`Link review for ${key} failed after retry: ${reviewResult.errors.join('; ')}`);
        continue;
      }
      const verdict = (reviewResult.record.reviews || []).find((r) => r.ref === 'L0');
      if (!verdict || verdict.verdict !== 'accept') {
        const failed = (verdict && verdict.failed_test) || 'unspecified';
        stats.rejected_by_test[failed] = (stats.rejected_by_test[failed] || 0) + 1;
        done.add(key);
        persist();
        continue;
      }
      stats.accepted += 1;

      // --- Apply: move this answer onto the earlier question. ----------------
      const movedAnswer = {
        paper_id: answer.paper_id,
        answer: answer.answer,
        answer_type: answerType,
        evidence_anchor: answer.evidence_anchor
      };
      if (answerType === 'replication') movedAnswer.replicates = namedWork;
      else movedAnswer.disputes = namedWork;
      removeAnswer(graph, node.id, answer.paper_id, answer.evidence_anchor);
      addAnswer(graph, earlier.id, movedAnswer, { step: 'link_named', reason: `Linked from ${node.id}: ${verdict.reason || 'same question as the named earlier work.'}` });
      // The answer now lives on the earlier question under a new key; mark it done
      // so a rerun does not re-examine it.
      done.add(`${earlier.id}:${answer.paper_id}`);
      for (const p of earlier.parent_ids) changedGoals.add(p);
      for (const p of node.parent_ids) changedGoals.add(p);
      // If the later question is now empty (no answers, also none that a person added
      // in Orca, and no children), remove it.
      if ((node.answers || []).length === 0 && !orcaAnswersShown(node).length && childrenOf(graph, node.id).length === 0) {
        removeNode(graph, node.id, { step: 'link_named', reason: `Emptied: its only answer moved to ${earlier.id}.` });
        stats.removed += 1;
      }
      done.add(key);
      persist();
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      persist();
      flagNotes();
      logger.error(err.message);
      return { stopped: true, ...stats, graph };
    }
    throw err;
  }

  persist();
  flagNotes();
  const rejected = Object.values(stats.rejected_by_test).reduce((a, b) => a + b, 0);
  logger.log(
    `Link-named: examined ${stats.examined}, relabeled ${stats.relabeled}, resolved ${stats.resolved}, ` +
      `accepted ${stats.accepted} (removed ${stats.removed} emptied question(s)), rejected ${rejected}.`
  );
  return { stopped: false, ...stats, graph };
}
