import { existsSync } from 'node:fs';
import { readConfig, readPapers, readGraph, readNotes, readStage1, runPaths } from './runs.js';
import { writeFileAtomic } from './atomic.js';
import { readUsageLines } from './usage.js';
import { readJson } from './paths.js';
import { childrenOf, isGap, depthOf, getNode, placementOrder } from './graph.js';
import { QxError } from './errors.js';

// qx retro: a read-only look back over a finished run. It measures how well the
// extractor's placement and prediction decisions held up as later papers
// arrived, so the extractor can be tuned. It makes no model or network calls and
// writes only runs/<run>/retro.md and runs/<run>/retro.json.
//
// Placement order. Papers were placed in publication order, node ids (c#, o#)
// increase in creation order, and graph.history is in order. Those three facts
// are used to tell, for any node, which papers had been placed before it was
// created. One limit is stated throughout and in the report: a `move` history
// entry (used by the match step) does not record a node's previous parent, so a
// matched closed question's pre-match placement cannot be recovered exactly.

// ---- small shared helpers ------------------------------------------------

// The 'YYYY-MM' month of a publication date, or null when unparseable.
function monthOf(published) {
  const m = /^(\d{4})-(\d{2})/.exec(String(published || ''));
  return m ? `${m[1]}-${m[2]}` : null;
}

// A half-year bucket label for a 'YYYY-MM' month, e.g. "2025-H1".
function halfYearOf(month) {
  if (!month) return null;
  const [y, m] = month.split('-').map(Number);
  return `${y}-H${m <= 6 ? 1 : 2}`;
}

// Whole months from one 'YYYY-MM' to another.
function monthsBetween(fromMonth, toMonth) {
  const [y1, m1] = fromMonth.split('-').map(Number);
  const [y2, m2] = toMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const CREATION_ACTIONS = new Set(['add_open', 'add_closed', 'add_gap', 'insert_intermediate']);

// The set of active closed node ids anywhere beneath an open node (walking open
// children), and the set of paper ids behind them.
function closedDescendants(graph, rootId, seen = new Set(), out = new Set()) {
  if (seen.has(rootId)) return out;
  seen.add(rootId);
  for (const k of childrenOf(graph, rootId)) {
    if (k.kind === 'closed') out.add(k.id);
    else closedDescendants(graph, k.id, seen, out);
  }
  return out;
}

function paperIdsUnder(graph, rootId) {
  const papers = new Set();
  for (const id of closedDescendants(graph, rootId)) {
    const node = getNode(graph, id);
    for (const a of (node && node.answers) || []) papers.add(a.paper_id);
  }
  return papers;
}

// ---- the report ----------------------------------------------------------

export function computeRetro(dir) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet; nothing to look back over.');
  const papersState = readPapers(dir);
  const notes = readNotes(dir);
  const { usage: usagePath, dir: runDir } = runPaths(dir);

  // Paper id -> { title, published, month }. papers.json is authoritative, with
  // the graph's own paper records as a fallback.
  const paperInfo = new Map();
  for (const p of papersState.papers) paperInfo.set(p.id, { title: p.title, published: p.published, month: monthOf(p.published) });
  for (const p of graph.papers) if (!paperInfo.has(p.id)) paperInfo.set(p.id, { title: p.title, published: p.published, month: monthOf(p.published) });
  const dateOf = (pid) => (paperInfo.get(pid) || {}).month || null;

  // Placement order: the recorded order (`placed_seq`) when the graph has it,
  // else publication date then id (SPEC.md v0.11 "Late papers > Recording order"
  // and "Looking back"). Each paper's rank is its position in that order. A
  // pre-v0.11 graph has no positions, so this is the publication-date sort it was.
  const placedById = new Map(graph.papers.filter((p) => p.processed).map((p) => [p.id, p]));
  const placementOrderPapers = placementOrder(graph).map((id) => placedById.get(id)).filter(Boolean);
  const paperRank = new Map();
  placementOrderPapers.forEach((p, i) => paperRank.set(p.id, i));
  const rankOf = (pid) => (paperRank.has(pid) ? paperRank.get(pid) : Infinity);
  const lateCount = placementOrderPapers.filter((p) => p.late).length;

  // The run's effective "now": the latest publication month among placed papers.
  // A raising paper is "old enough" to have had six months to be taken up when
  // this is at least six months after it.
  const refMonth = placementOrderPapers
    .map((p) => monthOf(p.published))
    .filter(Boolean)
    .sort()
    .slice(-1)[0] || null;

  // Creation index of each node: the first history entry that created it
  // (node_ids[0] on a creation action). graph.history is in order.
  const creationIndex = new Map();
  graph.history.forEach((h, i) => {
    if (CREATION_ACTIONS.has(h.action)) {
      const id = h.node_ids[0];
      if (!creationIndex.has(id)) creationIndex.set(id, i);
    }
  });

  const active = graph.nodes.filter((n) => n.status === 'active');
  const opens = active.filter((n) => n.kind === 'open');

  const sections = {};
  sections.surprise_calibration = surpriseCalibration(notes, dateOf, graph);
  sections.placement_and_raised = placementAndRaised(graph, notes, creationIndex, dateOf);
  sections.raised_take_up = raisedTakeUp(graph, dir, paperInfo, dateOf, refMonth);
  sections.goal_growth = goalGrowth(graph, creationIndex, paperRank, rankOf);
  sections.shared_questions = sharedQuestions(graph, dir, dateOf);
  sections.tag_audit = tagAudit(runDir);
  sections.cost = costReport(usagePath, placementOrderPapers);

  return {
    run: graph.run,
    config_name: config.name,
    generated_from: {
      nodes: graph.nodes.length,
      history: graph.history.length,
      placed_papers: placementOrderPapers.length,
      late_papers: lateCount,
      notes: Object.keys(notes).length
    },
    sections
  };
}

// Section 1. Surprise calibration (SPEC.md "Prediction and surprise").
function surpriseCalibration(notes, dateOf, graph) {
  const ids = Object.keys(notes);

  // Overall outcome counts, summed over every goal's cumulative check_counts.
  const overall = { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 };
  for (const id of ids) {
    const cc = notes[id].check_counts || {};
    for (const k of Object.keys(overall)) overall[k] += cc[k] || 0;
  }
  const overallTotal = Object.values(overall).reduce((a, b) => a + b, 0);
  const shares = {};
  for (const k of Object.keys(overall)) shares[k] = overallTotal ? overall[k] / overallTotal : 0;

  // By half-year of the paper date behind each recorded surprise. Only the three
  // surprise outcomes carry paper ids in the note; `expected` checks are not
  // stored individually, so this table covers the recorded surprises only.
  // Late children's outcomes are kept out of surprise calibration (SPEC.md v0.11
  // "Late papers > Looking back"): their check counts live in `check_counts_late`
  // (already excluded above) and their surprise entries carry `late: true`.
  const byHalf = {};
  for (const id of ids) {
    for (const s of (notes[id].surprises || []).filter((x) => !x.late)) {
      const month = dateOf((s.paper_ids || [])[0]);
      const half = halfYearOf(month) || 'undated';
      const row = byHalf[half] || (byHalf[half] = { new_route: 0, new_aspect: 0, conflict: 0 });
      if (row[s.outcome] !== undefined) row[s.outcome] += 1;
    }
  }

  // The 15 goals with the most checks, each with its outcome breakdown.
  const perGoal = ids
    .map((id) => {
      const cc = notes[id].check_counts || {};
      const total = (cc.expected || 0) + (cc.new_route || 0) + (cc.new_aspect || 0) + (cc.conflict || 0) + (cc.unchecked || 0);
      const node = getNode(graph, id);
      return { id, question: node ? node.question : id, total, counts: cc };
    })
    .filter((g) => g.total > 0)
    .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
    .slice(0, 15);

  // For each recorded new_aspect (and new_route) surprise: did the aspect it named
  // later gain children from a paper other than the one behind the surprise? A
  // "real" surprise grew beyond its originating paper; others stayed with it. The
  // aspect is matched to the goal note's current aspects list by its name.
  // The aspect name a surprise recorded may differ from the current note's
  // aspect names (notes are revised and aspects renamed), so match first by the
  // recorded name and fall back to whichever current aspect group holds the child
  // that introduced the surprise.
  const followUp = (outcome) => {
    let real = 0;
    let stayed = 0;
    let unmatched = 0;
    for (const id of ids) {
      const noteAspects = notes[id].aspects || [];
      for (const s of (notes[id].surprises || []).filter((x) => x.outcome === outcome && !x.late)) {
        const aspect =
          noteAspects.find((a) => a.aspect === s.aspect) ||
          noteAspects.find((a) => (a.children || []).includes(s.child));
        if (!aspect) {
          unmatched += 1;
          continue;
        }
        const papers = new Set();
        for (const childId of aspect.children || []) {
          const node = getNode(graph, childId);
          if (!node) continue;
          if (node.kind === 'closed') {
            for (const a of node.answers || []) papers.add(a.paper_id);
          } else {
            for (const p of paperIdsUnder(graph, node.id)) papers.add(p);
          }
        }
        const origin = new Set(s.paper_ids || []);
        const otherPaper = [...papers].some((p) => !origin.has(p));
        if (otherPaper && papers.size >= 2) real += 1;
        else stayed += 1;
      }
    }
    return { real, stayed, aspect_not_found_in_note: unmatched };
  };

  const surpriseOutcomes = overall.new_route + overall.new_aspect + overall.conflict;
  const narrowOutcomes = overall.new_aspect + overall.conflict;

  return {
    overall,
    overall_total: overallTotal,
    shares,
    by_half_year: byHalf,
    top_goals_by_checks: perGoal,
    new_aspect_follow_up: followUp('new_aspect'),
    new_route_follow_up: followUp('new_route'),
    surprise_load_all: surpriseOutcomes,
    surprise_load_new_aspect_and_conflict_only: narrowOutcomes
  };
}

// Section 2. Placement and raised questions.
function placementAndRaised(graph, notes, creationIndex, dateOf) {
  const raised = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && n.origin === 'stated_in_paper');
  // Closed nodes the match step moved (node_ids[0] of a match/move entry).
  const matchMoved = new Set();
  for (const h of graph.history) if (h.step === 'match' && h.action === 'move') matchMoved.add(h.node_ids[0]);

  let placementPlaced = 0;
  let matchMovedCount = 0;
  // Of the matched closed questions, how many had their raised question already in
  // the graph when the answering closed question was created.
  let raisedAlreadyPresent = 0;
  let raisedNotYetPresent = 0;
  // All matched closed questions fall within the raised question's parent-goal
  // subtree by the match candidate rule; the finer same-goal / sibling-goal split
  // is not recoverable because `move` entries do not store the previous parent.
  let withinParentGoalSubtree = 0;

  for (const r of raised) {
    const closedChildren = graph.nodes.filter(
      (n) => n.status === 'active' && n.kind === 'closed' && n.parent_ids.includes(r.id)
    );
    for (const c of closedChildren) {
      if (matchMoved.has(c.id)) {
        matchMovedCount += 1;
        const rIdx = creationIndex.has(r.id) ? creationIndex.get(r.id) : Infinity;
        const cIdx = creationIndex.has(c.id) ? creationIndex.get(c.id) : Infinity;
        if (rIdx < cIdx) raisedAlreadyPresent += 1;
        else raisedNotYetPresent += 1;
        if (r.parent_ids[0]) withinParentGoalSubtree += 1;
      } else {
        placementPlaced += 1;
      }
    }
  }

  return {
    raised_questions: raised.length,
    closed_under_raised: placementPlaced + matchMovedCount,
    placement_placed: placementPlaced,
    match_moved: matchMovedCount,
    moved_raised_already_present: raisedAlreadyPresent,
    moved_raised_not_yet_present: raisedNotYetPresent,
    moved_within_parent_goal_subtree: withinParentGoalSubtree,
    placement_detail_note:
      'For match-moved answers the exact pre-match placement (same goal as the raised ' +
      'question, a sibling goal, or elsewhere) cannot be reconstructed: a `move` history ' +
      'entry does not store the previous parent. By the match candidate rule every moved ' +
      'answer came from within the raised question’s parent-goal subtree.'
  };
}

// Section 3. Which raised questions get taken up.
function raisedTakeUp(graph, dir, paperInfo, dateOf, refMonth) {
  const raised = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'open' && n.origin === 'stated_in_paper');

  const stage1Cache = new Map();
  const statedKind = (paperId, question) => {
    if (!stage1Cache.has(paperId)) stage1Cache.set(paperId, readStage1(dir, paperId));
    const rec = stage1Cache.get(paperId);
    if (!rec) return null;
    const match = (rec.stated_open_questions || []).find((s) => s.question === question);
    return match ? match.kind : null;
  };

  const joinFailures = [];
  const rows = [];
  for (const r of raised) {
    const raisingId = (r.sources && r.sources[0] && r.sources[0].source_id) || null;
    const kind = raisingId ? statedKind(raisingId, r.question) : null;
    if (!kind) joinFailures.push({ id: r.id, raising_id: raisingId, question: r.question });

    const answerPapers = [...paperIdsUnder(graph, r.id)];
    const takenUp = answerPapers.length > 0;
    const answeringMonths = answerPapers.map(dateOf).filter(Boolean).sort();
    const earliestAnswer = answeringMonths[0] || null;
    const raisingMonth = dateOf(raisingId);
    const lag = raisingMonth && earliestAnswer ? monthsBetween(raisingMonth, earliestAnswer) : null;

    rows.push({
      id: r.id,
      kind: kind || 'unknown',
      depth: depthOf(graph, r),
      parent_goal: r.parent_ids[0] || null,
      papers_under_parent: r.parent_ids[0] ? paperIdsUnder(graph, r.parent_ids[0]).size : 0,
      raising_month: raisingMonth,
      taken_up: takenUp,
      lag_months: lag
    });
  }

  // Take-up by group. A group row is { total, taken_up, rate }.
  const tally = (keyFn) => {
    const groups = {};
    for (const row of rows) {
      const key = keyFn(row);
      if (key === null || key === undefined) continue;
      const g = groups[key] || (groups[key] = { total: 0, taken_up: 0 });
      g.total += 1;
      if (row.taken_up) g.taken_up += 1;
    }
    for (const k of Object.keys(groups)) groups[k].rate = groups[k].total ? groups[k].taken_up / groups[k].total : 0;
    return groups;
  };

  const depthBucket = (d) => `depth ${d}`;
  const parentPapersBucket = (n) => (n <= 2 ? '1–2' : n <= 5 ? '3–5' : n <= 10 ? '6–10' : '11+');

  // Take-up within six months, among raising papers old enough to have had six
  // months before the run's latest paper.
  let oldEnough = 0;
  let oldEnoughTakenWithin6 = 0;
  for (const row of rows) {
    if (!row.raising_month || !refMonth) continue;
    if (monthsBetween(row.raising_month, refMonth) < 6) continue;
    oldEnough += 1;
    if (row.taken_up && row.lag_months !== null && row.lag_months <= 6) oldEnoughTakenWithin6 += 1;
  }

  return {
    raised_questions: raised.length,
    taken_up: rows.filter((r) => r.taken_up).length,
    by_kind: tally((r) => r.kind),
    by_depth: tally((r) => depthBucket(r.depth)),
    by_parent_papers: tally((r) => parentPapersBucket(r.papers_under_parent)),
    by_half_year: tally((r) => halfYearOf(r.raising_month) || 'undated'),
    within_six_months: {
      old_enough: oldEnough,
      taken_up_within_6mo: oldEnoughTakenWithin6,
      rate: oldEnough ? oldEnoughTakenWithin6 / oldEnough : 0,
      reference_month: refMonth
    },
    join_failures: joinFailures
  };
}

// Section 4. Goal growth.
function goalGrowth(graph, creationIndex, paperRank, rankOf) {
  // The proposing paper of a placement-created goal: the paper behind the next
  // add_closed history entry after the goal's add_open.
  const proposingPaper = (goalId) => {
    const gi = creationIndex.get(goalId);
    if (gi === undefined) return null;
    for (let i = gi + 1; i < graph.history.length; i++) {
      const h = graph.history[i];
      if (h.action === 'add_closed') {
        const node = getNode(graph, h.node_ids[0]);
        const pid = node && node.answers && node.answers[0] && node.answers[0].paper_id;
        if (pid) return pid;
      }
      // Stop at the next goal creation: a different placement block has begun.
      if (h.action === 'add_open' || h.action === 'insert_intermediate') break;
    }
    return null;
  };

  const describe = (goalId, path, foundingPapers, creationRank) => {
    const endPapers = paperIdsUnder(graph, goalId);
    // Papers under it at creation: those among its current descendants whose
    // placement rank is at or before the goal's creation rank.
    const atCreation = new Set([...endPapers].filter((p) => rankOf(p) <= creationRank));
    for (const p of foundingPapers) atCreation.add(p);
    const arrivedAfter = [...endPapers].some((p) => !atCreation.has(p));
    const node = getNode(graph, goalId);
    return {
      id: goalId,
      path,
      question: node ? node.question : goalId,
      papers_at_creation: atCreation.size,
      papers_at_end: endPapers.size,
      any_paper_after_creation: arrivedAfter
    };
  };

  const goals = [];

  // Placement-created goals: step `place`, action `add_open`.
  for (const h of graph.history.filter((e) => e.step === 'place' && e.action === 'add_open')) {
    const goalId = h.node_ids[0];
    const node = getNode(graph, goalId);
    if (!node || node.status !== 'active') continue;
    const pid = proposingPaper(goalId);
    goals.push(describe(goalId, 'placement', pid ? [pid] : [], pid ? rankOf(pid) : Infinity));
  }

  // Split intermediates: step `split`, action `insert_intermediate`. Created after
  // all placement, so every member paper was present at creation.
  for (const h of graph.history.filter((e) => e.step === 'split' && e.action === 'insert_intermediate')) {
    const goalId = h.node_ids[0];
    const node = getNode(graph, goalId);
    if (!node || node.status !== 'active') continue;
    // Founding members: the children moved under it at creation (and papers beneath
    // any member that is itself a goal).
    const founding = new Set();
    for (const childId of h.node_ids.slice(1)) {
      const child = getNode(graph, childId);
      if (!child) continue;
      if (child.kind === 'closed') for (const a of child.answers || []) founding.add(a.paper_id);
      else for (const p of paperIdsUnder(graph, child.id)) founding.add(p);
    }
    goals.push(describe(goalId, 'split', [...founding], Infinity));
  }

  const summarize = (path) => {
    const list = goals.filter((g) => g.path === path);
    return {
      count: list.length,
      median_papers_at_creation: median(list.map((g) => g.papers_at_creation)),
      median_papers_at_end: median(list.map((g) => g.papers_at_end)),
      grew_after_creation: list.filter((g) => g.any_paper_after_creation).length,
      single_paper_at_end: list.filter((g) => g.papers_at_end === 1).length
    };
  };

  // Seed review goals: created at the start, so every paper under them arrived
  // after creation. Report how large they grew.
  const seedGoals = graph.nodes
    .filter((n) => n.status === 'active' && n.kind === 'open' && n.origin === 'seed_review')
    .map((n) => {
      const end = paperIdsUnder(graph, n.id).size;
      return { id: n.id, question: n.question, papers_at_end: end };
    });
  const seedSummary = {
    count: seedGoals.length,
    median_papers_at_end: median(seedGoals.map((g) => g.papers_at_end)),
    grew_after_creation: seedGoals.filter((g) => g.papers_at_end > 0).length,
    single_paper_at_end: seedGoals.filter((g) => g.papers_at_end === 1).length,
    goals: seedGoals
  };

  const singlePaperByPath = {
    seed_review: seedSummary.single_paper_at_end,
    placement: summarize('placement').single_paper_at_end,
    split: summarize('split').single_paper_at_end
  };

  return {
    placement: summarize('placement'),
    split: summarize('split'),
    seed_review: seedSummary,
    single_paper_at_end_by_path: singlePaperByPath,
    goals
  };
}

// Section 5. Shared questions.
function sharedQuestions(graph, dir, dateOf) {
  const closes = graph.nodes.filter((n) => n.status === 'active' && n.kind === 'closed');
  const shared = closes.filter((c) => (c.answers || []).length >= 2);

  // Count of answers on shared questions, by answer type, and the number of
  // shared questions carrying each type.
  const byType = {};
  for (const c of shared) {
    const typesHere = new Set();
    for (const a of c.answers || []) {
      const t = a.answer_type || 'unknown';
      const row = byType[t] || (byType[t] = { answers: 0, shared_questions: 0 });
      row.answers += 1;
      typesHere.add(t);
    }
    for (const t of typesHere) byType[t].shared_questions += 1;
  }

  const stage1Cache = new Map();
  const disputesField = (paperId, anchor, answerText) => {
    if (!stage1Cache.has(paperId)) stage1Cache.set(paperId, readStage1(dir, paperId));
    const rec = stage1Cache.get(paperId);
    if (!rec) return undefined;
    const q =
      (rec.questions || []).find((x) => x.evidence_anchor === anchor && x.answer === answerText) ||
      (rec.questions || []).find((x) => x.evidence_anchor === anchor) ||
      (rec.questions || []).find((x) => x.answer === answerText);
    return q ? q.disputes : undefined;
  };

  // Every replication and dispute answer on any closed node: whether an earlier
  // paper's answer on the same question exists, and whether the stage1 record
  // names the earlier work it repeats or conflicts with (the `disputes` field,
  // which exists only for disputes).
  const specialList = [];
  for (const c of closes) {
    const dated = (c.answers || []).map((a) => ({ a, month: dateOf(a.paper_id) }));
    for (const { a, month } of dated) {
      if (a.answer_type !== 'replication' && a.answer_type !== 'dispute') continue;
      const earlier = dated.some((o) => o.a !== a && o.month && month && o.month < month);
      const named = disputesField(a.paper_id, a.evidence_anchor, a.answer);
      specialList.push({
        node_id: c.id,
        paper_id: a.paper_id,
        answer_type: a.answer_type,
        earlier_answer_on_same_question: earlier,
        names_earlier_work: Boolean(named && String(named).trim()),
        names_field_available: a.answer_type === 'dispute'
      });
    }
  }
  const countWhere = (type, pred) => specialList.filter((s) => s.answer_type === type && pred(s)).length;

  return {
    shared_questions: shared.length,
    by_answer_type: byType,
    replication: {
      total: specialList.filter((s) => s.answer_type === 'replication').length,
      with_earlier_answer: countWhere('replication', (s) => s.earlier_answer_on_same_question),
      without_earlier_answer: countWhere('replication', (s) => !s.earlier_answer_on_same_question),
      names_earlier_work: countWhere('replication', (s) => s.names_earlier_work),
      note: 'The stage 1 schema has no field for the earlier work a replication repeats; only disputes record one.'
    },
    dispute: {
      total: specialList.filter((s) => s.answer_type === 'dispute').length,
      with_earlier_answer: countWhere('dispute', (s) => s.earlier_answer_on_same_question),
      without_earlier_answer: countWhere('dispute', (s) => !s.earlier_answer_on_same_question),
      names_earlier_work: countWhere('dispute', (s) => s.names_earlier_work)
    },
    answers: specialList
  };
}

// Section 6. Tag audit (from orca-import.json, if present).
function tagAudit(runDir) {
  const path = `${runDir}/orca-import.json`;
  if (!existsSync(path)) {
    return { present: false, groups: [] };
  }
  const data = readJson(path);
  const questions = data.questions || [];
  const answers = data.answers || [];
  const groups = [];
  for (const tg of data.tag_groups || []) {
    const items = tg.applies_to === 'answer' ? answers : questions;
    const applicable = items.length;
    const carrying = items.filter((it) => it.tags && it.tags[tg.key] && it.tags[tg.key].length).length;
    const values = (tg.values || []).map((v) => {
      const count = items.filter((it) => it.tags && (it.tags[tg.key] || []).includes(v.key)).length;
      return {
        key: v.key,
        count,
        share_of_applicable: applicable ? count / applicable : 0,
        unused: count === 0,
        default_like: applicable ? count / applicable > 0.4 : false
      };
    });
    groups.push({
      key: tg.key,
      applies_to: tg.applies_to,
      applicable_items: applicable,
      items_carrying: carrying,
      values,
      unused_values: values.filter((v) => v.unused).map((v) => v.key),
      default_values: values.filter((v) => v.default_like).map((v) => v.key)
    });
  }
  return { present: true, questions: questions.length, answers: answers.length, groups };
}

// Section 7. Cost by step and per placed paper over placement order.
function costReport(usagePath, placementOrder) {
  const lines = readUsageLines(usagePath);
  const byStep = {};
  let total = 0;
  for (const e of lines) {
    const cost = e.cost ?? 0;
    total += cost;
    const s = byStep[e.step] || (byStep[e.step] = { calls: 0, cost: 0 });
    s.calls += 1;
    s.cost += cost;
  }

  // The place-step (and review-step) cost attributed to each paper, in placement
  // order, to show how placement cost grew as the graph grew. Review calls carry
  // a node id, not a paper id, so they are summed once, not per paper.
  const placeByPaper = new Map();
  for (const e of lines) {
    if (e.step !== 'place') continue;
    placeByPaper.set(e.id, (placeByPaper.get(e.id) || 0) + (e.cost ?? 0));
  }
  const series = placementOrder
    .filter((p) => placeByPaper.has(p.id))
    .map((p, i) => ({ rank: i, paper_id: p.id, month: monthOf(p.published), place_cost: placeByPaper.get(p.id) }));

  // Window averages over the placement order (deciles), to show the trend without
  // listing every paper.
  const windows = [];
  if (series.length) {
    const n = series.length;
    const buckets = Math.min(10, n);
    for (let b = 0; b < buckets; b++) {
      const start = Math.floor((b * n) / buckets);
      const end = Math.floor(((b + 1) * n) / buckets);
      const slice = series.slice(start, end);
      if (!slice.length) continue;
      const avg = slice.reduce((a, s) => a + s.place_cost, 0) / slice.length;
      windows.push({
        window: `${b + 1}/${buckets}`,
        papers: `${start + 1}–${end}`,
        avg_place_cost: avg,
        from_month: slice[0].month,
        to_month: slice[slice.length - 1].month
      });
    }
  }

  return {
    total,
    by_step: byStep,
    place_series_length: series.length,
    place_windows: windows,
    first_paper_place_cost: series.length ? series[0].place_cost : null,
    last_paper_place_cost: series.length ? series[series.length - 1].place_cost : null
  };
}

// ---- markdown rendering ---------------------------------------------------

function pct(x) {
  return `${Math.round(x * 100)}%`;
}
function usd(x) {
  return `$${(Math.round(x * 10000) / 10000).toFixed(4)}`;
}
function r2(x) {
  return x === null || x === undefined ? 'n/a' : Math.round(x * 100) / 100;
}

function renderMarkdown(data) {
  const { run, sections: S } = data;
  const L = [];
  L.push(`# Retrospective: ${run.name}`);
  L.push('');
  L.push(`**Field:** ${run.field}`);
  L.push('');
  const late = data.generated_from.late_papers || 0;
  const introBase =
    'This read-only report looks back over the finished run and measures how well the ' +
    'extractor’s decisions held up as later papers arrived. It makes no model or network ' +
    'calls. ';
  const orderPart =
    late > 0
      ? 'Most papers were placed in publication order, but some were late — placed after papers ' +
        'published later than them (see the spec’s “Late papers”); placement order is read from each ' +
        'paper’s recorded position, and node ids rise in creation order, so, for any node, the papers ' +
        'placed before it was created can be read from the history.'
      : 'Papers were placed in publication order and node ids rise in creation order, so, ' +
        'for any node, the papers placed before it was created can be read from the history.';
  L.push(introBase + orderPart);
  L.push('');
  L.push(
    `It draws on ${data.generated_from.nodes} nodes, ${data.generated_from.history} history ` +
      `entries, ${data.generated_from.placed_papers} placed papers and ${data.generated_from.notes} goal notes.`
  );
  L.push('');
  L.push(`Late papers placed after papers published later than them: ${late}.`);
  L.push('');

  // 1. Surprise calibration.
  const sc = S.surprise_calibration;
  L.push('## 1. Surprise calibration');
  L.push('');
  L.push(
    `Across ${sc.overall_total} checked children, the outcomes were: ` +
      `expected ${pct(sc.shares.expected)} (${sc.overall.expected}), new route ${pct(sc.shares.new_route)} ` +
      `(${sc.overall.new_route}), new aspect ${pct(sc.shares.new_aspect)} (${sc.overall.new_aspect}), ` +
      `conflict ${pct(sc.shares.conflict)} (${sc.overall.conflict}), unchecked ` +
      `${pct(sc.shares.unchecked)} (${sc.overall.unchecked}).`
  );
  L.push('');
  L.push('| Outcome | Share | Count |');
  L.push('| --- | --- | --- |');
  for (const k of ['expected', 'new_route', 'new_aspect', 'conflict', 'unchecked']) {
    L.push(`| ${k} | ${pct(sc.shares[k])} | ${sc.overall[k]} |`);
  }
  L.push('');
  L.push(
    'Recorded surprises by half-year of the paper behind them (expected checks are not stored ' +
      'individually, so only surprises can be dated):'
  );
  L.push('');
  L.push('| Half-year | new_route | new_aspect | conflict |');
  L.push('| --- | --- | --- | --- |');
  for (const half of Object.keys(sc.by_half_year).sort()) {
    const row = sc.by_half_year[half];
    L.push(`| ${half} | ${row.new_route} | ${row.new_aspect} | ${row.conflict} |`);
  }
  L.push('');
  L.push('The 15 goals with the most checks:');
  L.push('');
  L.push('| Goal | Checks | expected | new_route | new_aspect | conflict |');
  L.push('| --- | --- | --- | --- | --- | --- |');
  for (const g of sc.top_goals_by_checks) {
    const c = g.counts;
    L.push(
      `| ${truncate(g.question, 60)} (${g.id}) | ${g.total} | ${c.expected || 0} | ${c.new_route || 0} | ${c.new_aspect || 0} | ${c.conflict || 0} |`
    );
  }
  L.push('');
  const na = sc.new_aspect_follow_up;
  const nr = sc.new_route_follow_up;
  L.push(
    `Of the recorded **new_aspect** surprises, ${na.real} later gained children from at least one ` +
      `other paper (a "real" new aspect) and ${na.stayed} stayed with one paper` +
      (na.aspect_not_found_in_note ? ` (${na.aspect_not_found_in_note} could not be matched to a current note aspect).` : '.')
  );
  L.push('');
  L.push(
    `Of the recorded **new_route** surprises, ${nr.real} later gained children from at least one ` +
      `other paper and ${nr.stayed} stayed with one paper` +
      (nr.aspect_not_found_in_note ? ` (${nr.aspect_not_found_in_note} could not be matched to a current note aspect).` : '.')
  );
  L.push('');
  L.push(
    `Counting all three surprise outcomes, the surprise load is ${sc.surprise_load_all}. If only ` +
      `new_aspect and conflict counted, it would be ${sc.surprise_load_new_aspect_and_conflict_only} ` +
      `— new routes make up the bulk of the load.`
  );
  L.push('');

  // 2. Placement and raised questions.
  const pr = S.placement_and_raised;
  L.push('## 2. Placement and raised questions');
  L.push('');
  L.push(
    `${pr.closed_under_raised} closed questions now sit under a raised (stated-in-paper) question. ` +
      `Of these, placement filed ${pr.placement_placed} there directly and the match step moved ` +
      `${pr.match_moved} there.`
  );
  L.push('');
  L.push(
    `Of the ${pr.match_moved} moved, the raised question was already in the graph when the answering ` +
      `closed question was created in ${pr.moved_raised_already_present} case(s), and not yet in ` +
      `${pr.moved_raised_not_yet_present}.`
  );
  L.push('');
  L.push(`All ${pr.moved_within_parent_goal_subtree} moved answers came from within the raised question’s parent-goal subtree.`);
  L.push('');
  L.push(`_${pr.placement_detail_note}_`);
  L.push('');

  // 3. Which raised questions get taken up.
  const tu = S.raised_take_up;
  L.push('## 3. Which raised questions get taken up');
  L.push('');
  L.push(
    `${tu.taken_up} of ${tu.raised_questions} raised questions have a closed question beneath them ` +
      `(${pct(tu.raised_questions ? tu.taken_up / tu.raised_questions : 0)} overall take-up).`
  );
  L.push('');
  L.push(renderGroupTable('Kind', tu.by_kind));
  L.push('');
  L.push(renderGroupTable('Depth', tu.by_depth));
  L.push('');
  L.push(renderGroupTable('Papers under parent goal', tu.by_parent_papers));
  L.push('');
  L.push(renderGroupTable('Raising paper half-year', tu.by_half_year));
  L.push('');
  const w6 = tu.within_six_months;
  L.push(
    `Among the ${w6.old_enough} raised questions old enough to have had six months before the run’s ` +
      `latest paper (${w6.reference_month || 'unknown'}), ${w6.taken_up_within_6mo} were taken up within ` +
      `six months (${pct(w6.rate)}).`
  );
  L.push('');
  if (tu.join_failures.length) {
    L.push(`${tu.join_failures.length} raised question(s) could not be joined to a stage 1 stated open question:`);
    for (const f of tu.join_failures.slice(0, 20)) L.push(`- ${f.id} (${f.raising_id || 'no raising paper'}): ${truncate(f.question, 80)}`);
  } else {
    L.push('Every raised question joined to its stage 1 stated open question (no join failures).');
  }
  L.push('');

  // 4. Goal growth.
  const gg = S.goal_growth;
  L.push('## 4. Goal growth');
  L.push('');
  L.push('| Creation path | Goals | Median papers at creation | Median papers at end | Grew after creation | Single-paper at end |');
  L.push('| --- | --- | --- | --- | --- | --- |');
  for (const [path, s] of [['placement', gg.placement], ['split', gg.split]]) {
    L.push(`| ${path} | ${s.count} | ${r2(s.median_papers_at_creation)} | ${r2(s.median_papers_at_end)} | ${s.grew_after_creation} | ${s.single_paper_at_end} |`);
  }
  const sd = gg.seed_review;
  L.push(`| seed review | ${sd.count} | 0 (created first) | ${r2(sd.median_papers_at_end)} | ${sd.grew_after_creation} | ${sd.single_paper_at_end} |`);
  L.push('');
  L.push(
    'Single-paper goals at the end by creation path: ' +
      `seed review ${gg.single_paper_at_end_by_path.seed_review}, ` +
      `placement ${gg.single_paper_at_end_by_path.placement}, ` +
      `split ${gg.single_paper_at_end_by_path.split}.`
  );
  L.push('');
  L.push(
    `Seed-review goals were all created before any paper was placed, so every paper under them ` +
      `arrived over time; ${sd.grew_after_creation} of ${sd.count} gained at least one paper, and the ` +
      `median seed goal holds ${r2(sd.median_papers_at_end)} papers at the end.`
  );
  L.push('');
  L.push(
    '_Placement-created goals start from their one proposing paper; split intermediates are built ' +
      'after all placement, so every member paper was present when they were created._'
  );
  L.push('');

  // 5. Shared questions.
  const sh = S.shared_questions;
  L.push('## 5. Shared questions');
  L.push('');
  L.push(`${sh.shared_questions} closed questions are answered by two or more papers.`);
  L.push('');
  L.push('| Answer type | Answers on shared questions | Shared questions carrying it |');
  L.push('| --- | --- | --- |');
  for (const t of Object.keys(sh.by_answer_type).sort()) {
    const row = sh.by_answer_type[t];
    L.push(`| ${t} | ${row.answers} | ${row.shared_questions} |`);
  }
  L.push('');
  const rep = sh.replication;
  const dis = sh.dispute;
  L.push(
    `**Replications (${rep.total}):** ${rep.with_earlier_answer} have an earlier paper’s answer on the ` +
      `same question, ${rep.without_earlier_answer} do not. ${rep.names_earlier_work} name the earlier work ` +
      `they repeat. _${rep.note}_`
  );
  L.push('');
  L.push(
    `**Disputes (${dis.total}):** ${dis.with_earlier_answer} have an earlier paper’s answer on the same ` +
      `question, ${dis.without_earlier_answer} do not. ${dis.names_earlier_work} name the earlier work they ` +
      `conflict with (the stage 1 \`disputes\` field).`
  );
  L.push('');

  // 6. Tag audit.
  const ta = S.tag_audit;
  L.push('## 6. Tag audit');
  L.push('');
  if (!ta.present) {
    L.push('_No orca-import.json in this run; the tag audit was skipped._');
    L.push('');
  } else {
    L.push(`From orca-import.json (${ta.questions} questions, ${ta.answers} answers).`);
    L.push('');
    for (const g of ta.groups) {
      L.push(`**${g.key}** (applies to ${g.applies_to}; ${g.items_carrying}/${g.applicable_items} items carry a value):`);
      L.push('');
      L.push('| Value | Count | Share of applicable | Flag |');
      L.push('| --- | --- | --- | --- |');
      for (const v of g.values) {
        const flag = v.unused ? 'never used' : v.default_like ? 'default (>40%)' : '';
        L.push(`| ${v.key} | ${v.count} | ${pct(v.share_of_applicable)} | ${flag} |`);
      }
      L.push('');
    }
  }

  // 7. Cost.
  const c = S.cost;
  L.push('## 7. Cost by step and over placement order');
  L.push('');
  L.push(`Total recorded cost: ${usd(c.total)}.`);
  L.push('');
  L.push('| Step | Calls | Cost |');
  L.push('| --- | --- | --- |');
  for (const step of Object.keys(c.by_step).sort((a, b) => c.by_step[b].cost - c.by_step[a].cost)) {
    L.push(`| ${step} | ${c.by_step[step].calls} | ${usd(c.by_step[step].cost)} |`);
  }
  L.push('');
  if (c.place_windows.length) {
    L.push(
      `Placement cost per paper over placement order (${c.place_series_length} papers): the first paper ` +
        `cost ${usd(c.first_paper_place_cost)} and the last ${usd(c.last_paper_place_cost)}, as the graph grew.`
    );
    L.push('');
    L.push('| Window | Papers | Months | Avg place cost |');
    L.push('| --- | --- | --- | --- |');
    for (const w of c.place_windows) {
      L.push(`| ${w.window} | ${w.papers} | ${w.from_month || '?'}–${w.to_month || '?'} | ${usd(w.avg_place_cost)} |`);
    }
    L.push('');
  } else {
    L.push('_No place-step cost recorded._');
    L.push('');
  }

  return L.join('\n') + '\n';
}

function renderGroupTable(title, groups) {
  const L = [`**By ${title.toLowerCase()}:**`, '', '| ' + title + ' | Raised | Taken up | Rate |', '| --- | --- | --- | --- |'];
  for (const key of Object.keys(groups).sort()) {
    const g = groups[key];
    L.push(`| ${key} | ${g.total} | ${g.taken_up} | ${pct(g.rate)} |`);
  }
  return L.join('\n');
}

function truncate(text, n) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

// qx retro: write retro.json and retro.md for a finished run.
export function writeRetro({ dir, logger = console }) {
  const data = computeRetro(dir);
  const retroJson = `${runPaths(dir).dir}/retro.json`;
  const retroMd = `${runPaths(dir).dir}/retro.md`;
  writeFileAtomic(retroJson, JSON.stringify(data, null, 2) + '\n');
  writeFileAtomic(retroMd, renderMarkdown(data));
  logger.log(`Wrote ${retroJson} and ${retroMd}.`);
  return data;
}
