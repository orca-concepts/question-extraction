import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readConfig, readGraph, readPapers, runPaths } from './runs.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { BudgetReachedError, readUsageLines, stoppedBy } from './usage.js';
import { corpusSearch, corpusScreen, corpusFetch, arxivRedate } from './corpus.js';
import { keepFieldsCurrent, keepFieldsReportLines } from './keep-fields.js';
import { extractRun } from './extract-run.js';
import { verifyRun } from './verify.js';
import { placeRun } from './place.js';
import { notesRun } from './notes.js';
import { matchRun } from './match.js';
import { linkNamedRun } from './link-named.js';
import { splitRun, seedSplitExamined } from './split.js';
import { reasonsRun } from './reasons.js';
import { laterWorkRun, laterWorkReportLines } from './later-work.js';
import { sentencesRun, sentencesReportLines } from './sentences.js';
import { exportOrca, localDate } from './export-orca.js';
import { getNode } from './graph.js';
import { estimateUpdate } from './update-estimate.js';
import {
  updateConfig,
  updatePaths,
  latestUpdate,
  nextUpdateNumber,
  newUpdateRecord,
  writeUpdate,
  lastCompleteExportId,
  readUpdate,
  listUpdateNumbers,
  recordType,
  unfinishedBefore
} from './update-runs.js';
import { choosePapers, givenUpPaperIds } from './update-choose.js';
import { readNotFit } from './not-fit.js';
import { takeUpChoices } from './choices.js';
import { followOrca, mergeChanges, orcaReportLines, askOnTerminal } from './follow-orca.js';
import { assertValidGraph } from './validate.js';
import { QxError } from './errors.js';

// How many groups people changed in Orca, for the estimate (Phase AA).
export function orcaGroupCount(update) {
  return ((update && update.from_orca && update.from_orca.groups) || []).length;
}

// The active node ids of a graph (for the update's node_ids_at_start baseline).
function activeNodeIds(graph) {
  return graph.nodes.filter((n) => n.status === 'active').map((n) => n.id);
}

// Preflight (Phase R1): fail fast, before any network or model call, if the run
// cannot sustain an update. Returns { config, graph }.
function preflight(dir, env) {
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json. `qx update` brings a finished graph up to date; build one first.');
  assertValidGraph(graph);
  const config = readConfig(dir);
  // Every model in use must have a price, or the spending limit could not work.
  const prices = config.prices_usd_per_mtok || {};
  for (const model of new Set(Object.values(config.models || {}))) {
    if (!prices[model]) throw new QxError(`Model "${model}" has no price in config.prices_usd_per_mtok; the spending limit could not work.`);
  }
  // A required provider variable (QX_PROVIDER / the API key) must be present.
  getRunProviderConfig(env, config.models.extract);
  return { config, graph };
}

// Default interactive confirm: ask on the terminal. Tests inject `ask` and/or
// `interactive`.
async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// Cost recorded for this update so far, grouped by step (Phase R10 report).
function costByStep(usagePath, number) {
  const byStep = {};
  for (const l of readUsageLines(usagePath)) {
    if (l.update !== number) continue;
    byStep[l.step] = (byStep[l.step] || 0) + (l.cost || 0);
  }
  return byStep;
}

// Write the update's plain-words report (Phase R10; S4 adds "Did not fit the
// graph").
function writeUpdateReport(dir, number, { update, graph, papersById, addedIds, matched, disputesLinked, movedQuestions, notFit = { heldAnswers: [], raisedNotAdded: [], flaggedAnswers: [] }, reasons = null, choicesApplied = [], yResults = null }) {
  const { reportMd } = updatePaths(dir, number);
  const lines = [];
  lines.push(`# Update ${number}`);
  lines.push('');

  // Phase X8: the owner's choices this update took up from Orca, when there are any.
  if (choicesApplied.length) {
    lines.push('## Choices changed with this update');
    for (const c of choicesApplied) {
      lines.push('', `- **${c.question}**`, `  - now: ${c.now}`, `  - new: ${c.new}`);
      if (c.applies) lines.push(`  - ${c.applies}`);
    }
    lines.push('');
  }

  // Phase AA: what people changed in Orca, which this update builds on.
  lines.push(...orcaReportLines(update.from_orca));

  const added = addedIds.map((id) => graph.papers.find((p) => p.id === id)).filter(Boolean);
  const goalQuestion = (closedId) => {
    const c = getNode(graph, closedId);
    const parent = c && c.parent_ids[0] ? getNode(graph, c.parent_ids[0]) : null;
    return parent ? parent.question : '(unplaced)';
  };
  const heldByPaper = new Map();
  for (const h of notFit.heldAnswers || []) heldByPaper.set(h.paperId, (heldByPaper.get(h.paperId) || 0) + 1);
  lines.push(`## Papers added (${added.length})`);
  for (const p of added) {
    const qs = (p.closed_question_ids || []).length;
    const goals = [...new Set((p.closed_question_ids || []).map(goalQuestion))];
    const held = heldByPaper.get(p.id) || 0;
    const heldNote = held ? ` (${held} held, no goal covers them)` : '';
    lines.push(`- **${p.title || p.id}** (${p.published || 'date unknown'}) — ${qs} question(s), under: ${goals.join('; ') || '(none)'}${heldNote}`);
  }
  const lateCount = added.filter((p) => p.late).length;
  if (lateCount) lines.push('', `${lateCount} of these were late papers; they wait for a later \`qx consolidate\`.`);

  // Goals created during this update (open nodes added after the baseline). A
  // raised question a paper stated is an open node too, but it is not a goal, so it
  // is counted on its own line rather than listed here (S6.5).
  const startSet = new Set(update.node_ids_at_start || []);
  const newOpen = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !startSet.has(n.id));
  const goalsCreated = newOpen.filter((n) => n.origin !== 'stated_in_paper');
  const raisedAdded = newOpen.filter((n) => n.origin === 'stated_in_paper');
  lines.push('', `## Goals created (${goalsCreated.length})`);
  for (const g of goalsCreated) lines.push(`- ${g.question}`);
  lines.push('', `Raised questions added: ${raisedAdded.length}`);

  // Did not fit the graph (S4): three lists, this update only. Held answers are
  // not in the export, so they do not appear on the site.
  const held = notFit.heldAnswers || [];
  const raisedNotAdded = notFit.raisedNotAdded || [];
  const flagged = notFit.flaggedAnswers || [];
  lines.push('', `## Did not fit the graph`);
  lines.push('Held answers are kept out of the export, so they will not appear on the site.');
  lines.push('', `### Answers held because no goal covers them (${held.length})`);
  for (const h of held) lines.push(`- **${h.paperTitle}** — ${h.question} — ${h.reason}`);
  lines.push('', `### Raised questions not added (${raisedNotAdded.length})`);
  for (const r of raisedNotAdded) lines.push(`- **${r.paperTitle}** — ${r.question} — ${r.reason}`);
  lines.push('', `### Answers added whose wording still points at their paper (${flagged.length})`);
  for (const f of flagged) lines.push(`- **${f.paperTitle}** — ${f.question}`);

  lines.push('', `## New answers to older questions`);
  lines.push(`- Raised questions that gained an answer: ${matched}`);
  lines.push(`- Disputes and replications linked to the work they name: ${disputesLinked}`);
  lines.push(`- Questions moved beneath a raised question: ${movedQuestions}`);

  // Reader-facing reasons (U5): the wording step runs just before the export, inside
  // this update's limit; if it stopped or some failed, the export still happened
  // without those reasons, and the report says so.
  if (reasons) {
    lines.push('', `## Reasons reworded for readers`);
    lines.push(`- Worded this update: ${reasons.worded || 0}`);
    if (reasons.failed) lines.push(`- Could not be worded (left with no reason): ${reasons.failed}`);
    if (reasons.error) lines.push(`- The wording step failed: ${reasons.error}; run "qx reasons ${graph.run && graph.run.name}" to finish.`);
    if (reasons.stopped) lines.push(`- The wording step stopped at the spending limit; some reasons are not in the export. Run "qx reasons ${graph.run && graph.run.name}" to finish them.`);
  }

  // Phase Y5: a line for each of the three keep-current steps.
  for (const l of keepFieldsReportLines(yResults)) lines.push(l);

  // Phase AB: later work that changes an earlier answer, and the sentences.
  lines.push(...laterWorkReportLines(update.later_work, dir));
  lines.push(...sentencesReportLines(update.sentences, dir, number));

  const deferred = update.deferred_paper_ids || [];
  const failed = update.failed_papers || [];
  lines.push('', `## Deferred and failed`);
  lines.push(`- Deferred to a later update (over the limit): ${deferred.length}`);
  for (const id of deferred) lines.push(`  - ${id}`);
  lines.push(`- Failed this update (retried next time, given up after three): ${failed.length}`);
  for (const f of failed) lines.push(`  - ${f.id} — ${f.step}: ${f.reason}`);

  lines.push('', `## Cost by step`);
  let total = 0;
  for (const [step, cost] of Object.entries(update.cost_by_step || {})) {
    total += cost;
    lines.push(`- ${step}: $${cost.toFixed(4)}`);
  }
  lines.push(`- **total**: $${total.toFixed(4)} (limit $${update.max_cost_usd})`);

  lines.push('', `## What to do next`);
  lines.push(`Import \`orca-import.json\` into Orca through **Import** to publish this update.`);
  lines.push('');
  writeFileAtomic(reportMd, lines.join('\n'));
  return reportMd;
}

// Phase AB2: look for earlier answers that this update's papers change, inside the
// update's limit, and only when the graph has a later_work.json. What was found is kept
// in the record, so the report of an update that was broken off and resumed still names
// it. Papers of earlier updates whose step did not finish are taken along. Never stops
// the update.
async function laterWorkStep({ dir, number, update, addedIds, common, logger }) {
  if (!existsSync(runPaths(dir).laterWork)) {
    update.later_work = { no_file: true, finished: true };
    logger.log('No later_work.json yet; not looking for later work that changes an earlier answer. Run "qx later-work" once to begin.');
    return;
  }
  const record = { examined: 0, keys: [], ...update.later_work, finished: false };
  delete record.error;
  update.later_work = record;
  writeUpdate(dir, update);
  try {
    const earlier = unfinishedBefore(dir, number, 'later_work').flatMap((u) => u.chosen_paper_ids);
    const r = await laterWorkRun({
      ...common,
      paperIds: [...addedIds, ...earlier],
      onSaved: ({ keys, examined }) => {
        record.keys = [...new Set([...record.keys, ...keys])];
        record.examined += examined;
        writeUpdate(dir, update);
      }
    });
    record.finished = !r.stopped && !r.failed;
  } catch (err) {
    logger.error(`The later-work step failed: ${err.message}; the next update tries again.`);
    record.error = err.message;
  }
}

// Phase AB3: the sentences above the sections of "What changed", inside the update's
// limit, for this update and for earlier ones whose step did not finish. Never stops the
// update.
async function sentencesStep({ dir, number, update, common, logger }) {
  update.sentences = { finished: false };
  writeUpdate(dir, update);
  try {
    const r = await sentencesRun({ ...common, updates: [update, ...unfinishedBefore(dir, number, 'sentences')] });
    update.sentences = { finished: !r.stopped && !r.failed };
  } catch (err) {
    logger.error(`The sentences step failed: ${err.message}; the next update tries again.`);
    update.sentences = { finished: false, error: err.message };
  }
}

// qx update <run>: find papers published or indexed since the last run, add only
// those to the graph, and write a new Orca import that keeps every existing id.
// One command, one spending limit, safe to stop and rerun (Phase R).
export async function updateRun({
  dir,
  env = process.env,
  maxCost = null,
  maxPapers = null,
  searchOnly = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  askChoices = null, // the question about changed choices, when it needs another text than `ask`
  askRemoved = interactive ? askOnTerminal : null, // the question when many questions are gone in Orca; null: nobody is there
  // injectables for tests (no real network or model)
  client,
  arxivClient,
  fetchImpl,
  orcaFetchImpl,
  webFetchImpl,
  extractImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const latest = latestUpdate(dir);
  // A consolidation left open must be finished with `qx consolidate` before a new
  // update starts; stop and say so (Phase T1).
  if (latest && latest.status === 'open' && recordType(latest) !== 'update') {
    throw new QxError(
      `Consolidation ${latest.number} is still open; finish it with "qx consolidate" before running "qx update".`
    );
  }
  const resuming = Boolean(latest && latest.status === 'open');

  // Phase AA: build on what people changed in Orca since the last import, before
  // anything else. A confirmed update being resumed keeps the state it began with (the
  // line about the choices says so for both), and --search-only changes no graph.
  let orcaChanges = null;
  if (!searchOnly && !(resuming && latest.confirmed)) {
    const followed = await followOrca({ dir, fetchImpl: orcaFetchImpl, askRemoved, logger });
    if (followed.stopped) return { stopped: true, reason: 'removed-in-orca' };
    orcaChanges = followed.changes;
  }

  // Phase X2: take up the owner's choices from Orca before anything else — before
  // preflight and the search — so changed search phrases, dates, models and group
  // size all take effect this update. A confirmed update being resumed keeps its
  // one set of choices. A network problem never stops the update.
  const choicesResult = await takeUpChoices({
    dir,
    yes,
    interactive,
    ask: askChoices || ask,
    resuming: resuming && Boolean(latest.confirmed),
    fetchImpl: orcaFetchImpl,
    now,
    logger
  });

  const { config, graph } = preflight(dir, env);
  const { usage: usagePath } = runPaths(dir);
  const settings = updateConfig(config);
  const today = localDate(now());

  // Search the configured terms from window.from up to today (R4). Only a
  // *confirmed* resumed update keeps its original search end date and choice; an
  // unconfirmed one searches up to today and chooses again (R12#7).
  const searchEndDate = resuming && latest.confirmed ? latest.search_end_date || today : today;
  await corpusSearch({ dir, client, arxivClient, fetchImpl, env, searchTo: searchEndDate, now, logger });

  if (searchOnly) {
    const pending = readPapers(dir).papers.filter((p) => p.screen === 'pending').length;
    logger.log(`--search-only: ${pending} candidate(s) pending screening. No update opened.`);
    return { searchOnly: true, pendingCandidates: pending };
  }

  // Open (or resume) the update before screening, so screening counts toward the
  // limit and the update is resumable (R2, R3).
  let update;
  let number;
  if (resuming) {
    update = latest;
    number = update.number;
    logger.log(`Resuming update ${number} (${(update.chosen_paper_ids || []).length} chosen paper(s)).`);
  } else {
    number = nextUpdateNumber(dir);
    update = newUpdateRecord({
      number,
      started: now().toISOString(),
      searchEndDate,
      previousExportId: lastCompleteExportId(dir),
      nodeIdsAtStart: activeNodeIds(graph)
    });
    seedSplitExamined(dir, graph); // baseline from the pre-update graph (R7)
    writeUpdate(dir, update);
    logger.log(`Opened update ${number}.`);
  }
  // --max-cost raises or lowers this update's limit, so a limit stop is not a dead end.
  if (maxCost != null) update.max_cost_usd = maxCost;
  else if (update.max_cost_usd == null) update.max_cost_usd = settings.max_cost_usd;
  const effMaxPapers = maxPapers != null ? maxPapers : settings.max_papers;
  // Until confirmed, the search window tracks today (R12#7).
  if (!update.confirmed) update.search_end_date = searchEndDate;
  // Kept in the record, so that the report of an update that was stopped and resumed
  // still names them (X8).
  if (choicesResult.applied.length) update.choices_applied = [...(update.choices_applied || []), ...choicesResult.applied];
  if (orcaChanges) {
    update.from_orca = mergeChanges(update.from_orca, orcaChanges);
    // An update that was never confirmed has added nothing yet, so it begins from here.
    update.node_ids_at_start = activeNodeIds(graph);
  }
  writeUpdate(dir, update);

  const budget = { updateNumber: number, maxCostUsd: update.max_cost_usd };

  // Clean stop at the limit: save the record (open) and tell the user what to do.
  const stopAtLimit = (step) => {
    writeUpdate(dir, update);
    logger.log(`Update ${number} stopped ${stoppedBy(usagePath, number, update.max_cost_usd)}, during "${step}". Re-run "qx update" to resume, or raise --max-cost.`);
    return { stopped: true, number, step };
  };

  try {
    // Screen every pending candidate (counts toward the limit).
    const sr = await corpusScreen({ dir, env, budget, fetchImpl, callModelImpl, now, logger });
    if (sr.stopped) return stopAtLimit('screen');

    // Phase Y1: re-date in-scope papers not yet in the graph whose index date lies
    // later than their arXiv id's month (the conference date), before choosing, so
    // placement sees the corrected date. Free (arXiv API); a network problem never
    // stops the update.
    try {
      const ps = readPapers(dir);
      const inGraph = new Set((graph.papers || []).filter((p) => p.processed).map((p) => p.id));
      const records = ps.papers.filter((p) => p.screen === 'in_scope' && !inGraph.has(p.id));
      // Look papers up through the arXiv client (the same one corpus search uses for
      // arXiv metadata). In a normal run both are absent and arxivRedate builds a
      // real arXiv client; tests inject one of them.
      const rd = await arxivRedate({ records, client: arxivClient || client, fetchImpl, now, logger });
      if (rd.changed.length) {
        writeJsonAtomic(runPaths(dir).papers, ps);
        logger.log(`Redated ${rd.changed.length} in-scope paper(s) from arXiv before choosing.`);
      }
      if (rd.missing.length) logger.log(`arXiv did not answer for ${rd.missing.length} paper(s) during re-dating; left unchanged.`);
    } catch (err) {
      logger.error(`Re-dating from arXiv failed (${err.message}); carrying on.`);
    }

    // Choose in-scope, not-yet-in-graph papers; defer the rest (R4). Only papers
    // with a processed record count as in the graph, so a failed placement is
    // retried (R12#3). The choice is re-made every rerun until it is confirmed
    // (R12#7).
    const papersState = readPapers(dir);
    const graphPaperIds = (graph.papers || []).filter((p) => p.processed).map((p) => p.id);
    const priorNumbers = listUpdateNumbers(dir).filter((n) => n !== number);
    const priorUpdates = priorNumbers.map((n) => readUpdate(dir, n)).filter(Boolean);
    // Deferred papers, the given-up count and failed papers come from earlier
    // records of type `update` only; a consolidation among them chooses no papers
    // and carries none of these (Phase T1).
    const priorUpdateRecords = priorUpdates.filter((u) => recordType(u) === 'update');
    const givenUp = givenUpPaperIds(priorUpdateRecords);
    const lastComplete = [...priorUpdateRecords].reverse().find((u) => u.status === 'complete');
    const previouslyDeferred = lastComplete ? lastComplete.deferred_paper_ids || [] : [];

    let chosen;
    if (update.confirmed && (update.chosen_paper_ids || []).length) {
      chosen = update.chosen_paper_ids;
    } else {
      const picked = choosePapers({ papers: papersState.papers, graphPaperIds, maxPapers: effMaxPapers, previouslyDeferred, givenUp });
      chosen = picked.chosen;
      update.chosen_paper_ids = picked.chosen;
      update.deferred_paper_ids = picked.deferred;
      writeUpdate(dir, update);
      if (picked.skipped && picked.skipped.length) {
        logger.log(`Skipped ${picked.skipped.length} candidate(s) missing a title or a valid date:`);
        for (const s of picked.skipped) logger.log(`  - ${s.id}: ${s.reason}`);
      }
    }

    // Estimate and confirm (R1). The better estimate (Phase Z2) also counts the
    // groups this update will split, from the graph's own finished records.
    const est = estimateUpdate(dir, { graph, config, paperCount: chosen.length, orcaGroups: orcaGroupCount(update) });
    logger.log(
      `Update ${number}: ${chosen.length} paper(s) to add, ${(update.deferred_paper_ids || []).length} deferred. ` +
        `Estimated cost about $${est.dollars.toFixed(2)}` +
        (est.groupsDue ? ` (about $${est.splitDollars.toFixed(2)} of it for ${est.groupsDue} group(s) due to split)` : '') +
        (est.orcaGroups ? ` (about $${est.orcaDollars.toFixed(2)} of it for ${est.orcaGroups} group(s) that people changed in Orca)` : '') +
        `; limit $${update.max_cost_usd}.`
    );

    if (!chosen.length) {
      update.status = 'complete';
      update.finished = now().toISOString();
      update.cost_by_step = costByStep(usagePath, number);
      writeUpdate(dir, update);
      logger.log('No new papers to add. Closed the update; no new export was written.');
      return { number, added: 0, noNewPapers: true };
    }

    if (!yes) {
      if (!interactive) {
        writeUpdate(dir, update);
        logger.log('Not an interactive terminal and --yes was not given; stopping with everything saved.');
        return { stopped: true, number, reason: 'non-interactive' };
      }
      const answer = await ask();
      if (!/^y(es)?$/i.test(String(answer).trim())) {
        writeUpdate(dir, update);
        logger.log('Stopped; everything is saved. Re-run "qx update" to continue.');
        return { stopped: true, number, reason: 'declined' };
      }
    }
    // Confirmed (either `--yes` or an interactive "y"): from here the choice is
    // fixed, so a later rerun resumes it rather than re-choosing (R12#7).
    update.confirmed = true;
    writeUpdate(dir, update);

    const common = { dir, env, budget, fetchImpl, callModelImpl, now, logger };
    // What did not fit the graph this update is recorded here by placement and read
    // back for the report (S4); resumable across a stop.
    const notFitPath = join(updatePaths(dir, number).dir, 'not_fit.json');

    // Fetch, extract, verify and place only the chosen ids (R4, R5).
    await corpusFetch({ dir, client, fetchImpl, webFetchImpl, extractImpl, onlyPaperIds: chosen, now, logger });
    const er = await extractRun({ ...common, onlyPaperIds: chosen });
    if (er.stopped) return stopAtLimit('extract');
    const vr = await verifyRun({ ...common, onlyPaperIds: chosen });
    if (vr.stopped) return stopAtLimit('verify');

    const n1 = await notesRun(common);
    if (n1.stopped) return stopAtLimit('notes');
    const pr = await placeRun({ ...common, onlyPaperIds: chosen, notFitPath });
    if (pr.stopped) return stopAtLimit('place');
    const n2 = await notesRun(common);
    if (n2.stopped) return stopAtLimit('notes');

    // New answers to old questions (R8). Pass every node added this update — new
    // closed questions (candidate restriction for old raised questions) AND new
    // raised questions, so a question raised in this update is matched against all
    // candidates, not only this update's answers (R12#5).
    const afterPlace = readGraph(dir);
    const startSet = new Set(update.node_ids_at_start || []);
    const newNodeIds = afterPlace.nodes
      .filter((n) => n.status === 'active' && !startSet.has(n.id))
      .map((n) => n.id);
    // match_done.json says which earlier questions were compared with this update's
    // new ones. When a paper is placed only on a rerun, there are new ones they were
    // never compared with, so the list starts over.
    const matchDonePath = join(updatePaths(dir, number).dir, 'match_done.json');
    const comparedWith = new Set(update.matched_node_ids || []);
    if (newNodeIds.some((id) => !comparedWith.has(id))) {
      if (existsSync(matchDonePath)) unlinkSync(matchDonePath);
      update.matched_node_ids = newNodeIds;
      writeUpdate(dir, update);
    }
    const mr = await matchRun({ ...common, donePath: matchDonePath, newNodeIds });
    if (mr.stopped) return stopAtLimit('match');
    const lr = await linkNamedRun({ ...common, donePath: join(updatePaths(dir, number).dir, 'link_named_done.json'), updatePaperIds: chosen });
    if (lr.stopped) return stopAtLimit('link-named');
    const n3 = await notesRun(common);
    if (n3.stopped) return stopAtLimit('notes');

    // Split only goals that grew enough (R7).
    const spr = await splitRun({ ...common, inUpdate: true });
    if (spr.stopped) return stopAtLimit('split');
    const n4 = await notesRun(common);
    if (n4.stopped) return stopAtLimit('notes');

    // Record which chosen papers failed (retried next update; given up after three).
    const finalGraph = readGraph(dir);
    const placedOk = new Set(finalGraph.papers.filter((p) => p.processed).map((p) => p.id));
    const papersNow = readPapers(dir).papers;
    const papersById = new Map(papersNow.map((p) => [p.id, p]));
    const failed = [];
    for (const id of chosen) {
      if (placedOk.has(id)) continue;
      const pj = papersById.get(id) || {};
      const gp = finalGraph.papers.find((p) => p.id === id);
      const reason = gp && gp.place_error ? gp.place_error : pj.extract_error || pj.fetch_error || 'not placed (fetch, extract or verify did not complete)';
      const step = gp && gp.place_error ? 'place' : pj.extract_error ? 'extract' : 'fetch/verify';
      failed.push({ id, step, reason });
    }
    update.failed_papers = failed;
    const addedIds = chosen.filter((id) => placedOk.has(id));
    update.counts = { added: addedIds.length, deferred: (update.deferred_paper_ids || []).length, failed: failed.length };
    update.cost_by_step = costByStep(usagePath, number);

    // Phase Y5: keep the new fields current for what this update touched, each
    // inside the update's own spending limit, before the reasons and the export. A
    // failure or a limit in any of these does not stop the update — the export is
    // written with what there is, and the report says what is missing. A resumed
    // update repeats nothing already done.
    const yResults = await keepFieldsCurrent({
      dir, env, budget, number, usagePath, config, addedIds,
      fetchImpl, webFetchImpl, callModelImpl, now, logger, runName: finalGraph.run && finalGraph.run.name
    });
    update.y_results = yResults;
    update.cost_by_step = costByStep(usagePath, number);
    writeUpdate(dir, update);

    // Word the reader-facing reasons for what this update moved or grouped, inside
    // this update's spending limit, just before the export (U5). A failure or a
    // limit stop here does not stop the update: the export still happens without the
    // missing reasons, and the report says so. Resuming repeats no finished call.
    let reasonsResult;
    try {
      reasonsResult = await reasonsRun({ ...common, yes: true });
    } catch (err) {
      logger.error(`The wording step failed: ${err.message}; run "qx reasons ${finalGraph.run && finalGraph.run.name}" to finish.`);
      reasonsResult = { worded: 0, failed: 0, error: err.message };
    }

    // Phase AB: what the new papers change about earlier answers, then the sentences for
    // "What changed". Last, so that a limit takes these before anything else.
    await laterWorkStep({ dir, number, update, addedIds, common, logger });
    await sentencesStep({ dir, number, update, common, logger });

    // Report. What did not fit the graph this update (S4), read from placement's
    // record.
    const notFit = readNotFit(notFitPath);
    update.cost_by_step = costByStep(usagePath, number);
    writeUpdateReport(dir, number, {
      update,
      graph: finalGraph,
      papersById,
      addedIds,
      matched: mr.matched || 0,
      disputesLinked: lr.accepted || 0,
      movedQuestions: mr.accepted || 0,
      notFit,
      reasons: reasonsResult,
      choicesApplied: update.choices_applied || [],
      yResults
    });

    // Export, chaining the version id (R9).
    const exportId = randomUUID();
    exportOrca({
      dir,
      now: now(),
      sourceFields: { export_id: exportId, previous_export_id: update.previous_export_id ?? null, update_number: number },
      logger
    });
    update.export_id = exportId;
    update.status = 'complete';
    update.finished = now().toISOString();
    writeUpdate(dir, update);

    const heldCount = (notFit.heldAnswers || []).length;
    logger.log(
      `Update ${number} complete: added ${addedIds.length}, deferred ${(update.deferred_paper_ids || []).length}, failed ${failed.length}, ` +
        `held (no goal covers them) ${heldCount}.`
    );
    return { number, added: addedIds.length, deferred: (update.deferred_paper_ids || []).length, failed: failed.length, held: heldCount, exportId };
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeUpdate(dir, update);
      logger.error(err.message);
      logger.log(`Update ${number} stopped ${stoppedBy(usagePath, number, update.max_cost_usd)}. Re-run "qx update" to resume, or raise --max-cost.`);
      return { stopped: true, number };
    }
    throw err;
  }
}
