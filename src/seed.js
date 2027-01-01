import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readConfigRaw, readPapers, readGraph, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { createArxivClient, ARXIV_HTML_BASE, ARXIV_PDF_BASE } from './arxiv.js';
import { htmlToText, stripReferences, MIN_FULL_TEXT_CHARS } from './text.js';
import { pdfToText } from './pdf.js';
import { computeShape } from './shape.js';
import { createGraph, addOpen } from './graph.js';
import { QxError } from './errors.js';

// The arXiv id from a seed review id like "arXiv:2501.16496".
function seedArxivId(id) {
  return String(id).replace(/^arxiv:/i, '').replace(/v\d+$/, '');
}

// Fetch the seed review's text (HTML, then PDF), cached in cache/seed.txt. A
// conversion under MIN_FULL_TEXT_CHARS is treated as failed and the next source
// is tried. With `force`, the cache is ignored and the text is re-fetched.
async function fetchSeedText(dir, config, { client, fetchImpl, extractImpl, force = false, now, logger }) {
  const { cacheDir } = runPaths(dir);
  const cached = join(cacheDir, 'seed.txt');
  if (!force && existsSync(cached)) return readFileSync(cached, 'utf8');

  const arxiv = client || createArxivClient({ fetchImpl, now: () => now().getTime() });
  const id = seedArxivId(config.seed_review.id);
  let text = null;
  try {
    const converted = stripReferences(htmlToText(await arxiv.request(`${ARXIV_HTML_BASE}/${id}`)));
    if (converted.trim().length >= MIN_FULL_TEXT_CHARS) {
      text = converted;
    } else {
      logger.error(`Seed HTML text was only ${converted.trim().length} chars (< ${MIN_FULL_TEXT_CHARS}); trying the PDF.`);
    }
  } catch (err) {
    logger.error(`Seed HTML fetch failed: ${err.message}`);
  }
  if (!text) {
    try {
      const bytes = await arxiv.requestBytes(`${ARXIV_PDF_BASE}/${id}`);
      const converted = stripReferences(await pdfToText(bytes, { extractImpl }));
      if (converted.trim().length >= MIN_FULL_TEXT_CHARS) {
        text = converted;
      } else {
        logger.error(`Seed PDF text was only ${converted.trim().length} chars (< ${MIN_FULL_TEXT_CHARS}).`);
      }
    } catch (err) {
      logger.error(`Seed PDF fetch failed: ${err.message}`);
    }
  }
  if (!text) {
    throw new QxError(`Could not fetch the seed review text for ${config.seed_review.id}.`);
  }
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cached, text);
  return text;
}

// qx seed: read the seed review section, create root and open questions, compute
// the fan-out band and max depth, and write graph.json. Refuses to overwrite an
// existing graph unless force is set.
export async function seedRun({
  dir,
  env = process.env,
  fetchImpl,
  callModelImpl,
  client,
  seedText,
  extractImpl,
  force = false,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const state = readPapers(dir);
  const { config: configPath, graph: graphPath } = runPaths(dir);

  if (readGraph(dir) && !force) {
    throw new QxError('This run already has a graph.json. Re-seed with --force to replace it.');
  }

  // Node ids restart after a re-seed, so files keyed by node id (goal notes and
  // per-paper summaries) would otherwise be fed to unrelated goals. Clear them.
  if (force) {
    const { notes: notesPath } = runPaths(dir);
    const summariesDir = join(dir, 'summaries');
    const cleared = [];
    if (existsSync(notesPath)) {
      rmSync(notesPath);
      cleared.push('notes.json');
    }
    if (existsSync(summariesDir)) {
      rmSync(summariesDir, { recursive: true, force: true });
      cleared.push('summaries/');
    }
    if (cleared.length) logger.log(`Re-seed: cleared ${cleared.join(' and ')} (node ids restart).`);
  }

  const text =
    seedText ?? (await fetchSeedText(dir, config, { client, fetchImpl, extractImpl, force, now, logger }));

  const providerConfig = getRunProviderConfig(env, config.models.judge);
  const { text: template } = loadPromptByName('seed');
  const prompt = fillPlaceholders(template, {
    FIELD: config.field,
    SCOPE: config.scope,
    SEED_TITLE: config.seed_review.title,
    SEED_SECTION: config.seed_review.section,
    SEED_TEXT: text
  });
  const runModel = createRunModel({
    usagePath: runPaths(dir).usage,
    prices: config.prices_usd_per_mtok,
    step: 'seed',
    id: config.seed_review.id,
    maxCostUsd: config.budgets.max_cost_usd,
    now,
    callModelImpl
  });
  const result = await runWithRetry({
    config: providerConfig,
    basePrompt: prompt,
    mergeFields: (parsed) => parsed,
    validate: (record) => validateNamed(record, 'seed'),
    fetchImpl,
    callModelImpl: runModel
  });
  if (!result.ok) {
    throw new QxError(`Seed failed after retry: ${result.errors.join('; ')}`);
  }

  const { roots } = result.record;
  const nPapers = state.papers.filter((p) => p.screen === 'in_scope').length;

  // The lowest-level open questions (those with no children) set the fan-out band.
  const citedCounts = [];
  const collectCited = (node) => {
    const kids = node.children || [];
    if (kids.length === 0) {
      if (Number.isFinite(node.cited_papers)) citedCounts.push(node.cited_papers);
    } else {
      for (const k of kids) collectCited(k);
    }
  };
  for (const root of roots) collectCited(root);
  const shape = computeShape(config.shape, { citedCounts, nPapers, nRoots: roots.length });

  // Persist any newly computed shape values back to config.json. Re-read the raw
  // config so a changed `reach` choice's in-memory scope addition (readConfig) is
  // never written to the file (Phase X3).
  const rawConfig = readConfigRaw(dir);
  rawConfig.shape = shape;
  writeJsonAtomic(configPath, rawConfig);

  const graph = createGraph({
    name: config.name,
    field: config.field,
    seed_review: config.seed_review,
    window: config.window,
    shape
  });
  const review = { verdict: 'machine_accepted', tests: [], reason: 'From the seed review.' };
  let rootCount = 0;
  let openCount = 0;
  // Create nodes parent-first so each child's parent id already exists, mirroring
  // the review's own nesting from the recursive seed response.
  const addNode = (node, parentIds) => {
    const isRoot = parentIds.length === 0;
    const id = addOpen(
      graph,
      {
        question: node.question,
        parentIds,
        origin: 'seed_review',
        sources: [{ source_id: config.seed_review.id, anchor: node.anchor || config.seed_review.section }],
        rationale: isRoot ? 'Root goal from the seed review section.' : 'Open goal nested under its parent by the seed review.',
        ideal: node.ideal,
        review
      },
      { step: 'seed', reason: isRoot ? 'Root question from the seed review.' : 'Open question stated by the seed review.' }
    );
    if (isRoot) rootCount += 1;
    else openCount += 1;
    for (const child of node.children || []) addNode(child, [id]);
    return id;
  };
  for (const root of roots) addNode(root, []);

  writeJsonAtomic(graphPath, graph);
  logger.log(
    `Seeded ${rootCount} root(s) and ${openCount} open question(s); ` +
      `fan-out band ${shape.fan_out_min}–${shape.fan_out_max}, max depth ${shape.max_depth}.`
  );
  return { rootCount, openCount, shape, graph };
}
