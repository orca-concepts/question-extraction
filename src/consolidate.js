import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { readConfig, readGraph, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic, writeFileAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { BudgetReachedError, readUsageLines, stoppedBy } from './usage.js';
import { getNode, childrenOf, isGap } from './graph.js';
import { consolidateNotesRun, notesRun } from './notes.js';
import { splitRun } from './split.js';
import { tidyRun } from './tidy.js';
import { matchRun } from './match.js';
import { reasonsRun } from './reasons.js';
import { takeUpChoices } from './choices.js';
import { followOrca, orcaReportLines, askOnTerminal } from './follow-orca.js';
import { keepFieldsCurrent, keepFieldsReportLines } from './keep-fields.js';
import { estimateConsolidate } from './update-estimate.js';
import { exportOrca } from './export-orca.js';
import {
  updateConfig,
  updatePaths,
  latestUpdate,
  nextUpdateNumber,
  newUpdateRecord,
  writeUpdate,
  lastCompleteExportId,
  recordType
} from './update-runs.js';
import { assertValidGraph } from './validate.js';
import { QxError } from './errors.js';

// qx consolidate <run>: after late papers have been placed, tidy up the goals they
// touched — one goal at a time, moving and grouping only — so the graph does not
// depend on the order papers happened to arrive (SPEC.md v0.15 "Late papers >
// Consolidation"; docs/CONSOLIDATION.md, Phase T).

// The active node ids of a graph (the consolidation's node_ids_at_start baseline).
function activeNodeIds(graph) {
  return graph.nodes.filter((n) => n.status === 'active').map((n) => n.id);
}

// The late papers waiting for consolidation (T2): late, with a placement position
// above `consolidated_through_seq` (default 0).
export function latePapersWaiting(graph) {
  const through = Number.isInteger(graph.consolidated_through_seq) ? graph.consolidated_through_seq : 0;
  return (graph.papers || []).filter((p) => p.late && Number.isInteger(p.placed_seq) && p.placed_seq > through);
}

// The goals a batch of late papers touched (T2): each active, non-gap open question
// that is a parent of an active closed question answered by one of those papers, or
// of a raised question sourced from one; plus each such goal's own parents.
export function touchedGoals(graph, latePaperIds) {
  const lateSet = new Set(latePaperIds);
  const direct = new Set();
  const addGoal = (id, into) => {
    const n = getNode(graph, id);
    if (n && n.status === 'active' && n.kind === 'open' && !isGap(graph, n)) into.add(id);
  };
  for (const n of graph.nodes) {
    if (n.status !== 'active') continue;
    if (n.kind === 'closed') {
      if ((n.answers || []).some((a) => lateSet.has(a.paper_id))) {
        for (const pid of n.parent_ids || []) addGoal(pid, direct);
      }
    } else if (n.origin === 'stated_in_paper') {
      const s = n.sources && n.sources[0] && n.sources[0].source_id;
      if (s && lateSet.has(s)) for (const pid of n.parent_ids || []) addGoal(pid, direct);
    }
  }
  // Add each touched goal's own parents.
  const all = new Set(direct);
  for (const id of direct) {
    const n = getNode(graph, id);
    for (const pid of (n && n.parent_ids) || []) addGoal(pid, all);
  }
  return [...all].sort();
}

// The first parent of every node (id -> parent id or null), snapshotted at the
// start so the report can tell what the matching step moved (T7, fix 5).
function firstParents(graph) {
  const m = {};
  for (const n of graph.nodes) m[n.id] = (n.parent_ids || [])[0] || null;
  return m;
}

// The last safeguard before an export (Phase T, fix 1): check that every active
// node reaches a root through its first parents, and that every node active at the
// start is still active. Returns a list of plain-words problems ([] when sound).
export function consolidationIntegrityProblems(graph, startActiveIds = []) {
  const problems = [];
  const active = graph.nodes.filter((n) => n.status === 'active');
  const activeSet = new Set(active.map((n) => n.id));
  for (const id of startActiveIds) {
    if (!activeSet.has(id)) problems.push(`node ${id} was active at the start but is no longer active`);
  }
  for (const n of active) {
    let cur = n;
    const seen = new Set();
    let rooted = false;
    while (cur) {
      if (seen.has(cur.id)) break; // a cycle: not rooted
      seen.add(cur.id);
      const p0 = (cur.parent_ids || [])[0];
      if (!p0) { rooted = true; break; } // no first parent: a root
      if (!activeSet.has(p0)) break; // dangles into an inactive node
      cur = getNode(graph, p0);
    }
    if (!rooted) problems.push(`node ${n.id} does not reach a root through its parents`);
  }
  return problems;
}

// Raised questions (active, stated_in_paper) sourced from one of the late papers
// being handled (T3.6).
function lateRaisedQuestionIds(graph, latePaperIds) {
  const lateSet = new Set(latePaperIds);
  return graph.nodes
    .filter(
      (n) =>
        n.status === 'active' &&
        n.kind === 'open' &&
        n.origin === 'stated_in_paper' &&
        lateSet.has(n.sources && n.sources[0] && n.sources[0].source_id)
    )
    .map((n) => n.id);
}

// The mean cost of one call at a step, over this run's usage lines (T8 estimate).
function meanCost(lines, step) {
  const xs = lines.filter((l) => l.step === step).map((l) => l.cost || 0);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

// An approximate cost for consolidating `numGoals` goals (T8): the mean of a notes,
// a split and a review call, plus a proposal call (the mean `tidy` cost, or the
// mean `split` cost until there are `tidy` lines), times the number of goals.
function estimateCost(dir, numGoals) {
  const lines = readUsageLines(runPaths(dir).usage);
  const meanSplit = meanCost(lines, 'split');
  const tidyMean = lines.some((l) => l.step === 'tidy') ? meanCost(lines, 'tidy') : meanSplit;
  const perGoal = meanCost(lines, 'notes') + meanSplit + meanCost(lines, 'review') + tidyMean;
  return perGoal * numGoals;
}

// Total recorded cost for this consolidation, by step (for the report).
function costByStep(usagePath, number) {
  const byStep = {};
  for (const l of readUsageLines(usagePath)) {
    if (l.update !== number) continue;
    byStep[l.step] = (byStep[l.step] || 0) + (l.cost || 0);
  }
  return byStep;
}

async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// Preflight (as `qx update`): fail fast if the run cannot sustain a consolidation.
function preflight(dir, env, config) {
  assertValidGraph(readGraph(dir));
  const prices = config.prices_usd_per_mtok || {};
  for (const model of new Set(Object.values(config.models || {}))) {
    if (!prices[model]) throw new QxError(`Model "${model}" has no price in config.prices_usd_per_mtok; the spending limit could not work.`);
  }
  getRunProviderConfig(env, config.models.place || config.models.extract);
}

// Write the consolidation's plain-words report (T7).
function writeConsolidationReport(dir, number, { record, graph, latePapers, touched, tidyState, matched, costSteps, startParents = {}, splitGoalIds = [], reasons = null, yResults = null }) {
  const { reportMd } = updatePaths(dir, number);
  const lines = [];
  lines.push(`# Consolidation ${number}`);
  lines.push('');
  lines.push(...orcaReportLines(record.from_orca));

  lines.push(`## Late papers handled (${latePapers.length})`);
  for (const p of latePapers) lines.push(`- **${p.title || p.id}** (${p.published || 'date unknown'})`);
  lines.push('', `## Goals examined (${touched.length})`);
  for (const id of touched) {
    const g = getNode(graph, id);
    if (g) lines.push(`- (${id}) ${g.question}`);
  }

  const moves = (tidyState && tidyState.moves) || [];
  lines.push('', `## Questions moved (${moves.length})`);
  for (const m of moves) {
    lines.push(`- "${m.question}" — from "${m.fromGoalQuestion}" to "${m.toGoalQuestion}" — ${m.reason || '(no reason given)'}`);
  }

  // New goals: those made by splitting and those made while tidying, each with the
  // questions it groups as they stand at the end (fix 5).
  const tidyNewIds = ((tidyState && tidyState.newGoals) || []).map((g) => g.id);
  const newGoalIds = [...new Set([...(splitGoalIds || []), ...tidyNewIds])].filter((id) => {
    const n = getNode(graph, id);
    return n && n.status === 'active';
  });
  lines.push('', `## New goals (${newGoalIds.length})`);
  for (const id of newGoalIds) {
    const g = getNode(graph, id);
    lines.push(`- "${g.question}" grouping:`);
    for (const c of childrenOf(graph, id)) lines.push(`  - ${c.question}`);
  }

  // Questions the matching step moved beneath a question a paper raised: a node now
  // under an active raised question whose first parent changed since the start, and
  // that tidy did not move (fix 5). Worked out from the start/end graphs.
  const tidyMovedIds = new Set(((tidyState && tidyState.moves) || []).map((m) => m.nodeId));
  const matchedBeneathRaised = [];
  for (const n of graph.nodes) {
    if (n.status !== 'active') continue;
    const p0 = (n.parent_ids || [])[0];
    const parent = p0 ? getNode(graph, p0) : null;
    const underRaised = parent && parent.status === 'active' && parent.kind === 'open' && parent.origin === 'stated_in_paper';
    if (!underRaised) continue;
    if ((startParents[n.id] || null) === (p0 || null)) continue; // not moved
    if (tidyMovedIds.has(n.id)) continue; // moved by tidy, not matching
    matchedBeneathRaised.push({ question: n.question, raised: parent.question });
  }
  lines.push('', `## Questions moved beneath a question a paper raised (${matchedBeneathRaised.length})`);
  for (const m of matchedBeneathRaised) lines.push(`- "${m.question}" now sits under the raised question "${m.raised}"`);

  const dups = (tidyState && tidyState.possibleDuplicates) || [];
  lines.push('', `## Possible duplicate goals, for a person to decide (${dups.length})`);
  for (const d of dups) lines.push(`- "${d.aq}" ~ "${d.bq}" — ${d.reason || ''}`);

  const rej = (tidyState && tidyState.rejected) || { count: 0, byReason: {} };
  lines.push('', `## Proposals rejected (${rej.count})`);
  const topReasons = Object.entries(rej.byReason || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [reason, n] of topReasons) lines.push(`- ${reason}: ${n}`);

  const skipped = (tidyState && tidyState.skipped) || [];
  const failed = (tidyState && tidyState.failed) || [];
  lines.push('', `## Goals skipped or failed (${skipped.length + failed.length})`);
  for (const s of skipped) lines.push(`- skipped (prompt too large): (${s.id}) ${s.question}`);
  for (const f of failed) lines.push(`- failed (its call did not return valid output): (${f.id}) ${f.question}`);

  lines.push('', `## Raised questions that gained an answer`);
  lines.push(`- ${matched}`);

  if (reasons) {
    lines.push('', `## Reasons reworded for readers`);
    lines.push(`- Worded this consolidation: ${reasons.worded || 0}`);
    if (reasons.failed) lines.push(`- Could not be worded (left with no reason): ${reasons.failed}`);
    if (reasons.error) lines.push(`- The wording step failed: ${reasons.error}; run "qx reasons ${graph.run && graph.run.name}" to finish.`);
    if (reasons.stopped) lines.push(`- The wording step stopped at the spending limit; some reasons are not in the export. Run "qx reasons ${graph.run && graph.run.name}" to finish them.`);
  }

  for (const l of keepFieldsReportLines(yResults)) lines.push(l);

  lines.push('', `## Cost by step`);
  let total = 0;
  for (const [step, cost] of Object.entries(costSteps || {})) {
    total += cost;
    lines.push(`- ${step}: $${cost.toFixed(4)}`);
  }
  lines.push(`- **total**: $${total.toFixed(4)} (limit $${record.max_cost_usd})`);

  lines.push('', `## What to do next`);
  lines.push(`Import \`orca-import.json\` into Orca through **Import** to publish this consolidation.`);
  lines.push('');
  writeFileAtomic(reportMd, lines.join('\n'));
  return reportMd;
}

export async function consolidateRun({
  dir,
  env = process.env,
  maxCost = null,
  yes = false,
  dryRun = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  askRemoved = interactive ? askOnTerminal : null, // as in `qx update`
  // Phase AA: `go` sets this to false, because the update before it has asked Orca and
  // one run works with one state. `fromOrca` is then what that update took over, when
  // it had no report of its own.
  askOrca = true,
  fromOrca = null,
  fetchImpl,
  orcaFetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  // Phase X2: take up the owner's choices from Orca before anything else. Skip it
  // on a confirmed consolidation being resumed (its choices are already fixed), and
  // in a dry run, which writes nothing.
  const latestForChoices = latestUpdate(dir);
  const resumingConfirmed = Boolean(
    latestForChoices && latestForChoices.status === 'open' && recordType(latestForChoices) === 'consolidation' && latestForChoices.confirmed
  );
  // Before the choices: what people changed in the graph itself (Phase AA). Not while an
  // update is open: that one keeps the state it began with, and is finished first (below).
  const updateOpen = Boolean(latestForChoices && latestForChoices.status === 'open' && recordType(latestForChoices) !== 'consolidation');
  let orcaChanges = fromOrca;
  if (!dryRun && askOrca && !resumingConfirmed && !updateOpen) {
    const followed = await followOrca({ dir, fetchImpl: orcaFetchImpl, askRemoved, logger });
    if (followed.stopped) return { stopped: true, reason: 'removed-in-orca' };
    orcaChanges = followed.changes;
  }
  if (!dryRun) await takeUpChoices({ dir, yes, interactive, ask, resuming: resumingConfirmed, fetchImpl: orcaFetchImpl, now, logger });

  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json. `qx consolidate` tidies a finished graph; build one first.');
  const config = readConfig(dir);
  const settings = updateConfig(config);
  const { usage: usagePath } = runPaths(dir);

  const latePapers = latePapersWaiting(graph);
  if (!latePapers.length) {
    logger.log('No late papers are waiting for consolidation. Nothing to do; no record or export was written.');
    return { noLatePapers: true };
  }
  const latePaperIds = latePapers.map((p) => p.id);
  const throughSeq = Math.max(...latePapers.map((p) => p.placed_seq));

  if (dryRun) {
    const touched = touchedGoals(graph, latePaperIds);
    const fanOutMax = graph.run.shape.fan_out_max;
    const overFull = touched.filter((id) => childrenOf(graph, id).length > fanOutMax).length;
    const estimate = estimateConsolidate(dir, { paperCount: latePapers.length, goalsCount: touched.length }).dollars;
    logger.log(`Consolidation (dry run) for "${graph.run.name}":`);
    logger.log(`  Late papers waiting: ${latePapers.length}`);
    for (const p of latePapers) logger.log(`    - ${p.title || p.id} (${p.published || 'date unknown'})`);
    logger.log(`  Goals that would be examined: ${touched.length}`);
    logger.log(`  Over-full among them: ${overFull}`);
    logger.log(`  Estimated cost: about $${estimate.toFixed(2)} (approximate); limit $${maxCost != null ? maxCost : settings.max_cost_usd}`);
    logger.log('  No record was opened and nothing was written.');
    return { dryRun: true, latePapers: latePapers.length, goals: touched.length, overFull, estimate };
  }

  preflight(dir, env, config);

  // A record of the other type left open must be finished first (T1).
  const latest = latestUpdate(dir);
  if (latest && latest.status === 'open' && recordType(latest) !== 'consolidation') {
    throw new QxError(`Update ${latest.number} is still open; finish it with "qx update" before running "qx consolidate".`);
  }
  const resuming = Boolean(latest && latest.status === 'open' && recordType(latest) === 'consolidation');

  let record;
  let number;
  if (resuming) {
    record = latest;
    number = record.number;
    if (maxCost != null) record.max_cost_usd = maxCost;
    else if (record.max_cost_usd == null) record.max_cost_usd = settings.max_cost_usd;
    writeUpdate(dir, record);
    logger.log(`Resuming consolidation ${number}.`);
  } else {
    // Estimate and confirm BEFORE opening any record (fix 4): a "no", or a
    // non-interactive terminal, leaves nothing behind, so `qx update` is not
    // blocked by a half-open consolidation.
    number = nextUpdateNumber(dir);
    const touchedPreview = touchedGoals(graph, latePaperIds);
    const fanOutMax = graph.run.shape.fan_out_max;
    const overFull = touchedPreview.filter((id) => childrenOf(graph, id).length > fanOutMax).length;
    const limit = maxCost != null ? maxCost : settings.max_cost_usd;
    logger.log(
      `Consolidation ${number}: ${latePapers.length} late paper(s), ${touchedPreview.length} goal(s) to examine (${overFull} over-full). ` +
        `Estimated cost about $${estimateConsolidate(dir, { paperCount: latePapers.length, goalsCount: touchedPreview.length }).dollars.toFixed(2)}; limit $${limit}.`
    );
    if (!yes) {
      if (!interactive) {
        logger.log('Not an interactive terminal and --yes was not given; stopping. No record was opened.');
        return { stopped: true, reason: 'non-interactive' };
      }
      const answer = await ask();
      if (!/^y(es)?$/i.test(String(answer).trim())) {
        logger.log('Stopped; no record was opened. Re-run "qx consolidate" to start over.');
        return { stopped: true, reason: 'declined' };
      }
    }
    // Confirmed: open the record now, fixing the late papers and touched goals (T2).
    record = newUpdateRecord({
      number,
      type: 'consolidation',
      started: now().toISOString(),
      previousExportId: lastCompleteExportId(dir),
      nodeIdsAtStart: activeNodeIds(graph)
    });
    record.late_paper_ids = latePaperIds;
    if (orcaChanges) record.from_orca = orcaChanges;
    record.through_seq = throughSeq;
    record.touched_goal_ids = touchedGoals(graph, latePaperIds);
    record.confirmed = true;
    record.max_cost_usd = maxCost != null ? maxCost : settings.max_cost_usd;
    writeUpdate(dir, record);
    // Snapshot the start graph's parents, so the report can tell what matching moved (fix 5).
    writeJsonAtomic(join(updatePaths(dir, number).dir, 'consolidate_start.json'), { parents: firstParents(graph) });
    logger.log(`Opened consolidation ${number}.`);
  }

  const touched = record.touched_goal_ids || [];
  const handledLateIds = record.late_paper_ids || latePaperIds;
  const budget = { updateNumber: number, maxCostUsd: record.max_cost_usd };
  const folder = updatePaths(dir, number).dir;
  const common = { dir, env, budget, fetchImpl, callModelImpl, now, logger };

  const stopAtLimit = (step) => {
    writeUpdate(dir, record);
    logger.log(`Consolidation ${number} stopped ${stoppedBy(usagePath, number, record.max_cost_usd)}, during "${step}". Re-run "qx consolidate" to resume, or raise --max-cost.`);
    return { stopped: true, number, step };
  };

  try {
    // 1. First-note rewrite of every touched goal, deepest first (T3.1).
    const n1 = await consolidateNotesRun({ ...common, goalIds: touched, donePath: join(folder, 'consolidate_notes1_done.json') });
    if (n1.stopped) return stopAtLimit('notes');

    // 2. Split over-full touched goals only, ignoring the growth threshold (T3.2).
    const spr = await splitRun({ ...common, onlyGoals: touched, consolidating: true, donePath: join(folder, 'consolidate_split_done.json') });
    if (spr.stopped) return stopAtLimit('split');

    // 3. Notes for goals whose children changed (the normal rule).
    const n2 = await notesRun(common);
    if (n2.stopped) return stopAtLimit('notes');

    // 4. Tidy: examine touched goals and the goals step 2 created (T3.4). Fix the
    // tidy list the first time we reach this step and store it.
    if (!Array.isArray(record.tidy_goal_ids)) {
      const after = readGraph(dir);
      const startSet = new Set(record.node_ids_at_start || []);
      const splitCreated = after.nodes
        .filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(after, n) && !startSet.has(n.id))
        .map((n) => n.id);
      record.split_goal_ids = splitCreated; // the goals the split step made (for the report, fix 5)
      record.tidy_goal_ids = [...new Set([...touched, ...splitCreated])].sort();
      writeUpdate(dir, record);
    }
    const tr = await tidyRun({
      ...common,
      goalIds: record.tidy_goal_ids,
      latePaperIds: handledLateIds,
      statePath: join(folder, 'consolidate_tidy.json')
    });
    if (tr.stopped) return stopAtLimit('tidy');
    const tidyState = tr.state;

    // 5. Notes again (the normal rule).
    const n3 = await notesRun(common);
    if (n3.stopped) return stopAtLimit('notes');

    // 6. Match the raised questions from the late papers, against all candidates,
    // ignoring earlier done files (T3.6).
    const afterTidy = readGraph(dir);
    const lateRaised = lateRaisedQuestionIds(afterTidy, handledLateIds);
    const mr = await matchRun({
      ...common,
      donePath: join(folder, 'consolidate_match_done.json'),
      onlyRaisedIds: lateRaised
    });
    if (mr.stopped) return stopAtLimit('match');

    // 7. Notes again, then the report and the export.
    const n4 = await notesRun(common);
    if (n4.stopped) return stopAtLimit('notes');

    const finalGraph = readGraph(dir);

    // Last safeguard before writing anything (fix 1): the graph must still be sound —
    // every active node reaches a root, and nothing active at the start was lost. If
    // not, stop with a clear message naming the nodes and write no export.
    const problems = consolidationIntegrityProblems(finalGraph, record.node_ids_at_start || []);
    if (problems.length) {
      writeUpdate(dir, record);
      throw new QxError(
        `Consolidation ${number} would leave the graph inconsistent; no export was written and consolidated_through_seq was not advanced:\n` +
          problems.slice(0, 20).map((p) => `  - ${p}`).join('\n')
      );
    }

    const startParents = (() => {
      const path = join(folder, 'consolidate_start.json');
      const d = existsSync(path) ? readJson(path) : null;
      return (d && d.parents) || {};
    })();

    // Phase Y5: keep the new fields current for what this consolidation touched,
    // inside its spending limit, before the reasons and the export. A failure or a
    // limit in any step does not stop the consolidation.
    const yResults = await keepFieldsCurrent({
      dir, env, budget, number, usagePath, config, addedIds: handledLateIds,
      fetchImpl, webFetchImpl: fetchImpl, callModelImpl, now, logger, runName: finalGraph.run && finalGraph.run.name
    });
    record.y_results = yResults;
    record.cost_by_step = costByStep(usagePath, number);
    writeUpdate(dir, record);

    // Word the reader-facing reasons for what this consolidation moved or grouped,
    // inside its spending limit, just before the export (U5). A failure or a limit
    // stop here does not stop the consolidation: the export still happens without the
    // missing reasons, and the report says so. Resuming repeats no finished call.
    let reasonsResult;
    try {
      reasonsResult = await reasonsRun({ ...common, yes: true });
    } catch (err) {
      logger.error(`The wording step failed: ${err.message}; run "qx reasons ${finalGraph.run && finalGraph.run.name}" to finish.`);
      reasonsResult = { worded: 0, failed: 0, error: err.message };
    }

    record.counts = {
      late_papers: latePapers.length,
      goals_examined: touched.length,
      moved: (tidyState.moves || []).length,
      new_goals: (tidyState.newGoals || []).length,
      matched: mr.matched || 0
    };
    record.cost_by_step = costByStep(usagePath, number);
    writeConsolidationReport(dir, number, {
      record,
      graph: finalGraph,
      latePapers,
      touched,
      tidyState,
      matched: mr.matched || 0,
      costSteps: record.cost_by_step,
      startParents,
      splitGoalIds: record.split_goal_ids || [],
      reasons: reasonsResult,
      yResults
    });

    // Export, chaining the version id; stop if any prior question/answer id is
    // missing from the new file, as well as on a changed question's text (T6).
    const exportId = randomUUID();
    exportOrca({
      dir,
      now: now(),
      sourceFields: { export_id: exportId, previous_export_id: record.previous_export_id ?? null, update_number: number },
      requireAllPriorIds: true,
      logger
    });
    record.export_id = exportId;

    // 8. Only now that every step finished, record how far we have consolidated.
    finalGraph.consolidated_through_seq = throughSeq;
    writeJsonAtomic(runPaths(dir).graph, finalGraph);

    record.status = 'complete';
    record.finished = now().toISOString();
    writeUpdate(dir, record);
    logger.log(
      `Consolidation ${number} complete: ${record.counts.moved} moved, ${record.counts.new_goals} new goal(s), ` +
        `${record.counts.matched} raised question(s) answered. consolidated_through_seq = ${throughSeq}.`
    );
    return { number, ...record.counts, exportId, throughSeq };
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeUpdate(dir, record);
      logger.error(err.message);
      logger.log(`Consolidation ${number} stopped ${stoppedBy(usagePath, number, record.max_cost_usd)}. Re-run "qx consolidate" to resume, or raise --max-cost.`);
      return { stopped: true, number };
    }
    throw err;
  }
}
