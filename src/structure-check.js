import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readGraph, runPaths, arxivPaperId } from './runs.js';
import { readJson } from './paths.js';
import { writeFileAtomic, writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { createArxivClient, arxivMetaById } from './arxiv.js';
import { createSiteClient } from './sites.js';
import { htmlToText } from './text.js';
import { corpusFetch } from './corpus.js';
import { extractRun } from './extract-run.js';
import { verifyRun } from './verify.js';
import { placeRun } from './place.js';
import { getNode, childrenOf, depthOf } from './graph.js';
import { structureCheckPaths, readAllRefCaches } from './discovery/settings.js';
import { normalizeTitle, matchTitle } from './discovery/merge.js';

// Phase V (docs/MISSING_SOURCES.md) V8 + review part G: `qx structure-check`. The
// graph starts from 2025 papers; its upper levels came from a review and older work
// reached it only through that review. Would the most influential older papers have
// created questions the graph lacks? We rank the most-cited pre-window works from
// route 1's backwards lists (counting references without an id too, versions joined,
// web-only works included), screen them, and place the in-scope ones into a COPY of
// the graph, by a rule fixed in advance. The real run's files are never written; a
// hash check proves it.

const CHECK_MAX_IN_SCOPE = 25;
const CHECK_MAX_SCREENED = 80;
const PER_PAPER_PLACEMENT_COST = 0.34; // first update's extract+verify+place+review per paper

function sha256File(path) {
  if (!existsSync(path)) return 'absent';
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function monthFromArxivId(arxivId) {
  const m = /^(\d{2})(\d{2})\./.exec(String(arxivId || '').replace(/v\d+$/i, ''));
  return m ? `${2000 + Number(m[1])}-${m[2]}-01` : null;
}

// Rank pre-window cited works from the cached backwards reference lists (G2):
// counting references without an id by title too, every version of a work as one,
// web-only works kept (with their URL). Excludes works already in the graph, matched
// by arXiv id OR title (G1). Returns [{ key, arxiv_id, doi, title, url, count,
// published }], most-cited first.
export function rankPreWindowCited(refsByPaper, { windowFrom, inGraphArxiv, inGraphTitles = new Set() }) {
  const windowFromYear = Number(String(windowFrom).slice(0, 4));
  const counts = new Map();
  for (const entries of Object.values(refsByPaper)) {
    const seen = new Set();
    for (const e of entries) {
      const rawId = (e.arxiv_ids || [])[0] || null;
      const bare = rawId ? rawId.replace(/v\d+$/i, '') : null;
      const doi = (e.dois || [])[0] || null;
      const nt = e.title ? matchTitle(e.title) : null;
      const key = (bare && `arxiv:${bare}`) || (doi && `doi:${doi}`) || (nt && `title:${nt}`);
      if (!key || seen.has(key)) continue;
      const idMonth = bare ? monthFromArxivId(bare) : null;
      const published = idMonth || (e.year ? `${e.year}-01-01` : null);
      const year = published ? Number(published.slice(0, 4)) : e.year;
      if (year == null || year >= windowFromYear) continue; // before the window only
      if (bare && inGraphArxiv.has(bare)) continue;
      if (nt && inGraphTitles.has(nt)) continue;
      seen.add(key);
      const url = (e.urls || []).find((u) => !/arxiv\.org/.test(u)) || null;
      if (!counts.has(key)) counts.set(key, { key, arxiv_id: bare, doi, title: e.title || null, url, count: 0, published });
      const rec = counts.get(key);
      rec.count += 1;
      if (!rec.url && url) rec.url = url;
      if (!rec.title && e.title) rec.title = e.title;
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || String(a.key).localeCompare(b.key));
}

async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// A filesystem-safe id for a web-only older paper.
function webPaperId(url, title) {
  const base = (title || url || 'web').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const h = createHash('sha1').update(String(url || title)).digest('hex').slice(0, 8);
  return `web-${base}-${h}`;
}

// qx structure-check. Options --dry-run, --yes, --max-papers, --max-cost, --restart.
export async function structureCheck({
  dir,
  env = process.env,
  maxPapers = CHECK_MAX_IN_SCOPE,
  maxCost = 15,
  dryRun = false,
  yes = false,
  restart = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  arxivClient,
  siteClient,
  fetchImpl,
  webFetchImpl,
  extractImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
} = {}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new Error('This run has no graph.json.');

  const refsByPaper = readAllRefCaches(dir);
  if (!Object.keys(refsByPaper).length) {
    logger.log('No route-1 backwards reference lists found. Run "qx discover search" first.');
    return { stopped: true, reason: 'no-discover-search' };
  }

  const windowFrom = config.window.from;
  const inGraphArxiv = new Set(
    (graph.papers || []).filter((p) => p.processed).map((p) => (p.id && /^arxiv-/.test(p.id) ? p.id.replace(/^arxiv-/, '') : null)).filter(Boolean)
  );
  const inGraphTitles = new Set((graph.papers || []).filter((p) => p.processed).map((p) => matchTitle(p.title)).filter(Boolean));
  const ranked = rankPreWindowCited(refsByPaper, { windowFrom, inGraphArxiv, inGraphTitles });

  const paths = structureCheckPaths(dir);
  mkdirSync(paths.dir, { recursive: true });
  const work = paths.work;
  const chosenPath = join(work, 'chosen.json');
  if (restart && existsSync(work)) rmSync(work, { recursive: true, force: true });

  // --dry-run: print the ranked list, no model call (G3).
  if (dryRun) {
    logger.log(`structure-check --dry-run: ${ranked.length} pre-window cited work(s) not in the graph. Top ${Math.min(maxPapers, ranked.length)}:`);
    for (const w of ranked.slice(0, maxPapers)) logger.log(`  ${w.count}× — ${w.title || w.arxiv_id || w.url || '(untitled)'}${w.arxiv_id ? ` [${w.arxiv_id}]` : w.url ? ` [${w.url}]` : ' [no text source]'}`);
    return { dryRun: true, ranked: ranked.length };
  }

  const arxiv = arxivClient || createArxivClient({ fetchImpl, now: () => now().getTime(), logger });
  const site = siteClient || createSiteClient({ fetchImpl, now: () => now().getTime(), logger });
  const providerConfig = getRunProviderConfig(env, config.models.screen);
  const { text: screenTemplate } = loadPromptByName('screen');
  const chkUsage = join(paths.dir, 'screen-usage.jsonl');

  // Resume: reuse a previous run's chosen papers rather than screening again (G4).
  let chosen;
  let unreadable = [];
  let screened = 0;
  let screeningStopped = false;
  if (!restart && existsSync(chosenPath)) {
    const saved = readJson(chosenPath);
    chosen = saved.chosen || [];
    unreadable = saved.unreadable || [];
    logger.log(`structure-check: resuming with ${chosen.length} previously chosen paper(s).`);
  } else {
    // Say what screening will cost before doing it (G3).
    const toScreenEstimate = Math.min(CHECK_MAX_SCREENED, ranked.length);
    logger.log(`structure-check: screening up to ${toScreenEstimate} older work(s) (until ${maxPapers} are in scope). This uses the ${config.models.screen} model; its cost counts toward --max-cost $${maxCost}.`);
    chosen = [];
    for (const w of ranked) {
      if (chosen.length >= maxPapers || screened >= CHECK_MAX_SCREENED) break;
      // Get text to screen by: arXiv abstract, else the web page opening, else skip.
      let title = w.title;
      let abstract = null;
      let paperKind = null;
      if (w.arxiv_id) {
        try {
          const meta = await arxivMetaById(arxiv, w.arxiv_id);
          if (meta && meta.abstract) {
            abstract = meta.abstract;
            title = meta.title || title;
            paperKind = 'arxiv';
            w.published = monthFromArxivId(w.arxiv_id) || meta.published || w.published;
          }
        } catch (err) {
          unreadable.push({ ...w, reason: `arXiv metadata unavailable (${err.message})` });
          continue;
        }
      }
      if (!abstract && w.url) {
        try {
          const res = await site.requestText(w.url, { allowStatuses: [401, 403, 404] });
          if (res && !res.notOk) {
            abstract = htmlToText(res).slice(0, 2000);
            paperKind = 'web';
          }
        } catch (err) {
          unreadable.push({ ...w, reason: `page unavailable (${err.message})` });
          continue;
        }
      }
      if (!abstract) {
        unreadable.push({ ...w, reason: w.arxiv_id ? 'no abstract to screen on' : 'no arXiv id or page to fetch text' });
        continue;
      }
      const prompt = fillPlaceholders(screenTemplate, {
        SCOPE: config.scope,
        FIELD: config.field,
        SEED_TITLE: config.seed_review.title,
        SEED_SECTION: config.seed_review.section,
        PAPER_TITLE: title || '',
        PAPER_ABSTRACT: abstract
      });
      const runModel = createRunModel({ usagePath: chkUsage, prices: config.prices_usd_per_mtok, step: 'screen', id: w.key, maxCostUsd: maxCost, now, callModelImpl });
      let result;
      try {
        result = await runWithRetry({ config: providerConfig, basePrompt: prompt, mergeFields: (p) => p, validate: (r) => validateNamed(r, 'screen'), fetchImpl, callModelImpl: runModel });
      } catch (err) {
        if (err instanceof BudgetReachedError) {
          logger.log(err.message);
          screeningStopped = true;
          break;
        }
        throw err;
      }
      screened += 1;
      if (result.ok && result.record.in_scope) {
        if (paperKind === 'web') {
          chosen.push({
            id: webPaperId(w.url, title),
            arxiv_id: null,
            title: title || null,
            abstract,
            authors: [],
            published: w.published || null,
            url: w.url,
            found_via: 'manual',
            screen: 'in_scope',
            screen_reason: result.record.reason,
            text_status: 'pending',
            input_type: null,
            text_path: null,
            char_count: null,
            processed: false,
            cited_by: w.count
          });
        } else {
          chosen.push({
            id: arxivPaperId(w.arxiv_id),
            arxiv_id: w.arxiv_id,
            title: title || null,
            abstract,
            authors: [],
            published: monthFromArxivId(w.arxiv_id) || w.published,
            primary_category: null,
            url: `https://arxiv.org/abs/${w.arxiv_id}`,
            screen: 'in_scope',
            screen_reason: result.record.reason,
            text_status: 'pending',
            input_type: null,
            text_path: null,
            char_count: null,
            processed: false,
            cited_by: w.count
          });
        }
      }
    }
    if (screeningStopped) {
      logger.log('structure-check: stopped at the cost limit during screening; nothing placed. Re-run to resume, or raise --max-cost. This is UNFINISHED, not a result.');
      return { stopped: true, reason: 'cost-limit-screening', screened };
    }
  }

  logger.log(`structure-check: ${chosen.length} in-scope older paper(s) chosen (${screened} screened, ${unreadable.length} unreadable).`);
  if (!chosen.length) {
    logger.log('No in-scope older papers to place; nothing to check.');
    return { chosen: 0 };
  }

  // Before asking to continue, print the chosen papers with how many papers cite
  // each, and the placement cost estimate (G3).
  logger.log('Chosen papers (most-cited first):');
  for (const p of chosen) logger.log(`  ${p.cited_by}× — ${p.title || p.id}`);
  const placementEstimate = chosen.length * PER_PAPER_PLACEMENT_COST;
  logger.log(`Estimated placement cost (extract+verify+place+review, ~$${PER_PAPER_PLACEMENT_COST}/paper): about $${placementEstimate.toFixed(2)}; limit $${maxCost}.`);

  if (!yes) {
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping with nothing placed. (Choices saved; re-run to resume.)');
      mkdirSync(work, { recursive: true });
      writeJsonAtomic(chosenPath, { chosen, unreadable });
      return { stopped: true, reason: 'non-interactive', chosen: chosen.length };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      mkdirSync(work, { recursive: true });
      writeJsonAtomic(chosenPath, { chosen, unreadable });
      logger.log('Stopped; nothing placed. Choices saved; re-run to resume.');
      return { stopped: true, reason: 'declined', chosen: chosen.length };
    }
  }

  // Hash the real run's files before (V8).
  const rp = runPaths(dir);
  const guarded = [rp.graph, rp.notes, rp.papers, rp.config, rp.usage];
  const before = guarded.map(sha256File);

  // Build (or reuse) the work run folder.
  mkdirSync(work, { recursive: true });
  mkdirSync(join(work, 'stage1'), { recursive: true });
  mkdirSync(join(work, 'cache'), { recursive: true });
  if (!existsSync(join(work, 'graph.json'))) copyFileSync(rp.graph, join(work, 'graph.json'));
  if (!existsSync(join(work, 'notes.json'))) {
    if (existsSync(rp.notes)) copyFileSync(rp.notes, join(work, 'notes.json'));
    else writeJsonAtomic(join(work, 'notes.json'), {});
  }
  {
    // Always (re)write the work config so a new --max-cost on a resumed run applies
    // (item 5). The graph/notes/papers copies are reused if present (resume).
    const workConfig = existsSync(join(work, 'config.json')) ? readJson(join(work, 'config.json')) : structuredClone(config);
    workConfig.notes = { ...(workConfig.notes || {}), split_during_place: false, refresh_every_papers: 100000 };
    workConfig.budgets = { ...(workConfig.budgets || {}), max_cost_usd: maxCost };
    writeJsonAtomic(join(work, 'config.json'), workConfig);
  }
  if (!existsSync(join(work, 'papers.json'))) writeJsonAtomic(join(work, 'papers.json'), { papers: chosen });
  if (!existsSync(join(work, 'usage.jsonl'))) writeFileSync(join(work, 'usage.jsonl'), '');
  writeJsonAtomic(chosenPath, { chosen, unreadable });

  // The baseline node ids come from the REAL graph, not the work copy: on a resumed
  // run the work copy already holds questions created before the interruption, and
  // counting those as "original" would understate what this check created (item 5).
  const originalNodeIds = new Set(readGraph(dir).nodes.map((n) => n.id));
  const chosenIds = chosen.map((p) => p.id);
  const common = { dir: work, env, fetchImpl, callModelImpl, now, logger };
  await corpusFetch({ dir: work, client: arxiv, fetchImpl, webFetchImpl, extractImpl, onlyPaperIds: chosenIds, now, logger });

  // A paper whose TEXT could not be fetched is replaced by the next in order (G5):
  // name it and drop it from placement so one bad fetch does not stop the check.
  const workPapers = readJson(join(work, 'papers.json')).papers;
  const textFailed = workPapers.filter((p) => chosenIds.includes(p.id) && p.text_status === 'failed');
  for (const p of textFailed) unreadable.push({ title: p.title, arxiv_id: p.arxiv_id, url: p.url, reason: 'text could not be fetched; replaced by the next in order' });
  const placeableIds = chosenIds.filter((id) => !textFailed.some((p) => p.id === id));

  const er = await extractRun({ ...common, onlyPaperIds: placeableIds });
  let stoppedAt = er.stopped ? 'extract' : null;
  if (!stoppedAt) {
    const vr = await verifyRun({ ...common, onlyPaperIds: placeableIds });
    if (vr.stopped) stoppedAt = 'verify';
    else {
      const pr = await placeRun({ ...common, onlyPaperIds: placeableIds });
      if (pr.stopped) stoppedAt = 'place';
    }
  }

  const after = guarded.map(sha256File);
  const untouched = before.every((h, i) => h === after[i]);
  if (!untouched) logger.log('WARNING: a real run file changed during the structure check; this is a bug.');

  if (stoppedAt) {
    logger.log(`structure-check: stopped at the cost limit during "${stoppedAt}"; this run is UNFINISHED. Re-run to resume, or raise --max-cost. No result was written.`);
    return { stopped: true, reason: `cost-limit-${stoppedAt}`, untouched_real_files: untouched };
  }

  const workGraph = readGraph(work);
  const citedBy = new Map(chosen.map((p) => [p.id, p.cited_by]));
  const result = evaluateStructure({ dir, workGraph, originalNodeIds, chosenIds: placeableIds, citedBy });
  result.untouched_real_files = untouched;
  result.chosen = chosen.map((p) => ({ id: p.id, title: p.title, year: p.published ? p.published.slice(0, 4) : null, cited_by: p.cited_by }));
  result.unreadable = unreadable;
  result.cost = sumUsage(join(work, 'usage.jsonl'));

  writeJsonAtomic(paths.result, result);
  writeStructureReport(paths.report, result, workGraph);
  logger.log(`structure-check: the graph ${result.missing_structure ? 'IS' : 'is NOT'} missing structure by the fixed rule. Wrote ${paths.report}.`);
  return result;
}

// Evaluate the fixed rule (V8/F3). Rule (a): a new question within two levels of a
// root holding answers from ≥2 older papers. Rule (b): more than 10% of the older
// papers' answers were held unplaced or placed under a question created in this
// check. The first update's own figure is reported only as a comparison.
export function evaluateStructure({ dir, workGraph, originalNodeIds, chosenIds, citedBy = new Map() }) {
  const chosenSet = new Set(chosenIds);
  const isNewNode = (n) => !originalNodeIds.has(n.id);

  const addedClosed = workGraph.nodes.filter((n) => n.kind === 'closed' && isNewNode(n) && (n.answers || []).some((a) => chosenSet.has(a.paper_id)));
  const totalAnswered = addedClosed.length;

  const newOpen = workGraph.nodes.filter((n) => n.kind === 'open' && n.status === 'active' && isNewNode(n));
  // A question a PAPER RAISED (origin stated_in_paper) sits under an existing goal,
  // so an answer filed beneath it DID fit (item 5). Only goals that placement itself
  // PROPOSED (origin generated/restructure) count as "a question created in this
  // check"; raised questions are excluded from both halves of the rule (but listed).
  const raisedQuestions = newOpen.filter((n) => n.origin === 'stated_in_paper');
  const createdGoals = newOpen.filter((n) => n.origin !== 'stated_in_paper');
  const createdGoalIds = new Set(createdGoals.map((n) => n.id));
  const raisedIds = new Set(raisedQuestions.map((n) => n.id));

  const didNotFit = addedClosed.filter((n) => {
    if (n.status === 'unplaced') return true;
    const parent = (n.parent_ids || [])[0];
    return parent && createdGoalIds.has(parent); // under a placement-proposed goal, not a raised question
  });
  const shareHere = totalAnswered ? didNotFit.length / totalAnswered : 0;

  const newQuestionsDetail = [];
  const raisedDetail = [];
  let ruleA = false;
  for (const o of newOpen) {
    const depth = depthOf(workGraph, o);
    const papersBeneath = new Set();
    for (const c of closedDescendants(workGraph, o.id)) for (const a of c.answers || []) if (chosenSet.has(a.paper_id)) papersBeneath.add(a.paper_id);
    const detail = { id: o.id, question: o.question, depth, parent: (o.parent_ids || [])[0] || null, papers_beneath: [...papersBeneath] };
    if (raisedIds.has(o.id)) {
      raisedDetail.push(detail); // listed in the report, but not counted for rule (a)
      continue;
    }
    newQuestionsDetail.push(detail);
    if (depth <= 3 && papersBeneath.size >= 2) ruleA = true;
  }

  const ruleB = shareHere > 0.1; // F3: more than 10%

  return {
    missing_structure: ruleA || ruleB,
    rule_a: ruleA,
    rule_b: ruleB,
    share_here: shareHere,
    did_not_fit_here: didNotFit.length,
    total_answered_here: totalAnswered,
    first_update_comparison: firstUpdateComparison(dir),
    new_questions: newQuestionsDetail,
    raised_questions: raisedDetail,
    held_answers: didNotFit.filter((n) => n.status === 'unplaced').map((n) => ({ id: n.id, question: n.question })),
    per_paper: perPaperPlacement(workGraph, chosenIds, citedBy)
  };
}

// The first update's "did not fit" figure, as a comparison only (F3). Worked out
// from the graph's placement history: of the closed answers the first update's
// placement added, how many were held unplaced or placed under a goal that
// placement created in that same update. Later steps (split, consolidate) are not
// counted. Expected 0 of 164 for the real run.
export function firstUpdateComparison(dir) {
  const u1 = updatePath(dir, 1);
  if (!u1) return { did_not_fit: null, total: null, note: 'updates/001/update.json is absent; no first-update comparison.' };
  const graph = readGraph(dir);
  if (!graph) return { did_not_fit: null, total: null, note: 'graph.json is absent.' };
  const start1 = new Set(u1.node_ids_at_start || []);
  const u2 = updatePath(dir, 2);
  // Nodes added during update 1 only: those added after update 1 started and before
  // update 2 started (or all after update 1 when there is no update 2).
  const start2 = u2 ? new Set(u2.node_ids_at_start || []) : null;
  const addedInU1 = (id) => !start1.has(id) && (!start2 || start2.has(id));

  // The step that created each node, from history (first add_* entry for it).
  const createdBy = new Map();
  for (const h of graph.history || []) {
    if (!['add_closed', 'add_open', 'add_gap'].includes(h.action)) continue;
    for (const id of h.node_ids || []) if (!createdBy.has(id)) createdBy.set(id, h.step);
  }
  // Goals placement PROPOSED (not questions a paper raised): answers under a raised
  // question fitted, so exclude origin stated_in_paper (item 5). This is why the
  // first update gives 0 of 164 — its 12 are all under raised questions.
  const placeCreatedOpen = new Set(
    graph.nodes.filter((n) => n.kind === 'open' && addedInU1(n.id) && createdBy.get(n.id) === 'place' && n.origin !== 'stated_in_paper').map((n) => n.id)
  );
  const answers = graph.nodes.filter((n) => n.kind === 'closed' && addedInU1(n.id) && createdBy.get(n.id) === 'place');
  let didNotFit = 0;
  for (const n of answers) {
    if (n.status === 'unplaced') didNotFit += 1;
    else {
      const parent = (n.parent_ids || [])[0];
      if (parent && placeCreatedOpen.has(parent)) didNotFit += 1;
    }
  }
  return {
    did_not_fit: didNotFit,
    total: answers.length,
    share: answers.length ? didNotFit / answers.length : null,
    note: 'From the `place` entries in graph.history for the first update (held unplaced, or placed under a goal placement created in that update). Not a threshold.'
  };
}

function updatePath(dir, n) {
  const path = join(runPaths(dir).updatesDir, String(n).padStart(3, '0'), 'update.json');
  if (!existsSync(path)) return null;
  try {
    return readJson(path);
  } catch {
    return null;
  }
}

function closedDescendants(graph, rootId) {
  const out = [];
  const stack = [rootId];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const c of childrenOf(graph, id)) {
      if (c.kind === 'closed') out.push(c);
      else stack.push(c.id);
    }
  }
  return out;
}

function perPaperPlacement(graph, chosenIds, citedBy) {
  const out = [];
  for (const id of chosenIds) {
    const paper = (graph.papers || []).find((p) => p.id === id);
    if (!paper) continue;
    const questions = [];
    for (const cid of paper.closed_question_ids || []) {
      const c = getNode(graph, cid);
      if (!c) continue;
      questions.push({ id: cid, question: c.question, path: pathOf(graph, c) });
    }
    out.push({ id, title: paper.title, cited_by: citedBy.get(id) ?? paper.cited_by, questions });
  }
  return out;
}

function pathOf(graph, node) {
  const names = [];
  let current = node;
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.unshift(current.question);
    const parentId = (current.parent_ids || [])[0];
    current = parentId ? getNode(graph, parentId) : null;
  }
  return names.join(' > ');
}

function sumUsage(path) {
  if (!existsSync(path)) return 0;
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .reduce((a, l) => {
      try {
        return a + (JSON.parse(l).cost || 0);
      } catch {
        return a;
      }
    }, 0);
}

function writeStructureReport(reportPath, result, workGraph) {
  const L = [];
  L.push('# Structure check');
  L.push('');
  L.push(`## Result: the graph ${result.missing_structure ? '**is** missing structure' : 'is **not** missing structure'} (by the fixed rule)`);
  L.push('');
  L.push(`- Rule (a) — a new question within two levels of a root holding answers from ≥2 older papers: ${result.rule_a ? 'MET' : 'not met'}.`);
  L.push(`- Rule (b) — more than 10% of the older papers' answers did not fit: ${result.rule_b ? 'MET' : 'not met'}.`);
  L.push('');
  L.push('## The "did not fit" share');
  L.push(`- This check: ${result.did_not_fit_here} of ${result.total_answered_here} answered questions did not fit (${pct(result.share_here)}).`);
  const fc = result.first_update_comparison || {};
  if (fc.did_not_fit == null) L.push(`- First update (comparison): could not be worked out. ${fc.note}`);
  else L.push(`- First update (comparison only, not a threshold): ${fc.did_not_fit} of ${fc.total} (${pct(fc.share)}). ${fc.note}`);
  L.push('');
  L.push('## New questions created in this check');
  if (result.new_questions.length) {
    for (const q of result.new_questions) {
      L.push(`- (${q.id}, depth ${q.depth}) ${q.question}`);
      L.push(`  under: ${q.parent || '(root/none)'}; papers beneath: ${q.papers_beneath.join(', ') || 'none'}`);
    }
  } else {
    L.push('- None.');
  }
  L.push('');
  L.push('## Questions a paper raised that answers landed under (these fitted — not counted by the rule)');
  if (result.raised_questions && result.raised_questions.length) {
    for (const q of result.raised_questions) L.push(`- (${q.id}, depth ${q.depth}) ${q.question} — papers beneath: ${q.papers_beneath.join(', ') || 'none'}`);
  } else {
    L.push('- None.');
  }
  L.push('');
  L.push('## Answers held, and proposals the review rejected');
  if (result.held_answers.length) for (const h of result.held_answers) L.push(`- held (${h.id}): ${h.question}`);
  else L.push('- No answers were held.');
  const rejected = (workGraph.history || []).filter((h) => h.action === 'reject' && h.step === 'place');
  if (rejected.length) for (const r of rejected.slice(0, 100)) L.push(`- rejected (${r.failed_test || 'review'}): ${r.proposed_question || ''} — ${r.reason || ''}`);
  L.push('');
  L.push('## Papers whose text could not be read (replaced by the next in order)');
  const tf = (result.unreadable || []).filter((u) => /could not be fetched|page unavailable|no arXiv id/.test(u.reason || ''));
  if (tf.length) for (const u of tf) L.push(`- ${u.title || u.arxiv_id || u.url || '(untitled)'} — ${u.reason}`);
  else L.push('- None.');
  L.push('');
  L.push('## Each paper and where its questions landed');
  for (const p of result.per_paper) {
    L.push(`### ${p.title || p.id} (cited by ${p.cited_by || 0} graph paper(s))`);
    for (const q of p.questions) L.push(`- ${q.question}\n  path: ${q.path}`);
    if (!p.questions.length) L.push('- (no questions placed)');
  }
  L.push('');
  L.push('## Cost');
  L.push(`- $${(result.cost || 0).toFixed(4)}`);
  L.push(`- Real run files unchanged (hash check): ${result.untouched_real_files ? 'yes' : 'NO — see warning'}`);
  L.push('');
  writeFileAtomic(reportPath, L.join('\n'));
}

function pct(x) {
  return x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`;
}
