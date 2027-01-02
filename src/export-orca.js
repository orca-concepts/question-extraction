import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootDir } from './paths.js';
import { existsSync } from 'node:fs';
import { readGraph, readPapers, readStage1, readConfig, readNotes, readReasons, readApproaches, readCompareTags, readCodeLinks, readLaterWork, readSentences, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic } from './atomic.js';
import { plainTitle } from './text.js';
import { childrenOf, orcaMarks } from './graph.js';
import { reasonSources, hashSource, newAngleFor } from './reasons.js';
import { resolveNamedWork } from './named-work.js';
import { exportSourceFields } from './update-runs.js';
import { buildChoicesSheet } from './choices.js';
import {
  whereFor,
  namesFor,
  drawnFromFor,
  causeByNode,
  approachesFor,
  bearsOnFor,
  exportedSentences,
  answerText,
  SENTENCE_SECTIONS,
  MAX_SENTENCES,
  MAX_SENTENCE_TEXT,
  MAX_SENTENCE_QUESTIONS,
  codeUrlFor,
  measuredFor,
  buildProvides,
  MEASURED_GROUP
} from './export-fields.js';
import { QxError } from './errors.js';

// qx export orca <run>: write runs/<run>/orca-import.json in the orca-import/1
// format (orca-public/docs/IMPORT_FORMAT.md), built from graph.json, papers.json
// and the stage 1 records. Read-only on the graph; the Orca app imports the file.

const FORMAT = 'orca-import/1';
const MAX_TEXT = 255; // Orca stores a question in at most 255 characters.

// The tag groups shipped with every export (IMPORT_FORMAT "tag_groups"). Keys and
// value keys are stable; Orca keeps owner-edited names on re-import.
export const TAG_GROUPS = [
  {
    key: 'kind',
    name: 'Kind',
    applies_to: 'question',
    multi: false,
    show_on_cards: true,
    // "goal" and "paper_open" were dropped (readers found them unhelpful — nearly
    // every goal is tool-built, and a paper-raised question already shows its
    // "Raised by" paper); "answered" was only ever listed, never emitted.
    values: [
      { key: 'review_goal', label: 'From the review' },
      { key: 'ai_open', label: 'AI-written open question' }
    ]
  },
  {
    key: 'answer_type',
    name: 'Answer type',
    applies_to: 'answer',
    multi: false,
    show_on_cards: true,
    values: [
      { key: 'direct', label: 'Direct' },
      { key: 'partial', label: 'Partial' },
      { key: 'null', label: 'No effect found' },
      { key: 'method', label: 'Method' },
      { key: 'replication', label: 'Replication' },
      { key: 'dispute', label: 'Dispute' },
      { key: 'theoretical', label: 'Theoretical' }
    ]
  },
  {
    key: 'central',
    name: 'Central question',
    applies_to: 'answer',
    multi: false,
    show_on_cards: false,
    values: [{ key: 'yes', label: 'Central question of the paper' }]
  },
  {
    key: 'gap_type',
    name: 'Gap type',
    applies_to: 'question',
    multi: false,
    show_on_cards: true,
    values: [
      { key: 'missing_aspect', label: 'Missing aspect' },
      { key: 'untried_route', label: 'Untried route' },
      { key: 'missing_comparison', label: 'Missing comparison' },
      { key: 'unresolved_dispute', label: 'Unresolved dispute' },
      { key: 'unmet_dependency', label: 'Unmet dependency' },
      { key: 'shared_assumption', label: 'Shared untested assumption' },
      { key: 'qualified_result', label: 'Qualified result' },
      { key: 'untested_bridge', label: 'Untested bridge' }
    ]
  },
  {
    key: 'placement',
    name: 'Placement',
    applies_to: 'question',
    multi: false,
    show_on_cards: true,
    values: [{ key: 'no_subgoal', label: 'Not grouped yet' }]
  },
  // Y4: "What was measured", shipped with every export (its values come from
  // compare_tags.json). Declared here so the "only values in use" filter keeps only
  // the values at least one question carries.
  MEASURED_GROUP
];

// SPEC.md's version (the "Version X.Y." line near the top). Used for source.version.
export function specVersion() {
  const text = readFileSync(join(rootDir, 'SPEC.md'), 'utf8');
  const m = text.match(/Version\s+([\d]+(?:\.[\d]+)*)/);
  if (!m) throw new QxError('Could not read the version from SPEC.md.');
  return m[1];
}

// Today's date in local time as YYYY-MM-DD.
export function localDate(now = new Date()) {
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

// The `kind` tag value for a node (IMPORT_FORMAT: the question's origin). Closed
// nodes are "answered"; a generated gap (any open node with a gap_type) is
// "ai_open"; otherwise the origin decides.
export function kindValue(node) {
  if (node.kind === 'closed') return 'answered';
  if (node.gap_type) return 'ai_open';
  if (node.origin === 'seed_review') return 'review_goal';
  if (node.origin === 'stated_in_paper') return 'paper_open';
  // generated goals proposed during placement, restructure/split intermediates,
  // merge results — all genuine goals.
  return 'goal';
}

// Only "review_goal" and "ai_open" are emitted as Kind tags. The other kinds a
// node can map to ("answered", "goal", "paper_open") are left untagged: closed
// answers already read as answered, nearly every goal is tool-built, and a
// paper-raised question already shows its "Raised by" paper (SPEC.md "Exporting
// to Orca").
const EMITTED_KINDS = new Set(['review_goal', 'ai_open']);

// The `raised_by` item for a goal that came from the seed review: the review's
// URL with a title naming the section it was drawn from. The section number is
// the leading number in `seed_review.section` ("2.1.2 …" -> "2.1.2"); with no
// such number the title stands alone. Returns null when there is no URL.
export function seedReviewRaisedBy(seedReview) {
  if (!seedReview || !seedReview.url) return null;
  const m = String(seedReview.section || '').match(/^\s*(\d+(?:\.\d+)*)/);
  const base = seedReview.title || '';
  let title = m ? `${base} (section ${m[1]})` : base;
  if (title.length > MAX_TEXT) title = title.slice(0, MAX_TEXT);
  return { url: seedReview.url, title };
}

// Shorten a question to at most `max` characters, ending in "…" at a word
// boundary (SPEC.md H: questions are capped at 250, but an over-long one is
// shortened rather than failing the export).
export function shortenQuestion(text, max = MAX_TEXT) {
  if (text.length <= max) return text;
  const slice = text.slice(0, max - 1); // leave room for the one-character "…"
  const lastSpace = slice.lastIndexOf(' ');
  const base = lastSpace > 0 ? slice.slice(0, lastSpace) : slice;
  return base.replace(/[\s.,;:–—-]+$/, '') + '…';
}

// The publication venue for an answer's "Published in": a journal or conference
// name if papers.json records one, else "arXiv" for an arXiv paper, else nothing.
function publisherFor(meta) {
  const venue = meta.venue || meta.journal || meta.conference;
  if (venue) return venue;
  const link = meta.link || meta.url || '';
  if (meta.arxiv_id || /^arxiv-/.test(meta.id || '') || /arxiv\.org/.test(link)) return 'arXiv';
  return undefined;
}

// Match a graph answer back to its stage 1 question, so the `central` and
// `answer_check` tags can be read. The answer carries the (verified) answer text
// and the evidence anchor the stage 1 question had, so match on both. An answer that a
// person edited in Orca is matched by the text it had before (`orca.was`).
function matchStage1Question(stage1, answer) {
  if (!stage1 || !Array.isArray(stage1.questions)) return null;
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const text = norm(answer.orca ? answer.orca.was : answer.answer);
  const byAnchorAndAnswer = stage1.questions.filter(
    (q) => q.evidence_anchor === answer.evidence_anchor && norm(q.answer) === text
  );
  if (byAnchorAndAnswer.length === 1) return byAnchorAndAnswer[0];
  const byAnswer = stage1.questions.filter((q) => norm(q.answer) === text);
  if (byAnswer.length === 1) return byAnswer[0];
  const byAnchor = stage1.questions.filter((q) => q.evidence_anchor === answer.evidence_anchor);
  if (byAnchor.length === 1) return byAnchor[0];
  return null;
}

// Build the orca-import/1 object from the graph, papers.json and a stage-1 reader.
// `getStage1(paperId)` returns a stage 1 record or null. Returns { data, warnings,
// counts }; over-long questions are shortened here and each noted in `warnings`.
export function buildOrcaImport({
  graph,
  papers = [],
  getStage1 = () => null,
  version,
  generatedOn,
  sourceFields = null,
  includeRelations = true,
  reasons = {},
  notes = {},
  // Phase Y side files. `approaches`/`codeLinks` being null means the run has no
  // such file, so their kinds are left out of `provides` and never emitted.
  approaches = null,
  compareTags = {},
  codeLinks = null,
  // Phase AB: the readings of later_work.json, or null when the run has none.
  laterWork = null,
  // Phase AB3: the list of sentences.json, or null when the run has none.
  sentences = null
}) {
  const runName = (graph.run && graph.run.name) || 'run';
  const warnings = [];
  const hasApproaches = approaches != null;
  const hasCodeLinks = codeLinks != null;
  const hasLaterWork = laterWork != null;
  const hasSentences = sentences != null;
  const approachesStore = approaches || {};
  const codeLinksStore = codeLinks || {};

  // Phase Y2: `cause` for every node, from history, and the set of question ids
  // that will be exported (so drawn_from and approaches reference only real ones).
  const causeMap = causeByNode(graph);

  // Reader-facing reasons (U2/U4): the question that each active node's wording
  // applies to, and whether reasons.json still holds an up-to-date, worded reason
  // for it (the source hash must still match). A `new_angle` on a closed question is
  // read straight from the goal notes (U3).
  const reasonSrcById = new Map(reasonSources(graph).map((s) => [s.id, s]));
  let reasonsEmitted = 0;
  let newAnglesEmitted = 0;

  // Phase R9: when relations are held back, the gaps the `conflicts` step added are
  // not exported — unless a gap has since gained something beneath it, so nothing
  // loses its parent — and the cross-branch answer notes are omitted. The
  // conflicts-step gaps are known from history.
  const conflictsGapIds = new Set();
  for (const h of graph.history || []) {
    if (h.step === 'conflicts' && h.action === 'add_gap') for (const id of h.node_ids || []) conflictsGapIds.add(id);
  }
  let relationGapsHeldBack = 0;

  // Merge graph.papers (link, title, published) with papers.json (arxiv_id, venue).
  const pjById = new Map((papers || []).map((p) => [p.id, p]));
  const metaById = new Map();
  for (const gp of graph.papers || []) metaById.set(gp.id, { ...(pjById.get(gp.id) || {}), ...gp });
  for (const p of papers || []) if (!metaById.has(p.id)) metaById.set(p.id, p);

  const active = graph.nodes.filter((n) => n.status === 'active');
  const activeIds = new Set(active.map((n) => n.id));
  const activeById = new Map(active.map((n) => [n.id, n]));
  // A root question is an active open question with no parents.
  const isRoot = (n) => Boolean(n) && n.kind === 'open' && !(n.parent_ids && n.parent_ids.length);
  // The "raised by" item for every goal drawn from the seed review.
  const seedRaisedBy = seedReviewRaisedBy(graph.run && graph.run.seed_review);

  // Phase Y2: the active nodes that will be exported (the same held-back rule as
  // the question loop below), and each one's first parent. `drawn_from` and
  // `approaches` reference only questions that are really in the file.
  const heldBack = (node) =>
    !includeRelations && conflictsGapIds.has(node.id) && childrenOf(graph, node.id).length === 0;
  const exportedQuestionIds = new Set(active.filter((n) => !heldBack(n)).map((n) => n.id));
  const firstParentOf = (id) => {
    const n = activeById.get(id);
    return n && n.parent_ids && n.parent_ids.length ? n.parent_ids[0] : null;
  };

  const questions = [];
  const kindCounts = {};
  for (const node of active) {
    // Hold back a conflicts-step gap when relations are excluded, unless it has
    // gained children (R9).
    if (!includeRelations && conflictsGapIds.has(node.id) && childrenOf(graph, node.id).length === 0) {
      relationGapsHeldBack += 1;
      continue;
    }
    const parent = node.parent_ids && node.parent_ids.length ? node.parent_ids[0] : null;
    if (node.parent_ids && node.parent_ids.length > 1) {
      warnings.push(
        `question ${node.id} also placed under ${node.parent_ids.slice(1).join(', ')}; only the first parent (${parent}) was exported.`
      );
    }
    let text = node.question;
    if (text.length > MAX_TEXT) {
      const shortened = shortenQuestion(text);
      warnings.push(`question ${node.id} was ${text.length} characters; shortened to "${shortened}".`);
      text = shortened;
    }
    // Only review_goal and ai_open carry a Kind tag; every other kind is left
    // untagged (SPEC.md "Exporting to Orca").
    const kind = kindValue(node);
    const tags = {};
    if (EMITTED_KINDS.has(kind)) {
      tags.kind = [kind];
      kindCounts[kind] = (kindCounts[kind] || 0) + 1;
    }
    if (node.gap_type) tags.gap_type = [node.gap_type];
    // A closed question whose first parent is a root question fits no sub-goal
    // yet; tag it so Orca does not read it as a direct partial answer to the root.
    // Not so for a question a person added: they chose its place (AA5).
    if (node.kind === 'closed' && node.origin !== 'person' && parent && isRoot(activeById.get(parent))) {
      tags.placement = ['no_subgoal'];
    }
    const q = { id: node.id, text, parent, tags };
    // A question that a person added goes back with its number there, so that the import
    // connects the two (AA5).
    if (node.orca && node.orca.edge) q.orca = node.orca.edge;

    // A question stated in a paper records the paper that raised it as a plain
    // URL string; a goal drawn from the seed review records the review as a
    // { url, title } item naming its section (Orca Phase 76 accepts either form;
    // unknown fields are ignored by the importer).
    if (node.origin === 'stated_in_paper') {
      const sourceId = node.sources && node.sources[0] && node.sources[0].source_id;
      const meta = sourceId ? metaById.get(sourceId) : null;
      const link = meta && (meta.link || meta.url);
      if (link) q.raised_by = [link];
      else if (sourceId) warnings.push(`question ${node.id} was raised by ${sourceId}, which is not in papers.json; raised_by omitted.`);
    } else if (node.kind === 'open' && node.origin === 'seed_review' && seedRaisedBy) {
      q.raised_by = [seedRaisedBy];
    }

    // A reader-facing reason (U4): exported only when reasons.json holds a worded
    // text whose source_hash still matches the node's current reason source.
    const src = reasonSrcById.get(node.id);
    const stored = reasons[node.id];
    if (src && stored && stored.text && stored.source_hash === hashSource(src)) {
      const r = String(stored.text);
      if (r.length >= 1 && r.length <= 300) {
        q.reason = r;
        reasonsEmitted += 1;
      }
    }

    // A new angle (U4): a closed question whose check against a goal's note came out
    // `new_aspect`, taken straight from the notes (U3). Its parent must be an active
    // exported question above it.
    if (node.kind === 'closed') {
      const na = newAngleFor(graph, notes, node);
      if (na && na.text.length >= 1 && na.text.length <= 200 && activeIds.has(na.parent)) {
        q.new_angle = { parent: na.parent, text: na.text };
        newAnglesEmitted += 1;
      }
    }

    // Phase Y2: `cause` (from history, always applied like `reason`) and
    // `drawn_from` (a generated question's grounds, only ids in the file).
    const cause = causeMap.get(node.id);
    if (cause) q.cause = cause;
    const drawnFrom = drawnFromFor(node, exportedQuestionIds);
    if (drawnFrom) q.drawn_from = drawnFrom;

    // Phase Y2: `approaches` for a goal with a stored, usable entry (gated by
    // provides). Only children in the file under this page count; ids are the
    // stored colours.
    if (hasApproaches) {
      const isExportedChild = (id) => exportedQuestionIds.has(id) && firstParentOf(id) === node.id;
      const { approaches: app, warnings: aw } = approachesFor(approachesStore[node.id], isExportedChild);
      for (const w of aw) warnings.push(`question ${node.id}: ${w}`);
      if (app) q.approaches = app;
    }

    // Phase Y4: the "What was measured" tags for a closed question, while its
    // compare_tags hash still fits the wording.
    if (node.kind === 'closed') {
      const measured = measuredFor(node, compareTags);
      if (measured.length) tags.measured = measured;
    }
    if (node.origin === 'person' && !Object.keys(tags).length) delete q.tags;

    questions.push(q);
  }

  // One answer per paper on each active closed node.
  // Phase AB: later work that changes how an earlier answer reads, as a field of the
  // later answer. It does not depend on `includeRelations`, which also lets through
  // the questions an AI drew from the same relations.
  const bearsOn = bearsOnFor(
    graph,
    (pid) => {
      const m = metaById.get(pid) || {};
      return m.published || m.published_on || '';
    },
    laterWork || {}
  );

  const answers = [];
  const saidByAnswer = new Map(); // answer id -> what it says, for the sentences (AB3)
  const seenAnswerIds = new Set();
  for (const node of active) {
    if (node.kind !== 'closed') continue;
    // Relations across branches (SPEC v0.12 "Relations across branches > Apply"):
    // a closed question linked to a related question elsewhere in the graph gets a
    // note appended to its answers. For a conflict, both answers name the other
    // paper ("Conflicts with: … (elsewhere in the graph)."). For a qualification,
    // only the earlier answer names the later paper ("Later work bearing on this:
    // …."). Either way a paper already answering this same question is skipped. A
    // scope gap adds no export note.
    const relationNotes = [];
    if (includeRelations && Array.isArray(node.relations) && node.relations.length) {
      const thisPapers = new Set((node.answers || []).map((a) => a.paper_id));
      const publishedOf = (pid) => {
        const m = metaById.get(pid) || {};
        return m.published || m.published_on || '';
      };
      const earliestDateOf = (n) => {
        let best = null;
        for (const a of n.answers || []) {
          const d = publishedOf(a.paper_id);
          if (d && (!best || d < best)) best = d;
        }
        return best;
      };
      // Distinct titles of another node's answer papers not already on this node.
      const titlesOf = (n) => {
        const out = [];
        const seen = new Set();
        for (const a of n.answers || []) {
          if (thisPapers.has(a.paper_id)) continue; // already on the same question
          const m = metaById.get(a.paper_id) || {};
          const title = plainTitle(m.title || '') || a.paper_id;
          if (seen.has(title)) continue;
          seen.add(title);
          out.push(title);
        }
        return out;
      };
      const seenNotes = new Set();
      for (const rel of node.relations) {
        const other = activeById.get(rel.id);
        if (!other) continue;
        if (rel.relation === 'conflict') {
          for (const t of titlesOf(other)) {
            const line = `Conflicts with: ${t} (elsewhere in the graph).`;
            if (!seenNotes.has(line)) { seenNotes.add(line); relationNotes.push(line); }
          }
        } else if (rel.relation === 'qualifies' && !hasLaterWork) { // with later_work.json it is a field of its own (AB1)
          const myDate = earliestDateOf(node);
          const otherDate = earliestDateOf(other);
          if (myDate && otherDate && myDate < otherDate) {
            for (const t of titlesOf(other)) {
              const line = `Later work bearing on this: ${t}.`;
              if (!seenNotes.has(line)) { seenNotes.add(line); relationNotes.push(line); }
            }
          }
        }
        // scope_gap: no export note.
      }
    }
    for (const answer of node.answers || []) {
      const id = `${node.id}:${answer.paper_id}`;
      if (seenAnswerIds.has(id)) {
        warnings.push(`answer ${id} appears more than once on ${node.id}; only the first was exported.`);
        continue;
      }
      seenAnswerIds.add(id);
      const meta = metaById.get(answer.paper_id) || { id: answer.paper_id };
      const stage1 = getStage1(answer.paper_id);
      const s1q = matchStage1Question(stage1, answer);

      // A replication or dispute whose named earlier work is not answered on this
      // same question gets that work appended to the comment, so the label always
      // points at something (SPEC.md "Exporting to Orca").
      const type = answer.answer_type;
      const named = s1q && (type === 'replication' ? s1q.replicates : type === 'dispute' ? s1q.disputes : null);
      let comment = answer.answer;
      // Whether a replication/dispute label stands alone: it has no named earlier
      // work to append and no earlier paper's answer on this same question to point
      // at. Then the label is dropped (below), so it never stands alone.
      let labelStandsAlone = false;
      if (type === 'replication' || type === 'dispute') {
        // Resolve the named work, excluding this answer's own paper — a paper is
        // never the earlier work it names — so it resolves only to *different*
        // corpus papers (then a node with only this one answer still needs the work
        // appended, since nothing else on the question is the named work).
        const namedPaperIds = named ? resolveNamedWork(named, papers, answer.paper_id) : [];
        const onSameQuestion = namedPaperIds.some((pid) => (node.answers || []).some((a2) => a2.paper_id === pid));
        if (named && !onSameQuestion) {
          const verb = type === 'replication' ? 'Repeats' : 'Conflicts with';
          const work = String(named).trim().replace(/\.+$/, '');
          comment = `${comment} ${verb}: ${work}.`.trim();
        }
        const publishedOf = (pid) => {
          const m = metaById.get(pid) || {};
          return m.published || m.published_on || '';
        };
        const thisDate = publishedOf(answer.paper_id);
        const hasEarlierAnswer = (node.answers || []).some(
          (a2) => a2 !== answer && publishedOf(a2.paper_id) && thisDate && publishedOf(a2.paper_id) < thisDate
        );
        labelStandsAlone = !named && !hasEarlierAnswer;
      }

      // Append any cross-branch relation notes (SPEC v0.12).
      if (relationNotes.length) comment = `${comment} ${relationNotes.join(' ')}`.trim();

      // No answer-type tag on direct answers — the common case (SPEC.md). Whether
      // verification corrected the answer is run bookkeeping, not a reader tag, so
      // there is no answer_check group. A replication/dispute label that would
      // stand alone is dropped too.
      const tags = {};
      if (type && type !== 'direct' && !labelStandsAlone) tags.answer_type = [type];
      if (s1q && s1q.central) tags.central = ['yes'];

      const entry = {
        id,
        question: node.id,
        url: meta.link || meta.url || '',
        title: plainTitle(meta.title || ''),
        published_on: meta.published || meta.published_on || '',
        comment,
        tags
      };
      const publisher = publisherFor(meta);
      if (publisher) entry.publisher = publisher;
      // An answer that a person edited in Orca goes back word for word, with nothing
      // added to its comment (AA5).
      if (answer.orca) {
        for (const k of ['url', 'title', 'published_on']) if (answer.orca[k]) entry[k] = answer.orca[k];
        if (answer.orca.publisher) entry.publisher = answer.orca.publisher;
        else delete entry.publisher;
        entry.comment = answer.orca.text;
      }

      // Phase Y2: `where` (the evidence anchor) and `names` (the earlier work a
      // replication/dispute names, from the stage 1 question).
      const where = whereFor(answer);
      if (where) entry.where = where;
      const names = namesFor({ stage1Question: s1q, answerType: type, paperId: answer.paper_id, papers });
      if (names) entry.names = names;

      // Phase Y3: `code_url` for the paper (gated by provides; dead links excluded).
      if (hasCodeLinks) {
        const codeUrl = codeUrlFor(answer.paper_id, codeLinksStore);
        if (codeUrl) entry.code_url = codeUrl;
      }

      // Phase AB: `bears_on`, the earlier answers that this later one changes.
      if (hasLaterWork && bearsOn.byAnswer.has(id)) entry.bears_on = bearsOn.byAnswer.get(id);

      answers.push(entry);
      saidByAnswer.set(id, answerText(answer));
    }
  }

  // Only values in use (SPEC.md v0.10 "Exporting to Orca"): each tag group
  // declares only the values at least one item carries, and a group no item uses
  // is dropped, so filters offer no empty choices.
  const usedByGroup = new Map();
  const noteUsed = (tags) => {
    for (const [gk, vals] of Object.entries(tags || {})) {
      if (!usedByGroup.has(gk)) usedByGroup.set(gk, new Set());
      for (const v of vals) usedByGroup.get(gk).add(v);
    }
  };
  for (const q of questions) noteUsed(q.tags);
  for (const a of answers) noteUsed(a.tags);
  const tagGroups = [];
  for (const g of TAG_GROUPS) {
    const used = usedByGroup.get(g.key);
    if (!used || used.size === 0) continue;
    const values = g.values.filter((v) => used.has(v.key));
    if (!values.length) continue;
    tagGroups.push({ ...g, values });
  }

  const source = {
    key: `question-extraction:${runName}`,
    name: 'question-extraction',
    version,
    generated_on: generatedOn
  };
  // The version chain fields (R9): a new export_id, the previous export's id, and
  // the update number. Orca ignores unknown fields; `source.key` never changes.
  if (sourceFields) {
    if (sourceFields.export_id) source.export_id = sourceFields.export_id;
    source.previous_export_id = sourceFields.previous_export_id ?? null;
    if (sourceFields.update_number != null) source.update_number = sourceFields.update_number;
  }

  const data = {
    format: FORMAT,
    source,
    // Phase Y2: which link/approach/code kinds this file carries in full.
    provides: buildProvides({ hasApproaches, hasCodeLinks, hasLaterWork, hasSentences }),
    tag_groups: tagGroups,
    questions,
    answers
  };
  // Phase AB3: the sentences of all updates, newest first.
  const said = exportedSentences(sentences || [], saidByAnswer);
  if (hasSentences) data.sentences = said.items;
  if (warnings.length) data.warnings = warnings;

  // How many reasons are missing or out of date (U4): reason sources with no
  // exported, up-to-date worded reason. The export still writes; it names the
  // command to fill them.
  const reasonsMissing = reasonSrcById.size - reasonsEmitted;

  // Phase Y: counts of the new fields, for the report and tests.
  const causeCounts = { new_work: 0, tidy_up: 0 };
  for (const q of questions) if (q.cause) causeCounts[q.cause] = (causeCounts[q.cause] || 0) + 1;
  const measuredByValue = {};
  for (const q of questions) for (const v of (q.tags && q.tags.measured) || []) measuredByValue[v] = (measuredByValue[v] || 0) + 1;

  const counts = {
    questions_by_kind: kindCounts,
    answers: answers.length,
    warnings: warnings.length,
    relation_gaps_held_back: relationGapsHeldBack,
    reasons: reasonsEmitted,
    new_angles: newAnglesEmitted,
    reasons_missing: reasonsMissing,
    where: answers.filter((a) => a.where != null).length,
    names: answers.filter((a) => a.names != null).length,
    drawn_from: questions.filter((q) => q.drawn_from != null).length,
    code_url: answers.filter((a) => a.code_url != null).length,
    bears_on: answers.reduce((n, a) => n + (a.bears_on || []).length, 0),
    bears_on_unread: hasLaterWork ? bearsOn.unread : 0,
    sentences: said.items.length,
    sentences_left_out: said.leftOut,
    cause: causeCounts,
    measured: questions.filter((q) => q.tags && q.tags.measured).length,
    measured_by_value: measuredByValue,
    approaches: questions.filter((q) => q.approaches != null).length
  };
  return { data, warnings, counts };
}

// Validate an orca-import/1 object against every rule in IMPORT_FORMAT.md
// ("Validation rules"). Returns an array of human-readable error strings (empty
// when valid). Shortening of over-long questions is the only repair the exporter
// makes; any other violation is reported here and stops the export.
export function validateOrcaImport(data) {
  const errors = [];
  const push = (msg) => errors.push(msg);

  if (data.format !== FORMAT) push(`format must be exactly "${FORMAT}" (got ${JSON.stringify(data.format)}).`);

  const key = data.source && data.source.key;
  if (typeof key !== 'string' || key.length === 0 || key.length > 255) {
    push('source.key must be a non-empty string of at most 255 characters.');
  }

  // (Phase Y / IMPORT_FORMAT Phase 85a) `provides`, when present, is an array of
  // strings.
  if (data.provides !== undefined) {
    if (!Array.isArray(data.provides) || data.provides.some((p) => typeof p !== 'string')) {
      push('provides must be an array of strings.');
    }
  }

  // Tag groups: declared keys, value keys, limits, applies_to values.
  const groups = new Map();
  const groupKeys = new Set();
  for (const g of data.tag_groups || []) {
    if (groupKeys.has(g.key)) push(`tag group key "${g.key}" is not unique.`);
    groupKeys.add(g.key);
    if (!['question', 'answer', 'both'].includes(g.applies_to)) push(`tag group "${g.key}" has an invalid applies_to "${g.applies_to}".`);
    const valueKeys = new Set();
    for (const v of g.values || []) {
      if (valueKeys.has(v.key)) push(`tag group "${g.key}" has a duplicate value key "${v.key}".`);
      valueKeys.add(v.key);
    }
    if (valueKeys.size > 30) push(`tag group "${g.key}" has more than 30 values.`);
    groups.set(g.key, { appliesTo: g.applies_to, multi: Boolean(g.multi), values: valueKeys });
  }
  if ((data.tag_groups || []).length > 20) push('more than 20 tag groups.');

  const checkTags = (tags, scope, ownerId) => {
    for (const [gk, vals] of Object.entries(tags || {})) {
      const group = groups.get(gk);
      if (!group) {
        push(`${scope} ${ownerId} references undeclared tag group "${gk}".`);
        continue;
      }
      if (group.appliesTo !== 'both' && group.appliesTo !== scope) {
        push(`${scope} ${ownerId} uses tag group "${gk}", whose applies_to is "${group.appliesTo}".`);
      }
      if (!Array.isArray(vals)) {
        push(`${scope} ${ownerId} tag "${gk}" must be an array of value keys.`);
        continue;
      }
      if (!group.multi && vals.length > 1) push(`${scope} ${ownerId} sets several values for single-value group "${gk}".`);
      for (const v of vals) if (!group.values.has(v)) push(`${scope} ${ownerId} references undeclared value "${v}" in group "${gk}".`);
    }
  };

  // Questions.
  const qIds = new Set();
  for (const q of data.questions || []) {
    if (typeof q.id !== 'string' || q.id.length === 0) push(`a question has a missing or empty id.`);
    else if (qIds.has(q.id)) push(`question id "${q.id}" is not unique.`);
    else qIds.add(q.id);
    if (typeof q.text !== 'string' || q.text.length < 1 || q.text.length > 255) {
      push(`question ${q.id} text must be 1–255 characters (got ${typeof q.text === 'string' ? q.text.length : 'none'}).`);
    }
    // (Phase AA) `orca`, when present, is the question's number in Orca.
    if (q.orca !== undefined && !(Number.isInteger(q.orca) && q.orca > 0)) push(`question ${q.id} orca must be a positive whole number.`);
    // A reader-facing reason is optional; when present it is a 1–300-character string (U4).
    if (q.reason !== undefined && (typeof q.reason !== 'string' || q.reason.length < 1 || q.reason.length > 300)) {
      push(`question ${q.id} reason must be a string of 1–300 characters.`);
    }
    // (Phase Y2) `cause`, when present, is "new_work" or "tidy_up".
    if (q.cause !== undefined && q.cause !== 'new_work' && q.cause !== 'tidy_up') {
      push(`question ${q.id} cause must be "new_work" or "tidy_up" (got ${JSON.stringify(q.cause)}).`);
    }
    // (Phase Y2) `drawn_from`, when present, is 1–20 ids, each another question,
    // with no duplicate and no self-reference.
    if (q.drawn_from !== undefined) {
      if (!Array.isArray(q.drawn_from) || q.drawn_from.length < 1 || q.drawn_from.length > 20) {
        push(`question ${q.id} drawn_from must be an array of 1–20 question ids.`);
      } else {
        const seen = new Set();
        for (const id of q.drawn_from) {
          if (id === q.id) push(`question ${q.id} drawn_from references itself.`);
          else if (seen.has(id)) push(`question ${q.id} drawn_from lists "${id}" more than once.`);
          seen.add(id);
        }
      }
    }
    // A new angle is optional; when present it names a question in the file, above
    // this one, and holds a 1–200-character text (U4).
    if (q.new_angle !== undefined) {
      const na = q.new_angle;
      if (!na || typeof na !== 'object' || Array.isArray(na)) {
        push(`question ${q.id} new_angle must be an object with "parent" and "text".`);
      } else {
        if (typeof na.parent !== 'string' || na.parent.length === 0) push(`question ${q.id} new_angle.parent must be a non-empty question id.`);
        if (typeof na.text !== 'string' || na.text.length < 1 || na.text.length > 200) push(`question ${q.id} new_angle.text must be a string of 1–200 characters.`);
      }
    }
    checkTags(q.tags, 'question', q.id);
  }
  // Parents exist (after all ids are known) and the tree is acyclic.
  for (const q of data.questions || []) {
    if (q.parent !== null && q.parent !== undefined && !qIds.has(q.parent)) {
      push(`question ${q.id} has parent "${q.parent}", which is not a question in the file.`);
    }
  }
  const parentOf = new Map((data.questions || []).map((q) => [q.id, q.parent]));
  for (const q of data.questions || []) {
    const seen = new Set();
    let cur = q.id;
    while (cur !== null && cur !== undefined) {
      if (seen.has(cur)) {
        push(`question ${q.id} is its own ancestor (cycle through "${cur}").`);
        break;
      }
      seen.add(cur);
      cur = parentOf.has(cur) ? parentOf.get(cur) : null;
    }
  }
  // A new_angle.parent must be a question in the file and an ancestor of this one
  // (above it through the parent chain) (U4).
  for (const q of data.questions || []) {
    if (!q.new_angle || typeof q.new_angle !== 'object' || typeof q.new_angle.parent !== 'string') continue;
    const target = q.new_angle.parent;
    if (!qIds.has(target)) {
      push(`question ${q.id} new_angle.parent "${target}" is not a question in the file.`);
      continue;
    }
    let cur = parentOf.has(q.id) ? parentOf.get(q.id) : null;
    const seen = new Set();
    let found = false;
    while (cur !== null && cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      if (cur === target) {
        found = true;
        break;
      }
      cur = parentOf.has(cur) ? parentOf.get(cur) : null;
    }
    if (!found) push(`question ${q.id} new_angle.parent "${target}" is not above it in the question tree.`);
  }

  // (Phase Y2 / IMPORT_FORMAT Phase 85a) drawn_from ids must name questions in the
  // file, and approaches must be well-formed with questions that are sub-questions
  // of the bearing question.
  const childrenInFile = new Map(); // parent id -> Set of child ids
  for (const q of data.questions || []) {
    if (q.parent == null) continue;
    if (!childrenInFile.has(q.parent)) childrenInFile.set(q.parent, new Set());
    childrenInFile.get(q.parent).add(q.id);
  }
  for (const q of data.questions || []) {
    for (const id of q.drawn_from || []) {
      if (!qIds.has(id)) push(`question ${q.id} drawn_from "${id}" is not a question in the file.`);
    }
    if (q.approaches !== undefined) {
      const ap = q.approaches;
      if (!ap || typeof ap !== 'object' || Array.isArray(ap)) {
        push(`question ${q.id} approaches must be an object.`);
        continue;
      }
      if (ap.kind !== 'approaches' && ap.kind !== 'positions') push(`question ${q.id} approaches.kind must be "approaches" or "positions".`);
      if (typeof ap.choice !== 'string' || ap.choice.length < 1 || ap.choice.length > 160) push(`question ${q.id} approaches.choice must be a string of 1–160 characters.`);
      const items = Array.isArray(ap.items) ? ap.items : null;
      if (!items || items.length < 2 || items.length > 8) {
        push(`question ${q.id} approaches.items must have 2–8 entries.`);
      } else {
        const ids = new Set();
        const kids = childrenInFile.get(q.id) || new Set();
        for (const it of items) {
          if (typeof it.id !== 'string' || it.id.length < 1 || it.id.length > 20) push(`question ${q.id} an approach id must be 1–20 characters.`);
          else if (ids.has(it.id)) push(`question ${q.id} approach id "${it.id}" is not unique.`);
          else ids.add(it.id);
          if (typeof it.name !== 'string' || it.name.length < 1 || it.name.length > 50) push(`question ${q.id} approach "${it.id}" name must be 1–50 characters.`);
          if (typeof it.description !== 'string' || it.description.length < 1 || it.description.length > 160) push(`question ${q.id} approach "${it.id}" description must be 1–160 characters.`);
          if (!Array.isArray(it.questions) || it.questions.length < 1) push(`question ${q.id} approach "${it.id}" must list at least one question.`);
          else for (const cid of it.questions) if (!kids.has(cid)) push(`question ${q.id} approach "${it.id}" lists "${cid}", which is not a sub-question of ${q.id}.`);
        }
      }
    }
  }

  // Answers.
  const aIds = new Set();
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  const oneYearAhead = Date.now() + 366 * 24 * 60 * 60 * 1000;
  for (const a of data.answers || []) {
    if (typeof a.id !== 'string' || a.id.length === 0) push(`an answer has a missing or empty id.`);
    else if (aIds.has(a.id)) push(`answer id "${a.id}" is not unique.`);
    else aIds.add(a.id);
    if (!qIds.has(a.question)) push(`answer ${a.id} answers "${a.question}", which is not a question in the file.`);
    if (typeof a.url !== 'string' || !/^https?:\/\//.test(a.url) || a.url.length > 2048) push(`answer ${a.id} has an invalid url.`);
    if (typeof a.title !== 'string' || a.title.length < 1 || a.title.length > 255) push(`answer ${a.id} title must be 1–255 characters.`);
    if (!isDate(a.published_on)) push(`answer ${a.id} published_on "${a.published_on}" is not a valid YYYY-MM-DD date.`);
    else if (Date.parse(a.published_on) > oneYearAhead) push(`answer ${a.id} published_on "${a.published_on}" is more than a year in the future.`);
    if (a.publisher !== undefined && (typeof a.publisher !== 'string' || a.publisher.length > 200)) push(`answer ${a.id} publisher must be a string of at most 200 characters.`);
    // (Phase Y2/Y3 / IMPORT_FORMAT 85a, 85e) where, names, code_url.
    if (a.where !== undefined) {
      const w = typeof a.where === 'string' ? a.where.trim() : null;
      if (w == null || w.length < 1 || w.length > 200) push(`answer ${a.id} where must be a string of 1–200 characters after trimming.`);
    }
    if (a.code_url !== undefined && (typeof a.code_url !== 'string' || !/^https?:\/\//.test(a.code_url) || a.code_url.length > 2048)) {
      push(`answer ${a.id} code_url must be an http(s) URL of at most 2048 characters.`);
    }
    if (a.names !== undefined) {
      if (!Array.isArray(a.names) || a.names.length < 1 || a.names.length > 5) {
        push(`answer ${a.id} names must be an array of 1–5 items.`);
      } else {
        for (const it of a.names) {
          if (!it || typeof it !== 'object') { push(`answer ${a.id} a names item must be an object.`); continue; }
          if (it.kind !== 'disputes' && it.kind !== 'replicates') push(`answer ${a.id} a names item kind must be "disputes" or "replicates".`);
          if (typeof it.text !== 'string' || it.text.length < 1 || it.text.length > 400) push(`answer ${a.id} a names item text must be 1–400 characters.`);
          if (it.url !== undefined && (typeof it.url !== 'string' || !/^https?:\/\//.test(it.url) || it.url.length > 2048)) push(`answer ${a.id} a names item url must be an http(s) URL of at most 2048 characters.`);
          if (it.title !== undefined && (typeof it.title !== 'string' || it.title.length < 1 || it.title.length > 255)) push(`answer ${a.id} a names item title must be 1–255 characters.`);
        }
      }
    }
    checkTags(a.tags, 'answer', a.id);
  }
  // (Phase AB / IMPORT_FORMAT 85a) bears_on: 1–20 items, each naming another answer in
  // the file once.
  for (const a of data.answers || []) {
    if (a.bears_on === undefined) continue;
    if (!Array.isArray(a.bears_on) || a.bears_on.length < 1 || a.bears_on.length > 20) {
      push(`answer ${a.id} bears_on must be an array of 1–20 items.`);
      continue;
    }
    const seen = new Set();
    for (const it of a.bears_on) {
      if (!it || typeof it !== 'object') { push(`answer ${a.id} a bears_on item must be an object.`); continue; }
      if (it.answer === a.id) push(`answer ${a.id} bears_on names itself.`);
      else if (!aIds.has(it.answer)) push(`answer ${a.id} bears_on names "${it.answer}", which is not an answer in the file.`);
      else if (seen.has(it.answer)) push(`answer ${a.id} bears_on names "${it.answer}" more than once.`);
      seen.add(it.answer);
      if (it.kind !== 'qualifies' && it.kind !== 'scope_gap') push(`answer ${a.id} a bears_on item kind must be "qualifies" or "scope_gap".`);
      if (typeof it.text !== 'string' || it.text.length < 1 || it.text.length > 400) push(`answer ${a.id} a bears_on item text must be 1–400 characters.`);
    }
  }
  // (Phase AB3 / PHASE_91_SENTENCES) sentences: each with a section, a text and 1–3
  // different questions that have an answer in the file.
  if (data.sentences !== undefined) {
    if (!Array.isArray(data.sentences) || data.sentences.length > MAX_SENTENCES) {
      push(`sentences must be an array of at most ${MAX_SENTENCES} items.`);
    } else {
      const answered = new Set((data.answers || []).map((a) => a.question));
      data.sentences.forEach((s, i) => {
        const name = `sentence ${i + 1}`;
        if (!s || typeof s !== 'object' || Array.isArray(s)) { push(`${name} must be an object.`); return; }
        if (!SENTENCE_SECTIONS.includes(s.section)) push(`${name} section must be one of ${SENTENCE_SECTIONS.join(', ')}.`);
        const length = typeof s.text === 'string' ? s.text.trim().length : 0;
        if (length < 1 || length > MAX_SENTENCE_TEXT) push(`${name} text must be a string of 1–${MAX_SENTENCE_TEXT} characters.`);
        if (!Array.isArray(s.questions) || s.questions.length < 1 || s.questions.length > MAX_SENTENCE_QUESTIONS) {
          push(`${name} questions must be an array of 1–${MAX_SENTENCE_QUESTIONS} question ids.`);
          return;
        }
        if (new Set(s.questions).size !== s.questions.length) push(`${name} names a question more than once.`);
        for (const q of s.questions) {
          if (!qIds.has(q)) push(`${name} cites "${q}", which is not a question in the file.`);
          else if (!answered.has(q)) push(`${name} cites "${q}", which has no answer in the file.`);
        }
      });
    }
  }

  return errors;
}

// Compare a freshly built export with the one already on disk (R9). Returns the
// change counts and, crucially, any `textChanges`: question ids present in both
// whose text differs. The export must stop without writing when there are any,
// because an existing question's wording must never change under its id.
// `fromOrca` (Phase AA, `orcaMarks(graph)`) names what people changed in Orca. That is
// there already, so it is no change that the import brings: it is allowed, and the
// counts leave it out, as Orca's own preview does.
export function diffExport(oldData, newData, fromOrca = null) {
  const has = (set, id) => Boolean(fromOrca && fromOrca[set].has(id));
  const gone = (kind, item) => Boolean(fromOrca) && fromOrca[kind](item);
  const oldQ = new Map((oldData.questions || []).map((q) => [q.id, q]));
  const newQ = new Map((newData.questions || []).map((q) => [q.id, q]));
  const oldA = new Map((oldData.answers || []).map((a) => [a.id, a]));
  const newA = new Map((newData.answers || []).map((a) => [a.id, a]));

  const textChanges = [];
  let movedQuestions = 0;
  // Reasons and new angles are not text changes — they never block an export — but
  // the comparison reports how many were added or changed (U4). Counted over every
  // question in the new file, so a reason on a brand-new question counts too.
  const normReason = (q) => (q && q.reason != null ? q.reason : null);
  const normAngle = (q) => (q && q.new_angle ? JSON.stringify(q.new_angle) : null);
  let reasonsChanged = 0;
  let newAnglesChanged = 0;
  for (const [id, q] of newQ) {
    const prev = oldQ.get(id);
    const theirs = has('added', id) || has('placed', id);
    if (!theirs && normReason(q) !== normReason(prev)) reasonsChanged += 1;
    if (!theirs && normAngle(q) !== normAngle(prev)) newAnglesChanged += 1;
    if (!prev) continue;
    const wordedThere = has('texts', id) && q.text === shortenQuestion(fromOrca.texts.get(id));
    if (prev.text !== q.text && !wordedThere) textChanges.push({ id, from: prev.text, to: q.text });
    if (!theirs && (prev.parent ?? null) !== (q.parent ?? null)) movedQuestions += 1;
  }
  const answerDetails = (a) => JSON.stringify({ url: a.url, title: a.title, published_on: a.published_on, comment: a.comment, publisher: a.publisher, tags: a.tags });
  let changedAnswers = 0;
  for (const [id, a] of newA) {
    const prev = oldA.get(id);
    if (prev && !has('editedAnswers', id) && answerDetails(prev) !== answerDetails(a)) changedAnswers += 1;
  }

  // The answers of a question that was brought back in Orca are there already, except
  // those that papers gave it since (`restored` holds their number).
  const fresh = [...newA.values()].filter((a) => !oldA.has(a.id));
  const back = new Map();
  for (const a of fresh) if (has('restored', a.question)) back.set(a.question, (back.get(a.question) || 0) + 1);
  const known = [...back].reduce((n, [id, count]) => n + Math.max(0, count - fromOrca.restored.get(id)), 0);

  return {
    textChanges,
    newQuestions: [...newQ.keys()].filter((id) => !oldQ.has(id) && !has('added', id) && !has('restored', id)).length,
    newAnswers: fresh.length - known,
    movedQuestions,
    questionsGone: [...oldQ.keys()].filter((id) => !newQ.has(id) && !gone('questionGone', id)).length,
    answersGone: [...oldA.values()].filter((a) => !newA.has(a.id) && !gone('answerGone', a)).length,
    changedAnswers,
    reasonsChanged,
    newAnglesChanged
  };
}

// qx export orca <run>: build, validate and write runs/<run>/orca-import.json.
// `sourceFields` (R9) are the export_id chain fields; when omitted a plain export
// repeats the latest complete update's fields (or none). `includeRelations`
// overrides config.export.include_relations.
export function exportOrca({ dir, now = new Date(), sourceFields = undefined, includeRelations = undefined, requireAllPriorIds = false, logger = console }) {
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx place" first.');
  const papers = readPapers(dir).papers || [];
  const config = readConfig(dir);

  const stage1Cache = new Map();
  const getStage1 = (paperId) => {
    if (!stage1Cache.has(paperId)) stage1Cache.set(paperId, readStage1(dir, paperId));
    return stage1Cache.get(paperId);
  };

  // A plain export repeats the latest complete update's version fields, or none.
  const resolvedSourceFields = sourceFields !== undefined ? sourceFields : exportSourceFields(dir);
  const relations =
    includeRelations !== undefined
      ? includeRelations
      : (config.export && typeof config.export.include_relations === 'boolean' ? config.export.include_relations : true);

  // Phase Y side files. An absent approaches.json / code_links.json means the run
  // carries no such kind, so pass null (not {}) to keep it out of `provides`.
  const paths = runPaths(dir);
  const approaches = existsSync(paths.approaches) ? readApproaches(dir) : null;
  const codeLinks = existsSync(paths.codeLinks) ? readCodeLinks(dir) : null;
  const laterWork = existsSync(paths.laterWork) ? readLaterWork(dir) : null;

  const sentences = existsSync(paths.sentences) ? readSentences(dir) : null;

  const { data, warnings, counts } = buildOrcaImport({
    graph,
    papers,
    getStage1,
    version: specVersion(),
    generatedOn: localDate(now),
    sourceFields: resolvedSourceFields,
    includeRelations: relations,
    reasons: readReasons(dir),
    notes: readNotes(dir),
    approaches,
    compareTags: readCompareTags(dir),
    codeLinks,
    laterWork,
    sentences
  });

  // Phase X6: when the run has a choices.json, carry the choices sheet so Orca's
  // "How this graph is made" page and its numbers stay up to date. A run without
  // that file exports exactly as before. Orca ignores unknown top-level fields.
  if (existsSync(join(dir, 'choices.json'))) {
    data.choices_sheet = buildChoicesSheet({ dir, now: () => now });
  }

  const errors = validateOrcaImport(data);
  if (errors.length) {
    throw new QxError(
      `The export failed validation against orca-import/1 (${errors.length} problem(s)); no file was written:\n` +
        errors.map((e) => `  - ${e}`).join('\n')
    );
  }

  const outPath = join(dir, 'orca-import.json');

  // Compare with the existing export: never change an existing question's text
  // under its id, and report what changed (R9).
  let diff = null;
  if (existsSync(outPath)) {
    diff = diffExport(readJson(outPath), data, orcaMarks(graph));
    if (diff.textChanges.length) {
      throw new QxError(
        `The export would change the text of ${diff.textChanges.length} existing question(s); no file was written. ` +
          'An existing question keeps its id and its wording:\n' +
          diff.textChanges.slice(0, 10).map((c) => `  - ${c.id}: "${c.from}" -> "${c.to}"`).join('\n')
      );
    }
    // Consolidation only moves and groups — it never removes a question or answer —
    // so stop without writing if any id in the old file is missing from the new one
    // (Phase T6), except for what was removed in Orca (Phase AA). (A plain export after link-named may legitimately drop ids, so this
    // check is opt-in.)
    if (requireAllPriorIds && (diff.questionsGone > 0 || diff.answersGone > 0)) {
      throw new QxError(
        `The export would drop ${diff.questionsGone} question(s) and ${diff.answersGone} answer(s) present in the last export; no file was written. ` +
          'A consolidation keeps every existing question and answer id.'
      );
    }
  }

  writeJsonAtomic(outPath, data);

  const byKind = Object.entries(counts.questions_by_kind)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  logger.log(`Wrote ${outPath}`);
  logger.log(`Questions: ${data.questions.length} (${byKind || 'none'})`);
  logger.log(`Answers: ${counts.answers}`);
  logger.log(`Reasons: ${counts.reasons}; new angles: ${counts.new_angles}`);
  if (laterWork) {
    const left = counts.bears_on_unread ? `; ${counts.bears_on_unread} more not read yet, so they stay out` : '';
    logger.log(`Later work that changes an earlier answer: ${counts.bears_on}${left}`);
  }
  if (sentences) {
    const left = counts.sentences_left_out ? `; ${counts.sentences_left_out} left out, because what they rest on has changed or is gone` : '';
    logger.log(`Sentences for "What changed": ${counts.sentences}${left}`);
  }
  if (counts.reasons_missing > 0) {
    logger.log(`${counts.reasons_missing} reason(s) are missing or out of date; run "qx reasons ${(graph.run && graph.run.name) || ''}" to fill them.`);
  }
  if (!relations && counts.relation_gaps_held_back) logger.log(`Relations held back: ${counts.relation_gaps_held_back} conflicts-step gap(s) and their answer notes.`);
  if (diff) {
    logger.log(
      `Changes since the last export: ${diff.newQuestions} new question(s), ${diff.newAnswers} new answer(s), ` +
        `${diff.movedQuestions} moved, ${diff.questionsGone} question(s) and ${diff.answersGone} answer(s) no longer present, ` +
        `${diff.changedAnswers} existing answer(s) with changed details, ` +
        `${diff.reasonsChanged} reason(s) and ${diff.newAnglesChanged} new angle(s) added or changed.`
    );
  }
  logger.log(`Warnings: ${warnings.length}`);
  for (const w of warnings) logger.log(`  - ${w}`);

  return { outPath, data, warnings, counts, diff };
}
