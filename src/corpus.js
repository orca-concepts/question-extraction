import { mkdirSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readConfig, readPapers, runPaths, arxivPaperId } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import {
  createArxivClient,
  searchTerm,
  ARXIV_HTML_BASE,
  ARXIV_PDF_BASE
} from './arxiv.js';
import { createOpenAlexClient, getOpenAlexApiKey, openAlexSearchTerm } from './openalex.js';
import { htmlToText, stripReferences, MIN_FULL_TEXT_CHARS } from './text.js';
import { pdfToText } from './pdf.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { validateNamed } from './validate.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';

// A new paper record from a search entry, before screening or fetching. Works
// for both arXiv and OpenAlex entries (OpenAlex entries carry `found_via`).
function newPaperRecord(entry) {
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
  return record;
}

// Search one term from the configured source. Returns the candidate entries, how
// many works were found, and how many were skipped (OpenAlex works with no
// recoverable arXiv id).
async function searchOneTerm(source, client, { term, categories, from, to }) {
  if (source === 'openalex') {
    return openAlexSearchTerm(client, { term, from, to });
  }
  const entries = await searchTerm(client, { categories, term, from, to });
  return { entries, found: entries.length, skippedNoId: 0 };
}

// qx corpus search: query the configured source for every term, merge and
// de-duplicate by arXiv id, and add new candidates to papers.json. Existing
// records (and their screen results) are left untouched.
export async function corpusSearch({
  dir,
  client,
  fetchImpl,
  env = process.env,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath } = runPaths(dir);
  const state = readPapers(dir);
  const source = config.search.source;

  // Build the source client unless one is injected (tests inject a fake).
  const searchClient =
    client ||
    (source === 'openalex'
      ? createOpenAlexClient({ fetchImpl, now: () => now().getTime(), apiKey: getOpenAlexApiKey(env), logger })
      : createArxivClient({ fetchImpl, now: () => now().getTime(), logger }));

  const known = new Set(state.papers.map((p) => p.id));
  let added = 0;
  let skippedNoId = 0;
  // Search one term at a time and save progress after each, so an interrupted
  // search keeps everything found so far. Re-running simply re-queries and adds
  // only new candidates, leaving existing records untouched.
  for (const term of config.search.terms) {
    const result = await searchOneTerm(source, searchClient, {
      term,
      categories: config.search.categories,
      from: config.window.from,
      to: config.window.to
    });
    skippedNoId += result.skippedNoId;
    let termNew = 0;
    for (const entry of result.entries) {
      const record = newPaperRecord(entry);
      if (known.has(record.id)) continue;
      // Keep only candidates published inside the window (a guard beyond the query).
      if (entry.published && (entry.published < config.window.from || entry.published > config.window.to)) {
        continue;
      }
      state.papers.push(record);
      known.add(record.id);
      added += 1;
      termNew += 1;
    }
    writeJsonAtomic(papersPath, state);
    logger.log(`Term "${term}": ${result.found} found, ${termNew} new.`);
  }

  if (skippedNoId) {
    logger.log(`Skipped ${skippedNoId} OpenAlex work(s) with no recoverable arXiv id.`);
  }
  logger.log(`Added ${added} new candidate(s); ${state.papers.length} total.`);
  return { added, total: state.papers.length, skippedNoId };
}

// qx corpus screen: ask the screen model whether each pending candidate is in
// scope, recording the boolean and a one-sentence reason.
export async function corpusScreen({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath, usage: usagePath } = runPaths(dir);
  const state = readPapers(dir);
  const providerConfig = getRunProviderConfig(env, config.models.screen);
  const { text: template, version } = loadPromptByName('screen');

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
        maxCostUsd: config.budgets.max_cost_usd,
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
  extractImpl,
  minChars = MIN_FULL_TEXT_CHARS,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath, cacheDir } = runPaths(dir);
  const state = readPapers(dir);
  const arxiv = client || createArxivClient({ fetchImpl, now: () => now().getTime() });
  mkdirSync(cacheDir, { recursive: true });

  const inScope = state.papers
    .filter((p) => p.screen === 'in_scope')
    .sort((a, b) => String(a.published).localeCompare(String(b.published)))
    .slice(0, config.budgets.max_papers);

  const counts = { full_text: 0, abstract: 0, failed: 0 };
  let fetched = 0;
  for (const paper of inScope) {
    if (paper.text_status !== 'pending') {
      counts[paper.text_status] = (counts[paper.text_status] || 0) + 1;
      continue;
    }
    const result = await fetchPaperText(arxiv, paper, { extractImpl, logger, minChars });
    recordFetchedText(dir, cacheDir, paper, result);
    counts[result.textStatus] = (counts[result.textStatus] || 0) + 1;
    fetched += 1;
    writeJsonAtomic(papersPath, state);
  }

  writeJsonAtomic(papersPath, state);
  logger.log(
    `Fetched ${fetched} this run; ${counts.full_text} full text, ${counts.abstract} abstract, ${counts.failed} failed.`
  );
  return { fetched, counts };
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
