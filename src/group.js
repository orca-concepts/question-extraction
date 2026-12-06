import { writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { loadPrompt, fillPlaceholders } from './prompts.js';
import { getProviderConfig } from './provider.js';
import { runStageWithRetry } from './run.js';
import { frameworkVersion, readJson } from './paths.js';
import { QxError } from './errors.js';

function todayIso(now) {
  return now.toISOString().slice(0, 10);
}

// Collect the stage 1 records in a folder (files named *.stage1.json).
export function collectStage1Records(inputDir) {
  const names = readdirSync(inputDir)
    .filter((name) => name.toLowerCase().endsWith('.stage1.json'))
    .sort();
  return names.map((name) => readJson(join(inputDir, name)));
}

export async function runGroup({
  inputDir,
  outFile,
  dryRun = false,
  env = process.env,
  fetchImpl,
  now = new Date(),
  logger = console
}) {
  const records = collectStage1Records(inputDir);
  if (records.length === 0) {
    throw new QxError(`No *.stage1.json records found in: ${inputDir}`);
  }

  const { text: template, version: promptVersion } = loadPrompt(2);
  const stage1Json = JSON.stringify(records, null, 2);
  const prompt = fillPlaceholders(template, { STAGE1_RECORDS: stage1Json });

  if (dryRun) {
    logger.log(prompt);
    return { dryRun: true, records, result: null };
  }

  const config = getProviderConfig(env);
  const runDate = todayIso(now);
  const inputPapers = records.map((r) => r.paper_doi);

  const mergeFields = (parsed) => ({
    input_papers: inputPapers,
    provenance: {
      model: config.model,
      prompt_version: promptVersion,
      framework_version: frameworkVersion(),
      run_date: runDate
    },
    closed_questions: Array.isArray(parsed.closed_questions) ? parsed.closed_questions : [],
    open_questions: Array.isArray(parsed.open_questions) ? parsed.open_questions : []
  });

  const result = await runStageWithRetry({ config, basePrompt: prompt, stage: 2, mergeFields, fetchImpl });

  mkdirSync(dirname(outFile), { recursive: true });
  if (result.ok) {
    writeFileSync(outFile, JSON.stringify(result.record, null, 2) + '\n');
    logger.log(`Wrote ${outFile}`);
  } else {
    const invalidPath = outFile.replace(/\.json$/i, '') + '.invalid.json';
    writeFileSync(invalidPath, JSON.stringify(result.record, null, 2) + '\n');
    logger.error(`Validation failed after retry; wrote ${invalidPath}`);
    for (const e of result.errors) logger.error(`  - ${e}`);
  }

  return { dryRun: false, records, result };
}
