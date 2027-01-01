import { existsSync } from 'node:fs';
import { readConfig, readGraph, readNotes, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, isGap, depthOf, answeredInOrca, gapAuthor } from './graph.js';
import { QxError } from './errors.js';

// The `notes` config with its defaults applied, so a run whose config omits the
// object still works (SPEC.md "Corpus definition > Notes"). `refresh_every_papers`
// is how often goal notes are refreshed during placement; `surprise_threshold` is
// how much accumulated surprise flags a goal for restructuring.
export function notesConfig(config) {
  const n = (config && config.notes) || {};
  const refresh = Number.isInteger(n.refresh_every_papers) && n.refresh_every_papers >= 1 ? n.refresh_every_papers : 25;
  const threshold = Number.isInteger(n.surprise_threshold) && n.surprise_threshold >= 1 ? n.surprise_threshold : 3;
  return { refresh_every_papers: refresh, surprise_threshold: threshold };
}

// The active child ids of a goal, sorted, so a note can tell when the children
// changed since it was written.
export function childIdsOf(graph, goalId) {
  return childrenOf(graph, goalId)
    .map((n) => n.id)
    .sort();
}

const sameIds = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);

// A childless AI-written (generated) gap is not evidence: adding one under a goal
// does not make its note out of date (R12#6). A gap stated in a paper still counts.
function isChildlessGeneratedGap(graph, node) {
  return Boolean(node && node.kind === 'open' && node.origin === 'generated' && childrenOf(graph, node.id).length === 0);
}

// Does the goal's note need refreshing? True when there is no note, when the note
// is explicitly marked `needs_refresh` (surprise flowed up to it, E3), or when the
// goal's children changed — ignoring childless generated gaps on both sides of the
// comparison (R12#6).
export function noteIsStale(graph, note, goalId) {
  if (!note || !note.updated) return true;
  if (note.needs_refresh) return true;
  const prev = ((note.updated.child_ids || []).filter((id) => !isChildlessGeneratedGap(graph, getNode(graph, id)))).sort();
  const cur = childrenOf(graph, goalId)
    .filter((n) => !isChildlessGeneratedGap(graph, n))
    .map((n) => n.id)
    .sort();
  return !sameIds(prev, cur);
}

// The paper ids behind a child: a closed question's answer papers, or, for a
// child goal, every paper under its subtree. Recorded with a surprise so the
// report can show which papers produced it (SPEC.md "Prediction and surprise").
function papersBehind(graph, node, seen = new Set()) {
  if (seen.has(node.id)) return [];
  seen.add(node.id);
  if (node.kind === 'closed') return [...new Set((node.answers || []).map((a) => a.paper_id))];
  const ids = new Set();
  for (const k of childrenOf(graph, node.id)) for (const p of papersBehind(graph, k, seen)) ids.add(p);
  return [...ids];
}

// Which children the note should check (SPEC.md "Prediction and surprise >
// Check"; F4): new **closed** children (ids not in the previous note's
// `updated.child_ids`), and child **goals** whose own note has changed since this
// goal last saw it (`child_goal_revisions`). **Gap children are never marked or
// checked** — they state what authors or the tool expect, not evidence. Returns
// id -> tag. A goal's first note (no previous note) checks nothing.
export function markedChildren(graph, goal, prevNote, notes) {
  const marked = new Map();
  if (!prevNote) return marked;
  const prevChildIds = new Set((prevNote.updated && prevNote.updated.child_ids) || []);
  const prevRevs = prevNote.child_goal_revisions || {};
  for (const k of childrenOf(graph, goal.id)) {
    if (k.kind === 'closed') {
      if (!prevChildIds.has(k.id)) marked.set(k.id, 'NEW');
      continue;
    }
    // A child goal (non-gap open node): marked when its revision has moved since
    // this goal last saw it (a new child goal with a note counts as changed from
    // revision 0). Gap children fall through and are never marked.
    if (k.kind === 'open' && !isGap(graph, k)) {
      const current = (notes[k.id] && notes[k.id].revision) || 0;
      const seen = prevRevs[k.id] || 0;
      if (current !== seen) marked.set(k.id, 'CHANGED');
    }
  }
  return marked;
}

// The current revision recorded for each of a goal's child goals, so the next
// refresh can tell which child goals have changed since (E3).
function childGoalRevisions(graph, goal, notes) {
  const revs = {};
  for (const k of childrenOf(graph, goal.id)) {
    if (k.kind === 'open' && !isGap(graph, k)) revs[k.id] = (notes[k.id] && notes[k.id].revision) || 0;
  }
  return revs;
}

// Context for the notes model: the goal, its ideal, its parent, its children with
// answer types, relations and dates (marked [NEW] or [CHANGED] where a check is
// due), child goals with their aspects and recent surprises, the goal's source for
// a first note, and the previous note.
function buildNoteContext(graph, goal, prevNote, marked, notes) {
  const paperDate = (paperId) => {
    const p = graph.papers.find((x) => x.id === paperId);
    return p && p.published ? String(p.published).slice(0, 10) : 'n/d';
  };
  const lines = [`goal (${goal.id}): ${goal.question}${answeredInOrca(goal)}`];
  if (goal.ideal) lines.push(`ideal: ${goal.ideal}`);
  const parent = goal.parent_ids[0] ? getNode(graph, goal.parent_ids[0]) : null;
  if (parent) lines.push(`its parent (${parent.id}): ${parent.question}`);
  const kids = childrenOf(graph, goal.id);
  if (kids.length) {
    lines.push('children:');
    for (const k of kids) {
      const tag = marked.has(k.id) ? ` [${marked.get(k.id)}]` : '';
      if (k.kind === 'closed') {
        const types = (k.answers || []).map((a) => a.answer_type).join(', ');
        const date = (k.answers || []).map((a) => paperDate(a.paper_id)).sort()[0] || 'n/d';
        lines.push(`  - (${k.id})${tag} ${k.question}${answeredInOrca(k)} [answers: ${types}; earliest: ${date}]${k.relation ? ` — relation: ${k.relation}` : ''}`);
      } else if (isGap(graph, k)) {
        lines.push(`  - (${k.id})${tag} [gap, ${gapAuthor(k)}] ${k.question}${answeredInOrca(k)}${k.depends_on ? ` (depends on: ${k.depends_on})` : ''}`);
      } else {
        // A child goal: show its own note's aspects and its surprises since this
        // goal last saw it, so the parent can classify a changed child goal.
        lines.push(`  - (${k.id})${tag} [open goal] ${k.question}${answeredInOrca(k)}`);
        const childNote = notes[k.id];
        if (childNote) {
          const aspectNames = (childNote.aspects || []).map((a) => a.aspect).join('; ');
          if (aspectNames) lines.push(`      child goal's aspects: ${aspectNames}`);
          const seenRev = (prevNote && prevNote.child_goal_revisions && prevNote.child_goal_revisions[k.id]) || 0;
          // The surprises since the parent last refreshed (new aspects and
          // conflicts; new routes are recorded but are not surprises, SPEC v0.10).
          const since = surprisesSinceRestructure(childNote);
          if (childNote.revision !== seenRev && since.length) {
            lines.push('      child goal recent surprises:');
            for (const s of since) lines.push(`        - ${s.outcome} on ${s.aspect}: ${s.reason}`);
          }
        }
      }
    }
  } else {
    lines.push('children: none yet.');
    // A first note for a childless goal is written from its question, its ideal
    // and its source — for a seeded goal, the seed review's title and section, so
    // the review's own account becomes the graph's first expectation.
    const sr = graph.run && graph.run.seed_review;
    for (const s of goal.sources || []) {
      const title = sr && s.source_id === sr.id ? sr.title : s.source_id;
      lines.push(`source: ${title} — ${s.anchor}`);
    }
  }
  if (marked.size) {
    lines.push(`\nmarked children to check (against the previous note): ${[...marked.keys()].join(', ')}`);
  } else {
    lines.push('\nno marked children: check nothing (first note, or no change).');
  }
  if (prevNote) {
    lines.push('\nprevious note:');
    lines.push(JSON.stringify({ ideal: prevNote.ideal, aspects: prevNote.aspects, thread: prevNote.thread, disputes: prevNote.disputes, dependencies: prevNote.dependencies }, null, 2));
  } else {
    lines.push('\nprevious note: none (write the first one).');
  }
  return lines.join('\n');
}

// A short human-readable summary of a note, for the place/gap/restructure/review
// prompts that reread it.
export function noteSummary(note) {
  if (!note) return '';
  const parts = [];
  if (note.ideal) parts.push(`ideal: ${note.ideal}`);
  if (Array.isArray(note.aspects) && note.aspects.length) {
    parts.push(
      'aspects (provisional): ' +
        note.aspects.map((a) => `${a.aspect}${a.children && a.children.length ? ` [${a.children.join(', ')}]` : ''}`).join('; ')
    );
  }
  if (note.thread) parts.push(`thread: ${note.thread}`);
  if (note.disputes) parts.push(`disputes: ${note.disputes}`);
  if (note.dependencies) parts.push(`dependencies: ${note.dependencies}`);
  return parts.join('\n');
}

// Every non-expected, non-unchecked outcome is recorded in the note's surprises
// list. But only `new_aspect` and `conflict` *count* as surprise — toward the
// surprise load, in marking a parent for refresh, in restructure ordering and in
// the report (SPEC.md v0.10 "Prediction and surprise"). `new_route` is recorded
// and adds its route to the note, but almost every paper brings a new route, so
// counting routes would flag most of the field.
const RECORDED_OUTCOMES = new Set(['new_route', 'new_aspect', 'conflict']);
const COUNTED_SURPRISES = new Set(['new_aspect', 'conflict']);
const emptyCounts = () => ({ expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 });
const aspectNameSet = (note) => new Set(((note && note.aspects) || []).map((a) => a.aspect));
const setsEqual = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

// The counted surprises (new aspects and conflicts) since a goal was last
// restructured: the tail of the note's cumulative list of counted surprises, of
// length `surprise_load`. New routes in the list are skipped (SPEC.md v0.10).
export function surprisesSinceRestructure(note) {
  if (!note) return [];
  const load = note.surprise_load || 0;
  if (!load) return [];
  // Late children's surprises are recorded but never counted toward the load
  // (SPEC.md v0.11 "Late papers"), so exclude them here too.
  const counted = (note.surprises || []).filter((s) => COUNTED_SURPRISES.has(s.outcome) && !s.late);
  return counted.slice(-load);
}

// A child closed question is late when every paper behind its answers is marked
// `late` in graph.papers (SPEC.md v0.11 "Late papers"). Its check outcome is
// recorded but does not count toward surprise. Child goals are never late.
function isLateChild(graph, node) {
  if (!node || node.kind !== 'closed') return false;
  const paperIds = papersBehind(graph, node);
  if (!paperIds.length) return false;
  const isLatePaper = (pid) => {
    const p = (graph.papers || []).find((x) => x.id === pid);
    return Boolean(p && p.late);
  };
  return paperIds.every(isLatePaper);
}

// Build the stored note for one goal from the model's response and the previous
// note: fold in the checks (counting outcomes, recording surprises), bump the
// revision, carry the cumulative counts and surprise load, and record the child
// goal revisions. Returns { note, recordedSurprise, aspectsChanged }.
function buildStoredNote(graph, goal, prevNote, marked, record, now, notes, logger) {
  const date = now().toISOString().slice(0, 10);
  const returned = new Map();
  for (const c of record.checks || []) {
    if (!marked.has(c.child)) {
      logger.error(`Notes ${goal.id}: check for unmarked child ${c.child} ignored.`);
      continue;
    }
    returned.set(c.child, c);
  }

  const counts = { ...emptyCounts(), ...(prevNote && prevNote.check_counts) };
  // Late children are counted separately (SPEC.md v0.11 "Late papers"): their
  // outcomes go in `check_counts_late`, their surprises carry `late: true`, and
  // they never add to the surprise load or flag the parent.
  const countsLate = { ...emptyCounts(), ...(prevNote && prevNote.check_counts_late) };
  const surprises = [...((prevNote && prevNote.surprises) || [])];
  // Counted surprises (new aspects and conflicts) recorded this refresh. A new
  // route is recorded in the list and its count, but does not count as surprise.
  // A late child never contributes here.
  let countedThisRefresh = 0;
  for (const childId of marked.keys()) {
    const child = getNode(graph, childId);
    const late = isLateChild(graph, child);
    const bucket = late ? countsLate : counts;
    const check = returned.get(childId);
    if (!check) {
      bucket.unchecked += 1;
      logger.error(`Notes ${goal.id}: marked child ${childId} got no check; counted as unchecked.`);
      continue;
    }
    if (check.outcome === 'expected') {
      bucket.expected += 1;
      continue;
    }
    if (RECORDED_OUTCOMES.has(check.outcome)) {
      bucket[check.outcome] += 1;
      if (!late && COUNTED_SURPRISES.has(check.outcome)) countedThisRefresh += 1;
      const entry = {
        child: childId,
        outcome: check.outcome,
        aspect: check.aspect || '',
        reason: check.reason || '',
        paper_ids: child ? papersBehind(graph, child) : [],
        date
      };
      if (late) entry.late = true;
      surprises.push(entry);
    }
  }

  // Surprise flows up only for counted surprises (SPEC.md v0.10 "Surprise flows up").
  const recordedSurprise = countedThisRefresh > 0;
  const surpriseLoad = ((prevNote && prevNote.surprise_load) || 0) + countedThisRefresh;
  const aspectsChanged = Boolean(prevNote) && !setsEqual(aspectNameSet(prevNote), aspectNameSet(record));
  const currentChildIds = childIdsOf(graph, goal.id);

  const note = {
    ideal: record.ideal,
    aspects: record.aspects || [],
    thread: record.thread || '',
    disputes: record.disputes || '',
    dependencies: record.dependencies || '',
    revision: ((prevNote && prevNote.revision) || 0) + 1,
    surprises,
    check_counts: counts,
    check_counts_late: countsLate,
    surprise_load: surpriseLoad,
    needs_refresh: false,
    child_goal_revisions: childGoalRevisions(graph, goal, notes),
    sources: goal.sources || [],
    updated: { date, child_ids: currentChildIds, children_covered: currentChildIds.length }
  };
  return { note, recordedSurprise, aspectsChanged };
}

// qx notes: refresh the note of every active open question whose children changed
// (or whose note was flagged by surprise flowing up), deepest goals first, so a
// parent sees its child goals' new aspects in the same pass (SPEC.md "Prediction
// and surprise"). Uses the place model.
export async function notesRun({ dir, env = process.env, budget, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { notes: notesPath, usage: usagePath } = runPaths(dir);
  const notes = readNotes(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const { text: template } = loadPromptByName('notes');
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);

  const goals = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n));

  let refreshed = 0;
  const everStale = new Set();
  const processed = new Set();
  try {
    // Process stale goals deepest-first, re-collecting as we go: a parent marked
    // by a child's surprise is refreshed in this same pass, after the child.
    for (;;) {
      const stale = goals.filter((g) => !processed.has(g.id) && noteIsStale(graph, notes[g.id], g.id));
      if (!stale.length) break;
      stale.sort((a, b) => depthOf(graph, b) - depthOf(graph, a) || a.id.localeCompare(b.id));
      const goal = stale[0];
      processed.add(goal.id);
      everStale.add(goal.id);

      const prevNote = notes[goal.id];
      const marked = markedChildren(graph, goal, prevNote, notes);
      const prompt = fillPlaceholders(template, { CONTEXT: buildNoteContext(graph, goal, prevNote, marked, notes) });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'notes',
        id: goal.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'notes'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Note refresh for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
        continue;
      }
      const { note, recordedSurprise, aspectsChanged } = buildStoredNote(graph, goal, prevNote, marked, result.record, now, notes, logger);
      notes[goal.id] = note;
      refreshed += 1;

      // Surprise flows up: a refresh that recorded a surprise, or changed its set
      // of aspect names, marks each parent goal's note for refresh (it never
      // creates a note — a goal without one is stale anyway).
      if (recordedSurprise || aspectsChanged) {
        for (const pid of goal.parent_ids) {
          const parent = getNode(graph, pid);
          if (parent && parent.kind === 'open' && !isGap(graph, parent) && notes[pid]) notes[pid].needs_refresh = true;
        }
      }
      writeJsonAtomic(notesPath, notes);
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(notesPath, notes);
      logger.error(err.message);
      return { stopped: true, refreshed, skipped: goals.length - everStale.size };
    }
    throw err;
  }

  const skipped = goals.length - everStale.size;
  writeJsonAtomic(notesPath, notes);
  logger.log(`Notes: refreshed ${refreshed}, ${skipped} unchanged.`);
  return { stopped: false, refreshed, skipped };
}

// Consolidation step 1 (SPEC.md v0.15 "Late papers > Consolidation"; Phase T3.1):
// rewrite each touched goal's note as a **first note** — no previous note in the
// context, nothing marked, nothing checked — while keeping the goal's accumulated
// `surprises`, `surprise_load`, `check_counts` and `check_counts_late`, and raising
// its revision. Goals are rewritten deepest first. Resumable via `donePath`, so a
// rerun after a budget stop repeats no call. Uses the place model, like `notesRun`.
export async function consolidateNotesRun({ dir, env = process.env, budget, goalIds = [], donePath = null, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { notes: notesPath, usage: usagePath } = runPaths(dir);
  const notes = readNotes(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const { text: template } = loadPromptByName('notes');
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);

  const done = new Set(donePath && existsSync(donePath) ? (Array.isArray(readJson(donePath)) ? readJson(donePath) : []) : []);
  const persistDone = () => { if (donePath) writeJsonAtomic(donePath, [...done]); };

  // Only active, non-gap open goals from the given list, not already done; deepest
  // first so a parent is rewritten after its child goals.
  const goals = (goalIds || [])
    .map((id) => getNode(graph, id))
    .filter((n) => n && n.status === 'active' && n.kind === 'open' && !isGap(graph, n) && !done.has(n.id))
    .sort((a, b) => depthOf(graph, b) - depthOf(graph, a) || a.id.localeCompare(b.id));

  const date = now().toISOString().slice(0, 10);
  let refreshed = 0;
  try {
    for (const goal of goals) {
      // A first-note context: no previous note, nothing marked (an empty check set).
      const prompt = fillPlaceholders(template, { CONTEXT: buildNoteContext(graph, goal, null, new Map(), notes) });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'notes',
        id: goal.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'notes'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        // Leave it undone so a rerun retries it; the consolidation still proceeds.
        logger.error(`Consolidation first-note for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
        continue;
      }
      const record = result.record;
      const prev = notes[goal.id] || {};
      const currentChildIds = childIdsOf(graph, goal.id);
      notes[goal.id] = {
        ideal: record.ideal,
        aspects: record.aspects || [],
        thread: record.thread || '',
        disputes: record.disputes || '',
        dependencies: record.dependencies || '',
        revision: (prev.revision || 0) + 1,
        surprises: prev.surprises || [],
        check_counts: prev.check_counts || emptyCounts(),
        check_counts_late: prev.check_counts_late || emptyCounts(),
        surprise_load: prev.surprise_load || 0,
        needs_refresh: false,
        child_goal_revisions: childGoalRevisions(graph, goal, notes),
        sources: goal.sources || [],
        updated: { date, child_ids: currentChildIds, children_covered: currentChildIds.length }
      };
      refreshed += 1;
      done.add(goal.id);
      writeJsonAtomic(notesPath, notes);
      persistDone();
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(notesPath, notes);
      persistDone();
      logger.error(err.message);
      return { stopped: true, refreshed };
    }
    throw err;
  }

  writeJsonAtomic(notesPath, notes);
  persistDone();
  logger.log(`Consolidation notes: rewrote ${refreshed} touched goal note(s) as first notes.`);
  return { stopped: false, refreshed };
}
