import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
    graph: join(dir, 'graph.json'),
    notes: join(dir, 'notes.json'),
    rootCandidates: join(dir, 'root_candidates.json'),
    restructureSkip: join(dir, 'restructure_skip.json'),
    matchDone: join(dir, 'match_done.json'),
    linkNamedDone: join(dir, 'link_named_done.json'),
    gapsDone: join(dir, 'gaps_done.json'),
    conflictsDone: join(dir, 'conflicts_done.json'),
    compareTags: join(dir, 'compare_tags.json'),
    splitExamined: join(dir, 'split_examined.json'),
    reasons: join(dir, 'reasons.json'),
    reasonsMd: join(dir, 'reasons.md'),
    approaches: join(dir, 'approaches.json'),
    approachesExpected: join(dir, 'approaches-expected.json'),
    codeLinks: join(dir, 'code_links.json'),
    laterWork: join(dir, 'later_work.json'),
    sentences: join(dir, 'sentences.json'),
    updatesDir: join(dir, 'updates'),
    orcaImport: join(dir, 'orca-import.json'),
    reportMd: join(dir, 'report.md'),
    reportJson: join(dir, 'report.json'),
    usage: join(dir, 'usage.jsonl'),
    sources: join(dir, 'sources.json'),
    feedback: join(dir, 'feedback.md'),
    cacheDir: join(dir, 'cache')
  };
}

// Read optional owner notes from runs/<name>/feedback.md, or '' if absent. The
// text is passed, labeled as owner guidance, to the restructure, gaps and review
// prompts (SPEC.md "Runs without human review").
export function readFeedback(dir) {
  const { feedback } = runPaths(dir);
  return existsSync(feedback) ? readFileSync(feedback, 'utf8') : '';
}

// Read an optional runs/<name>/sources.json: a hand-entered list of non-arXiv
// sources. Returns [] when the file is absent.
export function readSources(dir) {
  const { sources } = runPaths(dir);
  if (!existsSync(sources)) return [];
  const parsed = readJson(sources);
  return Array.isArray(parsed) ? parsed : parsed.sources || [];
}

// Read graph.json, or null if the run has not been seeded yet.
export function readGraph(dir) {
  const { graph } = runPaths(dir);
  if (!existsSync(graph)) return null;
  return readJson(graph);
}

// Read notes.json (goal notes keyed by node id), or {} if none written yet.
export function readNotes(dir) {
  const { notes } = runPaths(dir);
  if (!existsSync(notes)) return {};
  return readJson(notes);
}

// Read root_candidates.json (candidate root questions for unplaced closed
// questions, written by "qx roots"), or null if the step has not run yet.
export function readRootCandidates(dir) {
  const { rootCandidates } = runPaths(dir);
  if (!existsSync(rootCandidates)) return null;
  return readJson(rootCandidates);
}

// Read restructure_skip.json (written by "qx restructure" when it skipped because
// the graph was too large for one call; J4), or null when the step ran normally.
export function readRestructureSkip(dir) {
  const { restructureSkip } = runPaths(dir);
  if (!existsSync(restructureSkip)) return null;
  return readJson(restructureSkip);
}

// Read match_done.json (the raised-question ids "qx match" has already processed,
// so a rerun skips them; K1), returning the array of ids ([] when absent).
export function readMatchDone(dir) {
  const { matchDone } = runPaths(dir);
  if (!existsSync(matchDone)) return [];
  const parsed = readJson(matchDone);
  return Array.isArray(parsed) ? parsed : parsed.done || [];
}

// Read link_named_done.json (the answer keys "qx link-named" has already
// processed — `<node id>:<paper id>` — so a rerun skips them; Phase O), returning
// the array of keys ([] when absent).
export function readLinkNamedDone(dir) {
  const { linkNamedDone } = runPaths(dir);
  if (!existsSync(linkNamedDone)) return [];
  const parsed = readJson(linkNamedDone);
  return Array.isArray(parsed) ? parsed : parsed.done || [];
}

// Read gaps_done.json (goal id -> the sorted child ids at the time of its gaps
// pass, so a rerun revisits only goals whose children changed; Q1), returning the
// object ({} when absent).
export function readGapsDone(dir) {
  const { gapsDone } = runPaths(dir);
  if (!existsSync(gapsDone)) return {};
  const parsed = readJson(gapsDone);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read conflicts_done.json (Q2d): a map of pair key ("<idA>|<idB>" with ids
// sorted) -> the conflicts prompt version it was examined under (e.g. "0.2"). A
// plain rerun skips a pair only if it was examined under the current prompt
// version. Migration: an older flat list (or `{ done: [...] }`) means every listed
// pair was examined under "0.1". Returns {} when absent.
export function readConflictsDone(dir) {
  const { conflictsDone } = runPaths(dir);
  if (!existsSync(conflictsDone)) return {};
  const parsed = readJson(conflictsDone);
  if (Array.isArray(parsed)) return Object.fromEntries(parsed.map((k) => [k, '0.1']));
  if (parsed && Array.isArray(parsed.done)) return Object.fromEntries(parsed.done.map((k) => [k, '0.1']));
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read compare_tags.json (node id -> { hash, objects, criteria }: the comparison
// tags "qx conflicts" gave each closed question, cached so reruns reuse them; Q2b),
// returning the object ({} when absent).
export function readCompareTags(dir) {
  const { compareTags } = runPaths(dir);
  if (!existsSync(compareTags)) return {};
  const parsed = readJson(compareTags);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read reasons.json (Phase U2): node id -> { kind, source_hash, text } or
// { kind, source_hash, failed }, the reader-facing reasons `qx reasons` worded.
// Returns {} when absent.
export function readReasons(dir) {
  const { reasons } = runPaths(dir);
  if (!existsSync(reasons)) return {};
  const parsed = readJson(reasons);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read approaches.json (Phase W2): question id -> the rival-approaches result with
// its source_hash and model, or a recorded failure. Returns {} when absent.
export function readApproaches(dir) {
  const { approaches } = runPaths(dir);
  if (!existsSync(approaches)) return {};
  const parsed = readJson(approaches);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read the optional runs/<name>/approaches-expected.json (Phase W4b point 8): the
// pages the trial should use and each one's label (`rivals`, `none` or `unclear`),
// set by hand before the run. Never shown to a model. Returns null when absent.
export function readApproachesExpected(dir) {
  const { approachesExpected } = runPaths(dir);
  if (!existsSync(approachesExpected)) return null;
  const parsed = readJson(approachesExpected);
  return parsed && typeof parsed === 'object' && parsed.pages && typeof parsed.pages === 'object' ? parsed : null;
}

// The trial files for a prompt version (Phase W4a point 8): a new prompt means a
// new trial, so the version is in the file names and the old files stay put.
export function approachesTrialPaths(dir, version) {
  return {
    json: join(dir, `approaches-trial-${version}.json`),
    md: join(dir, `approaches-trial-${version}.md`)
  };
}

// Read approaches-trial-<version>.json (Phase W3): the trial's chosen pages and
// stored answers for that prompt version. Returns null when absent.
export function readApproachesTrial(dir, version) {
  const { json } = approachesTrialPaths(dir, version);
  if (!existsSync(json)) return null;
  const parsed = readJson(json);
  return parsed && typeof parsed === 'object' ? parsed : null;
}

// Read code_links.json (Phase Y3): paper id -> { url, context, day, status,
// dead, text_hash, ... } — the code repository `qx code` found for each paper, and
// the result of the existence check. Returns {} when absent.
export function readCodeLinks(dir) {
  const { codeLinks } = runPaths(dir);
  if (!existsSync(codeLinks)) return {};
  const parsed = readJson(codeLinks);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read later_work.json (Phase AB): "<earlier>|<later>|<relation>" -> { hash, show,
// text?, why?, by, day } — whether a relation between an earlier and a later answer
// held up when it was read one by one. Returns {} when absent.
export function readLaterWork(dir) {
  const { laterWork } = runPaths(dir);
  if (!existsSync(laterWork)) return {};
  const parsed = readJson(laterWork);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read sentences.json (Phase AB3): a list, newest update first, of
// { update, section, text, questions, answers?, hash, by, day } or
// { update, section, none }. Returns [] when absent.
export function readSentences(dir) {
  const { sentences } = runPaths(dir);
  if (!existsSync(sentences)) return [];
  const parsed = readJson(sentences);
  return Array.isArray(parsed) ? parsed : [];
}

// Read split_examined.json (Phase R7): goal id -> the number of direct children
// it had when `split` last examined it, so an update splits only goals that grew
// enough. Returns {} when absent.
export function readSplitExamined(dir) {
  const { splitExamined } = runPaths(dir);
  if (!existsSync(splitExamined)) return {};
  const parsed = readJson(splitExamined);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

// Read the stage 1 record for a paper id, or null if it is not extracted yet.
export function readStage1(dir, paperId) {
  const { stage1Dir } = runPaths(dir);
  const path = join(stage1Dir, `${paperId}.stage1.json`);
  if (!existsSync(path)) return null;
  return readJson(path);
}

// The scope sentence a changed `reach` choice adds (Phase X3). When the run's
// choices.json records a changed `reach`, readConfig appends it to config.scope in
// memory — a blank line and the owner's rule — so the screen step honours it
// without a change to the screen prompt or the discovery code. It is never written
// back: seed re-reads the raw config before it writes. Returns null when reach is
// unchanged or there is no choices.json.
function reachScopeAddition(dir) {
  const file = join(dir, 'choices.json');
  if (!existsSync(file)) return null;
  let stored;
  try {
    stored = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  const reach = stored && stored.choices && stored.choices.reach;
  if (!reach || typeof reach.words !== 'string') return null;
  const plain = reach.words.replace(/\{\{/g, '{').replace(/\}\}/g, '}').replace(/[\r\n]+/g, ' ');
  return `The owner of this graph has decided how far the topic reaches. Where this differs from the text above, this counts: “${plain}”`;
}

// Read and validate a run's config.json, failing clearly if it is absent or bad.
// A changed `reach` choice is added to `scope` in memory only (see
// reachScopeAddition); the file on disk is never touched here.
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
  const add = reachScopeAddition(dir);
  if (add) parsed.scope = `${parsed.scope || ''}\n\n${add}`;
  return parsed;
}

// Read the raw config.json without the reach addition (for the rare writer that
// persists config — seed — so the in-memory scope addition never reaches the file).
export function readConfigRaw(dir) {
  const { config } = runPaths(dir);
  if (!existsSync(config)) {
    throw new QxError(`No config.json in ${dir} (did you run "qx init" for this run?).`);
  }
  return readJson(config);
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
