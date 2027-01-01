import { mkdirSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readConfig, readPapers, readSources, readGraph, runPaths, arxivPaperId } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import {
  createArxivClient,
  searchTerm,
  arxivMetaById,
  arxivMetaByIds,
  ARXIV_HTML_BASE,
  ARXIV_PDF_BASE
} from './arxiv.js';
import { createOpenAlexClient, getOpenAlexApiKey, openAlexSearchTerm } from './openalex.js';
import { htmlToText, htmlToMainText, stripReferences, MIN_FULL_TEXT_CHARS } from './text.js';
import { pdfToText } from './pdf.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, resolveBudget } from './usage.js';
import { runWithRetry } from './run.js';
import { validateNamed, assertValidGraph } from './validate.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';

// Build the search-source client for a run unless one is injected (tests inject a
// fake). Shared by `corpus search` and `source`.
export function buildSearchClient(source, { client, fetchImpl, env = process.env, now = () => new Date(), logger = console }) {
  if (client) return client;
  if (source === 'openalex') {
    return createOpenAlexClient({ fetchImpl, now: () => now().getTime(), apiKey: getOpenAlexApiKey(env), logger });
  }
  return createArxivClient({ fetchImpl, now: () => now().getTime(), logger });
}

// New-style arXiv ids are YYMM.NNNNN (optionally with a version suffix). When
// OpenAlex knows only a paper's year it dates it January 1; if the id's own
// year-month differs, that Jan-1 date places the paper out of chronological
// order. Correct `published` to the first day of the id's month, keeping the
// original value in `published_source`. Every other paper is left alone: a real
// Jan-1 date whose id month is also January, a non-January date (day-level
// differences between arXiv submission and announcement are expected), and an
// old-style or non-arXiv id. Idempotent: a record already carrying
// `published_source` is never re-dated. Returns true when it changed the record.
export function redateByArxivId(record) {
  if (!record || record.published_source || !record.published || !record.arxiv_id) return false;
  if (!/^\d{4}-01-01$/.test(record.published)) return false;
  const m = /^(\d{2})(\d{2})\.\d{4,5}$/.exec(String(record.arxiv_id).replace(/v\d+$/, ''));
  if (!m) return false; // old-style or otherwise non-new-style id
  const corrected = `${2000 + Number(m[1])}-${m[2]}-01`;
  if (corrected === record.published) return false; // id month is also January
  record.published_source = record.published;
  record.published = corrected;
  return true;
}

// A new paper record from a search entry, before screening or fetching. Works
// for both arXiv and OpenAlex entries (OpenAlex entries carry `found_via`).
export function newPaperRecord(entry) {
  const record = {
    id: arxivPaperId(entry.arxiv_id),
    arxiv_id: entry.arxiv_id,
    title: entry.title,
    abstract: entry.abstract,
    authors: entry.authors,
    published: entry.published,
    primary_category: entry.primary_category ?? null,
    url: entry.url,
    screen: 'pending',
    screen_reason: null,
    text_status: 'pending',
    input_type: null,
    text_path: null,
    char_count: null,
    processed: false
  };
  if (entry.found_via) record.found_via = entry.found_via;
  // Fix a year-only (January 1) OpenAlex date against the arXiv id's own month.
  redateByArxivId(record);
  return record;
}

// Search one term from the configured source. Returns the candidate entries, how
// many works were found, how many were skipped for no arXiv id, and how many were
// skipped for being outside the configured OpenAlex fields. `mode` ('phrase' |
// 'keyword') is honored by OpenAlex (phrase = exact, keyword = all words, first
// relevance-sorted page only); arXiv's own query is unaffected.
export async function searchOneTerm(source, client, { term, categories, from, to, fields, mode = 'phrase' }) {
  if (source === 'openalex') {
    return openAlexSearchTerm(client, { term, from, to, fields, mode });
  }
  const entries = await searchTerm(client, { categories, term, from, to });
  return { entries, found: entries.length, skippedNoId: 0, skippedOffField: 0 };
}

// A candidate passes the pre-filter when required_terms is empty, or its title or
// abstract contains at least one required term (case-insensitive).
export function passesRequiredTerms(record, requiredTerms) {
  if (!requiredTerms || requiredTerms.length === 0) return true;
  const text = `${record.title || ''} ${record.abstract || ''}`.toLowerCase();
  return requiredTerms.some((t) => text.includes(String(t).toLowerCase()));
}

// A paper record for a hand-entered source from sources.json, already in scope
// because it was hand-picked (SPEC.md / Phase R4). An entry with an `arxiv_id`
// becomes an arXiv-route paper (id `arxiv-<id>`, fetched HTML-then-PDF); an entry
// without one keeps its own id and is fetched by the generic web route. An
// optional `venue` is carried through and exported as the publisher.
export function manualPaperRecord(source) {
  const base = {
    abstract: source.abstract ?? null,
    authors: source.authors || [],
    published: source.published ?? null,
    primary_category: null,
    screen: 'in_scope',
    screen_reason: 'Hand-picked manual source.',
    text_status: 'pending',
    input_type: null,
    text_path: null,
    char_count: null,
    processed: false
  };
  if (source.venue) base.venue = source.venue;
  if (source.arxiv_id) {
    const bare = String(source.arxiv_id).replace(/v\d+$/, '');
    return {
      ...base,
      id: arxivPaperId(bare),
      arxiv_id: bare,
      title: source.title ?? null,
      url: source.url || `https://arxiv.org/abs/${bare}`,
      found_via: 'manual_arxiv'
    };
  }
  return {
    ...base,
    id: source.id,
    arxiv_id: null,
    title: source.title ?? null,
    url: source.url,
    found_via: 'manual'
  };
}

// qx corpus search: query the configured source for every term, merge and
// de-duplicate by arXiv id, and add new candidates to papers.json. Existing
// records (and their screen results) are left untouched.
export async function corpusSearch({
  dir,
  client,
  arxivClient,
  fetchImpl,
  env = process.env,
  searchTo = null,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath } = runPaths(dir);
  const state = readPapers(dir);
  const source = config.search.source;
  const searchClient = buildSearchClient(source, { client, fetchImpl, env, now, logger });
  // Hand-listed arXiv papers are always looked up through arXiv, whatever the
  // search source — an OpenAlex client cannot resolve an arXiv id (R12#1).
  const metaClient = arxivClient || createArxivClient({ fetchImpl, now: () => now().getTime(), logger });

  const fields = config.search.openalex_fields || [];
  const requiredTerms = config.search.required_terms || [];
  // An update searches from window.from up to today, to pick up older papers
  // indexed late, without rewriting config.json (Phase R4). A normal run uses the
  // config's window.to.
  const windowTo = searchTo || config.window.to;

  const known = new Set(state.papers.map((p) => p.id));
  let added = 0;
  let skippedNoId = 0;
  let skippedOffField = 0;
  let preFiltered = 0;
  // Search one term at a time and save progress after each, so an interrupted
  // search keeps everything found so far. Re-running simply re-queries and adds
  // only new candidates, leaving existing records untouched.
  for (const term of config.search.terms) {
    const result = await searchOneTerm(source, searchClient, {
      term,
      categories: config.search.categories,
      from: config.window.from,
      to: windowTo,
      fields
    });
    skippedNoId += result.skippedNoId;
    skippedOffField += result.skippedOffField || 0;
    let termNew = 0;
    for (const entry of result.entries) {
      const record = newPaperRecord(entry);
      if (known.has(record.id)) continue;
      // Keep only candidates published inside the window (a guard beyond the query).
      if (entry.published && (entry.published < config.window.from || entry.published > windowTo)) {
        continue;
      }
      record.found_by_term = term;
      // Pre-filter: a new candidate with none of the required terms in its title
      // or abstract is auto-marked out of scope, so it never reaches the screen.
      if (!passesRequiredTerms(record, requiredTerms)) {
        record.screen = 'out_of_scope';
        record.screen_reason = 'Automatic pre-filter: no machine-learning terms in title or abstract';
        preFiltered += 1;
      }
      state.papers.push(record);
      known.add(record.id);
      added += 1;
      termNew += 1;
    }
    writeJsonAtomic(papersPath, state);
    logger.log(`Term "${term}": ${result.found} found, ${termNew} new.`);
  }

  // Hand-entered manual sources (runs/<name>/sources.json), added in scope. An
  // entry with an arxiv_id uses the id `arxiv-<id>` and is fetched by the arXiv
  // route; its missing title, abstract, authors and date come from arXiv (R4).
  let manualAdded = 0;
  for (const src of readSources(dir)) {
    if (!src) continue;
    const record = manualPaperRecord(src);
    if (!record.id || known.has(record.id)) continue;
    if (record.found_via === 'manual_arxiv' && (!record.title || !record.published || !record.abstract)) {
      try {
        const meta = await arxivMetaById(metaClient, record.arxiv_id);
        if (meta) {
          if (!record.title) record.title = meta.title;
          if (!record.abstract) record.abstract = meta.abstract;
          if (!record.published) record.published = meta.published;
          if (!record.authors || !record.authors.length) record.authors = meta.authors || [];
          if (!record.primary_category) record.primary_category = meta.primary_category ?? null;
        }
      } catch (err) {
        logger.error(`Could not fetch arXiv metadata for ${record.id}: ${err.message}`);
      }
    }
    // Without a title and a date the paper would fail validation at export; do not
    // add it now, so it can be tried again next time (R12#1).
    if (record.found_via === 'manual_arxiv' && (!record.title || !record.published)) {
      logger.log(`Hand-listed paper ${record.id}: could not fetch its details from arXiv; not added, will retry next time.`);
      continue;
    }
    state.papers.push(record);
    known.add(record.id);
    manualAdded += 1;
    added += 1;
  }
  if (manualAdded) {
    writeJsonAtomic(papersPath, state);
    logger.log(`Added ${manualAdded} manual source(s) (in scope).`);
  }

  if (skippedNoId) logger.log(`Skipped ${skippedNoId} OpenAlex work(s) with no recoverable arXiv id.`);
  if (skippedOffField) logger.log(`Skipped ${skippedOffField} OpenAlex work(s) outside the configured fields.`);
  if (preFiltered) logger.log(`Pre-filtered ${preFiltered} candidate(s) out of scope (no required term).`);
  logger.log(`Added ${added} new candidate(s); ${state.papers.length} total.`);
  return { added, total: state.papers.length, skippedNoId, skippedOffField, preFiltered, manualAdded };
}

// qx corpus screen: ask the screen model whether each pending candidate is in
// scope, recording the boolean and a one-sentence reason.
export async function corpusScreen({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  budget,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath, usage: usagePath } = runPaths(dir);
  const state = readPapers(dir);
  const providerConfig = getRunProviderConfig(env, config.models.screen);
  const { text: template, version } = loadPromptByName('screen');
  const { maxCostUsd, updateNumber } = resolveBudget(config, budget);

  let inScope = 0;
  let outOfScope = 0;
  let screened = 0;
  try {
    for (const paper of state.papers) {
      if (paper.screen !== 'pending') {
        if (paper.screen === 'in_scope') inScope += 1;
        else if (paper.screen === 'out_of_scope') outOfScope += 1;
        continue;
      }
      const prompt = fillPlaceholders(template, {
        SCOPE: config.scope,
        FIELD: config.field,
        SEED_TITLE: config.seed_review.title,
        SEED_SECTION: config.seed_review.section,
        PAPER_TITLE: paper.title || '',
        PAPER_ABSTRACT: paper.abstract || ''
      });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'screen',
        id: paper.id,
        maxCostUsd,
        updateNumber,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: providerConfig,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'screen'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Screen failed for ${paper.id} after retry: ${result.errors.join('; ')}`);
        continue;
      }
      paper.screen = result.record.in_scope ? 'in_scope' : 'out_of_scope';
      paper.screen_reason = result.record.reason;
      if (result.record.in_scope) inScope += 1;
      else outOfScope += 1;
      screened += 1;
      writeJsonAtomic(papersPath, state);
    }
  } catch (err) {
    writeJsonAtomic(papersPath, state);
    if (err instanceof BudgetReachedError) {
      logger.error(err.message);
      return { stopped: true, screened, inScope, outOfScope };
    }
    throw err;
  }

  writeJsonAtomic(papersPath, state);
  logger.log(`Screened ${screened} this run; ${inScope} in scope, ${outOfScope} out of scope.`);
  return { stopped: false, screened, inScope, outOfScope };
}

// Try the arXiv HTML rendering, then the PDF, then fall back to the abstract. A
// converted text under `minChars` is treated as a failed attempt (it is usually
// just the page header and table of contents), and the next source is tried.
// Returns { text, inputType, textStatus }.
async function fetchPaperText(arxiv, paper, { extractImpl, logger, minChars = MIN_FULL_TEXT_CHARS }) {
  // 1. HTML version.
  try {
    const html = await arxiv.request(`${ARXIV_HTML_BASE}/${paper.arxiv_id}`);
    const text = stripReferences(htmlToText(html));
    const len = text.trim().length;
    if (len >= minChars) {
      return { text, inputType: 'full_text', textStatus: 'full_text' };
    }
    logger.error(`HTML text for ${paper.id} was only ${len} chars (< ${minChars}); trying the PDF.`);
  } catch (err) {
    logger.error(`HTML fetch failed for ${paper.id}: ${err.message}`);
  }

  // 2. PDF.
  try {
    const bytes = await arxiv.requestBytes(`${ARXIV_PDF_BASE}/${paper.arxiv_id}`);
    const text = stripReferences(await pdfToText(bytes, { extractImpl }));
    const len = text.trim().length;
    if (len >= minChars) {
      return { text, inputType: 'full_text', textStatus: 'full_text' };
    }
    logger.error(`PDF text for ${paper.id} was only ${len} chars (< ${minChars}); falling back to the abstract.`);
  } catch (err) {
    logger.error(`PDF fetch failed for ${paper.id}: ${err.message}`);
  }

  // 3. Abstract fallback.
  if (paper.abstract && paper.abstract.trim()) {
    return { text: paper.abstract.trim() + '\n', inputType: 'abstract', textStatus: 'abstract' };
  }
  return { text: null, inputType: null, textStatus: 'failed' };
}

// Fetch a manual (non-arXiv) source's page with the generic HTML path. There is
// no PDF fallback. A page that yields only its title (under `minChars`, or a
// failed request) is **not** usable: it is recorded as failed, because a title
// alone is not enough to extract real questions (SPEC.md / Phase R4). Returns
// { text, inputType, textStatus, titleOnly, reason }.
async function fetchManualText(paper, { webFetchImpl, logger, minChars = MIN_FULL_TEXT_CHARS }) {
  try {
    const res = await webFetchImpl(paper.url, { headers: { 'User-Agent': 'question-extraction/0.3' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = htmlToMainText(await res.text());
    if (text.trim().length >= minChars) {
      return { text, inputType: 'full_text', textStatus: 'full_text', titleOnly: false };
    }
    logger.error(`Manual source ${paper.id} page was only ${text.trim().length} chars (< ${minChars}); its text could not be read.`);
  } catch (err) {
    logger.error(`Manual fetch failed for ${paper.id}: ${err.message}; its text could not be read.`);
  }
  // Only the title is available: treat the fetch as failed and do not extract it.
  return { text: null, inputType: null, textStatus: 'failed', titleOnly: true, reason: "the page's text could not be read" };
}

// Write a paper's fetched text into cache/ and record its path, length and type
// on the paper record (or clear them when the fetch failed).
function recordFetchedText(dir, cacheDir, paper, { text, inputType, textStatus }) {
  if (text != null) {
    const textPath = join(cacheDir, `${paper.id}.txt`);
    writeFileSync(textPath, text);
    paper.text_path = relative(dir, textPath).split('\\').join('/');
    paper.char_count = text.length;
    paper.input_type = inputType;
  } else {
    paper.text_path = null;
    paper.char_count = 0;
    paper.input_type = null;
  }
  paper.text_status = textStatus;
}

// qx corpus fetch: for in-scope papers (earliest first, up to max_papers), fetch
// full text into cache/, falling back to the abstract, and record the result.
export async function corpusFetch({
  dir,
  client,
  fetchImpl,
  webFetchImpl = fetchImpl || globalThis.fetch,
  extractImpl,
  onlyPaperIds = null,
  minChars = MIN_FULL_TEXT_CHARS,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath, cacheDir } = runPaths(dir);
  const state = readPapers(dir);
  const arxiv = client || createArxivClient({ fetchImpl, now: () => now().getTime() });
  mkdirSync(cacheDir, { recursive: true });

  // An update fetches exactly the chosen ids and must not be cut by
  // budgets.max_papers (Phase R4); a normal run fetches in-scope papers
  // oldest-first up to budgets.max_papers, as before.
  const only = onlyPaperIds ? new Set(onlyPaperIds) : null;
  const inScope = only
    ? state.papers.filter((p) => p.screen === 'in_scope' && only.has(p.id))
    : state.papers
        .filter((p) => p.screen === 'in_scope')
        .sort((a, b) => String(a.published).localeCompare(String(b.published)))
        .slice(0, config.budgets.max_papers);

  const counts = { full_text: 0, abstract: 0, failed: 0 };
  let fetched = 0;
  let manualTitleOnly = 0;
  // In an update (chosen ids given), a paper whose download failed before is tried
  // again; otherwise only pending papers are fetched (R12#4).
  // So is one whose text was fetched on another owner's computer and is not here:
  // `cache/` never travels with the graph.
  const textIsHere = (p) => Boolean(p.text_path) && existsSync(join(dir, p.text_path));
  const fetchable = (p) => p.text_status === 'pending' || (only && (p.text_status === 'failed' || !textIsHere(p)));
  for (const paper of inScope) {
    if (!fetchable(paper)) {
      counts[paper.text_status] = (counts[paper.text_status] || 0) + 1;
      continue;
    }
    // Manual sources use the generic web path; arXiv candidates the arXiv path.
    const result =
      paper.found_via === 'manual'
        ? await fetchManualText(paper, { webFetchImpl, logger, minChars })
        : await fetchPaperText(arxiv, paper, { extractImpl, logger, minChars });
    if (result.titleOnly) manualTitleOnly += 1;
    recordFetchedText(dir, cacheDir, paper, result);
    // Carry a fetch failure's reason so the update report can name it (R4).
    if (result.reason) paper.fetch_error = result.reason;
    else delete paper.fetch_error;
    counts[result.textStatus] = (counts[result.textStatus] || 0) + 1;
    fetched += 1;
    writeJsonAtomic(papersPath, state);
  }

  writeJsonAtomic(papersPath, state);
  logger.log(
    `Fetched ${fetched} this run; ${counts.full_text} full text, ${counts.abstract} abstract, ${counts.failed} failed` +
      (manualTitleOnly ? `; ${manualTitleOnly} manual source(s) fell back to title only.` : '.')
  );
  return { fetched, counts, manualTitleOnly };
}

// qx corpus refetch: re-fetch papers whose cached text is under `minChars` (or
// every fetched paper with `all`), re-convert and re-cache them, then mark each
// unprocessed and delete its stage1 record so extract-run redoes it.
export async function corpusRefetch({
  dir,
  client,
  fetchImpl,
  extractImpl,
  all = false,
  minChars = MIN_FULL_TEXT_CHARS,
  now = () => new Date(),
  logger = console
}) {
  const { papers: papersPath, cacheDir, stage1Dir } = runPaths(dir);
  const state = readPapers(dir);
  const arxiv = client || createArxivClient({ fetchImpl, now: () => now().getTime() });
  mkdirSync(cacheDir, { recursive: true });

  // Only papers that have already been through fetch are candidates.
  const fetchedPapers = state.papers.filter((p) => p.text_status !== 'pending');
  const targets = all ? fetchedPapers : fetchedPapers.filter((p) => (p.char_count || 0) < minChars);

  const resetIds = [];
  for (const paper of targets) {
    const result = await fetchPaperText(arxiv, paper, { extractImpl, logger, minChars });
    recordFetchedText(dir, cacheDir, paper, result);
    // Make extract-run redo this paper.
    paper.processed = false;
    const stage1Path = join(stage1Dir, `${paper.id}.stage1.json`);
    if (existsSync(stage1Path)) unlinkSync(stage1Path);
    resetIds.push(paper.id);
    writeJsonAtomic(papersPath, state);
  }

  writeJsonAtomic(papersPath, state);
  if (resetIds.length) {
    logger.log(`Re-fetched and reset ${resetIds.length} paper(s): ${resetIds.join(', ')}.`);
  } else {
    logger.log('No papers needed re-fetching.');
  }
  return { reset: resetIds };
}

// Phase Y1: whether a paper record needs an arXiv re-date — the index gave it a
// date later than the month in its arXiv number (the conference date). An arXiv
// number of the form YYMM.NNNNN whose `published` month is strictly later than
// YYMM. A date in the month before is the normal submit/announce boundary and
// stays (it is earlier, so not a candidate). A record already carrying
// `published_source` is not asked again (Y1).
export function needsArxivRedate(record) {
  if (!record || record.published_source || !record.published || !record.arxiv_id) return false;
  const m = /^(\d{2})(\d{2})\.\d{4,5}$/.exec(String(record.arxiv_id).replace(/v\d+$/, ''));
  if (!m) return false;
  const idMonth = `20${m[1]}-${m[2]}`;
  const pubMonth = String(record.published).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(pubMonth)) return false;
  return pubMonth > idMonth;
}

// Phase Y1: re-date the records that carry a conference date, in place. The right
// date is arXiv's own `published` (the first version's day), asked for with
// `id_list` through the existing rate-limited client, free. The old date goes to
// `published_source`; a paper arXiv does not answer for is left unchanged and
// named. Returns { changed:[{id,from,to}], missing:[id], targets }. `client` is
// injectable so tests make no real request.
export async function arxivRedate({ records, client, fetchImpl, now = () => new Date(), logger = console }) {
  const targets = (records || []).filter(needsArxivRedate);
  if (!targets.length) return { changed: [], missing: [], targets: 0 };
  const arxiv = client || createArxivClient({ fetchImpl, now: () => now().getTime(), logger });
  const entries = await arxivMetaByIds(arxiv, targets.map((r) => r.arxiv_id), { logger, now: () => now().getTime() });
  const byBare = new Map(entries.map((e) => [e.arxiv_id, e]));
  const changed = [];
  const missing = [];
  for (const r of targets) {
    const bare = String(r.arxiv_id).replace(/v\d+$/, '');
    const e = byBare.get(bare);
    if (!e || !e.published) {
      missing.push(r.id);
      continue;
    }
    const old = r.published;
    r.published_source = old;
    r.published = e.published;
    changed.push({ id: r.id, from: old, to: e.published });
  }
  return { changed, missing, targets: targets.length };
}

// qx corpus redate: first the year-only (January 1) fix this command has always
// done (redateByArxivId), then the Phase Y1 conference-date fix from arXiv. The
// corrected date is written everywhere the run keeps it: papers.json and the
// `papers` copies in graph.json. Running it again changes nothing, because a
// re-dated record carries `published_source` and is skipped.
export async function corpusRedate({ dir, client, fetchImpl, now = () => new Date(), logger = console }) {
  const { papers: papersPath, graph: graphPath } = runPaths(dir);
  const state = readPapers(dir);

  // 1. The year-only (Jan 1) OpenAlex fix (today's behaviour).
  let janChanged = 0;
  for (const paper of state.papers) {
    const old = paper.published;
    if (redateByArxivId(paper)) {
      janChanged += 1;
      logger.log(`${paper.id}: ${old} -> ${paper.published} (January-1 fix)`);
    }
  }

  // 2. The conference-date fix from arXiv (Y1). Only in-scope papers are asked for:
  // they are the ones whose date reaches the graph and the export (the 40 of 596
  // in scope), so out-of-scope candidates are not worth an arXiv request.
  const res = await arxivRedate({ records: state.papers.filter((p) => p.screen === 'in_scope'), client, fetchImpl, now, logger });
  for (const c of res.changed) logger.log(`${c.id}: ${c.from} -> ${c.to}`);
  for (const id of res.missing) logger.log(`${id}: arXiv did not answer; left unchanged.`);

  if (janChanged || res.changed.length) writeJsonAtomic(papersPath, state);

  // 3. Propagate every corrected date into graph.json's `papers` copies (Y1). The
  // authoritative date is now in papers.json; placement is never touched.
  let graphChanged = 0;
  const graph = readGraph(dir);
  if (graph && Array.isArray(graph.papers)) {
    const newDate = new Map(state.papers.map((p) => [p.id, { published: p.published, published_source: p.published_source }]));
    for (const gp of graph.papers) {
      const nd = newDate.get(gp.id);
      if (nd && nd.published && gp.published !== nd.published) {
        gp.published_source = gp.published;
        gp.published = nd.published;
        graphChanged += 1;
      }
    }
    if (graphChanged) {
      assertValidGraph(graph); // never leave a graph behind that no step can add to
      writeJsonAtomic(graphPath, graph);
    }
  }

  logger.log(
    `Redated ${res.changed.length} paper(s) from arXiv, ${janChanged} January-1 fix(es); ` +
      `updated ${graphChanged} graph paper copy(ies); ${res.missing.length} unanswered.`
  );
  return { changed: res.changed, missing: res.missing, janChanged, graphChanged };
}

// qx corpus status: counts by screen result and text status, plus the date range.
export function corpusStatus({ dir, logger = console }) {
  const state = readPapers(dir);
  const screen = { pending: 0, in_scope: 0, out_of_scope: 0 };
  const text = { pending: 0, full_text: 0, abstract: 0, failed: 0 };
  let processed = 0;
  let extractErrors = 0;
  let minDate = null;
  let maxDate = null;
  for (const p of state.papers) {
    screen[p.screen] = (screen[p.screen] || 0) + 1;
    text[p.text_status] = (text[p.text_status] || 0) + 1;
    if (p.processed) processed += 1;
    if (p.extract_error) extractErrors += 1;
    if (p.published) {
      if (minDate === null || p.published < minDate) minDate = p.published;
      if (maxDate === null || p.published > maxDate) maxDate = p.published;
    }
  }
  const total = state.papers.length;
  const range = total ? `${minDate} to ${maxDate}` : 'none';
  logger.log(`Papers: ${total} (date range: ${range})`);
  logger.log(`  screen: ${screen.pending} pending, ${screen.in_scope} in scope, ${screen.out_of_scope} out of scope`);
  logger.log(
    `  text:   ${text.pending} pending, ${text.full_text} full text, ${text.abstract} abstract, ${text.failed} failed`
  );
  logger.log(`  processed (extracted): ${processed}`);
  logger.log(`  extract errors: ${extractErrors}`);
  return { total, screen, text, processed, extractErrors, range: { from: minDate, to: maxDate } };
}
