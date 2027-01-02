import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { readConfig, readGraph, readPapers, readCompareTags, readConflictsDone, readLaterWork, runPaths } from './runs.js';
import { readJson } from './paths.js';
import { writeJsonAtomic, writeFileAtomic } from './atomic.js';
import { callModel, getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, costFor } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { getNode, linkRelation } from './graph.js';
import { readRunChoices } from './choices.js';
import { ensureTags, computeConflictPairs, formatPair, BATCH } from './conflicts.js';
import { answerText, hashQuestion, inOrder, laterWorkPairs } from './export-fields.js';
import { readerTextProblem } from './reader-text.js';
import { listUpdateNumbers, readUpdate, recordType } from './update-runs.js';
import { localDate } from './export-orca.js';
import { QxError } from './errors.js';

// qx later-work <run> (docs/LATER_WORK.md, Phase AB2): find the later answers that
// change how an earlier one reads, and read each proposal with a stricter eye before it
// is shown. The finding question is that of `qx conflicts`, but only `qualifies` is taken
// and the question it proposes is ignored. The links go into
// graph.json, the readings into later_work.json, and the export shows those that hold
// (`bears_on`). `qx update` runs it for its own papers, inside its own limit.

// Not `scope_gap`: of 84 that were found on January 1, 2027, 75 were held back, and they
// were half of the cost.
const KINDS = new Set(['qualifies']);
export const MIN_TEXT = 40;
export const MAX_TEXT = 240;
const SHOWN_IN_REPORT = 5;
const NOT_WRITTEN = 'The sentence could not be written.';

// The trial (docs/LATER_WORK.md): what it is compared with, when it has passed, and the
// two pairs that the finding question missed twice.
export const READ_BY_CLAUDE = 'Claude, read in chat';
const TRIAL_MIN_SHOWN = 70;
const TRIAL_MIN_RIGHT = 0.9;
const PROBES = [['c45', 'c1908'], ['c45', 'c1906']];
const PROBE_TIMES = 3;

async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));
const isAnswered = (n) => n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0;

// Titles and dates, with what the graph holds before papers.json, as in the export.
function papersOf(dir, graph) {
  const info = new Map();
  for (const p of [...(readPapers(dir).papers || []), ...(graph.papers || [])]) {
    const before = info.get(p.id) || {};
    info.set(p.id, { title: p.title || before.title, published: p.published || p.published_on || before.published || '' });
  }
  return info;
}

// The graph as a reader sees it: an answer that a person corrected in Orca says what
// they wrote. Only for reading; what is saved is the graph itself.
function asRead(graph) {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      (n.answers || []).some((a) => a.orca) ? { ...n, answers: n.answers.map((a) => ({ ...a, answer: answerText(a) })) } : n
    )
  };
}

// Every paper that an update added (the run's first papers were examined by `qx conflicts`).
export function updatePaperIds(dir) {
  const ids = new Set();
  for (const n of listUpdateNumbers(dir)) {
    const u = readUpdate(dir, n);
    if (u && recordType(u) === 'update') for (const id of u.chosen_paper_ids || []) ids.add(id);
  }
  return ids;
}

// The candidate pairs in which a question has an answer from one of `paperIds`, and that
// were not examined under this version of prompts/conflicts.md.
export function pairsToExamine(graph, tagsById, paperIds, done, version) {
  const fresh = new Set(graph.nodes.filter((n) => isAnswered(n) && n.answers.some((a) => paperIds.has(a.paper_id))).map((n) => n.id));
  if (!fresh.size) return [];
  return computeConflictPairs(graph, tagsById).filter((p) => (fresh.has(p.aId) || fresh.has(p.bId)) && done[p.key] !== version);
}

// --- Finding --------------------------------------------------------------------

export function findingPrompt(template, graph, batch, papers) {
  return fillPlaceholders(template, {
    PAIRS: batch.map((p, i) => formatPair(graph, `P${i}`, getNode(graph, p.aId), getNode(graph, p.bId), papers)).join('\n\n')
  });
}

function findingProblems(record) {
  const { valid, errors } = validateNamed(record, 'conflicts');
  if (!valid) return { valid, errors };
  const bare = record.verdicts.filter((v) => KINDS.has(v.relation) && !String(v.statement || '').trim());
  return { valid: !bare.length, errors: bare.map((v) => `${v.ref} has the relation "${v.relation}" but no statement`) };
}

// --- Reading --------------------------------------------------------------------

// One relation as the reading step sees it. `p` is an item of `inOrder`.
export function readingItem(ref, p, papers) {
  const side = (name, s) => [
    `  ${name}, from "${(papers.get(s.answer.paper_id) || {}).title || s.answer.paper_id}", ${s.date}`,
    `    question: ${s.node.question}`,
    `    answer: ${answerText(s.answer)}`
  ];
  return [`ref: ${ref}`, ...side('EARLIER', p.earlier), ...side('LATER', p.later), `  proposal: ${p.statement}`].join('\n');
}

export function readingPrompt(template, items, papers) {
  return fillPlaceholders(template, { ITEMS: items.map((p, i) => readingItem(`REL${i + 1}`, p, papers)).join('\n\n') });
}

// "A" or "B" as the name of a paper. "A" also opens ordinary sentences ("A test on ..."),
// so there it counts only before a verb or as "A's"; a letter inside a model's name
// ("ViT-B/32") is none.
const LETTER_NAME = /(?<![\w-])B\b(?![-/])|[a-z,;(]\s+A\b(?![-/])|\bA['’]s\b|(?:^|[.!?]\s+)A (?:and|finds|found|shows|showed|reports|predicts|says|suggests|claims|uses|measures|concludes|argues)\b/;

// The code checks on the sentence for readers, or null.
export function linkTextProblem(text, p) {
  // The questions count too: "GPT-2" often stands only there.
  const said = [p.earlier, p.later].map((s) => `${s.node.question}\n${answerText(s.answer)}`).join('\n');
  if (/\bREL\d+\b/.test(text || '')) return 'it names a ref; describe the result instead';
  const problem = readerTextProblem(text, { min: MIN_TEXT, max: MAX_TEXT, maxSentences: 2, said });
  if (problem) return problem;
  if (LETTER_NAME.test(text)) return 'it calls a paper "A" or "B"; say what was found instead';
  return null;
}

// Read up to eight relations. Returns key -> { show, text } or { show, why }, or null when
// no usable answer came back (then nothing of it is saved and a later run asks again).
async function readRelations({ items, template, papers, provider, runModel, fetchImpl, logger }) {
  const ask = async (list, notes = '') => {
    const result = await runWithRetry({
      config: provider,
      basePrompt: readingPrompt(template, list, papers) + notes,
      mergeFields: (parsed) => parsed,
      validate: (record) => validateNamed(record, 'later-work'),
      fetchImpl,
      callModelImpl: runModel
    });
    if (!result.ok) {
      logger.error(`Reading ${list.length} link(s) failed after a second try: ${result.errors.join('; ')}`);
      return null;
    }
    return new Map(result.record.readings.map((r) => [r.ref, r]));
  };
  const out = new Map();
  const take = (list, answers) => {
    const problems = [];
    list.forEach((p, i) => {
      const r = answers.get(`REL${i + 1}`);
      const why = r && !r.show ? String(r.why || '').trim() : '';
      const problem = !r
        ? 'there was no reading for it'
        : r.show
          ? linkTextProblem(r.text, p)
          : why
            ? null
            : 'it was not shown, but `why` is missing';
      if (problem) problems.push({ p, problem });
      else out.set(p.key, r.show ? { show: true, text: String(r.text).trim() } : { show: false, why });
    });
    return problems;
  };

  const first = await ask(items);
  if (!first) return null;
  const again = take(items, first);
  if (!again.length) return out;
  const notes =
    '\n\n## Try again\n\nYour previous reading of these items did not pass. Return a reading for each, ' +
    'fixing the problem named and following every rule above:\n' +
    again.map((a, i) => `- REL${i + 1}: ${a.problem}`).join('\n') +
    '\n';
  const second = await ask(again.map((a) => a.p), notes);
  if (!second) return null;
  for (const { p } of take(again.map((a) => a.p), second)) out.set(p.key, { show: false, why: NOT_WRITTEN });
  return out;
}

// --- Costs ---------------------------------------------------------------------

const price = (config, model) => (config.prices_usd_per_mtok || {})[model] || null;
const dollars = (config, model, chars, outputTokens) => costFor(config.prices_usd_per_mtok, model, chars / 4, outputTokens) || 0;

// From January 1, 2027: 73 calls examined 584 pairs with about 70 output tokens a pair, and
// about one pair in 6 held a `qualifies`. A reading takes about 320, most of them for
// thinking.
const FINDING_TOKENS = 70;
const PAIRS_FOR_ONE_LINK = 6;
const READING_TOKENS = 320;
function estimateFinding(config, template, graph, pairs, papers, readingTemplate) {
  const chars = chunks(pairs, BATCH).reduce((n, b) => n + findingPrompt(template, graph, b, papers).length, 0);
  const found = Math.ceil(pairs.length / PAIRS_FOR_ONE_LINK);
  return dollars(config, config.models.place, chars, pairs.length * FINDING_TOKENS) +
    dollars(config, config.models.judge, found * (readingTemplate.length + 1200), found * READING_TOKENS);
}
function estimateReading(config, template, items, papers) {
  const chars = chunks(items, BATCH).reduce((n, b) => n + readingPrompt(template, b, papers).length, 0);
  return dollars(config, config.models.judge, chars, items.length * READING_TOKENS);
}

// --- The step ------------------------------------------------------------------

// `budget` ({ updateNumber, maxCostUsd }) makes the limit that of an update; without one,
// `maxCost` limits this call alone. (Not the lifetime limit of the run: it may long be
// passed, and every call would stop at once.) `paperIds` are the papers whose pairs are
// examined; by default all that updates added. `onSaved({ keys, examined })` is called
// after each batch that is saved. Returns
// { examined, found, shown, held, undated, reread, failed, stopped }.
export async function laterWorkRun({
  dir,
  env = process.env,
  budget = null,
  paperIds = null,
  maxCost = 3,
  dryRun = false,
  trial = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  onSaved = () => {},
  fetchImpl,
  callModelImpl = callModel,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Build a graph before "qx later-work".');
  const paths = runPaths(dir);
  const papers = papersOf(dir, graph);
  const dateOf = (id) => (papers.get(id) || {}).published || '';
  const finding = loadPromptByName('conflicts', { choices: readRunChoices(dir) });
  const reading = loadPromptByName('later-work');
  const prices = config.prices_usd_per_mtok || {};

  let spent = 0;
  const limited = budget
    ? callModelImpl
    : async (cfg, prompt, opts) => {
        if (maxCost != null && spent >= maxCost) throw new BudgetReachedError(spent, maxCost);
        const r = await callModelImpl(cfg, prompt, opts);
        spent += costFor(prices, cfg.model, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheWriteTokens, r.usage.cacheReadTokens) || 0;
        return r;
      };
  const modelFor = (step, id) =>
    createRunModel({
      usagePath: paths.usage,
      prices,
      step,
      id,
      maxCostUsd: budget ? budget.maxCostUsd : null,
      updateNumber: budget ? budget.updateNumber : null,
      now,
      callModelImpl: limited
    });
  const confirmed = async (estimate) => {
    if (budget || yes) return true;
    logger.log(`Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`);
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping. Nothing was done.');
      return false;
    }
    if (/^y(es)?$/i.test(String(await ask()).trim())) return true;
    logger.log('Stopped; nothing was done.');
    return false;
  };

  if (trial) {
    return trialRun({ dir, env, config, graph, papers, dateOf, finding, reading, modelFor, confirmed, dryRun, maxCost, fetchImpl, logger });
  }

  const wanted = new Set(paperIds || updatePaperIds(dir));
  const readings = readLaterWork(dir);
  const done = readConflictsDone(dir);
  // Recorded before, and never read or read before something changed.
  const unread = laterWorkPairs(graph, dateOf).filter((p) => !readings[p.key] || readings[p.key].hash !== p.hash);
  const view = asRead(graph);

  if (dryRun || !budget) {
    const cache = readCompareTags(dir);
    const answered = graph.nodes.filter(isAnswered);
    const untagged = answered.filter((n) => !cache[n.id] || cache[n.id].hash !== hashQuestion(n.question)).length;
    const pairs = pairsToExamine(view, new Map(Object.entries(cache)), wanted, done, finding.version);
    const estimate =
      estimateFinding(config, finding.text, view, pairs, papers, reading.text) + estimateReading(config, reading.text, unread, papers);
    logger.log(
      `Later work${dryRun ? ' (dry run)' : ''}: ${pairs.length} pair(s) to examine, of the ${wanted.size} paper(s) that updates added` +
        (unread.length ? `; ${unread.length} link(s) to read again` : '') + '.'
    );
    if (untagged) logger.log(`${untagged} question(s) need their comparison tags first (a cent for about 20), so there may be a few more pairs.`);
    if (dryRun) {
      const unknown = [config.models.place, config.models.judge].some((m) => !price(config, m));
      logger.log(`Estimated cost about $${estimate.toFixed(2)}${unknown ? ' (a model has no price, so it is more)' : ''}. No model was called and nothing was written.`);
      return { dryRun: true, pairs: pairs.length, papers: wanted.size, reread: unread.length, untagged, estimate };
    }
    if ((pairs.length || unread.length || untagged) && !(await confirmed(estimate))) return { stopped: true, reason: 'not confirmed' };
  }

  const placeProvider = getRunProviderConfig(env, config.models.place);
  const judgeProvider = getRunProviderConfig(env, config.models.judge);
  const day = localDate(now());
  const totals = { examined: 0, found: 0, shown: 0, held: 0, undated: 0, reread: 0, failed: 0, stopped: false };
  const read = (items, id) =>
    readRelations({ items, template: reading.text, papers, provider: judgeProvider, runModel: modelFor('later-work', id), fetchImpl, logger });
  const keep = (items, results) => {
    for (const p of items) {
      const r = results.get(p.key);
      readings[p.key] = { hash: p.hash, ...r, by: config.models.judge, day };
      if (r.show) totals.shown += 1;
      else totals.held += 1;
    }
    if (items.length) writeJsonAtomic(paths.laterWork, readings);
  };

  try {
    for (const items of chunks(unread, BATCH)) {
      const results = await read(items, 'again');
      if (!results) {
        totals.failed += 1;
        continue;
      }
      keep(items, results);
      totals.reread += items.length;
      onSaved({ keys: items.map((p) => p.key), examined: 0 });
    }

    const tags = await ensureTags({
      graph, config, dir, env, fetchImpl, callModelImpl: limited, now, logger, budget: budget || null, step: 'later-work'
    });
    const pairs = pairsToExamine(view, tags, wanted, done, finding.version);
    for (const [i, batch] of chunks(pairs, BATCH).entries()) {
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: findingPrompt(finding.text, view, batch, papers),
        mergeFields: (parsed) => parsed,
        validate: findingProblems,
        fetchImpl,
        callModelImpl: modelFor('later-work', `pairs-${i}`)
      });
      if (!result.ok) {
        logger.error(`Examining ${batch.length} pair(s) failed after a second try: ${result.errors.join('; ')}`);
        totals.failed += 1;
        continue;
      }
      const verdicts = new Map(result.record.verdicts.map((v) => [v.ref, v]));
      const links = []; // what is new in the graph
      const items = []; // what has to be read
      const examined = [];
      let undated = 0;
      batch.forEach((pair, k) => {
        const v = verdicts.get(`P${k}`);
        if (!v) return; // no answer for this pair: it stays to be examined
        examined.push(pair);
        if (!KINDS.has(v.relation)) return;
        const a = getNode(graph, pair.aId);
        const b = getNode(graph, pair.bId);
        // A link that is there already keeps its sentence and its reading.
        if ((a.relations || []).some((r) => r.id === b.id && r.relation === v.relation)) return;
        const statement = v.statement.trim();
        links.push([a.id, b.id, v.relation, statement]);
        const item = inOrder(a, b, v.relation, statement, dateOf);
        if (item) items.push(item);
        else undated += 1; // two papers of one day: nothing is later
      });
      const results = items.length ? await read(items, `read-${i}`) : new Map();
      if (!results) {
        totals.failed += 1;
        continue;
      }
      // The links, then their readings, and only then the pairs as done: whatever breaks
      // off in between is asked again, and nothing is lost.
      for (const [a, b, relation, statement] of links) linkRelation(graph, a, b, relation, statement, { step: 'later-work', reason: statement });
      if (links.length) writeJsonAtomic(paths.graph, graph);
      keep(items, results);
      for (const pair of examined) done[pair.key] = finding.version;
      writeJsonAtomic(paths.conflictsDone, done);
      totals.examined += examined.length;
      totals.found += links.length;
      totals.undated += undated;
      if (examined.length < batch.length) totals.failed += 1;
      onSaved({ keys: items.map((p) => p.key), examined: examined.length });
    }
  } catch (err) {
    if (!(err instanceof BudgetReachedError)) throw err;
    totals.stopped = true;
    logger.error(err.message);
  }

  // From now on this graph has the file, so its updates look for such links too.
  if (!existsSync(paths.laterWork)) writeJsonAtomic(paths.laterWork, readings);
  logger.log(
    `Later work: examined ${totals.examined} pair(s), found ${totals.found} link(s)` +
      (totals.reread ? `, read ${totals.reread} again` : '') +
      `; ${totals.shown} shown, ${totals.held} held back` +
      (totals.undated ? `, ${totals.undated} between papers of one day` : '') +
      (totals.failed ? `; ${totals.failed} call(s) gave no usable answer, and the next run asks again` : '') +
      (totals.stopped ? '; stopped early, and the next run goes on from here' : '') +
      '.'
  );
  return totals;
}

// The section of an update's report: up to five links that are shown, in full, and how
// many were found and held back. `record` is `later_work` of update.json.
export function laterWorkReportLines(record, dir) {
  if (!record) return [];
  const lines = ['', '## Later work that changes an earlier answer'];
  if (record.no_file) {
    lines.push('- Not looked for: this graph has no later_work.json yet. Run "qx later-work" once to begin.');
    return lines;
  }
  const readings = readLaterWork(dir);
  const graph = readGraph(dir);
  const papers = papersOf(dir, graph);
  const dateOf = (id) => (papers.get(id) || {}).published || '';
  const keys = new Set(record.keys || []);
  const links = laterWorkPairs(graph, dateOf).filter((p) => keys.has(p.key) && readings[p.key]);
  const shown = links.filter((p) => readings[p.key].show);
  lines.push(`- Pairs examined: ${record.examined || 0}. Links read: ${links.length}; shown: ${shown.length}; held back: ${links.length - shown.length}.`);
  const title = (s) => (papers.get(s.answer.paper_id) || {}).title || s.answer.paper_id;
  for (const p of shown.slice(0, SHOWN_IN_REPORT)) {
    lines.push(`- ${readings[p.key].text || p.statement}`);
    lines.push(`  - earlier: ${p.earlier.node.question} (**${title(p.earlier)}**)`);
    lines.push(`  - later: ${p.later.node.question} (**${title(p.later)}**)`);
  }
  if (shown.length > SHOWN_IN_REPORT) lines.push(`- And ${shown.length - SHOWN_IN_REPORT} more.`);
  if (record.error) lines.push(`- The step failed (${record.error}); the next update tries again.`);
  else if (!record.finished) lines.push('- The step did not finish; the next update goes on from here.');
  return lines;
}

// --- The trial ------------------------------------------------------------------

// Read the links that Claude read in chat once more, without showing what Claude said,
// and compare. Writes later-work-trial.json (by prompt version, so an earlier trial is
// kept) and later-work-trial.md, and nothing else.
async function trialRun({ dir, env, config, graph, papers, dateOf, finding, reading, modelFor, confirmed, dryRun, maxCost, fetchImpl, logger }) {
  const jsonPath = join(dir, 'later-work-trial.json');
  const mdPath = join(dir, 'later-work-trial.md');
  const claude = readLaterWork(dir);
  const items = laterWorkPairs(graph, dateOf).filter((p) => claude[p.key] && claude[p.key].by === READ_BY_CLAUDE && claude[p.key].hash === p.hash);
  if (!items.length) throw new QxError('There is nothing to compare with: later_work.json holds no reading by Claude that still fits.');
  const all = existsSync(jsonPath) ? readJson(jsonPath) : {};
  const state = all[reading.version] || (all[reading.version] = { readings: {}, probes: [] });
  const left = items.filter((p) => !state.readings[p.key] || state.readings[p.key].hash !== p.hash);
  const view = asRead(graph);
  const probes = PROBES.filter((ids) => ids.every((id) => isAnswered(getNode(graph, id) || {}))).map(([aId, bId]) => ({ aId, bId }));
  const probesLeft = probes.length ? PROBE_TIMES - state.probes.length : 0;

  const estimate =
    estimateReading(config, reading.text, left, papers) +
    (probesLeft > 0 ? probesLeft * dollars(config, config.models.place, findingPrompt(finding.text, view, probes, papers).length, 200) : 0);
  logger.log(`Later work, trial of prompt ${reading.version}: ${left.length} of ${items.length} link(s) to read, and ${Math.max(0, probesLeft)} call(s) for the pairs that were missed.`);
  if (dryRun) {
    logger.log(`Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}. No model was called and nothing was written.`);
    return { dryRun: true, trial: true, links: items.length, left: left.length, estimate };
  }
  if ((left.length || probesLeft > 0) && !(await confirmed(estimate))) return { stopped: true, reason: 'not confirmed' };

  let stopped = false;
  try {
    const judgeProvider = left.length ? getRunProviderConfig(env, config.models.judge) : null;
    for (const [i, batch] of chunks(left, BATCH).entries()) {
      const results = await readRelations({
        items: batch, template: reading.text, papers, provider: judgeProvider, runModel: modelFor('later-work-trial', `read-${i}`), fetchImpl, logger
      });
      if (!results) continue;
      for (const p of batch) state.readings[p.key] = { hash: p.hash, ...results.get(p.key) };
      writeJsonAtomic(jsonPath, all);
    }
    for (let i = 0; i < probesLeft; i++) {
      const result = await runWithRetry({
        config: getRunProviderConfig(env, config.models.place),
        basePrompt: findingPrompt(finding.text, view, probes, papers),
        mergeFields: (parsed) => parsed,
        validate: findingProblems,
        fetchImpl,
        callModelImpl: modelFor('later-work-trial', `missed-${i}`)
      });
      if (!result.ok) continue;
      state.probes.push(result.record.verdicts.map((v) => {
        const pair = probes[Number(String(v.ref).slice(1))] || {};
        return { a: pair.aId, b: pair.bId, relation: v.relation, statement: v.statement || null };
      }));
      writeJsonAtomic(jsonPath, all);
    }
  } catch (err) {
    if (!(err instanceof BudgetReachedError)) throw err;
    stopped = true;
    logger.error(err.message);
  }

  const score = scoreTrial(items, claude, state.readings);
  writeFileAtomic(mdPath, trialReport({ version: reading.version, model: config.models.judge, items, claude, state, score, papers }));
  logger.log(
    `Trial: it shows ${score.shown}, of which ${score.right} are among the ${score.claudeShows} that Claude shows. ` +
      (score.complete ? (score.passed ? 'Passed.' : 'Not passed.') : `${score.unread} link(s) are still to be read, so it is not decided; run the same command again.`) +
      ` See ${mdPath}.`
  );
  return { trial: true, stopped, ...score };
}

// Passed: at least 9 in 10 of those it shows are among Claude's, and it shows at least 70.
export function scoreTrial(items, claude, readings) {
  const read = items.filter((p) => readings[p.key] && readings[p.key].hash === p.hash);
  const shown = read.filter((p) => readings[p.key].show);
  const right = shown.filter((p) => claude[p.key].show).length;
  const complete = read.length === items.length;
  return {
    links: items.length,
    unread: items.length - read.length,
    shown: shown.length,
    right,
    claudeShows: items.filter((p) => claude[p.key].show).length,
    missed: read.filter((p) => claude[p.key].show && !readings[p.key].show).length,
    complete,
    passed: complete && shown.length >= TRIAL_MIN_SHOWN && right >= TRIAL_MIN_RIGHT * shown.length
  };
}

function trialReport({ version, model, items, claude, state, score, papers }) {
  const percent = score.shown ? `${Math.round((100 * score.right) / score.shown)}%` : 'none';
  const lines = [
    '# Trial of the later-work reading',
    '',
    `Prompt ${version}, ${model}. ${score.links} links, compared with Claude's reading. A difference may be Claude's mistake.`,
    '',
    `- **${score.complete ? (score.passed ? 'Passed' : 'Not passed') : 'Not finished'}**`,
    `- It shows ${score.shown} (at least ${TRIAL_MIN_SHOWN} are needed)`,
    `- Of those, ${score.right} are among the ${score.claudeShows} that Claude shows: ${percent} (at least 90% are needed)`,
    `- Claude shows ${score.missed} that it holds back`,
    ...(score.unread ? [`- Still to be read: ${score.unread}`] : [])
  ];
  const reading = (p) => state.readings[p.key];
  const full = (p) => [
    '',
    `### ${p.key}`,
    '',
    readingItem(p.key, p, papers).split('\n').slice(1).map((l) => l.replace(/^ {2}/, '')).map((l) => (l.startsWith('  ') ? `  - ${l.trim()}` : `- ${l}`)).join('\n'),
    `- **Claude:** ${claude[p.key].show ? `shows it${claude[p.key].text ? `: ${claude[p.key].text}` : ', with the proposal as its sentence'}` : `holds it back: ${claude[p.key].why || 'no reason recorded'}`}`,
    `- **The trial:** ${reading(p).show ? `shows it: ${reading(p).text}` : `holds it back: ${reading(p).why}`}`
  ];
  const differ = items.filter((p) => reading(p) && reading(p).hash === p.hash && reading(p).show !== claude[p.key].show);
  const section = (title, list) => lines.push('', `## ${title} (${list.length})`, ...list.flatMap(full));
  section('The trial shows it, Claude does not', differ.filter((p) => reading(p).show));
  section('Claude shows it, the trial does not', differ.filter((p) => !reading(p).show));
  lines.push('', '## The pairs that the finding question missed', '');
  state.probes.forEach((answers, i) => {
    for (const a of answers) lines.push(`- ${i + 1}. ${a.a} with ${a.b}: ${a.relation}${a.statement ? `. ${a.statement}` : ''}`);
  });
  if (!state.probes.length) lines.push('Not asked.');
  lines.push('');
  return lines.join('\n');
}
