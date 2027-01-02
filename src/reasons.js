import { createHash } from 'node:crypto';
import { readConfig, readGraph, readReasons, runPaths } from './runs.js';
import { writeJsonAtomic, writeFileAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError, costFor } from './usage.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { parseModelJson } from './response.js';
import { validateNamed } from './validate.js';
import { getNode, childrenOf, placedByPerson } from './graph.js';
import { QxError } from './errors.js';

// qx reasons <run>: reword, for readers, the note that was written when a question
// was grouped with others or moved to where it now sits. Most of those notes name
// internal ids ("sits beside c551 and c250 under o478"), so they cannot be shown as
// they are. The result is written to reasons.json and read back by the export
// (SPEC.md v0.16 "Exporting to Orca"; docs/REASONS.md, Phase U).

// The history actions that place a node (U1); everything else (reject, add_answer,
// link_relation, merge, remove) does not give a node a reason.
const PLACING_ACTIONS = new Set(['add_open', 'add_gap', 'add_closed', 'insert_intermediate', 'move']);

// An id of the form o12 / c12, both as a standalone match and as a global scan of a
// reviewer note (so the questions it names can be shown to the wording model).
const ID_WORD = /\b[oc]\d+\b/;
const ID_SCAN = /\b[oc]\d+\b/g;

// Building words a reader-facing sentence must never use to describe how the
// questions are arranged (U2). Two kinds. The "always" words are only ever about
// the arrangement, so they stay forbidden no matter what: "goal", "sub-goal",
// "fan-out" and "flat list". The "technical" words are also real terms of the
// field (an attribution graph, layer depth, a parent/child feature), so each is
// allowed for an item when any of its forms appears in one of that item's own
// questions (its question, the question above it, or one of the others shown).
const ALWAYS_FORBIDDEN = ['goal', 'goals', 'sub-goal', 'sub-goals', 'fan-out', 'flat list'];
// Each technical word with its forms; any form appearing in the questions unlocks
// all of them for that item.
const TECHNICAL_GROUPS = [
  ['node', 'nodes'],
  ['child', 'children'],
  ['parent', 'parents'],
  ['branch', 'branches'],
  ['note', 'notes'],
  ['aspect', 'aspects'],
  ['band', 'bands'],
  ['depth'],
  ['graph', 'graphs']
];
const ALL_FORBIDDEN = [...ALWAYS_FORBIDDEN, ...TECHNICAL_GROUPS.flat()];
const ALWAYS_SET = new Set(ALWAYS_FORBIDDEN);
const escapeWord = (w) => w.replace(/[-]/g, '\\-');
const FORBIDDEN_RE_G = new RegExp('\\b(' + ALL_FORBIDDEN.map(escapeWord).join('|') + ')\\b', 'gi');
// For a matched word, the group of forms it belongs to (a technical word), or null
// when it is an always-forbidden word.
function technicalFormsOf(word) {
  const w = word.toLowerCase();
  if (ALWAYS_SET.has(w)) return null;
  return TECHNICAL_GROUPS.find((forms) => forms.includes(w)) || null;
}
// Whether any form in `forms` appears as a whole word in the (lowercased) context.
function formAppearsIn(forms, ctxLower) {
  return forms.some((f) => new RegExp('\\b' + escapeWord(f) + '\\b', 'i').test(ctxLower));
}

// Which active node, if any, gives each exported question a reason, and the raw text
// to reword (U1). For each active node, the **last** history entry that placed it
// decides: an `insert_intermediate` where it is the new question -> `group` (raw: the
// node's rationale, or that entry's reason when empty); a `move` -> `move` (raw: the
// entry's reason). Anything else — including being a question gathered by an
// `insert_intermediate` — gets no reason. Nor does a question that a person placed in
// Orca: nobody has to word why a person moved something (AA5). Returns [{ id, kind, raw, parentId }].
export function reasonSources(graph) {
  const out = [];
  const history = graph.history || [];
  for (const node of graph.nodes) {
    if (node.status !== 'active' || placedByPerson(node)) continue;
    let last = null;
    for (const h of history) {
      if (!PLACING_ACTIONS.has(h.action) || h.step === 'orca') continue;
      if ((h.node_ids || []).includes(node.id)) last = h;
    }
    if (!last) continue;
    const parentId = (node.parent_ids || [])[0] || null;
    if (last.action === 'insert_intermediate' && last.node_ids[0] === node.id) {
      const raw = node.rationale && String(node.rationale).trim() ? String(node.rationale) : String(last.reason || '');
      out.push({ id: node.id, kind: 'group', raw: raw.trim(), parentId });
    } else if (last.action === 'move' && last.node_ids[0] === node.id) {
      out.push({ id: node.id, kind: 'move', raw: String(last.reason || '').trim(), parentId });
    }
    // add_open / add_gap / add_closed, or a gathered child of an insert_intermediate:
    // no reason (the new question above it carries one).
  }
  return out;
}

// The source hash (U2): covers the raw reason, the kind and the id of the question
// above it, so a reworded reason is exported only while its source is unchanged.
export function hashSource(src) {
  return createHash('sha256')
    .update(JSON.stringify({ raw: src.raw || '', kind: src.kind, parent: src.parentId || null }))
    .digest('hex');
}

// Whether a source still needs wording: no stored entry, a stale hash, or an entry
// that holds neither a worded text nor a recorded failure under the current hash. A
// worded text under the current hash is settled. A recorded failure under the
// current hash is settled too — unless `retryFailed` is set (U2, `--retry-failed`),
// which words the failed entries again.
export function needsWording(src, reasons, { retryFailed = false } = {}) {
  const stored = reasons[src.id];
  if (!stored) return true;
  if (stored.source_hash !== hashSource(src)) return true;
  if (stored.text) return false;
  if (stored.failed) return retryFailed;
  return true;
}

// The new angle for a closed question (U3): walking up from its first parent, the
// nearest question above it whose note recorded a `new_aspect` surprise with this
// child that was not late. Its most recent such entry's `aspect` is the text; an
// empty or over-200-character aspect means no new angle. No model call. Returns
// { parent, text } or null.
export function newAngleFor(graph, notes, node) {
  if (!node || node.kind !== 'closed') return null;
  let cur = (node.parent_ids || [])[0] || null;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const note = notes[cur];
    const surprises = note && Array.isArray(note.surprises) ? note.surprises : [];
    const qualifying = surprises.filter((s) => s.child === node.id && s.outcome === 'new_aspect' && !s.late);
    if (qualifying.length) {
      let best = qualifying[qualifying.length - 1];
      for (const s of qualifying) {
        if (s.date && (!best.date || s.date >= best.date)) best = s;
      }
      const text = String(best.aspect || '').trim();
      if (text && text.length <= 200) return { parent: cur, text };
      return null; // the nearest qualifying question has no usable aspect: no new angle
    }
    const curNode = getNode(graph, cur);
    cur = curNode ? (curNode.parent_ids || [])[0] || null : null;
  }
  return null;
}

// Every distinct id of the form o12 / c12 named in a reviewer note, in order.
function idsNamedIn(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(ID_SCAN)) {
    if (!seen.has(m[0])) {
      seen.add(m[0]);
      out.push(m[0]);
    }
  }
  return out;
}

// Abbreviations that end in a period mid-sentence and must not be counted as a
// sentence end (U2, fix 3), unless the period is the last character of the text.
const ABBREVIATIONS = ['vs.', 'e.g.', 'i.e.', 'et al.', 'cf.', 'approx.', 'fig.', 'eq.'];

// Whether the text up to and including a mid-text terminator ends with one of the
// abbreviations above, used as a whole token (so "config." is not read as "fig.").
function endsWithAbbreviation(before) {
  const lower = before.toLowerCase();
  return ABBREVIATIONS.some((ab) => {
    if (!lower.endsWith(ab)) return false;
    const start = lower.length - ab.length;
    return start === 0 || !/[a-z]/i.test(before[start - 1]);
  });
}

// The number of sentences in a candidate reason: terminators (.!? runs) each
// followed by whitespace or the end of the text. A terminator that merely closes a
// common abbreviation ("vs.", "e.g.", "et al.", "Fig." …) does not count — unless it
// ends the text, where it is the sentence's own full stop (U2, fix 3).
export function sentenceCount(text) {
  const t = String(text).trim();
  let count = 0;
  const re = /[.!?]+/g;
  let m;
  while ((m = re.exec(t))) {
    const end = m.index + m[0].length;
    const atEnd = end >= t.length;
    if (!atEnd && !/\s/.test(t[end])) continue; // not a sentence-ending terminator
    if (!atEnd && endsWithAbbreviation(t.slice(0, end))) continue; // an abbreviation period
    count += 1;
  }
  return count;
}

// The question texts shown to the model for one item: its own question, the
// question above it, the questions its note names, and — for a group — the first
// questions gathered beneath it (U2, fix 1). The raw reason does not count. Joined
// for the technical-word check; a form appearing here unlocks that word for the item.
export function reasonContextText(graph, src) {
  const parts = [];
  const node = getNode(graph, src.id);
  if (node) parts.push(node.question);
  const parent = src.parentId ? getNode(graph, src.parentId) : null;
  if (parent) parts.push(parent.question);
  for (const id of idsNamedIn(src.raw)) {
    const n = getNode(graph, id);
    if (n) parts.push(n.question);
  }
  if (src.kind === 'group') for (const k of childrenOf(graph, src.id).slice(0, 8)) parts.push(k.question);
  return parts.join('\n');
}

// The content checks on one worded reason (U2). `context` is the item's question
// texts (from `reasonContextText`): a technical building word is allowed when one of
// its forms appears there as the field's own term; always-forbidden words and ids
// are never allowed. `minLength` defaults to 10 (unchanged for `qx reasons`); the
// approaches step passes 3 for an approach `name` (W4a point 4). Returns a
// plain-words problem, or null when the sentence passes.
export function reasonTextProblem(text, context = '', { minLength = 10 } = {}) {
  const t = String(text == null ? '' : text).trim();
  if (t.length < minLength) return `the sentence is shorter than ${minLength} characters`;
  if (t.length > 240) return 'the sentence is longer than 240 characters';
  if (sentenceCount(t) > 1) return 'it must be a single sentence';
  return plainWordsProblem(t, context);
}

// The part of the check above that holds for every text a reader sees, whatever its
// length: no internal id, and no word about how the questions are arranged. The later
// work and the sentences for "What changed" use it too (Phase AB).
export function plainWordsProblem(t, context = '') {
  if (ID_WORD.test(t)) return 'it names an internal id such as o12 or c12; describe the question instead';
  const ctxLower = String(context || '').toLowerCase();
  const matches = t.match(FORBIDDEN_RE_G);
  if (matches) {
    for (const w of matches) {
      const forms = technicalFormsOf(w);
      if (!forms) {
        return `it uses the building word "${w}"; say what the questions are about in ordinary language`;
      }
      if (!formAppearsIn(forms, ctxLower)) {
        return `it uses the building word "${w}", which the questions do not use; describe the arrangement in ordinary language`;
      }
    }
  }
  return null;
}

// The per-item block shown to the wording model: the item id (a label only), its
// kind, its question, the question it sits under, the reviewer note, the full text
// of every question the note names, and — for a group — up to eight of the questions
// gathered beneath it (U2).
export function buildReasonItem(graph, src) {
  const node = getNode(graph, src.id);
  const parent = src.parentId ? getNode(graph, src.parentId) : null;
  const lines = [`Item ${src.id} (${src.kind}):`];
  lines.push(`  the question: ${node ? node.question : '(unknown)'}`);
  lines.push(
    `  it ${src.kind === 'move' ? 'now sits' : 'sits'} under: ${parent ? parent.question : '(nothing — it is a top-level question)'}`
  );
  lines.push(`  the reviewer's note (may name internal ids): ${src.raw || '(none recorded)'}`);
  const named = idsNamedIn(src.raw)
    .map((id) => getNode(graph, id))
    .filter(Boolean);
  if (named.length) {
    lines.push('  questions the note names:');
    for (const n of named) lines.push(`    - (${n.id}) ${n.question}`);
  }
  if (src.kind === 'group') {
    const kids = childrenOf(graph, src.id).slice(0, 8);
    if (kids.length) {
      lines.push('  some of the questions gathered here:');
      for (const k of kids) lines.push(`    - ${k.question}`);
    }
  }
  return lines.join('\n');
}

const estTokens = (text) => Math.round(String(text).length / 4);

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// A rough cost estimate for wording `batches` with the place model (U2): the input
// tokens of each batch's prompt priced at the input rate, plus about 80 output
// tokens per item. Approximate — it assumes one call per batch and ignores retries.
function estimateReasonsCost({ graph, template, batches, price }) {
  const inputPrice = price.input ?? 0;
  const outputPrice = price.output ?? 0;
  let total = 0;
  for (const batch of batches) {
    const prompt = fillPlaceholders(template, { ITEMS: batch.map((s) => buildReasonItem(graph, s)).join('\n\n') });
    total += (estTokens(prompt) / 1_000_000) * inputPrice + ((batch.length * 80) / 1_000_000) * outputPrice;
  }
  return total;
}

// Default interactive confirm, as `qx update`/`qx consolidate` use.
async function defaultAsk() {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Continue? (y/n) ')).trim();
  } finally {
    rl.close();
  }
}

// Word one batch of items, with the single allowed retry for whatever fails the
// content checks (U2). Returns a Map id -> { text } or { failed }.
async function wordBatch({ batch, graph, placeProvider, template, runModel, fetchImpl }) {
  const results = new Map();

  const callOnce = async (items, failNotes) => {
    let prompt = fillPlaceholders(template, { ITEMS: items.map((s) => buildReasonItem(graph, s)).join('\n\n') });
    if (failNotes && failNotes.length) {
      prompt +=
        '\n\n## Try again\n\n' +
        'Your previous wording did not pass for these items. Return a corrected sentence ' +
        'for each, fixing the problem named and following every rule above:\n' +
        failNotes.map((f) => `- Item ${f.id}: ${f.reason}`).join('\n') +
        '\n';
    }
    const { text } = await runModel(placeProvider, prompt, { fetchImpl });
    let parsed;
    try {
      parsed = parseModelJson(text);
    } catch {
      return new Map();
    }
    const map = new Map();
    const list = parsed && Array.isArray(parsed.reasons) ? parsed.reasons : [];
    for (const r of list) {
      if (r && typeof r.id === 'string') map.set(r.id, typeof r.text === 'string' ? r.text.trim() : '');
    }
    return map;
  };

  // First attempt.
  const first = await callOnce(batch, null);
  const failures = [];
  for (const s of batch) {
    const text = first.get(s.id);
    if (text === undefined) {
      failures.push({ id: s.id, src: s, reason: 'no sentence was returned for this item' });
      continue;
    }
    const problem = reasonTextProblem(text, reasonContextText(graph, s));
    if (problem) {
      failures.push({ id: s.id, src: s, reason: problem });
      continue;
    }
    results.set(s.id, { text });
  }

  // One retry, with the reason each item failed (U2). What fails twice has no reason.
  if (failures.length) {
    const second = await callOnce(
      failures.map((f) => f.src),
      failures.map((f) => ({ id: f.id, reason: f.reason }))
    );
    for (const f of failures) {
      const text = second.get(f.id);
      if (text === undefined) {
        results.set(f.id, { failed: `${f.reason}; no sentence was returned on retry` });
        continue;
      }
      const problem = reasonTextProblem(text, reasonContextText(graph, f.src));
      if (problem) {
        results.set(f.id, { failed: problem });
        continue;
      }
      results.set(f.id, { text });
    }
  }
  return results;
}

// Write reasons.md: each question, the reason shown to readers, and the raw reason,
// so a person can read them through (U2).
function writeReasonsMd(path, graph, sources, reasons) {
  const groups = sources.filter((s) => s.kind === 'group').length;
  const moves = sources.filter((s) => s.kind === 'move').length;
  const lines = ['# Reasons shown to readers', ''];
  lines.push(`${sources.length} reason(s): ${groups} group, ${moves} move.`, '');
  for (const s of sources) {
    const node = getNode(graph, s.id);
    if (!node) continue;
    const stored = reasons[s.id];
    const current = stored && stored.source_hash === hashSource(s);
    lines.push(`## (${s.id}) ${node.question}`);
    lines.push(`- kind: ${s.kind}`);
    if (current && stored.text) lines.push(`- shown to readers: ${stored.text}`);
    else if (current && stored.failed) lines.push(`- shown to readers: (none — ${stored.failed})`);
    else lines.push('- shown to readers: (not yet worded)');
    lines.push(`- raw reason: ${s.raw || '(none recorded)'}`);
    lines.push('');
  }
  writeFileAtomic(path, lines.join('\n'));
}

// qx reasons <run>: word the reader-facing reasons that are missing or out of date.
// `budget` (when `qx update`/`qx consolidate` call this) ties the step to that run's
// own spending limit and stamps its usage lines; standalone, `maxCost` (default 3)
// caps this invocation. `--dry-run` makes no call. Safe to interrupt and resume.
export async function reasonsRun({
  dir,
  env = process.env,
  maxCost = 3,
  budget = null,
  dryRun = false,
  yes = false,
  retryFailed = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  fetchImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Build a graph before "qx reasons".');
  const { reasons: reasonsPath, reasonsMd: reasonsMdPath, usage: usagePath } = runPaths(dir);
  // The place model's name, for the estimate and pricing; the full provider config
  // (which needs the environment) is resolved only when a call is actually made, so
  // --dry-run needs no provider variables.
  const placeModel = config.models.place || env.QX_MODEL;
  const { text: template } = loadPromptByName('reasons');

  const sources = reasonSources(graph);
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const byKind = {
    group: sources.filter((s) => s.kind === 'group').length,
    move: sources.filter((s) => s.kind === 'move').length
  };

  // Drop entries for nodes that no longer have a reason source (U2).
  let reasons = readReasons(dir);
  let pruned = false;
  for (const id of Object.keys(reasons)) {
    if (!sourceById.has(id)) {
      delete reasons[id];
      pruned = true;
    }
  }

  const pending = sources.filter((s) => needsWording(s, reasons, { retryFailed }));
  const batches = chunk(pending, 20);
  const price = (config.prices_usd_per_mtok || {})[placeModel] || {};
  const estimate = estimateReasonsCost({ graph, template, batches, price });

  if (dryRun) {
    logger.log(`Reasons (dry run) for "${graph.run.name}":`);
    logger.log(`  Reasons in the graph: ${sources.length} (${byKind.group} group, ${byKind.move} move)`);
    logger.log(`  Still need wording: ${pending.length}`);
    logger.log(`  Estimated cost: about $${estimate.toFixed(2)} (approximate).`);
    return { dryRun: true, total: sources.length, byKind, pending: pending.length, estimate };
  }

  if (pruned) writeJsonAtomic(reasonsPath, reasons);

  const underUpdate = Boolean(budget && budget.updateNumber != null);

  if (!pending.length) {
    writeReasonsMd(reasonsMdPath, graph, sources, reasons);
    logger.log(`Reasons: nothing to word; ${sources.length} reason(s) already current.`);
    return { worded: 0, failed: 0, total: sources.length, pending: 0 };
  }

  // Confirm, only when run on its own (U5: update/consolidate word without asking).
  if (!underUpdate && !yes) {
    logger.log(
      `Reasons for "${graph.run.name}": ${sources.length} reason(s) (${byKind.group} group, ${byKind.move} move), ` +
        `${pending.length} still need wording. Estimated cost about $${estimate.toFixed(2)}; limit $${maxCost}.`
    );
    if (!interactive) {
      logger.log('Not an interactive terminal and --yes was not given; stopping. Nothing was worded.');
      return { stopped: true, reason: 'non-interactive' };
    }
    const answer = await ask();
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      logger.log('Stopped; nothing was worded.');
      return { stopped: true, reason: 'declined' };
    }
  }

  // Now a call will be made: resolve the full provider config (needs the environment).
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const prices = config.prices_usd_per_mtok || {};
  const runModelMax = underUpdate ? budget.maxCostUsd : null;
  const runModelUpdate = underUpdate ? budget.updateNumber : null;

  let worded = 0;
  let failed = 0;
  let spent = 0;
  let stopped = false;

  try {
    for (const batch of batches) {
      // Standalone cap: stop cleanly before a call once this invocation reached its
      // limit (U2: --max-cost works as it does in `qx update`).
      if (!underUpdate && maxCost != null && spent >= maxCost) {
        stopped = true;
        logger.log(`Reasons stopped at its spending limit ($${maxCost}). Re-run "qx reasons" to finish, or raise --max-cost.`);
        break;
      }

      const logged = createRunModel({
        usagePath,
        prices,
        step: 'reasons',
        id: batch[0].id,
        maxCostUsd: runModelMax,
        updateNumber: runModelUpdate,
        now,
        callModelImpl
      });
      // Track this invocation's own spend for the standalone cap.
      const runModel = async (cfg, prompt, opts) => {
        const r = await logged(cfg, prompt, opts);
        spent += costFor(prices, cfg.model, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheWriteTokens, r.usage.cacheReadTokens) || 0;
        return r;
      };

      const results = await wordBatch({ batch, graph, placeProvider, template, runModel, fetchImpl });
      for (const s of batch) {
        const res = results.get(s.id);
        const sourceHash = hashSource(s);
        if (res && res.text) {
          reasons[s.id] = { kind: s.kind, source_hash: sourceHash, text: res.text };
          worded += 1;
        } else {
          reasons[s.id] = { kind: s.kind, source_hash: sourceHash, failed: (res && res.failed) || 'no wording was produced' };
          failed += 1;
        }
      }
      writeJsonAtomic(reasonsPath, reasons);
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(reasonsPath, reasons);
      logger.error(err.message);
      stopped = true;
    } else {
      throw err;
    }
  }

  writeReasonsMd(reasonsMdPath, graph, sources, reasons);
  logger.log(
    `Reasons: worded ${worded}, failed ${failed}${stopped ? ' (stopped at the limit; re-run to finish)' : ''}; ${sources.length} reason(s) total.`
  );
  if (failed > 0) {
    logger.log(`Run "qx reasons ${graph.run && graph.run.name} --retry-failed" to word the ${failed} that failed again.`);
  }
  return { worded, failed, total: sources.length, stopped };
}
