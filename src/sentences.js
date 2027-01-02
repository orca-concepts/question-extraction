import { readConfig, readGraph, readNotes, readPapers, readSentences, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { callModel, getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, costFor } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { newAngleFor } from './reasons.js';
import { answerText, sentenceHash, SENTENCE_SECTIONS, MAX_SENTENCE_QUESTIONS } from './export-fields.js';
import { readerTextProblem } from './reader-text.js';
import { listUpdateNumbers, readUpdate, recordType } from './update-runs.js';
import { localDate } from './export-orca.js';
import { plainTitle } from './text.js';
import { QxError } from './errors.js';

// qx sentences <run> (docs/LATER_WORK.md, Phase AB3): one to three sentences above a
// section of "What changed" in Orca, on what an update's new results say together and
// where that stops. One call writes, a second checks each claim against the cited
// answers. The result goes into sentences.json, which the export reads. `qx update` runs
// it last, right before the export and inside its own limit.

export const MIN_ENTRIES = 3; // with fewer, the page shows them all anyway
export const MIN_TEXT = 60;
export const MAX_TEXT = 320;
const MAX_IN_TEXT = 3; // sentences
const CALL_TOKENS = 1900; // output of a call of the `judge` model with its thinking (27 calls on January 1, 2027)

const SECTION_TEXT = {
  disagreements: '**Answers that disagree with earlier work.** Each new answer disputes a result of an earlier paper.',
  new_angles: '**New sides of existing questions.** Each new result opened up a side of an existing question that was not there before.',
  first_answers: '**First answers.** These questions were there before and had no answer until now.',
  new_questions: '**New answered questions.** Every question that this update added, with its answer.'
};

async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// The four sections of one update, from its record and the graph: section -> [{ id,
// question, answers: [{ id, text, paper, title, date }] }], one entry for each question
// with the answers this update's papers gave it. In `new_angles` it also has the new
// side (`angle`) and the question that it is a side of (`of`). A question that a person added in Orca
// is no entry; answers that people added there are not in the graph's answers at all.
export function sectionEntries(graph, notes, update, papers = new Map()) {
  const before = new Set(update.node_ids_at_start || []);
  const fromUpdate = new Set(update.chosen_paper_ids || []);
  const out = Object.fromEntries(SENTENCE_SECTIONS.map((s) => [s, []]));
  for (const node of graph.nodes) {
    if (node.status !== 'active' || node.kind !== 'closed' || node.origin === 'person') continue;
    const fresh = (node.answers || []).filter((a) => fromUpdate.has(a.paper_id));
    if (!fresh.length) continue;
    const entry = (answers) => ({
      id: node.id,
      question: node.question,
      answers: answers.map((a) => {
        const p = papers.get(a.paper_id) || {};
        return { id: `${node.id}:${a.paper_id}`, text: answerText(a), paper: a.paper_id, title: plainTitle(p.title || '') || a.paper_id, date: p.published || p.published_on || 'date unknown' };
      })
    });
    const disputes = fresh.filter((a) => a.answer_type === 'dispute');
    if (disputes.length) out.disagreements.push(entry(disputes));
    if (!before.has(node.id)) {
      out.new_questions.push(entry(fresh));
      const angle = newAngleFor(graph, notes, node);
      if (angle) {
        const of = graph.nodes.find((n) => n.id === angle.parent);
        out.new_angles.push({ ...entry(fresh), angle: angle.text, of: of ? of.question : '' });
      }
    } else if (fresh.length === node.answers.length && !((node.orca && node.orca.answers) || []).length) {
      out.first_answers.push(entry(fresh));
    }
  }
  return out;
}

const answerLines = (e) => e.answers.map((a) => `  answer: ${a.text}\n  paper: "${a.title}", ${a.date}`).join('\n');

export function writingPrompt(template, section, entries) {
  return fillPlaceholders(template, {
    SECTION: SECTION_TEXT[section],
    ENTRIES: entries.map((e) => `id: ${e.id}\n  question: ${e.question}\n${e.angle ? `  new side: ${e.angle}\n  of the question: ${e.of}\n` : ''}${answerLines(e)}`).join('\n\n')
  });
}

export function checkingPrompt(template, text, cited) {
  return fillPlaceholders(template, {
    TEXT: text,
    ANSWERS: cited.map((e, i) => `${i + 1}. question: ${e.question}\n${answerLines(e)}`).join('\n\n')
  });
}

// "12 papers", "3 of the new results": a count of what the page already counts.
const COUNT = /\b\d[\d,]*(?:\s+(?:of|the|these|those|new|recent|other|earlier|different|open|answered|such))*\s+(?:papers?|studies|study|works?|questions?|results?|answers?|findings?)\b/i;
// "Several new papers", "two studies": how many papers must be cited for it.
const PLURAL = /\b(both|two|three|several|many|multiple|various|some|most|a few|a number of)\s+(?:(?:of|the|these|those|new|recent|other|different|separate|independent|earlier|later)\s+)*(?:papers|studies|works|teams|groups of authors)\b/gi;

// The code checks on a written text, or null. `entries` are those of its section.
export function sentenceProblem(text, questions, entries) {
  const ids = questions || [];
  if (!ids.length || ids.length > MAX_SENTENCE_QUESTIONS) return `\`questions\` must name one to three entries (it names ${ids.length})`;
  if (new Set(ids).size !== ids.length) return '`questions` names an entry more than once';
  const unknown = ids.find((id) => !entries.some((e) => e.id === id));
  if (unknown) return `\`questions\` names "${unknown}", which is not one of the entries`;
  const cited = ids.map((id) => entries.find((e) => e.id === id));
  const answers = cited.flatMap((e) => e.answers);
  const said = cited.map((e) => [e.question, ...e.answers.map((a) => a.text)].join('\n')).join('\n'); // "GPT-2" often stands only in the question
  const count = String(text).match(COUNT);
  if (count) return `it counts papers, questions or results ("${count[0]}"); the page already does`;
  const problem = readerTextProblem(text, {
    min: MIN_TEXT, max: MAX_TEXT, maxSentences: MAX_IN_TEXT, said
  });
  if (problem) return problem;
  const papers = new Set(answers.map((a) => a.paper)).size;
  for (const m of String(text).matchAll(PLURAL)) {
    const need = m[1].toLowerCase() === 'three' ? 3 : 2;
    if (papers < need) return `it says "${m[0]}", but what it cites comes from ${papers === 1 ? 'only one paper' : `${papers} papers`}`;
  }
  return null;
}

// Write one section: at most two tries, each checked by code and then by a second call.
// Returns { text, questions, answers } or { none } or { failed }.
async function writeSection({ section, entries, templates, provider, runModel, fetchImpl }) {
  const call = (basePrompt, schema) =>
    runWithRetry({
      config: provider, basePrompt, mergeFields: (parsed) => parsed, validate: (r) => validateNamed(r, schema), fetchImpl, callModelImpl: runModel
    });
  let notes = '';
  let problem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const written = await call(writingPrompt(templates.write, section, entries) + notes, 'sentences');
    if (!written.ok) return { failed: written.errors.join('; ') };
    const text = String(written.record.text || '').trim();
    const { questions } = written.record;
    if (!text) return { none: String(written.record.why || '').trim() || 'These results have nothing in common worth saying.' };

    problem = sentenceProblem(text, questions, entries);
    if (!problem) {
      const cited = questions.map((id) => entries.find((e) => e.id === id));
      const checked = await call(checkingPrompt(templates.check, text, cited), 'sentences-check');
      if (!checked.ok) return { failed: checked.errors.join('; ') };
      const wrong = checked.record.claims.filter((c) => !c.supported);
      if (!wrong.length) return { text, questions, answers: cited.flatMap((e) => e.answers) };
      problem = wrong.map((c) => `"${c.claim}": ${c.reason}`).join(' ');
    }
    notes = `\n\n## Try again\n\nYour previous text was:\n\n"${text}"\n\nIt did not pass: ${problem}\n\nWrite a better one that follows every rule above, or write nothing.\n`;
  }
  return { none: `No text passed the checks. The last problem: ${problem}` };
}

// The updates whose sentences `qx sentences` looks after on its own: the latest finished
// one that added papers.
function latestWithPapers(dir) {
  for (const n of [...listUpdateNumbers(dir)].reverse()) {
    const u = readUpdate(dir, n);
    if (u && recordType(u) === 'update' && u.status === 'complete' && (u.counts ? u.counts.added : (u.chosen_paper_ids || []).length)) return u;
  }
  return null;
}

// `updates` are the records to write for, by default the latest finished one. `budget`
// makes the limit that of an update; without one, `maxCost` limits this call alone. A
// section that has an entry in sentences.json is not written again. Returns
// { written, none, failed, stopped, sections }.
export async function sentencesRun({
  dir,
  env = process.env,
  budget = null,
  updates = null,
  maxCost = 2,
  dryRun = false,
  yes = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  callModelImpl = callModel,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Build a graph before "qx sentences".');
  const { sentences: path, usage: usagePath } = runPaths(dir);
  const records = updates || [latestWithPapers(dir)].filter(Boolean);
  if (!records.length) throw new QxError('This graph has no finished update that added papers, so there is nothing to write about.');
  const notes = readNotes(dir);
  const papers = new Map();
  for (const p of [...(readPapers(dir).papers || []), ...(graph.papers || [])]) papers.set(p.id, { ...(papers.get(p.id) || {}), ...p });
  const store = readSentences(dir);
  const templates = { write: loadPromptByName('sentences').text, check: loadPromptByName('sentences-check').text };
  const prices = config.prices_usd_per_mtok || {};
  const totals = { written: 0, none: 0, failed: 0, stopped: false };

  const save = (entry) => {
    store.push(entry);
    // Newest update first, and its sections in their fixed order.
    store.sort((a, b) => b.update - a.update || SENTENCE_SECTIONS.indexOf(a.section) - SENTENCE_SECTIONS.indexOf(b.section));
    writeJsonAtomic(path, store);
  };

  const todo = [];
  const few = [];
  for (const u of records) {
    const entries = sectionEntries(graph, notes, u, papers);
    for (const section of SENTENCE_SECTIONS) {
      if (store.some((s) => s.update === u.number && s.section === section)) continue;
      (entries[section].length < MIN_ENTRIES ? few : todo).push({ update: u.number, section, entries: entries[section] });
    }
  }
  const estimate = todo.reduce((n, t) => {
    const chars = writingPrompt(templates.write, t.section, t.entries).length + templates.check.length + 1800;
    return n + (costFor(prices, config.models.judge, chars / 4, CALL_TOKENS * 2) || 0); // one call writes, one checks
  }, 0);

  if (dryRun || !budget) {
    logger.log(`Sentences${dryRun ? ' (dry run)' : ''} for update ${records.map((u) => u.number).join(', ')}: ${todo.length} section(s) to write.`);
    for (const t of todo) logger.log(`  - ${t.section}: ${t.entries.length} entries`);
    for (const t of few) logger.log(`  - ${t.section}: ${t.entries.length} entries, too few for a sentence`);
    if (dryRun) {
      logger.log(`Estimated cost about $${estimate.toFixed(2)}, twice that if every text needs a second try. No model was called and nothing was written.`);
      return { dryRun: true, sections: todo.map((t) => t.section), estimate };
    }
    if (todo.length && !yes) {
      logger.log(`Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`);
      if (!interactive) {
        logger.log('Not an interactive terminal and --yes was not given; stopping. Nothing was written.');
        return { stopped: true, reason: 'not confirmed' };
      }
      if (!/^y(es)?$/i.test(String(await ask()).trim())) {
        logger.log('Stopped; nothing was written.');
        return { stopped: true, reason: 'not confirmed' };
      }
    }
  }

  for (const t of few) {
    save({ update: t.update, section: t.section, none: `Fewer than ${MIN_ENTRIES} entries.` });
    totals.none += 1;
  }

  let spent = 0;
  const limited = budget
    ? callModelImpl
    : async (cfg, prompt, opts) => {
        if (maxCost != null && spent >= maxCost) throw new BudgetReachedError(spent, maxCost);
        const r = await callModelImpl(cfg, prompt, opts);
        spent += costFor(prices, cfg.model, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheWriteTokens, r.usage.cacheReadTokens) || 0;
        return r;
      };
  try {
    const provider = todo.length ? getRunProviderConfig(env, config.models.judge) : null;
    for (const t of todo) {
      const runModel = createRunModel({
        usagePath,
        prices,
        step: 'sentences',
        id: `${t.update}-${t.section}`,
        maxCostUsd: budget ? budget.maxCostUsd : null,
        updateNumber: budget ? budget.updateNumber : null,
        now,
        callModelImpl: limited
      });
      const r = await writeSection({ section: t.section, entries: t.entries, templates, provider, runModel, fetchImpl });
      if (r.failed) {
        totals.failed += 1;
        logger.error(`The sentence for "${t.section}" failed after a second try: ${r.failed}`);
        continue;
      }
      if (r.none) {
        save({ update: t.update, section: t.section, none: r.none });
        totals.none += 1;
        continue;
      }
      save({
        update: t.update,
        section: t.section,
        text: r.text,
        questions: r.questions,
        // The answers it was written from. A new answer beside them changes nothing.
        answers: r.answers.map((a) => a.id),
        hash: sentenceHash(r.text, r.answers),
        by: config.models.judge,
        day: localDate(now())
      });
      totals.written += 1;
    }
  } catch (err) {
    if (!(err instanceof BudgetReachedError)) throw err;
    totals.stopped = true;
    logger.error(err.message);
  }
  logger.log(
    `Sentences: ${totals.written} written, ${totals.none} section(s) without one` +
      (totals.failed ? `, ${totals.failed} failed` : '') +
      (totals.stopped ? '; stopped early, and the next run goes on from here' : '') +
      '.'
  );
  return totals;
}

// The section of an update's report. `record` is `sentences` of update.json.
export function sentencesReportLines(record, dir, number) {
  if (!record) return [];
  const lines = ['', '## Sentences for "What changed"'];
  for (const s of readSentences(dir).filter((e) => e.update === number)) {
    lines.push(`- ${s.section}: ${s.text ? s.text : `none. ${s.none}`}`);
  }
  if (record.error) lines.push(`- The step failed (${record.error}); the next update tries again.`);
  else if (!record.finished) lines.push('- The step did not finish; the next update writes what is missing.');
  return lines;
}
