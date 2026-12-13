import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readConfig, readPapers, runPaths, arxivPaperId } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import {
  createArxivClient,
  searchTerm,
  ARXIV_HTML_BASE,
  ARXIV_PDF_BASE
} from './arxiv.js';
import { htmlToText, stripReferences } from './text.js';
import { pdfToText } from './pdf.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { validateNamed } from './validate.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';

// A new paper record from an arXiv search entry, before screening or fetching.
function newPaperRecord(entry) {
  return {
    id: arxivPaperId(entry.arxiv_id),
    arxiv_id: entry.arxiv_id,
    title: entry.title,
    abstract: entry.abstract,
    authors: entry.authors,
    published: entry.published,
    primary_category: entry.primary_category,
    url: entry.url,
    screen: 'pending',
    screen_reason: null,
    text_status: 'pending',
    input_type: null,
    text_path: null,
    char_count: null,
    processed: false
  };
}

// qx corpus search: query arXiv for every term, merge and de-duplicate by id, and
// add new candidates to papers.json. Existing records are left untouched.
export async function corpusSearch({
  dir,
  client,
  fetchImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const { papers: papersPath } = runPaths(dir);
  const state = readPapers(dir);
  const arxiv = client || createArxivClient({ fetchImpl, now: () => now().getTime(), logger });

  const known = new Set(state.papers.map((p) => p.id));
  let added = 0;
  // Search one term at a time and save progress after each, so an interrupted
  // search keeps everything found so far. Re-running simply re-queries and adds
  // only new candidates.
  for (const term of config.search.terms) {
    const entries = await searchTerm(arxiv, {
      categories: config.search.categories,
      term,
      from: config.window.from,
      to: config.window.to
    });
    for (const entry of entries) {
      const record = newPaperRecord(entry);
      if (known.has(record.id)) continue;
      // Keep only candidates published inside the window (a guard beyond the query).
      if (entry.published && (entry.published < config.window.from || entry.published > config.window.to)) {
        continue;
      }
      state.papers.push(record);
      known.add(record.id);
      added += 1;
    }
    writeJsonAtomic(papersPath, state);
  }

  logger.log(`Added ${added} new candidate(s); ${state.papers.length} total.`);
  return { added, total: state.papers.length };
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

const MIN_FULL_TEXT_CHARS = 200;

// Try the arXiv HTML rendering, then the PDF, then fall back to the abstract.
// Returns { text, inputType, textStatus }.
async function fetchPaperText(arxiv, paper, { extractImpl, logger }) {
  // 1. HTML version.
  try {
    const html = await arxiv.request(`${ARXIV_HTML_BASE}/${paper.arxiv_id}`);
    const text = stripReferences(htmlToText(html));
    if (text.trim().length >= MIN_FULL_TEXT_CHARS) {
      return { text, inputType: 'full_text', textStatus: 'full_text' };
    }
  } catch (err) {
    logger.error(`HTML fetch failed for ${paper.id}: ${err.message}`);
  }

  // 2. PDF.
  try {
    const bytes = await arxiv.requestBytes(`${ARXIV_PDF_BASE}/${paper.arxiv_id}`);
    const text = stripReferences(await pdfToText(bytes, { extractImpl }));
    if (text.trim().length >= MIN_FULL_TEXT_CHARS) {
      return { text, inputType: 'full_text', textStatus: 'full_text' };
    }
  } catch (err) {
    logger.error(`PDF fetch failed for ${paper.id}: ${err.message}`);
  }

  // 3. Abstract fallback.
  if (paper.abstract && paper.abstract.trim()) {
    return { text: paper.abstract.trim() + '\n', inputType: 'abstract', textStatus: 'abstract' };
  }
  return { text: null, inputType: null, textStatus: 'failed' };
}

// qx corpus fetch: for in-scope papers (earliest first, up to max_papers), fetch
// full text into cache/, falling back to the abstract, and record the result.
export async function corpusFetch({
  dir,
  client,
  fetchImpl,
  extractImpl,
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
    const { text, inputType, textStatus } = await fetchPaperText(arxiv, paper, { extractImpl, logger });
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
    counts[textStatus] = (counts[textStatus] || 0) + 1;
    fetched += 1;
    writeJsonAtomic(papersPath, state);
  }

  writeJsonAtomic(papersPath, state);
  logger.log(
    `Fetched ${fetched} this run; ${counts.full_text} full text, ${counts.abstract} abstract, ${counts.failed} failed.`
  );
  return { fetched, counts };
}

// qx corpus status: counts by screen result and text status, plus the date range.
export function corpusStatus({ dir, logger = console }) {
  const state = readPapers(dir);
  const screen = { pending: 0, in_scope: 0, out_of_scope: 0 };
  const text = { pending: 0, full_text: 0, abstract: 0, failed: 0 };
  let processed = 0;
  let minDate = null;
  let maxDate = null;
  for (const p of state.papers) {
    screen[p.screen] = (screen[p.screen] || 0) + 1;
    text[p.text_status] = (text[p.text_status] || 0) + 1;
    if (p.processed) processed += 1;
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
  return { total, screen, text, processed, range: { from: minDate, to: maxDate } };
}
