import { readConfig, readPapers, readGraph, readStage1, readNotes, readRootCandidates, readRestructureSkip, runPaths } from './runs.js';
import { writeFileAtomic } from './atomic.js';
import { summarizeUsage } from './usage.js';
import { childrenOf, isGap, depthOf } from './graph.js';
import { surprisesSinceRestructure } from './notes.js';
import { QxError } from './errors.js';

// The set of paper ids among a goal's closed descendants, at any depth. Used for
// the Single-paper goals metric (SPEC.md "Metrics > Single-paper goals"; F7).
function closedDescendantPaperIds(graph, goalId, seen = new Set()) {
  if (seen.has(goalId)) return new Set();
  seen.add(goalId);
  const papers = new Set();
  for (const k of childrenOf(graph, goalId)) {
    if (k.kind === 'closed') {
      for (const a of k.answers || []) papers.add(a.paper_id);
    } else if (k.kind === 'open') {
      for (const p of closedDescendantPaperIds(graph, k.id, seen)) papers.add(p);
    }
  }
  return papers;
}

// Compute every metric in SPEC.md "The objective > Metrics", plus run totals.
export function computeReport(dir) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const papersState = readPapers(dir);
  const usage = summarizeUsage(runPaths(dir).usage);

  // Paper id -> { title, published }, for dating raised questions and their later
  // answers (K3). papers.json is authoritative, with the graph's own records as a
  // fallback.
  const paperInfo = new Map();
  for (const p of papersState.papers) paperInfo.set(p.id, { title: p.title, published: p.published });
  for (const p of graph.papers) if (!paperInfo.has(p.id)) paperInfo.set(p.id, { title: p.title, published: p.published });

  const active = graph.nodes.filter((n) => n.status === 'active');
  const opens = active.filter((n) => n.kind === 'open');
  const closes = active.filter((n) => n.kind === 'closed');
  const gaps = opens.filter((n) => isGap(graph, n));
  const goals = opens.filter((n) => !isGap(graph, n));
  const band = graph.run.shape;

  // Gap exposure.
  const gapParents = new Set();
  for (const g of gaps) for (const pid of g.parent_ids) gapParents.add(pid);
  const covered = goals.filter((g) => gapParents.has(g.id)).length;
  const gapCoverage = goals.length ? covered / goals.length : 0;
  const gapDensity = goals.length ? gaps.length / goals.length : 0;
  const statedGaps = gaps.filter((g) => g.origin === 'stated_in_paper').length;
  const gapSupport = gaps.length ? statedGaps / gaps.length : 0;
  // Accepted generated gaps grouped by type (SPEC.md "Metrics > Gap types").
  const gapTypes = {};
  for (const g of gaps.filter((n) => n.origin === 'generated')) {
    const t = g.gap_type || 'untyped';
    gapTypes[t] = (gapTypes[t] || 0) + 1;
  }

  // Interest.
  const rejections = graph.history.filter((h) => h.action === 'reject');
  const rejectionsByTest = {};
  for (const r of rejections) {
    const t = r.failed_test || 'unspecified';
    rejectionsByTest[t] = (rejectionsByTest[t] || 0) + 1;
  }
  // Rejection rates are reported per kind, not as one mixed figure: proposed goal
  // questions (placement and restructure), stated gap questions, and generated
  // gap questions. Accepted nodes are counted by origin; rejected ones by the
  // `category` recorded on each reject entry.
  const acceptedGoals = opens.filter(
    (o) => (o.origin === 'generated' || o.origin === 'restructure') && o.review && !isGap(graph, o)
  ).length;
  const acceptedStatedGaps = opens.filter((o) => o.origin === 'stated_in_paper').length;
  const acceptedGeneratedGaps = opens.filter((o) => o.origin === 'generated' && isGap(graph, o)).length;
  const rejectedByCategory = { goal: 0, stated_gap: 0, generated_gap: 0 };
  for (const r of rejections) {
    const cat = r.category || 'goal'; // older rejections had no category; treat as goal
    rejectedByCategory[cat] = (rejectedByCategory[cat] || 0) + 1;
  }
  const rate = (rejected, accepted) => {
    const proposed = rejected + accepted;
    return { proposed, rejected, rate: proposed ? rejected / proposed : 0 };
  };
  const rejectionRates = {
    goal: rate(rejectedByCategory.goal, acceptedGoals),
    stated_gap: rate(rejectedByCategory.stated_gap, acceptedStatedGaps),
    generated_gap: rate(rejectedByCategory.generated_gap, acceptedGeneratedGaps)
  };
  const superfluousDivisions = graph.nodes.filter((n) => n.origin === 'restructure' && n.status !== 'active').length;

  const withinBand = goals.filter((o) => {
    const c = childrenOf(graph, o.id).length;
    return c >= band.fan_out_min && c <= band.fan_out_max;
  }).length;
  const fanOutFit = goals.length ? withinBand / goals.length : 0;

  const leaves = active.filter((n) => (n.kind === 'closed' && n.parent_ids.length) || isGap(graph, n));
  const depthDistribution = {};
  let beyondMax = 0;
  for (const leaf of leaves) {
    const d = depthOf(graph, leaf);
    depthDistribution[d] = (depthDistribution[d] || 0) + 1;
    if (d > band.max_depth) beyondMax += 1;
  }

  // Empirical — over papers successfully placed into the graph.
  const placedPapers = graph.papers.filter((p) => p.processed);
  const failedPapers = graph.papers.filter((p) => p.place_error);
  const questionsPerPaper = {};
  for (const p of placedPapers) {
    const c = p.closed_question_ids.length;
    questionsPerPaper[c] = (questionsPerPaper[c] || 0) + 1;
  }
  const sharedQuestions = closes
    .filter((c) => (c.answers || []).length >= 2)
    .map((c) => ({ question: c.question, answer_types: c.answers.map((a) => a.answer_type) }));

  const statedByKind = { explicit: 0, future_work: 0, dependency: 0, vague: 0, implementation: 0, scope_extension: 0 };
  let statedTotal = 0;
  const statedPerPaper = {};
  // Verification outcomes over placed papers (SPEC.md "The paper's own framing").
  const verification = { faithful: 0, corrected: 0, removed: 0, papers_verified: 0 };
  // Extracted closed questions and stated open questions longer than 250
  // characters (the Orca storage limit). These do not fail the paper; they are
  // counted and listed so they can be shortened by a reviewer.
  const overLongList = [];
  for (const p of placedPapers) {
    const s1 = readStage1(dir, p.id);
    const list = (s1 && s1.stated_open_questions) || [];
    statedPerPaper[p.id] = list.length;
    statedTotal += list.length;
    for (const s of list) statedByKind[s.kind] = (statedByKind[s.kind] || 0) + 1;
    if (s1 && Array.isArray(s1.verification)) {
      verification.papers_verified += 1;
      for (const v of s1.verification) verification[v.status] = (verification[v.status] || 0) + 1;
    }
    for (const q of (s1 && s1.questions) || []) {
      const text = q.question || '';
      if (text.length > 250) overLongList.push({ paper_id: p.id, kind: 'closed', question: text, chars: text.length });
    }
    for (const s of list) {
      const text = s.question || '';
      if (text.length > 250) overLongList.push({ paper_id: p.id, kind: 'stated', question: text, chars: text.length });
    }
  }
  const vagueShare = statedTotal ? statedByKind.vague / statedTotal : 0;
  const questionsOver250 = {
    count: overLongList.length,
    closed: overLongList.filter((q) => q.kind === 'closed').length,
    stated: overLongList.filter((q) => q.kind === 'stated').length,
    questions: overLongList
  };

  // Single-paper goals (SPEC.md "Metrics > Single-paper goals"; v0.10): among
  // active goals with at least one closed descendant, those whose closed
  // descendants all come from one paper. Only genuine goals count — open
  // questions raised in a paper (`stated_in_paper`) and generated questions are
  // excluded, since they are not goals the tool chose to divide a field by.
  const singlePaperGoalsList = [];
  let goalsWithClosed = 0;
  const realGoals = goals.filter((g) => g.origin !== 'stated_in_paper' && g.origin !== 'generated');
  for (const g of realGoals) {
    const papers = closedDescendantPaperIds(graph, g.id);
    if (papers.size === 0) continue;
    goalsWithClosed += 1;
    if (papers.size === 1) {
      singlePaperGoalsList.push({ id: g.id, question: g.question, paper_id: [...papers][0] });
    }
  }
  const singlePaperGoals = {
    count: singlePaperGoalsList.length,
    goals_with_closed: goalsWithClosed,
    share: goalsWithClosed ? singlePaperGoalsList.length / goalsWithClosed : 0,
    goals: singlePaperGoalsList
  };

  // Stated open questions later answered (SPEC.md "Stated open questions"): placed
  // stated-in-paper open questions that have since gained at least one closed
  // question beneath them. A gap a paper named that the graph later answered is a
  // sign the field moved on it, so it is counted and listed. (Once answered, such
  // a node has children and is no longer a gap.)
  // Each answered raised question carries the raising paper and date, the answering
  // papers and dates, and the lag in months (K3; SPEC.md "Matching raised questions
  // to later answers > Metric").
  const allRaised = opens.filter((n) => n.origin === 'stated_in_paper');
  const statedAnsweredList = [];
  const lags = [];
  for (const o of allRaised) {
    const answerPapers = [...closedDescendantPaperIds(graph, o.id)];
    if (answerPapers.length === 0) continue;
    const raisingId = (o.sources && o.sources[0] && o.sources[0].source_id) || null;
    const raisingInfo = raisingId ? paperInfo.get(raisingId) : null;
    const raisingMonth = monthOf(raisingInfo && raisingInfo.published);
    const answering = answerPapers
      .map((pid) => {
        const info = paperInfo.get(pid) || {};
        return { paper: pid, title: info.title || pid, date: monthOf(info.published) };
      })
      .sort((a, b) => String(a.date || '9999-99').localeCompare(String(b.date || '9999-99')));
    const earliest = answering.map((a) => a.date).filter(Boolean).sort()[0] || null;
    const lag = raisingMonth && earliest ? monthsBetween(raisingMonth, earliest) : null;
    if (lag !== null) lags.push(lag);
    statedAnsweredList.push({
      id: o.id,
      question: o.question,
      raising_id: raisingId,
      raising_title: (raisingInfo && raisingInfo.title) || raisingId,
      raising_date: raisingMonth,
      answering,
      lag_months: lag
    });
  }
  const medianLag = median(lags);
  const statedOpenAnswered = { count: statedAnsweredList.length, questions: statedAnsweredList, median_lag_months: medianLag };
  const raisedAndAnswered = {
    count: statedAnsweredList.length,
    total: allRaised.length,
    share: allRaised.length ? statedAnsweredList.length / allRaised.length : 0,
    median_lag_months: medianLag
  };

  // Answers that break the answer-writing rules (SPEC.md "Writing the answer";
  // prompts/stage1.md): more than two sentences, or more than 50 words. Measured
  // over the answers on placed closed questions (active, with a parent).
  const longAnswersList = [];
  let placedAnswerTotal = 0;
  for (const c of closes) {
    if (!c.parent_ids.length) continue;
    for (const a of c.answers || []) {
      placedAnswerTotal += 1;
      const sentences = countSentences(a.answer || '');
      const words = countWords(a.answer || '');
      if (sentences > 2 || words > 50) {
        longAnswersList.push({ id: c.id, question: c.question, paper_id: a.paper_id, answer: a.answer, sentences, words });
      }
    }
  }
  const longAnswers = {
    count: longAnswersList.length,
    total: placedAnswerTotal,
    share: placedAnswerTotal ? longAnswersList.length / placedAnswerTotal : 0,
    answers: longAnswersList.slice(0, 10)
  };

  // Surprise (SPEC.md "Metrics > Surprise"): outcome shares summed over every
  // goal's cumulative check counts (including new routes, for the shares), and
  // the goals with the most accumulated surprise (new aspects and conflicts only,
  // SPEC.md v0.10). Notes are kept in a separate file, keyed by node id.
  const notes = readNotes(dir);
  const surpriseCounts = { expected: 0, new_route: 0, new_aspect: 0, conflict: 0, unchecked: 0 };
  for (const id of Object.keys(notes)) {
    const cc = notes[id].check_counts;
    if (cc) for (const k of Object.keys(surpriseCounts)) surpriseCounts[k] += cc[k] || 0;
  }
  const surpriseTotal = Object.values(surpriseCounts).reduce((a, b) => a + b, 0);
  const surpriseShares = {};
  for (const k of Object.keys(surpriseCounts)) surpriseShares[k] = surpriseTotal ? surpriseCounts[k] / surpriseTotal : 0;
  const topSurprise = goals
    .filter((g) => notes[g.id] && (notes[g.id].surprise_load || 0) > 0)
    .map((g) => {
      const note = notes[g.id];
      const load = note.surprise_load || 0;
      return { id: g.id, question: g.question, surprise_load: load, surprises: surprisesSinceRestructure(note) };
    })
    .sort((a, b) => b.surprise_load - a.surprise_load || a.id.localeCompare(b.id))
    .slice(0, 10);

  // Splits (SPEC.md "Metrics > Splits"): intermediate questions created by the
  // split step, split proposals rejected by test, and goals still over
  // `fan_out_max`. Split history entries carry `step: "split"`.
  const splitInserts = graph.history.filter((h) => h.step === 'split' && h.action === 'insert_intermediate');
  const splitRejections = graph.history.filter((h) => h.step === 'split' && h.action === 'reject');
  const splitRejectedByTest = {};
  for (const r of splitRejections) {
    const t = r.failed_test || 'unspecified';
    splitRejectedByTest[t] = (splitRejectedByTest[t] || 0) + 1;
  }
  const goalsOverMax = goals
    .filter((g) => childrenOf(graph, g.id).length > band.fan_out_max)
    .map((g) => ({ id: g.id, question: g.question, children: childrenOf(graph, g.id).length }));
  // Each split goal with the intermediates split created beneath it (by the
  // intermediate node's current parent).
  const splitsByGoal = new Map();
  for (const h of splitInserts) {
    const inter = graph.nodes.find((n) => n.id === h.node_ids[0]);
    if (!inter) continue;
    const goalId = inter.parent_ids[0] || '(unknown)';
    if (!splitsByGoal.has(goalId)) splitsByGoal.set(goalId, []);
    splitsByGoal.get(goalId).push({ id: inter.id, question: inter.question });
  }
  const splitByGoalList = [...splitsByGoal.entries()].map(([goalId, intermediates]) => {
    const g = graph.nodes.find((n) => n.id === goalId);
    return { goal_id: goalId, goal_question: g ? g.question : goalId, intermediates };
  });
  const splits = {
    intermediates_created: splitInserts.length,
    rejected_total: splitRejections.length,
    rejected_by_test: splitRejectedByTest,
    goals_over_max_count: goalsOverMax.length,
    goals_over_max: goalsOverMax,
    by_goal: splitByGoalList
  };

  // Whether the restructure step skipped because the graph was too large for one
  // call (J4); null when it ran normally.
  const restructureSkipped = readRestructureSkip(dir);

  // Relations across branches (SPEC.md v0.12 "Relations across branches"): closed
  // questions linked by a cross-branch relation (unordered pairs), counted by
  // relation, and the gaps the step added.
  const relationPairsSeen = new Set();
  const relationList = [];
  const byRelation = { conflict: 0, qualifies: 0, scope_gap: 0 };
  for (const c of closes) {
    for (const rel of c.relations || []) {
      const key = [c.id, rel.id].sort().join('|') + '|' + rel.relation;
      if (relationPairsSeen.has(key)) continue;
      relationPairsSeen.add(key);
      byRelation[rel.relation] = (byRelation[rel.relation] || 0) + 1;
      relationList.push({ a: c.id, b: rel.id, relation: rel.relation, statement: rel.statement, question: c.question });
    }
  }
  const conflictGapsCount = graph.history.filter((h) => h.step === 'conflicts' && h.action === 'add_gap').length;
  const conflicts = { count: relationPairsSeen.size, by_relation: byRelation, gaps: conflictGapsCount, pairs: relationList };

  // Surprise at the top: candidate root questions for the unplaced questions,
  // written by "qx roots" (null until that step runs).
  const rootCandidates = readRootCandidates(dir);

  const totals = {
    papers_total: papersState.papers.length,
    screened: papersState.papers.filter((p) => p.screen !== 'pending').length,
    in_scope: papersState.papers.filter((p) => p.screen === 'in_scope').length,
    fetched: papersState.papers.filter((p) => p.text_status === 'full_text' || p.text_status === 'abstract').length,
    processed: papersState.papers.filter((p) => p.processed).length,
    placed: placedPapers.length,
    late: placedPapers.filter((p) => p.late).length,
    place_failed: failedPapers.length,
    cost_total: usage.total,
    cost_by_step: Object.fromEntries(Object.entries(usage.byStep).map(([s, v]) => [s, v.cost]))
  };

  const metrics = {
    gap_coverage: gapCoverage,
    gap_density: gapDensity,
    gap_support: gapSupport,
    rejection_rates: rejectionRates,
    rejections_by_test: rejectionsByTest,
    superfluous_divisions: superfluousDivisions,
    fan_out_fit: fanOutFit,
    depth_distribution: depthDistribution,
    depth_beyond_max: beyondMax,
    questions_per_paper: questionsPerPaper,
    shared_questions: sharedQuestions,
    stated_open_questions: { by_kind: statedByKind, total: statedTotal, vague_share: vagueShare, per_paper: statedPerPaper },
    verification,
    gap_types: gapTypes,
    surprise: { by_outcome: surpriseCounts, total: surpriseTotal, shares: surpriseShares },
    single_paper_goals: singlePaperGoals,
    stated_open_answered: statedOpenAnswered,
    raised_and_answered: raisedAndAnswered,
    long_answers: longAnswers,
    questions_over_250: questionsOver250,
    splits,
    conflicts
  };

  return {
    run: graph.run,
    totals,
    metrics,
    top_surprise: topSurprise,
    root_candidates: rootCandidates,
    restructure_skipped: restructureSkipped,
    config_name: config.name
  };
}

function pct(x) {
  return `${Math.round(x * 100)}%`;
}

// The 'YYYY-MM' month of a publication date, or null when unparseable.
function monthOf(published) {
  const m = /^(\d{4})-(\d{2})/.exec(String(published || ''));
  return m ? `${m[1]}-${m[2]}` : null;
}

// Whole months from one 'YYYY-MM' to another.
function monthsBetween(fromMonth, toMonth) {
  const [y1, m1] = fromMonth.split('-').map(Number);
  const [y2, m2] = toMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

// The median of a list of numbers, or null when the list is empty.
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Word count: non-empty whitespace-separated tokens.
function countWords(text) {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

// Sentence count: pieces separated by runs of sentence-ending punctuation.
function countSentences(text) {
  return text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean).length;
}

function round2(x) {
  return Math.round(x * 100) / 100;
}

// Render the graph as a nested bullet outline (readable for a non-technical
// reader): goals in bold with child counts, closed questions with their papers,
// gaps tagged, parents outside the fan-out band flagged.
function renderOutline(graph) {
  const band = graph.run.shape;
  const paperById = Object.fromEntries(graph.papers.map((p) => [p.id, p]));
  const lines = [];

  const renderNode = (node, depth) => {
    const indent = '  '.repeat(depth);
    if (node.kind === 'open') {
      if (isGap(graph, node)) {
        const tag = node.origin === 'stated_in_paper' ? '[gap, stated]' : '[gap, generated]';
        lines.push(`${indent}- ${tag} ${node.question}`);
        return;
      }
      const kids = childrenOf(graph, node.id);
      let flag = '';
      if (kids.length < band.fan_out_min) {
        flag = ` _(under the fan-out band ${band.fan_out_min}–${band.fan_out_max})_`;
      } else if (kids.length > band.fan_out_max) {
        flag = ` _(over the fan-out band ${band.fan_out_min}–${band.fan_out_max})_`;
      }
      const label = kids.length === 1 ? '1 child' : `${kids.length} children`;
      lines.push(`${indent}- **${node.question}** (${label})${flag}`);
      // Open children first, then closed leaves, for a readable shape.
      const openKids = kids.filter((k) => k.kind === 'open');
      const closedKids = kids.filter((k) => k.kind === 'closed');
      for (const k of [...openKids, ...closedKids]) renderNode(k, depth + 1);
    } else {
      lines.push(`${indent}- ${node.question}`);
      for (const a of node.answers || []) {
        const p = paperById[a.paper_id];
        const title = (p && p.title) || a.paper_id;
        const year = p && p.published ? ` (${String(p.published).slice(0, 4)})` : '';
        const link = p && p.link ? ` — ${p.link}` : '';
        lines.push(`${indent}  - ${title}${year} — answer type: *${a.answer_type}*${link}`);
      }
    }
  };

  const roots = graph.nodes.filter(
    (n) => n.status === 'active' && n.kind === 'open' && n.parent_ids.length === 0
  );
  for (const root of roots) renderNode(root, 0);
  return lines.length ? lines.join('\n') : '_(the graph has no placed questions yet)_';
}

function renderMarkdown(graph, data) {
  const { run, totals, metrics } = data;
  const L = [];
  L.push(`# Question graph report: ${run.name}`);
  L.push('');
  L.push(`**Field:** ${run.field}`);
  L.push('');
  L.push(`**Seed review:** ${run.seed_review.title} (${run.seed_review.section})`);
  L.push('');
  L.push(
    `This report shows the questions a set of ${totals.placed} paper(s) answers, grouped under the ` +
      `goals they serve, and the gaps that remain. It was produced automatically; every grouping can be checked ` +
      `against the cited papers.`
  );
  L.push('');

  L.push('## Summary');
  L.push('');
  L.push('| Measure | Value |');
  L.push('| --- | --- |');
  L.push(`| Papers placed into the graph | ${totals.placed} |`);
  L.push(`| Late papers placed | ${totals.late} |`);
  L.push(`| Papers screened / in scope / processed | ${totals.screened} / ${totals.in_scope} / ${totals.processed} |`);
  L.push(`| Goals with at least one stated or suggested gap | ${pct(metrics.gap_coverage)} |`);
  L.push(`| Gaps per goal | ${round2(metrics.gap_density)} |`);
  L.push(`| Gaps that come from a paper (not generated) | ${pct(metrics.gap_support)} |`);
  L.push(`| Goals within the fan-out band ${run.shape.fan_out_min}–${run.shape.fan_out_max} | ${pct(metrics.fan_out_fit)} |`);
  const rr = metrics.rejection_rates;
  const rateCell = (r) => `${pct(r.rate)} (${r.rejected}/${r.proposed})`;
  L.push(`| Proposed goal questions rejected in review | ${rateCell(rr.goal)} |`);
  L.push(`| Stated gap questions rejected in review | ${rateCell(rr.stated_gap)} |`);
  L.push(`| Generated gap questions rejected in review | ${rateCell(rr.generated_gap)} |`);
  L.push(`| Questions answered by two or more papers | ${metrics.shared_questions.length} |`);
  L.push(`| Relations across branches (pairs / gaps) | ${metrics.conflicts.count} / ${metrics.conflicts.gaps} |`);
  const spg = metrics.single_paper_goals;
  L.push(`| Goals whose answered content all comes from one paper | ${pct(spg.share)} (${spg.count}/${spg.goals_with_closed}) |`);
  const soa = metrics.stated_open_answered;
  L.push(`| Stated open questions later answered | ${soa.count} |`);
  const rae = metrics.raised_and_answered;
  const lagCell = rae.median_lag_months === null ? 'n/a' : `${rae.median_lag_months} months`;
  L.push(`| Raised questions with a later answer | ${rae.count}/${rae.total} (median lag ${lagCell}) |`);
  const v = metrics.verification;
  L.push(`| Answers verified faithful / corrected / removed | ${v.faithful} / ${v.corrected} / ${v.removed} |`);
  const la = metrics.long_answers;
  L.push(`| Answers longer than two sentences or 50 words | ${pct(la.share)} (${la.count}/${la.total}) |`);
  const q250 = metrics.questions_over_250;
  L.push(`| Questions over 250 characters | ${q250.count} (${q250.closed} closed, ${q250.stated} stated) |`);
  const spl = metrics.splits;
  L.push(`| Intermediates created by splitting | ${spl.intermediates_created} |`);
  L.push(`| Goals still over the fan-out max ${run.shape.fan_out_max} | ${spl.goals_over_max_count} |`);
  L.push(`| Estimated cost so far | $${round2(totals.cost_total)} |`);
  L.push('');

  L.push('## The question graph');
  L.push('');
  L.push(renderOutline(graph));
  L.push('');

  // Generated gaps grouped by type, each with the ids it rests on.
  const generatedGaps = graph.nodes.filter(
    (n) => n.status === 'active' && n.kind === 'open' && n.origin === 'generated' && isGap(graph, n)
  );
  L.push('## Generated gaps by type');
  L.push('');
  if (generatedGaps.length === 0) {
    L.push('_None generated yet._');
  } else {
    const byType = {};
    for (const g of generatedGaps) (byType[g.gap_type || 'untyped'] = byType[g.gap_type || 'untyped'] || []).push(g);
    for (const [type, list] of Object.entries(byType)) {
      L.push(`**${type}** (${list.length}):`);
      for (const g of list) {
        const grounds = (g.grounds || []).length ? ` _(rests on: ${g.grounds.join(', ')})_` : '';
        L.push(`- ${g.question}${grounds}`);
      }
      L.push('');
    }
  }

  // Relations across branches: closed questions under different goals whose
  // answers relate — conflict, qualification or scope gap — linked by the conflicts
  // step, each with its one-sentence statement (SPEC.md v0.12).
  const cf = metrics.conflicts;
  const br = cf.by_relation || { conflict: 0, qualifies: 0, scope_gap: 0 };
  L.push('## Relations across branches');
  L.push('');
  if (cf.count === 0) {
    L.push('_None — no related answers were linked across branches._');
  } else {
    L.push(
      `${cf.count} pair(s) of closed questions in different branches are linked ` +
        `(${br.conflict} conflict, ${br.qualifies} qualifies, ${br.scope_gap} scope gap; ` +
        `${cf.gaps} gap(s) placed):`
    );
    for (const p of cf.pairs) {
      L.push(`- **${p.a} ↔ ${p.b}** [${p.relation}]: ${p.statement || '(relation)'}`);
    }
  }
  L.push('');

  // same_as merges: a paper attached to an existing closed question, with the
  // scope comparison the place model gave (SPEC.md v0.4; recorded as add_answer).
  const sameAs = graph.history.filter((h) => h.action === 'add_answer' && h.step === 'place');
  L.push('## Shared questions (same_as merges)');
  L.push('');
  if (sameAs.length === 0) {
    L.push('_No papers attached to an existing question yet._');
  } else {
    for (const h of sameAs) {
      const node = graph.nodes.find((n) => n.id === h.node_ids[0]);
      const q = node ? node.question : h.node_ids[0];
      L.push(`- "${q}" — ${h.reason}`);
    }
  }
  L.push('');

  // Single-paper goals: active goals whose answered content all comes from one
  // paper — a sign a goal may really be one paper (SPEC.md "Metrics"; F7).
  L.push('## Single-paper goals');
  L.push('');
  if (spg.count === 0) {
    L.push('_None — every goal with answers draws on more than one paper._');
  } else {
    L.push(
      `${spg.count} of ${spg.goals_with_closed} goal(s) with answered content (${pct(spg.share)}) ` +
        'rest on a single paper:'
    );
    for (const g of spg.goals) L.push(`- **${g.question}** (${g.id}, only ${g.paper_id})`);
  }
  L.push('');

  // Stated open questions later answered: a question a paper raised that the graph
  // has since gained a closed question beneath, with the raising paper, the
  // answering papers and the lag between them (SPEC.md "Matching raised questions
  // to later answers > Metric"; K3).
  L.push('## Stated open questions later answered');
  L.push('');
  if (soa.count === 0) {
    L.push('_None yet — no stated open question has gained a closed question beneath it._');
  } else {
    const lagText = soa.median_lag_months === null ? 'not datable' : `${soa.median_lag_months} months`;
    L.push(
      `${rae.count} of ${rae.total} raised question(s) have since gained at least one closed question ` +
        `beneath them (median lag ${lagText}):`
    );
    for (const q of soa.questions) {
      L.push(`- **${q.question}** (${q.id})`);
      const raised = q.raising_title ? `${q.raising_title} (${q.raising_date || 'date unknown'})` : '(raising paper unknown)';
      const answers = q.answering.map((a) => `${a.title} (${a.date || 'date unknown'})`).join('; ');
      const lag = q.lag_months === null ? 'lag not datable' : `${q.lag_months} month(s) later`;
      L.push(`  - raised by ${raised}; answered by ${answers} — ${lag}`);
    }
  }
  L.push('');

  // Answers that break the length rule: placed closed questions' answers that run
  // longer than two sentences or 50 words (SPEC.md "Writing the answer").
  L.push('## Answers longer than two sentences or 50 words');
  L.push('');
  if (la.count === 0) {
    L.push('_None — every placed answer is within two sentences and 50 words._');
  } else {
    L.push(
      `${la.count} of ${la.total} placed answer(s) (${pct(la.share)}) run longer than two sentences ` +
        `or 50 words (showing up to ten):`
    );
    for (const a of la.answers) {
      L.push(`- **${a.question}** (${a.paper_id}; ${a.sentences} sentences, ${a.words} words): ${a.answer}`);
    }
  }
  L.push('');

  // Extracted closed and stated open questions over the Orca 250-character
  // storage limit. These do not fail the paper; they are listed to be shortened.
  L.push('## Questions over 250 characters');
  L.push('');
  if (q250.count === 0) {
    L.push('_None — every extracted question is within 250 characters._');
  } else {
    L.push(
      `${q250.count} extracted question(s) run over 250 characters ` +
        `(${q250.closed} closed, ${q250.stated} stated open):`
    );
    for (const q of q250.questions) {
      L.push(`- [${q.kind}, ${q.chars} chars] (${q.paper_id}) ${q.question}`);
    }
  }
  L.push('');

  // Splits: intermediate questions the split step created along goal aspects, the
  // proposals it rejected by test, goals still over the fan-out max, and whether
  // the restructure step skipped because the graph was too large (SPEC.md
  // "Splitting over-full goals"; J5).
  L.push('## Splits');
  L.push('');
  if (data.restructure_skipped && data.restructure_skipped.skipped) {
    L.push(
      `_Restructure was skipped: the graph is too large for one call ` +
        `(about ${data.restructure_skipped.estimated_tokens} tokens); splitting handles over-full goals._`
    );
    L.push('');
  }
  L.push(
    `Split created **${spl.intermediates_created}** intermediate question(s) and rejected ` +
      `**${spl.rejected_total}**. ${spl.goals_over_max_count} goal(s) remain over the fan-out max ` +
      `(${run.shape.fan_out_max}).`
  );
  L.push('');
  if (Object.keys(spl.rejected_by_test).length) {
    L.push('Rejected split proposals by test:');
    for (const [t, n] of Object.entries(spl.rejected_by_test)) L.push(`- ${t}: ${n}`);
    L.push('');
  }
  if (spl.by_goal.length) {
    L.push('Goals split into intermediates:');
    for (const g of spl.by_goal) {
      L.push(`- **${g.goal_question}** (${g.goal_id}):`);
      for (const it of g.intermediates) L.push(`  - ${it.question} (${it.id})`);
    }
    L.push('');
  }
  if (spl.goals_over_max.length) {
    L.push('Goals still over the fan-out max:');
    for (const g of spl.goals_over_max) L.push(`- **${g.question}** (${g.id}, ${g.children} children)`);
    L.push('');
  }

  // Surprise: outcome shares over every goal's checks, and the goals carrying the
  // most accumulated surprise (SPEC.md "Prediction and surprise").
  const sp = metrics.surprise;
  L.push('## Surprise');
  L.push('');
  if (sp.total === 0) {
    L.push('_No children have been checked against a goal note yet._');
  } else {
    L.push(`Across ${sp.total} checked child(ren):`);
    L.push('');
    L.push('| Outcome | Share | Count |');
    L.push('| --- | --- | --- |');
    for (const k of ['expected', 'new_route', 'new_aspect', 'conflict', 'unchecked']) {
      L.push(`| ${k} | ${pct(sp.shares[k])} | ${sp.by_outcome[k]} |`);
    }
    L.push('');
    if (data.top_surprise.length) {
      L.push('**Goals with the most accumulated surprise:**');
      L.push('');
      for (const g of data.top_surprise) {
        L.push(`- **${g.question}** (${g.id}, surprise load ${g.surprise_load})`);
        for (const s of g.surprises) {
          L.push(`  - ${s.outcome} on _${s.aspect}_ (child ${s.child}): ${s.reason}`);
        }
      }
      L.push('');
    }
  }

  // Unplaced questions.
  const unplaced = graph.nodes.filter((n) => n.status === 'unplaced');
  L.push('## Questions that did not fit anywhere');
  L.push('');
  if (unplaced.length === 0) {
    L.push('_None — every question found a home._');
  } else {
    for (const n of unplaced) {
      const reason = lastReasonFor(graph, n.id);
      L.push(`- ${n.question}${reason ? ` — ${reason}` : ''}`);
    }
  }
  L.push('');

  // Surprise at the top: candidate root questions grouped from the unplaced
  // questions, for a person to decide on (SPEC.md "Prediction and surprise").
  L.push('## Surprise at the top (candidate roots)');
  L.push('');
  const rc = data.root_candidates;
  if (!rc) {
    L.push('_Not computed yet — run `qx roots`._');
  } else if (!rc.groups.length) {
    L.push('_No unplaced questions share a goal yet; no candidate roots proposed._');
  } else {
    L.push('Candidates are proposals for a person to decide on; they are never added to the graph automatically.');
    L.push('');
    const questionById = Object.fromEntries(graph.nodes.map((n) => [n.id, n.question]));
    for (const g of rc.groups) {
      L.push(`- **${g.question}**`);
      if (g.ideal) L.push(`  - _ideal:_ ${g.ideal}`);
      for (const id of g.member_ids) L.push(`  - ${questionById[id] || id} (${id})`);
    }
    L.push('');
    if (rc.ungrouped.length) {
      L.push('Still ungrouped (one unplaced question is not yet evidence of a missing goal):');
      for (const id of rc.ungrouped) L.push(`- ${questionById[id] || id} (${id})`);
      L.push('');
    }
  }

  // Rejected proposals, grouped by failed test.
  const rejections = graph.history.filter((h) => h.action === 'reject');
  L.push('## Proposed goals the reviewer turned down');
  L.push('');
  if (rejections.length === 0) {
    L.push('_None._');
  } else {
    const byTest = {};
    for (const r of rejections) {
      const t = r.failed_test || 'unspecified';
      (byTest[t] = byTest[t] || []).push(r);
    }
    for (const [test, list] of Object.entries(byTest)) {
      L.push(`**Failed the ${test} test:**`);
      for (const r of list) {
        const q = r.proposed_question ? `"${r.proposed_question}"` : '(a proposed goal)';
        L.push(`- ${q} — ${r.reason}`);
      }
      L.push('');
    }
  }

  // Papers.
  const placedPapers = graph.papers.filter((p) => p.processed);
  L.push('## Papers');
  L.push('');
  if (placedPapers.length === 0) {
    L.push('_No papers placed yet._');
  } else {
    L.push('| Paper | Year | Closed questions | Stated open questions |');
    L.push('| --- | --- | --- | --- |');
    for (const p of placedPapers) {
      const title = p.title || p.id;
      const titleCell = p.link ? `[${title}](${p.link})` : title;
      const year = p.published ? String(p.published).slice(0, 4) : '';
      const stated = metrics.stated_open_questions.per_paper[p.id] ?? 0;
      L.push(`| ${titleCell} | ${year} | ${p.closed_question_ids.length} | ${stated} |`);
    }
  }
  L.push('');

  // Papers that failed placement (retried on the next run).
  const failedPapers = graph.papers.filter((p) => p.place_error);
  if (failedPapers.length) {
    L.push('## Papers that could not be placed');
    L.push('');
    L.push('These papers were extracted but their placement failed; the next run retries them.');
    L.push('');
    for (const p of failedPapers) {
      const title = p.title || p.id;
      const titleCell = p.link ? `[${title}](${p.link})` : title;
      L.push(`- ${titleCell} — ${p.place_error}`);
    }
    L.push('');
  }

  return L.join('\n') + '\n';
}

// The most recent history reason that mentions a node id.
function lastReasonFor(graph, id) {
  for (let i = graph.history.length - 1; i >= 0; i--) {
    if (graph.history[i].node_ids.includes(id)) return graph.history[i].reason;
  }
  return null;
}

// qx report: write report.json and report.md for a run.
export function writeReport({ dir, logger = console }) {
  const data = computeReport(dir);
  const graph = readGraph(dir);
  const { reportJson, reportMd } = runPaths(dir);
  writeFileAtomic(reportJson, JSON.stringify(data, null, 2) + '\n');
  writeFileAtomic(reportMd, renderMarkdown(graph, data));
  logger.log(`Wrote ${reportJson} and ${reportMd}.`);
  return data;
}
