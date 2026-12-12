import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { rootDir, readJson } from './paths.js';
import { validateConfig } from './validate.js';
import { QxError } from './errors.js';

// The runs/ base directory inside the repository.
export const runsBaseDir = join(rootDir, 'runs');

// Resolve the path to a named run folder under runs/.
export function runDirFor(name) {
  return join(runsBaseDir, name);
}

// Every path inside a run folder.
export function runPaths(dir) {
  return {
    dir,
    config: join(dir, 'config.json'),
    papers: join(dir, 'papers.json'),
    stage1Dir: join(dir, 'stage1'),
    usage: join(dir, 'usage.jsonl'),
    cacheDir: join(dir, 'cache')
  };
}

// Read and validate a run's config.json, failing clearly if it is absent or bad.
export function readConfig(dir) {
  const { config } = runPaths(dir);
  if (!existsSync(config)) {
    throw new QxError(`No config.json in ${dir} (did you run "qx init" for this run?).`);
  }
  const parsed = readJson(config);
  const { valid, errors } = validateConfig(parsed);
  if (!valid) {
    throw new QxError(`config.json is invalid:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  }
  return parsed;
}

// Read papers.json, returning its { papers: [...] } shape.
export function readPapers(dir) {
  const { papers } = runPaths(dir);
  if (!existsSync(papers)) {
    throw new QxError(`No papers.json in ${dir}.`);
  }
  return readJson(papers);
}

// A filesystem-safe paper id from an arXiv id, with the version suffix dropped
// (e.g. "2501.16496v2" -> "arxiv-2501.16496").
export function arxivPaperId(arxivId) {
  const bare = String(arxivId).replace(/v\d+$/, '');
  return `arxiv-${bare}`;
}

// List the paper ids already extracted (stage1/<id>.stage1.json present).
export function extractedPaperIds(dir) {
  const { stage1Dir } = runPaths(dir);
  if (!existsSync(stage1Dir)) return new Set();
  return new Set(
    readdirSync(stage1Dir)
      .filter((n) => n.endsWith('.stage1.json'))
      .map((n) => n.slice(0, -'.stage1.json'.length))
  );
}
