import { readConfig, readGraph, readNotes, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, isGap } from './graph.js';
import { QxError } from './errors.js';

// The active child ids of a goal, sorted, so a note can tell when the children
// changed since it was written.
export function childIdsOf(graph, goalId) {
  return childrenOf(graph, goalId)
    .map((n) => n.id)
    .sort();
}

const sameIds = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);

// Does the goal's note need refreshing? True when there is no note, or the child
// ids it covered differ from the goal's current children.
export function noteIsStale(note, currentChildIds) {
  if (!note || !note.updated) return true;
  return !sameIds(note.updated.child_ids || [], currentChildIds);
}

// Context for the notes model: the goal, its ideal, its parent, its children with
// answer types, relations and dates, the gaps already there, and the previous note.
function buildNoteContext(graph, goal, prevNote) {
  const paperDate = (paperId) => {
    const p = graph.papers.find((x) => x.id === paperId);
    return p && p.published ? String(p.published).slice(0, 10) : 'n/d';
  };
  const lines = [`goal (${goal.id}): ${goal.question}`];
  if (goal.ideal) lines.push(`ideal: ${goal.ideal}`);
  const parent = goal.parent_ids[0] ? getNode(graph, goal.parent_ids[0]) : null;
  if (parent) lines.push(`its parent (${parent.id}): ${parent.question}`);
  const kids = childrenOf(graph, goal.id);
  if (kids.length) {
    lines.push('children:');
    for (const k of kids) {
      if (k.kind === 'closed') {
        const types = (k.answers || []).map((a) => a.answer_type).join(', ');
        const date = (k.answers || []).map((a) => paperDate(a.paper_id)).sort()[0] || 'n/d';
        lines.push(`  - (${k.id}) ${k.question} [answers: ${types}; earliest: ${date}]${k.relation ? ` — relation: ${k.relation}` : ''}`);
      } else if (isGap(graph, k)) {
        const tag = k.origin === 'stated_in_paper' ? 'gap, stated' : 'gap, generated';
        lines.push(`  - (${k.id}) [${tag}] ${k.question}${k.depends_on ? ` (depends on: ${k.depends_on})` : ''}`);
      } else {
        lines.push(`  - (${k.id}) [open goal] ${k.question}`);
      }
    }
  } else {
    lines.push('children: none yet.');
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

// qx notes: refresh the note of every active open question whose children changed
// since its note was written (SPEC.md "Goal notes"). Uses the place model.
export async function notesRun({ dir, env = process.env, fetchImpl, callModelImpl, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { notes: notesPath, usage: usagePath } = runPaths(dir);
  const notes = readNotes(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const { text: template } = loadPromptByName('notes');

  const goals = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && !isGap(graph, n));

  let refreshed = 0;
  let skipped = 0;
  try {
    for (const goal of goals) {
      const currentChildIds = childIdsOf(graph, goal.id);
      if (!noteIsStale(notes[goal.id], currentChildIds)) {
        skipped += 1;
        continue;
      }
      const prompt = fillPlaceholders(template, { CONTEXT: buildNoteContext(graph, goal, notes[goal.id]) });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'notes',
        id: goal.id,
        maxCostUsd: config.budgets.max_cost_usd,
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
      notes[goal.id] = {
        ...result.record,
        sources: goal.sources || [],
        updated: { date: now().toISOString().slice(0, 10), child_ids: currentChildIds, children_covered: currentChildIds.length }
      };
      refreshed += 1;
      writeJsonAtomic(notesPath, notes);
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(notesPath, notes);
      logger.error(err.message);
      return { stopped: true, refreshed, skipped };
    }
    throw err;
  }

  writeJsonAtomic(notesPath, notes);
  logger.log(`Notes: refreshed ${refreshed}, ${skipped} unchanged.`);
  return { stopped: false, refreshed, skipped };
}
