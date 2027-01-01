import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { loadPrompt, fillPlaceholders } from './prompts.js';
import { getProviderConfig } from './provider.js';
import { runStageWithRetry } from './run.js';
import { frameworkVersion } from './paths.js';
import { QxError } from './errors.js';

const PAPER_EXTENSIONS = new Set(['.txt', '.md']);

export function todayIso(now) {
  return now.toISOString().slice(0, 10);
}

// Build a complete stage 1 record from the model's parsed output and the fields
// the tool owns. The model fills goal_link, stated_motivation, questions (with the
// central flag) and stated_open_questions; the tool fills paper_doi, input_type and
// provenance. Shared by `extract` (loose files) and `extract-run` (a corpus run).
export function buildStage1Record(parsed, { doi, inputType, model, promptVersion, runDate, ownerChoices = null }) {
  const provenance = {
    model,
    prompt_version: promptVersion,
    framework_version: frameworkVersion(),
    run_date: runDate
  };
  // Phase X5: record which changed worded choices (length, split) this paper was
  // read by, so the length/split numbers can count only papers read since a change.
  // A paper read without a change gets no owner_choices field.
  if (ownerChoices && Object.keys(ownerChoices).length) provenance.owner_choices = { ...ownerChoices };
  return {
    paper_doi: doi,
    input_type: inputType,
    provenance,
    goal_link: parsed.goal_link,
    stated_motivation: parsed.stated_motivation,
    questions: Array.isArray(parsed.questions) ? parsed.questions : [],
    stated_open_questions: Array.isArray(parsed.stated_open_questions)
      ? parsed.stated_open_questions
      : []
  };
}

// Collect the paper files from a single file or a folder (.txt and .md only).
export function collectPaperFiles(input) {
  const info = statSync(input);
  if (info.isDirectory()) {
    return readdirSync(input)
      .filter((name) => PAPER_EXTENSIONS.has(extname(name).toLowerCase()))
      .sort()
      .map((name) => join(input, name));
  }
  if (!PAPER_EXTENSIONS.has(extname(input).toLowerCase())) {
    throw new QxError(`Unsupported input file type: ${input} (expected .txt or .md).`);
  }
  return [input];
}

export async function runExtract({
  input,
  outDir,
  inputType = 'full_text',
  doi = null,
  dryRun = false,
  env = process.env,
  fetchImpl,
  now = new Date(),
  logger = console
}) {
  const files = collectPaperFiles(input);
  if (files.length === 0) {
    throw new QxError(`No .txt or .md papers found at: ${input}`);
  }

  const { text: template, version: promptVersion } = loadPrompt(1);

  // Standalone extraction has no run config, so no seed review is given.
  const SEED_REVIEW = '(none given)';

  // Dry run assembles and prints each prompt, making no network call.
  if (dryRun) {
    for (const file of files) {
      const paperText = readFileSync(file, 'utf8');
      const prompt = fillPlaceholders(template, { INPUT_TYPE: inputType, SEED_REVIEW, PAPER_TEXT: paperText });
      logger.log(`----- ${basename(file)} -----`);
      logger.log(prompt);
    }
    return { dryRun: true, files, results: [] };
  }

  // Not a dry run: a provider is required now (fails naming the missing variable).
  const config = getProviderConfig(env);
  const runDate = todayIso(now);
  mkdirSync(outDir, { recursive: true });

  const results = [];
  for (const file of files) {
    const paperText = readFileSync(file, 'utf8');
    const prompt = fillPlaceholders(template, { INPUT_TYPE: inputType, SEED_REVIEW, PAPER_TEXT: paperText });

    const mergeFields = (parsed) =>
      buildStage1Record(parsed, {
        doi: doi || parsed.paper_doi || `unknown:${basename(file)}`,
        inputType,
        model: config.model,
        promptVersion,
        runDate
      });

    const base = basename(file, extname(file));
    const result = await runStageWithRetry({ config, basePrompt: prompt, stage: 1, mergeFields, fetchImpl });

    if (result.ok) {
      const outPath = join(outDir, `${base}.stage1.json`);
      writeFileSync(outPath, JSON.stringify(result.record, null, 2) + '\n');
      logger.log(`Wrote ${outPath}`);
      results.push({ file, ok: true, outPath });
    } else {
      const outPath = join(outDir, `${base}.invalid.json`);
      writeFileSync(outPath, JSON.stringify(result.record, null, 2) + '\n');
      logger.error(`Validation failed for ${basename(file)} after retry; wrote ${outPath}`);
      for (const e of result.errors) logger.error(`  - ${e}`);
      results.push({ file, ok: false, outPath, errors: result.errors });
    }
  }

  return { dryRun: false, files, results };
}
