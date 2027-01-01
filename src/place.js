import { readConfig, readPapers, readGraph, readStage1, readNotes, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { BudgetReachedError, createRunModel, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { readRunChoices } from './choices.js';
import { validateNamed } from './validate.js';
import {
  getNode,
  buildGraphOutline,
  placementOrder,
  childrenOf,
  isGap,
  answeredInOrca,
  addOpen,
  addGap,
  addClosed,
  addAnswer,
  markUnplaced,
  recordRejection
} from './graph.js';
import { reviewProposals } from './review.js';
import { notesRun, notesConfig } from './notes.js';
import { splitRun, splitDuringPlace } from './split.js';
import { resolveNamedWork } from './named-work.js';
import { pointsAtPaper } from './wording.js';
import { readNotFit, writeNotFit, emptyNotFit, mergeNotFit } from './not-fit.js';
import { QxError } from './errors.js';

// S1 (SPEC.md v0.14 "Building a graph" steps 4.4–4.5): a *structured root* is an
// active open question with no parents and at least `fan_out_min` active open
// children that themselves have an active child (a developed sub-goal). A closed
// question is never placed directly under one — under a goal, a closed question
// reads as a partial answer to it, which nobody judged — so it is held as unplaced
// instead. Roots with fewer developed sub-goals keep today's behaviour.
export function isStructuredRoot(graph, nodeOrId) {
  const node = typeof nodeOrId === 'string' ? getNode(graph, nodeOrId) : nodeOrId;
  if (!node || node.status !== 'active' || node.kind !== 'open') return false;
  if ((node.parent_ids || []).length !== 0) return false;
  const fanMin = graph.run && graph.run.shape ? graph.run.shape.fan_out_min : 0;
  const developed = childrenOf(graph, node.id).filter(
    (c) => c.kind === 'open' && childrenOf(graph, c.id).length > 0
  ).length;
  return developed >= fanMin;
}

// Present a paper's questions with refs (C0.. for closed, S0.. for stated open).
// The central question is marked, since placement treats it (and the paper's
// stated motivation) as strong evidence for where it belongs. For a replication
// or dispute whose named earlier work is in the corpus, the named paper's own
// closed questions are offered first as `same_as` candidates, so both answers
// collect on one question (SPEC.md v0.10 "Building a graph" step 4.1).
function buildPaperQuestions(stage1, { graph, papers, paperId: namingPaperId } = {}) {
  const namedWorkCandidates = (q) => {
    const named = q.answer_type === 'replication' ? q.replicates : q.answer_type === 'dispute' ? q.disputes : null;
    if (!named || !graph || !papers) return '';
    // Never resolve to the paper being placed (a paper cannot be the earlier work
    // it names), so it is never offered its own questions as `same_as` candidates.
    const paperIds = resolveNamedWork(named, papers, namingPaperId);
    if (!paperIds.length) return '';
    const blocks = [];
    for (const paperId of paperIds) {
      const gp = (graph.papers || []).find((p) => p.id === paperId);
      if (!gp) continue;
      const qs = (gp.closed_question_ids || [])
        .map((id) => getNode(graph, id))
        .filter((n) => n && n.status === 'active' && n.kind === 'closed');
      if (!qs.length) continue;
      blocks.push(`      from ${paperId}:\n` + qs.map((n) => `        - (${n.id}) ${n.question}`).join('\n'));
    }
    if (!blocks.length) return '';
    return (
      `\n    the named work (${named}) is in the corpus as ${paperIds.join(', ')}; its closed questions, offered first for \`same_as\`:\n` +
      blocks.join('\n')
    );
  };
  const lines = [];
  (stage1.questions || []).forEach((q, i) => {
    lines.push(
      `C${i} [closed, ${q.answer_type}${q.central ? ', central' : ''}] ${q.question}\n` +
        `    answer: ${q.answer}\n` +
        `    scope: ${(q.scope || []).join('; ')}\n` +
        `    evidence: ${q.evidence_anchor}` +
        namedWorkCandidates(q)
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

// The paper's own account of the open problem it addresses, for the place prompt.
function buildStatedMotivation(stage1) {
  const m = stage1.stated_motivation;
  if (!m || !m.statement) return '(none recorded)';
  return `${m.statement} (cites the seed review: ${m.cites_seed_review ? 'yes' : 'no'})`;
}

// Phase R6: the place prompt is split into a fixed part (everything through the
// graph outline) and a per-paper part (from "## This paper" on). The fixed part
// is taken once and reused, byte-for-byte, for every paper until the next notes
// refresh or split — so the provider can cache it. Split the raw template at the
// "## This paper" heading; each half keeps only its own placeholders.
export function splitPlaceTemplate(template) {
  const idx = template.indexOf('\n## This paper');
  if (idx === -1) throw new QxError('The place prompt is missing its "## This paper" split marker.');
  const cut = idx + 1; // keep the preceding newline with the fixed part
  return { fixedTemplate: template.slice(0, cut), paperTemplate: template.slice(cut) };
}

// The fixed part: the template top through the outline, with no dependence on the
// paper (every raised question is shown; the per-paper month gate lives in the
// paper part). This is the cached prefix.
function buildFixedPart(graph, fixedTemplate) {
  return fillPlaceholders(fixedTemplate, { GRAPH_OUTLINE: buildGraphOutline(graph) });
}

// A snapshot of the graph at the moment the fixed outline was taken: which active
// nodes existed, and how many answers each closed node had. Used to build the
// "Added since the outline above" block for later papers in the batch (R6).
function takeSnapshot(graph) {
  const ids = new Set();
  const answerCounts = new Map();
  for (const n of graph.nodes) {
    if (n.status === 'active') ids.add(n.id);
    if (n.kind === 'closed') answerCounts.set(n.id, (n.answers || []).length);
  }
  return { ids, answerCounts };
}

// The "Added since the outline above" block (R6): active nodes added since the
// snapshot (id, kind, parent, markers, answer types), and snapshot closed nodes
// that have since gained an answer. The model may use these ids like any in the
// outline.
function buildAddedSince(graph, snapshot) {
  const monthOf = (pid) => {
    const p = pid ? (graph.papers || []).find((x) => x.id === pid) : null;
    return p && p.published ? String(p.published).slice(0, 7) : '?';
  };
  const lines = [];
  for (const n of graph.nodes) {
    if (n.status !== 'active') continue;
    const parent = (n.parent_ids && n.parent_ids[0]) || 'none';
    if (!snapshot.ids.has(n.id)) {
      if (n.kind === 'closed') {
        const types = (n.answers || []).map((a) => a.answer_type).join(', ');
        lines.push(`${n.id} · closed · parent ${parent} · ${n.question}${answeredInOrca(n)}${types ? ` [answers: ${types}]` : ''}`);
      } else {
        let marker = '';
        if (n.origin === 'stated_in_paper') {
          const pid = n.sources && n.sources[0] && n.sources[0].source_id;
          marker = ` [raised by ${pid || '?'}, ${monthOf(pid)}]`;
        } else if (isGap(graph, n)) {
          marker = ' [gap]';
        }
        lines.push(`${n.id} · open · parent ${parent} · ${n.question}${answeredInOrca(n)}${marker}`);
      }
    } else if (n.kind === 'closed' && (n.answers || []).length > (snapshot.answerCounts.get(n.id) || 0)) {
      const types = (n.answers || []).map((a) => a.answer_type).join(', ');
      lines.push(`${n.id} · closed · parent ${parent} · ${n.question}${answeredInOrca(n)} [now answers: ${types}] (gained an answer since the outline)`);
    }
  }
  return lines.length ? lines.join('\n') : '(nothing has been added since the outline above)';
}

// The Orca app stores a question in at most 255 characters; keep a small margin.
// A proposed open question longer than this is rejected before review, with the
// failed test `writing`, like the one-question/one-sentence check elsewhere.
const MAX_QUESTION_CHARS = 250;
const overLong = (q) => String(q || '').length > MAX_QUESTION_CHARS;

// A question something can be filed under. A decision that names one that is not
// active any more (removed in Orca, for example) is not followed.
const isOpenGoal = (node) => Boolean(node && node.status === 'active' && node.kind === 'open');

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
async function placePaper(graph, { paper, stage1, config, choices, placeProvider, judgeProvider, usagePath, notes, papers, budget, paperTemplate, fixedPart, snapshot, fetchImpl, callModelImpl, now, logger }) {
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);
  // The placing paper's month gates which raised questions are valid targets
  // (SPEC.md "Late papers", step 4.2). The outline (the cached fixed part) now
  // shows every raised question; the paper part tells the model this paper's month,
  // and the check below still redirects an answer to a later-raised question to its
  // parent goal (R6).
  const placingMonth = paper.published ? String(paper.published).slice(0, 7) : null;
  // The fixed part (through the outline) is reused byte-for-byte across the batch so
  // the provider can cache it; only the paper part changes (R6).
  const paperPart = fillPlaceholders(paperTemplate, {
    PAPER_ID: paper.id,
    PAPER_MONTH: placingMonth || 'date unknown',
    STATED_MOTIVATION: buildStatedMotivation(stage1),
    PAPER_QUESTIONS: buildPaperQuestions(stage1, { graph, papers, paperId: paper.id }),
    ADDED_SINCE: buildAddedSince(graph, snapshot)
  });
  const prompt = fixedPart + paperPart;
  const runModel = createRunModel({
    usagePath,
    prices: config.prices_usd_per_mtok,
    step: 'place',
    id: paper.id,
    maxCostUsd,
    updateNumber,
    now,
    callModelImpl
  });
  const result = await runWithRetry({
    config: placeProvider,
    basePrompt: prompt,
    cachePrefix: fixedPart,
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
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

  // What did not fit the graph this paper, for the update report (S4). Filled as
  // placement runs and returned to the caller.
  const notFit = emptyNotFit();
  const paperTitle = paper.title ?? paper.id;
  const recordFlagged = (q) => {
    if (pointsAtPaper(q.question)) notFit.flaggedAnswers.push({ paperId: paper.id, paperTitle, question: q.question });
  };
  // End a reason with a full stop so it reads as a sentence (S6.4).
  const sentence = (s) => {
    const t = String(s || '').trim();
    return !t ? t : /[.!?]$/.test(t) ? t : `${t}.`;
  };
  // A plain, owner-facing reason that a closed or raised question found no goal
  // (S6.4): names the goal that was proposed (if any) and why it was not added,
  // with no decision names or code phrases. `notAdded` is the reviewer's reason or
  // the over-long note; `proposedGoal` is the goal's text.
  const noGoalReason = ({ proposedGoal, notAdded } = {}) => {
    if (proposedGoal) {
      return `No goal covers this yet. A new goal was proposed ("${proposedGoal}") but not added: ${sentence(notAdded || 'the review did not accept it')}`;
    }
    return 'No goal covers this yet; no existing sub-goal fits it, and it cannot sit directly under the root, which already has sub-goals of its own.';
  };
  // Hold a closed question as unplaced and list it for the report (S1, S6.1): every
  // held answer, by any route, goes in heldAnswers with its plain reason.
  const markHeld = (q, answer, reason) => {
    notFit.heldAnswers.push({ paperId: paper.id, paperTitle, question: q.question, reason });
    return markUnplaced(graph, { question: q.question, answers: [answer], origin: 'extracted', rationale: reason }, { step: 'place', reason });
  };
  // Add a new closed question under `parentId` (a non-root-sensitive route), noting
  // flagged wording for the report (S3: a flagged closed question is placed as
  // usual but listed).
  const placedClosed = (q, parentId, answer, { relation, rationale, reason }) => {
    recordFlagged(q);
    return addClosed(
      graph,
      { question: q.question, parentIds: [parentId], answers: [answer], origin: 'extracted', rationale, relation },
      { step: 'place', reason }
    );
  };
  // Place a closed question under `parentId`, unless that parent is a structured
  // root — then hold it as unplaced with a plain reason (S1, S6.4).
  const fileClosed = (q, parentId, answer, { relation, rationale, reason, heldReason }) => {
    if (isStructuredRoot(graph, parentId)) return markHeld(q, answer, heldReason || noGoalReason());
    return placedClosed(q, parentId, answer, { relation, rationale, reason });
  };

  // Pre-pass over closed questions: resolve each propose_open decision into
  // either a match with an existing goal, or a group that shares one proposal.
  // Identical proposals (same question text and parent) are reviewed once.
  const existingMatch = new Map(); // closed index -> existing open node id
  const proposeGroups = new Map(); // key -> { parentId, question, rationale, members: [index] }
  closedQs.forEach((q, i) => {
    const d = byRef.get(`C${i}`);
    if (!d || d.decision !== 'propose_open' || !d.question || !d.parent_id) return;
    const parent = getNode(graph, d.parent_id);
    if (!isOpenGoal(parent)) return; // bad parent → handled as unplaced below
    // If an active open node under the same parent already states this goal,
    // place the question there instead of proposing a duplicate.
    const match = graph.nodes.find(
      (n) =>
        n.status === 'active' &&
        n.kind === 'open' &&
        n.parent_ids.includes(d.parent_id) &&
        norm(n.question) === norm(d.question)
    );
    if (match) {
      existingMatch.set(i, match.id);
      return;
    }
    const key = `${d.parent_id}\n${norm(d.question)}`;
    if (!proposeGroups.has(key)) {
      proposeGroups.set(key, { parentId: d.parent_id, question: d.question, rationale: d.rationale, ideal: d.ideal, parentRelation: d.parent_relation, members: [] });
    }
    proposeGroups.get(key).members.push(i);
  });
  const groupList = [...proposeGroups.values()];

  // The group (if any) that a given closed index's propose_open belongs to.
  const groupIndexOf = (j) => groupList.findIndex((g) => g.members.includes(j));

  // Resolve a stated open question's parent (SPEC.md v0.14 S2). `target_ref`, a
  // closed question's ref, means "the goal that question goes under"; it wins over
  // `target_id` when it resolves to a parent, otherwise `target_id` is used.
  // Returns one of:
  //   { mode: 'direct', parentId }  — a known existing/placed goal;
  //   { mode: 'waits', groupIndex } — a goal proposed in this same answer;
  //   { mode: 'none' }              — nothing resolves, so the question is not added.
  const resolveStatedParent = (d) => {
    if (d.target_ref) {
      const m = /^C(\d+)$/.exec(String(d.target_ref).trim());
      if (m) {
        const j = Number(m[1]);
        const cd = byRef.get(`C${j}`);
        if (cd) {
          if (existingMatch.has(j)) return { mode: 'direct', parentId: existingMatch.get(j) };
          const gi = groupIndexOf(j);
          if (gi !== -1) return { mode: 'waits', groupIndex: gi };
          if (cd.decision === 'place_under' && cd.target_id) {
            const t = getNode(graph, cd.target_id);
            if (t && t.kind === 'open' && t.status === 'active') return { mode: 'direct', parentId: cd.target_id };
          }
        }
      }
      // target_ref did not resolve to a parent: fall back to target_id below.
    }
    if (d.target_id) {
      const t = getNode(graph, d.target_id);
      if (isOpenGoal(t)) return { mode: 'direct', parentId: d.target_id };
    }
    return { mode: 'none' };
  };

  // Drop a stated open question that will not be added, recording it both in the
  // graph's history (recordRejection, category `stated_gap`) and in the report
  // lists (S2/S3 reasons only).
  const dropRaised = (s, parentId, failedTest, reason) => {
    recordRejection(graph, {
      proposedQuestion: s.question,
      failedTest,
      reason,
      nodeIds: parentId ? [parentId] : [],
      step: 'place',
      category: 'stated_gap'
    });
    notFit.raisedNotAdded.push({ paperId: paper.id, paperTitle, question: s.question, reason });
  };

  // Pre-pass over stated open questions: those the place model wants to place and
  // that may enter the graph become gap proposals for self-review. Implementation,
  // vague and scope_extension statements are never placed. A stated question whose
  // wording still points back at the paper is not added (S3, failed test
  // `writing`). A raised question may wait on a goal proposed in this same answer
  // (S2): it is reviewed in that goal's call and dropped if the goal is not added.
  const gapProposals = []; // { ref, question, parentId, kind, relation, statedIndex, waitsGroupIndex?, proposedGoal?, cofiled? }
  statedQs.forEach((s, i) => {
    if (s.kind === 'implementation' || s.kind === 'vague' || s.kind === 'scope_extension') return;
    const d = byRef.get(`S${i}`);
    if (!d || d.decision !== 'place_under' || (!d.target_id && !d.target_ref)) return;
    // S3: a stated open question that still points back at the paper is not added.
    if (pointsAtPaper(s.question)) {
      dropRaised(s, d.target_id || null, 'writing', 'Its wording still points back at the paper.');
      return;
    }
    const resolved = resolveStatedParent(d);
    if (resolved.mode === 'none') {
      dropRaised(s, d.target_id || null, 'fit', 'No goal it could go under was found (its target did not resolve to a goal).');
      return;
    }
    if (resolved.mode === 'direct') {
      // A raised question whose parent would be a structured root is not added (S2,
      // "Raised questions and structured roots").
      if (isStructuredRoot(graph, resolved.parentId)) {
        dropRaised(s, resolved.parentId, 'fit', `The goal it would go under is the root ${resolved.parentId}, which already has sub-goals of its own.`);
        return;
      }
      gapProposals.push({ ref: `G${i}`, question: s.question, parentId: resolved.parentId, kind: 'gap', relation: d.relation, statedIndex: i });
      return;
    }
    // resolved.mode === 'waits': review in the same call as the proposed goal, so
    // both share a parentId group; its block names that goal and its co-filed
    // questions instead of an existing parent's children.
    const gi = resolved.groupIndex;
    const group = groupList[gi];
    gapProposals.push({
      ref: `G${i}`,
      question: s.question,
      parentId: group.parentId,
      kind: 'gap',
      relation: d.relation,
      statedIndex: i,
      waitsGroupIndex: gi,
      proposedGoal: { ref: `P${gi}`, question: group.question },
      cofiled: group.members.map((j) => closedQs[j].question)
    });
  });

  // Pre-pass over closed questions the model wants to file beneath a question a
  // paper raised (decision `answer_raised`; SPEC.md v0.10 step 4.2). Each becomes
  // a `match` proposal, judged for fit and grounding exactly as the match step is.
  // The target must be an active raised (stated_in_paper) open node.
  const monthFor = (paperId) => {
    const p = (papers || []).find((x) => x.id === paperId);
    return p && p.published ? String(p.published).slice(0, 7) : 'date unknown';
  };
  const answerMonth = paper.published ? String(paper.published).slice(0, 7) : 'date unknown';
  // An answer_raised whose target was raised after this paper is invalid: a raised
  // question is a target only for a paper in the raising month or later (SPEC.md
  // v0.11 "Late papers", step 4.2). Such a decision falls back to the raised
  // question's parent goal. closed index -> fallback parent id (or null).
  const lateRaisedFallback = new Map();
  const raisedProposals = []; // { ref, kind:'match', question, parentId, relation, match, closedIndex }
  closedQs.forEach((q, i) => {
    const d = byRef.get(`C${i}`);
    if (!d || d.decision !== 'answer_raised' || !d.target_id) return;
    const target = getNode(graph, d.target_id);
    if (!target || target.kind !== 'open' || target.status !== 'active' || target.origin !== 'stated_in_paper') return;
    const raisedPaperId = (target.sources && target.sources[0] && target.sources[0].source_id) || null;
    const raisedMonth = raisedPaperId ? monthFor(raisedPaperId) : null;
    if (
      raisedMonth &&
      raisedMonth !== 'date unknown' &&
      answerMonth !== 'date unknown' &&
      raisedMonth > answerMonth
    ) {
      lateRaisedFallback.set(i, target.parent_ids[0] || null);
      return;
    }
    raisedProposals.push({
      ref: `A${i}`,
      kind: 'match',
      question: target.question,
      parentId: target.id,
      relation: d.relation,
      raisedPaperId,
      raisedPaper: raisedPaperId,
      raisedDate: raisedPaperId ? monthFor(raisedPaperId) : 'date unknown',
      match: { id: `C${i}`, question: q.question, answer: q.answer, paper: paper.id, date: answerMonth, relation: d.relation },
      closedIndex: i
    });
  });

  // One self-review pass over this paper's goal and gap proposals. Each goal
  // proposal carries the new goal's relation to its parent (`relation`) and its
  // member closed questions with their own relations, so the reviewer can judge
  // Fit (SPEC.md "Decision tests > Fit": part-of, stated as a relation).
  // Reject, before review, any proposed goal question longer than 250 characters
  // (the failed `writing` test); it is not sent to the reviewer, and its members
  // fall back to the proposed parent, exactly as a review rejection does.
  const goalProposals = groupList
    .map((g, gi) => ({ g, gi }))
    .filter(({ g }) => !overLong(g.question))
    .map(({ g, gi }) => ({
      ref: `P${gi}`,
      question: g.question,
      parentId: g.parentId,
      kind: 'goal',
      relation: g.parentRelation,
      members: g.members.map((i) => ({ question: closedQs[i].question, relation: (byRef.get(`C${i}`) || {}).relation }))
    }));
  const verdicts = await reviewProposals({
    graph,
    config,
    providerConfig: judgeProvider,
    proposals: [...goalProposals, ...gapProposals, ...raisedProposals],
    usagePath,
    fetchImpl,
    callModelImpl,
    now,
    notes,
    choices,
    budget
  });
  const verdictByRef = new Map(verdicts.map((v) => [v.ref, v]));

  // Resolve each answer_raised decision: accepted → file beneath the raised
  // question with its relation; rejected → fall back to the raised question's
  // parent goal (where it would otherwise have gone).
  const raisedPlacement = new Map(); // closed index -> { raisedId, relation } | { fallbackParent }
  for (const rp of raisedProposals) {
    const v = verdictByRef.get(rp.ref);
    if (v && v.verdict === 'accept') {
      raisedPlacement.set(rp.closedIndex, { raisedId: rp.parentId, relation: rp.relation });
    } else {
      const raised = getNode(graph, rp.parentId);
      raisedPlacement.set(rp.closedIndex, { fallbackParent: (raised && raised.parent_ids[0]) || null });
    }
  }
  // A raised question raised after this paper was never offered to review; it falls
  // back to its parent goal, with the reason recorded on placement.
  for (const [i, fallbackParent] of lateRaisedFallback) {
    raisedPlacement.set(i, { fallbackParent, raisedLate: true });
  }

  // Apply goal groups: an accepted group creates one node and takes all its
  // members; a rejected group is recorded once, and its members fall back to the
  // proposed parent.
  const goalPlacement = new Map(); // closed index -> { openId } | { fallbackParent, proposedGoal, notAdded }
  const goalNewId = new Map(); // group index -> new open node id, or null if not added
  const goalNotAddedReason = new Map(); // group index -> plain "not added" reason, when not added
  groupList.forEach((g, gi) => {
    // Over-long proposals were kept out of review above: record the writing
    // rejection and fall the members back to the proposed parent.
    if (overLong(g.question)) {
      recordRejection(graph, {
        proposedQuestion: g.question,
        failedTest: 'writing',
        reason: `A proposed goal question must be at most ${MAX_QUESTION_CHARS} characters.`,
        nodeIds: [g.parentId],
        step: 'place',
        category: 'goal'
      });
      goalNewId.set(gi, null);
      const notAdded = `it was longer than the ${MAX_QUESTION_CHARS}-character limit`;
      goalNotAddedReason.set(gi, notAdded);
      for (const i of g.members) goalPlacement.set(i, { fallbackParent: g.parentId, proposedGoal: g.question, notAdded });
      return;
    }
    const verdict = verdictByRef.get(`P${gi}`);
    if (verdict && verdict.verdict === 'accept') {
      const openId = addOpen(
        graph,
        {
          question: g.question,
          parentIds: [g.parentId],
          origin: 'generated',
          rationale: g.rationale || g.question,
          ideal: g.ideal,
          relation: g.parentRelation,
          review: { verdict: 'machine_accepted', tests: verdict.tests || [], reason: verdict.reason }
        },
        { step: 'place', reason: 'Proposed open question accepted in self-review.' }
      );
      goalNewId.set(gi, openId);
      for (const i of g.members) goalPlacement.set(i, { openId });
    } else {
      if (verdict) {
        recordRejection(graph, {
          proposedQuestion: g.question,
          failedTest: verdict.failed_test,
          tests: verdict.tests,
          reason: verdict.reason,
          nodeIds: [g.parentId],
          step: 'place',
          category: 'goal'
        });
      }
      goalNewId.set(gi, null);
      const notAdded = verdict && verdict.reason ? verdict.reason : 'the review did not accept it';
      goalNotAddedReason.set(gi, notAdded);
      for (const i of g.members) goalPlacement.set(i, { fallbackParent: g.parentId, proposedGoal: g.question, notAdded });
    }
  });

  const closedIds = [];
  const rationaleFor = (d, q) => d.reason || `Answers: ${q.question}`;

  // Place each closed question, in order.
  closedQs.forEach((q, i) => {
    const d = byRef.get(`C${i}`) || { decision: 'unplaced', reason: 'No decision returned.' };
    const answer = answerOf(paper.id, q);

    if (d.decision === 'same_as') {
      const target = getNode(graph, d.target_id);
      if (target && target.status === 'active' && target.kind === 'closed') {
        addAnswer(graph, d.target_id, answer, {
          step: 'place',
          reason: d.scope_comparison || d.reason || `Same as ${d.target_id}.`
        });
        closedIds.push(d.target_id);
        return;
      }
    }

    if (d.decision === 'place_under') {
      const target = getNode(graph, d.target_id);
      if (isOpenGoal(target)) {
        // S1: a closed question is never placed directly under a structured root.
        closedIds.push(
          fileClosed(q, d.target_id, answer, {
            relation: d.relation,
            rationale: rationaleFor(d, q),
            reason: d.reason || `Placed under ${d.target_id}.`,
            heldReason: noGoalReason()
          })
        );
        return;
      }
    }

    if (d.decision === 'answer_raised') {
      const placement = raisedPlacement.get(i);
      if (placement && placement.raisedId) {
        // A raised question is never a root, so no structured-root check is needed.
        closedIds.push(
          placedClosed(q, placement.raisedId, answer, {
            relation: placement.relation || d.relation,
            rationale: rationaleFor(d, q),
            reason: d.reason || `Answers raised question ${placement.raisedId}.`
          })
        );
        return;
      }
      if (placement && placement.fallbackParent) {
        const parent = getNode(graph, placement.fallbackParent);
        if (isOpenGoal(parent)) {
          const reason = placement.raisedLate
            ? `Raised question was raised after this paper; placed under its parent goal ${placement.fallbackParent}.`
            : `Raised-question placement rejected; placed under ${placement.fallbackParent}.`;
          // S1: the fallback parent may be a structured root.
          closedIds.push(
            fileClosed(q, placement.fallbackParent, answer, {
              relation: d.relation,
              rationale: rationaleFor(d, q),
              reason,
              heldReason: noGoalReason()
            })
          );
          return;
        }
      }
      // No valid raised question was built (target was not a raised question): if
      // the target is an open node, file it there directly — unless it is a
      // structured root (S1).
      const target = getNode(graph, d.target_id);
      if (isOpenGoal(target)) {
        closedIds.push(
          fileClosed(q, d.target_id, answer, {
            relation: d.relation,
            rationale: rationaleFor(d, q),
            reason: d.reason || `Placed under ${d.target_id}.`,
            heldReason: noGoalReason()
          })
        );
        return;
      }
    }

    if (d.decision === 'propose_open') {
      // Matched an existing goal under the same parent.
      if (existingMatch.has(i)) {
        const openId = existingMatch.get(i);
        closedIds.push(
          placedClosed(q, openId, answer, {
            relation: d.relation,
            rationale: rationaleFor(d, q),
            reason: `Placed under existing goal ${openId}.`
          })
        );
        return;
      }
      const placement = goalPlacement.get(i);
      if (placement && placement.openId) {
        closedIds.push(
          placedClosed(q, placement.openId, answer, {
            relation: d.relation,
            rationale: rationaleFor(d, q),
            reason: undefined
          })
        );
        return;
      }
      if (placement && placement.fallbackParent) {
        const parent = getNode(graph, placement.fallbackParent);
        if (isOpenGoal(parent)) {
          // S1: the proposed goal was rejected, and its parent may be a structured
          // root; the held reason names the goal and why it was not added (S6.4).
          closedIds.push(
            fileClosed(q, placement.fallbackParent, answer, {
              relation: d.relation,
              rationale: rationaleFor(d, q),
              reason: `Proposed open question rejected; placed under ${placement.fallbackParent}.`,
              heldReason: noGoalReason({ proposedGoal: placement.proposedGoal, notAdded: placement.notAdded })
            })
          );
          return;
        }
      }
    }

    // unplaced (the model's own decision), or any decision that could not be
    // applied: hold it and list it with its reason (S6.1).
    closedIds.push(markHeld(q, answer, d.reason || 'No fitting goal; held as unplaced.'));
  });

  // Place stated open questions that passed self-review as gap questions; record
  // the rejected ones. (Implementation, vague and scope_extension statements, and
  // ones dropped in the pre-pass for S2/S3 reasons, were never proposed.)
  const gapByIndex = new Map(gapProposals.map((g) => [g.statedIndex, g]));
  statedQs.forEach((s, i) => {
    const proposal = gapByIndex.get(i);
    if (!proposal) return;
    const d = byRef.get(`S${i}`);
    // A raised question waiting on a goal proposed in this same answer is not added
    // if that goal was not added, whatever its own verdict (S2).
    let parentId = proposal.parentId;
    if (proposal.waitsGroupIndex != null) {
      const newGoalId = goalNewId.get(proposal.waitsGroupIndex);
      if (!newGoalId) {
        // S6.4: name the goal that was proposed and why it was not added, plainly.
        dropRaised(
          s,
          proposal.parentId,
          'fit',
          noGoalReason({ proposedGoal: proposal.proposedGoal && proposal.proposedGoal.question, notAdded: goalNotAddedReason.get(proposal.waitsGroupIndex) })
        );
        return;
      }
      parentId = newGoalId;
    }
    const verdict = verdictByRef.get(`G${i}`);
    if (verdict && verdict.verdict === 'accept') {
      addGap(
        graph,
        {
          question: s.question,
          parentIds: [parentId],
          origin: 'stated_in_paper',
          sources: [{ source_id: paper.id, anchor: s.evidence_anchor }],
          dependsOn: s.depends_on,
          rationale: (d && d.reason) || 'Gap stated by the paper.'
        },
        { step: 'place', reason: (d && d.reason) || `Gap placed under ${parentId}.` }
      );
    } else if (verdict) {
      recordRejection(graph, {
        proposedQuestion: s.question,
        failedTest: verdict.failed_test,
        tests: verdict.tests,
        reason: verdict.reason,
        nodeIds: [parentId],
        step: 'place',
        category: 'stated_gap'
      });
    }
  });

  // Record this paper's position in placement order and whether it was late:
  // placed while the graph already held a paper published in a later calendar
  // month (SPEC.md v0.11 "Late papers > Recording order"). Papers in the same
  // month are never late with respect to one another.
  const placedSoFar = graph.papers.filter((p) => p.processed);
  const maxSeq = placedSoFar.reduce((m, p) => Math.max(m, Number.isInteger(p.placed_seq) ? p.placed_seq : 0), 0);
  const latestMonth = placedSoFar
    .map((p) => (p.published ? String(p.published).slice(0, 7) : null))
    .filter(Boolean)
    .sort()
    .slice(-1)[0] || null;
  const late = Boolean(placingMonth && latestMonth && placingMonth < latestMonth);

  graph.papers.push({
    id: paper.id,
    title: paper.title ?? null,
    link: paper.url ?? null,
    published: paper.published ?? null,
    screen: paper.screen,
    processed: true,
    closed_question_ids: closedIds,
    placed_seq: maxSeq + 1,
    late
  });

  return notFit;
}

// qx place: file every processed, not-yet-placed paper's questions into the
// graph, in chronological order.
export async function placeRun({
  dir,
  env = process.env,
  onlyPaperIds = null,
  budget,
  // When given (by `qx update`), what did not fit the graph is accumulated here,
  // across stops and resumes, for the update report (S4). A rerun that places no
  // new paper leaves the existing record untouched.
  notFitPath = null,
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
  const choices = readRunChoices(dir);
  let notes = readNotes(dir);
  const { refresh_every_papers: refreshEvery } = notesConfig(config);
  const only = onlyPaperIds ? new Set(onlyPaperIds) : null;
  // Split the place prompt into a cached fixed part (through the outline) and a
  // per-paper part; the fixed part is re-taken only at a refresh or split (R6).
  const { fixedTemplate, paperTemplate } = splitPlaceTemplate(loadPromptByName('place', { choices }).text);

  // Backfill placement positions on a pre-v0.11 graph before placing anything new
  // (SPEC.md v0.11 "Late papers > Recording order"): the existing placed papers
  // get a `placed_seq` in publication order, all `late: false`, so later placements
  // continue the sequence from the right maximum.
  const alreadyPlaced = graph.papers.filter((p) => p.processed);
  if (alreadyPlaced.length && alreadyPlaced.every((p) => !Number.isInteger(p.placed_seq))) {
    placementOrder(graph).forEach((id, i) => {
      const p = graph.papers.find((x) => x.id === id);
      if (p) {
        p.placed_seq = i + 1;
        p.late = false;
      }
    });
    writeJsonAtomic(graphPath, graph);
  }

  // A paper is done only once it is placed successfully (processed: true in the
  // graph). Papers recorded with a place_error are retried on this invocation.
  const placedOk = new Set(graph.papers.filter((p) => p.processed).map((p) => p.id));
  const pending = state.papers
    .filter((p) => p.processed && !placedOk.has(p.id) && (!only || only.has(p.id)))
    .sort((a, b) => String(a.published).localeCompare(String(b.published)));

  // Take the fixed outline once; reuse it (byte-for-byte) until the next refresh
  // or split, which recompute it from the current graph (R6).
  let fixedPart = buildFixedPart(graph, fixedTemplate);
  let snapshot = takeSnapshot(graph);

  // The running record of what did not fit the graph (S4); seeded from any prior
  // invocation's file so a resumed update keeps a complete record.
  const notFitAcc = notFitPath ? readNotFit(notFitPath) : null;

  let placedCount = 0;
  let failedCount = 0;
  let sinceRefresh = 0;
  for (const paper of pending) {
    const stage1 = readStage1(dir, paper.id);
    if (!stage1) {
      logger.error(`No stage 1 record for ${paper.id}; skipping.`);
      continue;
    }
    // Papers are placed only after verification (SPEC.md "The paper's own
    // framing > Answer verification"): skip any not yet verified by "qx verify".
    if (!Array.isArray(stage1.verification)) {
      logger.error(`${paper.id} is not verified yet; run "qx verify" first — skipping.`);
      continue;
    }
    // Drop any prior record for this paper (e.g. a previous place_error) so a
    // retry neither duplicates it nor keeps a stale failure.
    graph.papers = graph.papers.filter((p) => p.id !== paper.id);
    // Work on a clone so a failed or budget-stopped paper leaves the graph as it
    // was before this paper.
    const draft = structuredClone(graph);
    try {
      const paperNotFit = await placePaper(draft, {
        paper,
        stage1,
        config,
        choices,
        placeProvider,
        judgeProvider,
        usagePath,
        notes,
        papers: state.papers,
        budget,
        paperTemplate,
        fixedPart,
        snapshot,
        fetchImpl,
        callModelImpl,
        now,
        logger
      });
      graph = draft;
      writeJsonAtomic(graphPath, graph);
      // Persist what did not fit, now that this paper committed to the graph (S4).
      if (notFitAcc) {
        mergeNotFit(notFitAcc, paperNotFit);
        writeNotFit(notFitPath, notFitAcc);
      }
      placedCount += 1;
      sinceRefresh += 1;
      logger.log(`Placed ${paper.id}.`);

      // Refresh goal notes every `refresh_every_papers` successfully placed
      // papers, so each batch is checked against a current expectation (SPEC.md
      // "Building a graph" step 4, "Prediction and surprise"). A failed paper does
      // not count toward the batch. A budget stop from notes stops placement too.
      if (sinceRefresh >= refreshEvery) {
        sinceRefresh = 0;
        const nr = await notesRun({ dir, env, budget, fetchImpl, callModelImpl, now, logger });
        notes = readNotes(dir);
        if (nr.stopped) return { stopped: true, placed: placedCount, failed: failedCount, graph };

        // Split over-full goals after the periodic refresh, so goals never grow
        // far past the band (SPEC.md "Splitting over-full goals"; J2). Split
        // mutates graph.json on disk, so reload it here; then refresh notes again,
        // which touches only the goals the split changed (they were flagged
        // `needs_refresh`, and new intermediates have no note yet).
        if (splitDuringPlace(config)) {
          const sr = await splitRun({ dir, env, budget, inUpdate: Boolean(budget && budget.updateNumber != null), fetchImpl, callModelImpl, now, logger });
          graph = readGraph(dir);
          notes = readNotes(dir);
          if (sr.stopped) return { stopped: true, placed: placedCount, failed: failedCount, graph };
          const nr2 = await notesRun({ dir, env, budget, fetchImpl, callModelImpl, now, logger });
          notes = readNotes(dir);
          if (nr2.stopped) return { stopped: true, placed: placedCount, failed: failedCount, graph };
        }
        // Re-take the outline (and its snapshot) now that the refresh and any split
        // have run, so the next batch is placed against a current fixed part (R6).
        fixedPart = buildFixedPart(graph, fixedTemplate);
        snapshot = takeSnapshot(graph);
      }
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
