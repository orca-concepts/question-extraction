// A one-off test (To-Do List task 1): do papers state how strong their evidence is,
// and what their authors expected, often and clearly enough to show in Orca?
//
//   node scripts/pilot-fields.js <run> [--dry-run] [--yes]
//
// Reads 30 papers, always the same ones, with the `extract` model. Writes
// runs/<run>/pilot-fields.json and pilot-fields.md and nothing else except its usage
// lines. Stops by itself at $4; a rerun asks only about papers not answered yet.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runDirFor, readConfig, readGraph, readPapers } from '../src/runs.js';
import { writeFileAtomic, writeJsonAtomic } from '../src/atomic.js';
import { callModel, getRunProviderConfig } from '../src/provider.js';
import { appendUsage, costFor } from '../src/usage.js';
import { fillPlaceholders, loadPromptByName } from '../src/prompts.js';
import { parseModelJson } from '../src/response.js';

const MAX_COST = 4;
const TOTAL = 30;
const OUTSIDE = /vision|image|clip|dino|vit\b|protein|biolog|audio|speech|music|diffusion|medical|genom|chess/i;

// A fixed order that does not depend on anyone's choice (FNV-1a over the id).
const order = (id) => {
  let x = 2166136261;
  for (const ch of `pilot${id}`) x = Math.imul(x ^ ch.charCodeAt(0), 16777619) >>> 0;
  return x;
};

// Letters and digits only, so line breaks, hyphenation and typographic quotes in a
// PDF's text do not hide a real quotation.
export const squash = (s) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

export function papersWithAnswers(graph, papers, hasText) {
  const byId = new Map(papers.map((p) => [p.id, { paper: p, answers: [] }]));
  for (const n of graph.nodes) {
    if (n.status !== 'active' || n.kind !== 'closed') continue;
    for (const a of n.answers || []) byId.get(a.paper_id)?.answers.push({ id: n.id, question: n.question, answer: a.answer, type: a.answer_type });
  }
  return [...byId.values()].filter((e) => e.answers.length && hasText(e.paper)).sort((a, b) => order(a.paper.id) - order(b.paper.id));
}

// 30 papers: 6 not from arXiv, 6 from outside language models, one for each answer
// type, and the rest in the fixed order.
export function choosePapers(entries) {
  const chosen = new Set();
  const take = (test, n) => {
    for (const e of entries) {
      if (n <= 0 || chosen.size >= TOTAL) return;
      if (!chosen.has(e) && test(e)) { chosen.add(e); n -= 1; }
    }
  };
  take((e) => !e.paper.id.startsWith('arxiv-'), 6);
  take((e) => OUTSIDE.test(e.paper.title), 6);
  for (const type of ['null', 'dispute', 'replication', 'theoretical', 'partial', 'method', 'direct']) {
    if (![...chosen].some((e) => e.answers.some((a) => a.type === type))) take((e) => e.answers.some((a) => a.type === type), 1);
  }
  take(() => true, TOTAL);
  return [...chosen];
}

// What is wrong with the shape of a reply; [] when it can be used.
export function problems(data, answers) {
  const out = [];
  if (!data || !Array.isArray(data.answers)) return ['"answers" must be a list'];
  const ids = data.answers.map((a) => a?.id);
  for (const a of answers) if (ids.filter((i) => i === a.id).length !== 1) out.push(`question ${a.id} must appear exactly once`);
  for (const a of data.answers) {
    if (!answers.some((x) => x.id === a?.id)) { out.push(`${a?.id} is not a question of this paper`); continue; }
    for (const k of ['models', 'datasets']) if (!Array.isArray(a[k]) || a[k].some((x) => typeof x !== 'string')) out.push(`${a.id}: ${k} must be a list of names`);
    if (a.runs !== null && !(Number.isInteger(a.runs) && a.runs > 0)) out.push(`${a.id}: runs must be a whole number or null`);
    if (a.runs !== null && !a.runs_quote) out.push(`${a.id}: runs needs runs_quote`);
    if (a.expected !== null && (typeof a.expected !== 'object' || !a.expected.text || !a.expected.quote || !['as expected', 'partly', 'not as expected'].includes(a.expected.outcome))) out.push(`${a.id}: expected must be null or have text, quote and outcome`);
  }
  return out;
}

// Names and quotations that are not in the paper's text, found by code.
export function notInText(answer, text) {
  const t = squash(text);
  const missing = [];
  for (const k of ['models', 'datasets']) for (const name of answer[k]) if (!t.includes(squash(name))) missing.push(`${k.slice(0, -1)} "${name}"`);
  if (answer.runs_quote && !t.includes(squash(answer.runs_quote))) missing.push('the words for the number of runs');
  if (answer.expected && !t.includes(squash(answer.expected.quote))) missing.push('the words for what was expected');
  return missing;
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const evidenceLine = (a) => [a.models.length && plural(a.models.length, 'model'), a.datasets.length && plural(a.datasets.length, 'dataset'), a.runs && plural(a.runs, 'run')].filter(Boolean).join(', ');

export function report(entries, stored) {
  const done = entries.filter((e) => stored[e.paper.id]?.answers);
  const share = (test) => {
    const n = done.filter((e) => stored[e.paper.id].answers.some(test)).length;
    return `${n} of ${done.length} (${done.length ? Math.round((100 * n) / done.length) : 0}%)`;
  };
  const all = done.flatMap((e) => stored[e.paper.id].answers);
  const lines = [
    '# Test of two new fields', '',
    `${done.length} papers, ${all.length} answers, $${Object.values(stored).reduce((s, x) => s + (x.cost || 0), 0).toFixed(2)}. Failed: ${entries.filter((e) => stored[e.paper.id]?.failed).map((e) => e.paper.id).join(', ') || 'none'}.`, '',
    'A field is kept only if at least a third of the papers state it, and at least 9 in 10 of those checked by hand are right.', '',
    '| Stated by | Papers |', '|---|---|',
    `| Models | ${share((a) => a.models.length)} |`, `| Datasets | ${share((a) => a.datasets.length)} |`,
    `| Repeated runs | ${share((a) => a.runs)} |`, `| What the authors expected | ${share((a) => a.expected)} |`, '',
    `Answers with a name or quotation that is not in the paper's text: ${all.filter((a) => a.not_in_text.length).length} of ${all.length}.`
  ];
  for (const e of done) {
    lines.push('', `## ${e.paper.title}`, e.paper.link || e.paper.id);
    for (const a of stored[e.paper.id].answers) {
      const q = e.answers.find((x) => x.id === a.id);
      lines.push('', `**${a.id}** ${q.question}`, `Answer (${q.type}): ${q.answer}`, `- Evidence: ${evidenceLine(a) || 'nothing stated'}`);
      if (a.models.length) lines.push(`  - models: ${a.models.join('; ')}`);
      if (a.datasets.length) lines.push(`  - datasets: ${a.datasets.join('; ')}`);
      if (a.runs) lines.push(`  - runs: "${a.runs_quote}"`);
      if (a.expected) lines.push(`- Expected (${a.expected.outcome}): ${a.expected.text}`, `  - "${a.expected.quote}"`);
      if (a.not_in_text.length) lines.push(`- NOT FOUND IN THE TEXT: ${a.not_in_text.join('; ')}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export async function pilotRun({ dir, dryRun = false, yes = false, env = process.env, callModelImpl = callModel, ask = null, now = () => new Date(), logger = console }) {
  const config = readConfig(dir);
  const { text: template, version } = loadPromptByName('pilot-fields');
  const textOf = (p) => join(dir, 'cache', `${p.id}.txt`);
  const entries = choosePapers(papersWithAnswers(readGraph(dir), readPapers(dir).papers, (p) => existsSync(textOf(p))));
  const jsonPath = join(dir, 'pilot-fields.json');
  const saved = existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, 'utf8')) : null;
  const stored = saved?.prompt_version === version ? saved.papers : {};
  const promptFor = (e) => fillPlaceholders(template, {
    QUESTIONS: e.answers.map((a) => `- ${a.id}: ${a.question}\n  answer: ${a.answer}`).join('\n'),
    TEXT: readFileSync(textOf(e.paper), 'utf8')
  });
  const model = config.models.extract;
  const todo = entries.filter((e) => !stored[e.paper.id]?.answers);
  const estimate = todo.reduce((s, e) => s + (costFor(config.prices_usd_per_mtok, model, promptFor(e).length / 3, 350 * e.answers.length + 100) || 0), 0);
  logger.log(`Test of two new fields: ${entries.length} papers, ${todo.length} to ask, with ${model}. Estimated cost about $${estimate.toFixed(2)}; stops at $${MAX_COST}.`);
  if (dryRun) {
    for (const e of entries) logger.log(`  ${e.paper.id}  (${e.answers.length})  ${e.paper.title.slice(0, 90)}`);
    return { entries, estimate };
  }
  const provider = getRunProviderConfig(env, model);
  if (todo.length && !yes && !/^y(es)?$/i.test(await ask('Continue? (y/n) '))) { logger.log('Stopped. Nothing was asked.'); return { entries, stopped: true }; }

  let spent = 0;
  for (const [i, e] of todo.entries()) {
    if (spent >= MAX_COST) { logger.log(`Stopped at $${spent.toFixed(2)}. Run it again to continue.`); break; }
    const text = readFileSync(textOf(e.paper), 'utf8');
    const base = promptFor(e);
    let prompt = base;
    let cost = 0;
    let result = null;
    for (let attempt = 0; attempt < 2 && !result?.answers; attempt += 1) {
      const res = await callModelImpl(provider, prompt);
      const c = costFor(config.prices_usd_per_mtok, model, res.usage.inputTokens, res.usage.outputTokens, res.usage.cacheWriteTokens, res.usage.cacheReadTokens) || 0;
      cost += c;
      appendUsage(join(dir, 'usage.jsonl'), { timestamp: now().toISOString(), step: 'pilot-fields', id: e.paper.id, model, input_tokens: res.usage.inputTokens, output_tokens: res.usage.outputTokens, cost: c, cache_write_tokens: res.usage.cacheWriteTokens, cache_read_tokens: res.usage.cacheReadTokens });
      let data = null;
      let wrong;
      try { data = parseModelJson(res.text); wrong = problems(data, e.answers); } catch { wrong = ['the reply is not valid JSON']; }
      if (wrong.length) {
        result = { failed: wrong.slice(0, 5) };
        prompt = `${base}\n\n## Your last reply could not be used\n\n${wrong.slice(0, 10).map((w) => `- ${w}`).join('\n')}\n\nReturn the whole corrected JSON object.`;
      } else result = { answers: data.answers.map((a) => ({ ...a, not_in_text: notInText(a, text) })) };
    }
    spent += cost;
    stored[e.paper.id] = { ...result, cost };
    writeJsonAtomic(jsonPath, { prompt_version: version, model, papers: stored });
    logger.log(`  ${i + 1} of ${todo.length}  ${e.paper.id}  ${result.answers ? 'done' : `failed: ${result.failed[0]}`}`);
  }
  writeFileAtomic(join(dir, 'pilot-fields.md'), report(entries, stored));
  logger.log(`Wrote ${join(dir, 'pilot-fields.md')} ($${spent.toFixed(2)} this time).`);
  return { entries, stored, spent };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const run = args.find((a) => !a.startsWith('--'));
  if (!run) { console.error('Usage: node scripts/pilot-fields.js <run> [--dry-run] [--yes]'); process.exit(1); }
  const ask = async (question) => {
    const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
    try { return (await rl.question(question)).trim(); } finally { rl.close(); }
  };
  pilotRun({ dir: runDirFor(run), dryRun: args.includes('--dry-run'), yes: args.includes('--yes'), ask }).catch((err) => { console.error(err.message); process.exit(1); });
}
