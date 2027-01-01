import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGraph, readPapers, readCodeLinks, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { localDate } from './export-orca.js';
import { QxError } from './errors.js';

// Phase Y3: qx code <run>. Find, in each paper's saved text (cache/<id>.txt), the
// authors' own code repository — without any model — and write code_links.json
// (docs/NEW_FIELDS.md). The exporter reads it (src/export-fields.js, codeUrlFor).

// The three hosts a code link may point at. huggingface.co (models and data) and
// anonymous.4open.science (reviewer copies that disappear) are deliberately left
// out (Y3).
const HOST_RE = /^https?:\/\/(?:www\.)?(github\.com|gitlab\.com|bitbucket\.org)\/([^\/\s#?]+)\/([^\/\s#?]+)/i;

// The words that, near a link, mark it as the paper's own code (Y3). "code" also
// catches "source code" and "code base"; "codebase" and "repository" stand on
// their own.
const OWN_CODE_RE = /\b(?:source\s+code|codebase|code|repository|repo|implementation)\b/i;

// The words that, close before a link, mark it as somebody else's work the paper
// used ("based on the implementation of OpenAI", "extends the codebase from Marks et
// al.", "the default values provided in the code repository", "the dSprites dataset is
// publicly available at"). They win over the words above: a missing link costs a
// reader nothing, a wrong one shows another group's work as this paper's.
const OTHERS_CODE_RE = new RegExp(
  [
    'based (?:up)?on',
    '(?:adapted|modified|borrowed|forked|taken|obtained) from',
    'buil(?:t|ds?|ding) (?:up)?on',
    'extend(?:s|ed|ing)? the',
    'we follow(?:ed)?|following the',
    '(?:official|original|public|existing|open-source) implementation',
    'implementation (?:by|from|provided)',
    '(?:code|codebase|repository|implementation) (?:provided|released) by',
    'codebase from|code from',
    'provided in the (?:code ?base|(?:code |github )?repository)',
    'from the \\S+ (?:github )?repository',
    'dataset is (?:publicly |freely )?available'
  ]
    .map((w) => `\\b(?:${w})\\b`)
    .join('|'),
  'i'
);
// A citation right before the link ("Marks et al. [2024b] 1 1 1 https://…").
const CITED_RE = /\bet al\b.{0,30}$/i;
// How far before a link those words may stand. The saved context is as long, so what
// the rule saw can always be read back from code_links.json.
const OTHERS_WINDOW = 80;

// The version of the ownership rule. A record made under another version is looked at
// again, even when the paper's text is unchanged.
export const CODE_RULE = 2;

function isOthersCode(text, index) {
  const near = text.slice(Math.max(0, index - OTHERS_WINDOW), index).replace(/\s+/g, ' ');
  return OTHERS_CODE_RE.test(near) || CITED_RE.test(near);
}

// How far before a link an ownership word may stand (Y3).
const WINDOW = 110;
// A link in the first 5% of the text counts as the paper's own (Y3).
const HEAD_FRACTION = 0.05;

// Normalise a matched code URL to host/owner/repository: drop anything after the
// repository, a trailing `.git`, and a final dot (Y3). Returns the clean URL, or
// null when the URL is not one of the three hosts with an owner and a repository.
export function normalizeCodeUrl(url) {
  const m = HOST_RE.exec(String(url || ''));
  if (!m) return null;
  const host = m[1].toLowerCase();
  const owner = m[2];
  const repo = m[3].replace(/\.git$/i, '').replace(/\.+$/, '');
  if (!owner || !repo) return null;
  return `https://${host}/${owner}/${repo}`;
}

// The URL tokens in a text, with each one's start index. A token ends at
// whitespace or one of a few closing characters, and trailing punctuation is
// trimmed (a link at the end of a sentence).
function urlTokens(text) {
  const re = /https?:\/\/[^\s)<>\]}"']+/gi;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    let raw = m[0].replace(/[.,;:]+$/, '');
    out.push({ raw, index: m.index });
  }
  return out;
}

// A short plain-text window of the words around a link (up to 80 characters each
// side), for the committed record so the ownership rule can be judged (Y3 report).
function contextAround(text, index, rawLen) {
  const before = text.slice(Math.max(0, index - 80), index);
  const after = text.slice(index + rawLen, index + rawLen + 80);
  return `${before}⟦${text.slice(index, index + rawLen)}⟧${after}`.replace(/\s+/g, ' ').trim();
}

// Find every code link in a paper's text, in order, each with the normalised URL,
// whether it counts as the authors' own code, and the words around it. A pure
// function of the text (Y3). Duplicate normalised URLs are kept (each occurrence
// may carry different context), so the caller decides which to take.
export function findCodeLinks(text) {
  const src = String(text || '');
  const headCutoff = src.length * HEAD_FRACTION;
  const links = [];
  for (const { raw, index } of urlTokens(src)) {
    const url = normalizeCodeUrl(raw);
    if (!url) continue;
    const before = src.slice(Math.max(0, index - WINDOW), index);
    const counts = !isOthersCode(src, index) && (OWN_CODE_RE.test(before) || index < headCutoff);
    links.push({ url, counts, context: contextAround(src, index, raw.length), index });
  }
  return links;
}

// The first link that counts as the authors' own (Y3), or null. Also returns every
// link found, so the report can list what was found and not taken.
export function chooseCodeLink(text) {
  const links = findCodeLinks(text);
  const taken = links.find((l) => l.counts) || null;
  return { taken, links };
}

// A short stable hash of a paper's cached text, so a paper already looked at is not
// looked at again unless its text changed (Y3).
function hashText(text) {
  return createHash('sha1').update(String(text || '')).digest('hex').slice(0, 16);
}

// Check one link exists with a single request, no login. 404/410 -> dead (kept in
// the file, not exported). Any other trouble -> exported and asked again next time
// (`recheck`). Returns { status, dead, recheck }. Network errors count as "other
// trouble". `fetchImpl` is injectable so tests make no real request.
export async function checkExists(url, fetchImpl) {
  const fetcher = fetchImpl || globalThis.fetch;
  try {
    const res = await fetcher(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'question-extraction/0.3 (+https://github.com/orca-concepts/question-extraction)' },
      // A hung connection becomes "other trouble" (exported, asked again) rather than
      // stalling the whole run.
      signal: AbortSignal.timeout(30000)
    });
    const status = res.status;
    if (status === 404 || status === 410) return { status, dead: true, recheck: false };
    if (status >= 200 && status < 400) return { status, dead: false, recheck: false };
    return { status, dead: false, recheck: true }; // other HTTP trouble: export, ask again
  } catch (err) {
    return { status: null, dead: false, recheck: true, error: String((err && err.message) || err) };
  }
}

// The cached-text path for a paper (cache/<id>.txt), or null when it has none.
function cachedTextPath(dir, paper) {
  const { cacheDir } = runPaths(dir);
  const byTextPath = paper.text_path ? join(dir, paper.text_path) : null;
  if (byTextPath && existsSync(byTextPath)) return byTextPath;
  const byId = join(cacheDir, `${paper.id}.txt`);
  return existsSync(byId) ? byId : null;
}

// qx code <run>: scan each paper's cached text for its own code repository, check
// it exists, and write code_links.json. `onlyPaperIds` (an update) restricts the
// scan to those papers. A paper already looked at is skipped unless its text
// changed or its check is pending (Y3). Free — the only network is one existence
// request per newly-found link.
export async function codeRun({ dir, onlyPaperIds = null, fetchImpl, now = () => new Date(), logger = console }) {
  const graph = readGraph(dir);
  const papersState = readPapers(dir);
  const { codeLinks: codeLinksPath } = runPaths(dir);
  const store = readCodeLinks(dir);

  // Papers to consider: those in the graph (placed), optionally restricted to the
  // given ids, matched to their papers.json record for the cached text path.
  const pjById = new Map(papersState.papers.map((p) => [p.id, p]));
  const only = onlyPaperIds ? new Set(onlyPaperIds) : null;
  const graphPaperIds = (graph && graph.papers ? graph.papers : []).map((p) => p.id);
  const ids = only ? graphPaperIds.filter((id) => only.has(id)) : graphPaperIds;

  const day = localDate(now());
  let looked = 0;
  let taken = 0;
  let dead = 0;
  let skipped = 0;
  const notTaken = []; // links found but not taken, for the report
  for (const id of ids) {
    const paper = pjById.get(id) || { id };
    const textPath = cachedTextPath(dir, paper);
    if (!textPath) { skipped += 1; continue; }
    const text = readFileSync(textPath, 'utf8');
    const textHash = hashText(text);
    const prev = store[id];
    // Skip a paper whose text is unchanged, unless its link's check is pending (Y3).
    // A record made under an older ownership rule is looked at again.
    const current = prev && prev.text_hash === textHash && prev.rule === CODE_RULE;
    if (current && !prev.recheck) { skipped += 1; continue; }

    looked += 1;
    const { taken: chosen, links } = chooseCodeLink(text);
    for (const l of links) if (!chosen || l.url !== chosen.url || l.index !== chosen.index) notTaken.push({ id, url: l.url, counts: l.counts, context: l.context });

    const record = { text_hash: textHash, rule: CODE_RULE, checked_on: day };
    if (chosen) {
      // The same link, already checked: no need to ask again only because the rule changed.
      const known = prev && prev.url === chosen.url && !prev.recheck && typeof prev.status === 'number';
      const check = known
        ? { status: prev.status, dead: Boolean(prev.dead), recheck: false }
        : await checkExists(chosen.url, fetchImpl);
      record.url = chosen.url;
      record.context = chosen.context;
      record.status = check.status;
      record.dead = check.dead;
      record.recheck = check.recheck;
      if (check.error) record.error = check.error;
      if (check.dead) dead += 1;
      else taken += 1;
    } else {
      record.url = null; // looked, found nothing that counts
    }
    store[id] = record;
    writeJsonAtomic(codeLinksPath, store);
  }

  logger.log(
    `Code: looked at ${looked} paper(s), ${taken} exported link(s), ${dead} dead (404/410, kept not exported), ` +
      `${skipped} unchanged/skipped. ${notTaken.length} link(s) found but not taken.`
  );
  return { looked, taken, dead, skipped, notTaken };
}
