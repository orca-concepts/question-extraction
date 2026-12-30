import { join, dirname } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { hostOf, isValidHost } from './hosts.js';
import { matchTitle } from './merge.js';
import { htmlToText } from '../text.js';
import { abstractFromPaperPage } from '../conferences.js';
import { parseRobots } from '../sites.js';
import { startProgress } from './progress.js';

// Phase V (docs/MISSING_SOURCES.md), step 2: one place that opens pages. Any route
// that found works with a URL but no text hands them here. `openPages` opens each
// one that is not already in the graph, not judged out, and has no text from another
// route, and picks the reader by the address:
//
//   - LessWrong / Alignment Forum: the post's /api/post/<id>, with the header lines
//     before the article dropped.
//   - A conference paper page: `abstractFromPaperPage`.
//   - Anything else: the article text, filling the work's title and date when it has
//     none.
//
// It never opens arXiv, OpenReview forum, PDF or doi.org addresses: those works get
// their abstracts from the arXiv client, Semantic Scholar's batch or OpenAlex. It
// reads robots.txt once per host and obeys it. A page that is a bot check, a login or
// an error page counts as failed, never saved. It saves the first 2,000 characters of
// the text in the cache under `cacheDir` and sets `page_cache` (article or post) or
// `abstract_cache` (conference abstract); menu text is never kept. It prints how many
// pages it will open, and the time that takes, before it starts. A work left out
// because of `limit` is marked `text_skipped: 'limit'`; one that failed,
// `text_skipped: '<reason>'`.

const CAP = 2000;
// LessWrong, conference and other sites all serve ~1 request every 2 s.
const SECONDS_PER_PAGE = 2;

// A filesystem-safe cache key for a work (same shape as the rest of discovery).
function cacheKey(work) {
  const raw = work.arxiv_id || work.doi || work.openreview_id || matchTitle(work.title) || work.url || 'unknown';
  return String(raw).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
}

// Save text under cacheDir/<name> and return `name` (the cache-relative key that
// workFields reads back with readCacheFile).
function saveText(cacheDir, name, text) {
  const path = join(cacheDir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, String(text).slice(0, CAP));
  return name;
}

// The first 2,000 characters of a page's ARTICLE: `htmlToText` keeps the article body
// and drops menus/nav/footer. Null when nothing substantial remains.
export function articleOpening(html) {
  const text = htmlToText(String(html || '')).trim();
  return text.length > 40 ? text.slice(0, CAP) : null;
}

// The text after an "Abstract" heading on a conference/paper page (never the menu
// before it). Null when there is no such heading.
export function abstractAfterHeading(html) {
  const text = htmlToText(String(html || ''));
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^#{0,6}\s*abstract\s*:?\s*$/i.test(t)) {
      const after = lines.slice(i + 1).join('\n').replace(/\n{2,}/g, '\n').trim();
      return after ? after.slice(0, CAP) : null;
    }
    const inline = t.match(/^#{0,6}\s*abstract\s*:\s*(.+)$/i);
    if (inline && inline[1].length > 40) return (inline[1] + '\n' + lines.slice(i + 1).join('\n')).trim().slice(0, CAP);
  }
  return null;
}

// Whether a page's text reads as a bot check, a login wall or an error page rather
// than an article (A3/step 8). A phrase match alone is not enough — a real article may
// mention "captcha" — so it counts as blocked only when the whole page is also short
// (under ~1,000 characters of text), or it carries the markup of a known check.
export function looksBlocked(text) {
  const full = String(text || '');
  const head = full.slice(0, 1500).toLowerCase();
  const markup = /cf-browser-verification|g-recaptcha|challenge-platform|__cf_chl|hcaptcha/i.test(head);
  const phrase = /just a moment|enable javascript and cookies|checking your browser|are you a robot|verify you are human|attention required|access denied|sign in to continue|please (?:log|sign) in to continue|page not found|404 not found/.test(head);
  const short = full.replace(/\s+/g, ' ').trim().length < 1000;
  return markup || (phrase && short);
}

// A LessWrong /api/post response opens with "# Title", a blank line, then a contiguous
// bulleted metadata block ("*   By …", "*   <date>", "*   Tag: …", "*   Post URL …"),
// then the article. Drop the title and that metadata block, keeping the article (A1).
export function stripLessWrongHeader(text) {
  const lines = String(text || '').split('\n');
  let i = 0;
  const blank = () => { while (i < lines.length && !lines[i].trim()) i++; };
  blank();
  if (i < lines.length && /^#{1,6}\s/.test(lines[i])) i++; // the title heading
  blank();
  // The metadata is a run of bullet lines ("*   " / "-   "); an italic article opening
  // like "*Text of post…*" is NOT a bullet (no space after the asterisk), so it stays.
  while (i < lines.length && /^[*-]\s+/.test(lines[i])) i++;
  blank();
  const body = lines.slice(i).join('\n').trim();
  return body || String(text || '').trim();
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

const META_RE = (prop) =>
  new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i');
function metaContent(html, prop) {
  const m = html.match(META_RE(prop)) || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i'));
  return m ? m[1].trim() : null;
}

// The page's own published date (A5): article:published_time / datePublished / a
// <time datetime>. Returns YYYY-MM-DD or null.
export function pageDate(html) {
  const sources = [metaContent(html, 'article:published_time'), metaContent(html, 'datePublished')];
  const jm = /"datePublished"\s*:\s*"([^"]+)"/i.exec(html);
  if (jm) sources.push(jm[1]);
  const tm = /<time[^>]+datetime=["']([^"']+)["']/i.exec(html);
  if (tm) sources.push(tm[1]);
  for (const s of sources) {
    const m = s && /(\d{4}-\d{2}-\d{2})/.exec(s);
    if (m) return m[1];
  }
  return null;
}

// The page's title (A5): og:title, else the first <h1>, else <title> with a trailing
// " | Site Name" dropped.
export function pageTitle(html) {
  const og = metaContent(html, 'og:title');
  if (og && og.length > 3) return decodeEntities(og);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) {
    const t = decodeEntities(h1[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (t.length > 3) return t;
  }
  const tt = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (tt) {
    const t = decodeEntities(tt[1]).replace(/\s+/g, ' ').trim().replace(/\s*[|–—-]\s*[^|–—-]{1,40}$/, '').trim();
    if (t.length > 3) return t;
  }
  return null;
}

function isArxiv(u) { return /(^|\.)arxiv\.org$/.test(hostOf(u) || ''); }
function isOpenReview(u) { return /(^|\.)openreview\.net$/.test(hostOf(u) || ''); }
function isDoi(u) { return /(^|\.)doi\.org$/.test(hostOf(u) || ''); }
function isPdf(u) { return /\.pdf($|[?#])/i.test(String(u || '')); }
// An address we may open as a page: a real host (so a mis-split "transformer-" or a
// scheme-less string is never opened, point 3), and not arXiv, OpenReview, a PDF, or a
// doi.org link.
function openable(u) {
  const h = hostOf(u);
  return Boolean(h) && isValidHost(h) && !isArxiv(u) && !isOpenReview(u) && !isPdf(u) && !isDoi(u);
}
function addressesOf(work) {
  const all = [work.url, ...(work.urls || [])].filter(Boolean);
  return [...new Set(all)];
}

function readerFor(url) {
  const host = hostOf(url) || '';
  if (/lesswrong\.com$|alignmentforum\.org$/.test(host)) return 'lesswrong';
  if (/(^|\.)(neurips|icml|iclr)\.cc$/.test(host) || /\/virtual\//.test(url)) return 'conference';
  return 'article';
}

function lessWrongApiUrl(url) {
  const m = /\/api\/post\/([^/?#]+)/.exec(String(url || '')) || /\/posts\/([A-Za-z0-9]+)/.exec(String(url || ''));
  return m ? `https://www.lesswrong.com/api/post/${m[1]}` : null;
}

// A LessWrong /api/post response lists its date in the header block (a bullet like
// "*   2023-10-05 21:01:39Z"); read it before the header is stripped (step 3).
export function lessWrongHeaderDate(text) {
  const head = String(text || '').split('\n').slice(0, 25).join('\n');
  const m = /(\d{4}-\d{2}-\d{2})(?:[ T]\d{2}:\d{2}:\d{2})?Z?/.exec(head);
  return m ? m[1] : null;
}

// A LessWrong /api/post response opens with "# Title"; read it so a post found by a
// citation (which has no title) is shown by its real title, not left empty (point 4).
export function lessWrongTitle(text) {
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    return m ? m[1].trim() : null; // the first non-blank line is the heading, or there is none
  }
  return null;
}

// Open one address and store the work's text. Returns null on success, else a reason.
async function openOne(work, addr, { requester, cacheDir, robotsAllowed }) {
  const kind = readerFor(addr);

  if (kind === 'lesswrong') {
    const api = lessWrongApiUrl(addr);
    if (!api) return 'not a readable LessWrong post url';
    const res = await requester.getText(api);
    if (res.error) return res.error;
    if (res.notOk) return `HTTP ${res.status}`;
    // A post found through a citation has no date or title — take both from the header
    // before it is stripped (step 3 / point 4).
    if (!work.published) {
      const d = lessWrongHeaderDate(res.text);
      if (d) work.published = d;
    }
    if (!work.title) {
      const tl = lessWrongTitle(res.text);
      if (tl) work.title = tl;
    }
    const text = stripLessWrongHeader(res.text);
    if (looksBlocked(text)) return 'a bot check, login or error page';
    if (!text || text.length < 40) return 'no article text';
    work.page_cache = saveText(cacheDir, `pages/${cacheKey(work)}.txt`, text);
    return null;
  }

  // Conference and generic sites: obey robots.txt first.
  const allowed = await robotsAllowed(addr);
  if (!allowed) return 'robots.txt disallows this page';
  const res = await requester.getText(addr);
  if (res.error) return res.error;
  if (res.notOk) return `HTTP ${res.status}`;
  if (looksBlocked(htmlToText(res.text))) return 'a bot check, login or error page';

  if (kind === 'conference') {
    const ab = abstractFromPaperPage(res.text, abstractAfterHeading);
    if (!ab) return 'no abstract on the page';
    // A NeurIPS/ICML schedule row sometimes has no title — take it from the page (point 4).
    if (!work.title) {
      const t = pageTitle(res.text);
      if (t) work.title = t;
    }
    work.abstract_cache = saveText(cacheDir, `abstracts/${cacheKey(work)}.txt`, ab);
    return null;
  }

  const opening = articleOpening(res.text);
  if (!opening) return 'no article text (menu only)';
  // The page's own title and date replace a link's words and an address guess (step 3).
  const t = pageTitle(res.text);
  if (t) work.title = t;
  const d = pageDate(res.text);
  if (d) work.published = d;
  else if (!work.published) work.no_date = true; // kept, marked (step 3.5)
  work.page_cache = saveText(cacheDir, `pages/${cacheKey(work)}.txt`, opening);
  return null;
}

// The reason an address block could not be opened, for a work with no openable
// address (so the person can look).
function whyUnopenable(addrs) {
  if (addrs.some(isOpenReview)) return 'only an OpenReview forum address (needs a human check); looked up by id instead';
  if (addrs.some(isPdf)) return 'only a PDF address; looked up by DOI/title instead';
  if (addrs.some(isDoi)) return 'only a doi.org address; looked up by DOI/title instead';
  return 'no openable address';
}

export async function openPages(works, { requester, cacheDir, known = null, alreadyHaveText = () => false, limit = Infinity, now = () => Date.now(), logger = console } = {}) {
  // robots.txt, read once per host through the requester and obeyed (A4). LessWrong
  // uses its documented public API, so it is not gated here.
  const robotsByHost = new Map();
  const robotsAllowed = async (url) => {
    const host = hostOf(url);
    if (!host) return false;
    const origin = `https://${host}`;
    if (!robotsByHost.has(host)) {
      const res = await requester.getText(`${origin}/robots.txt`);
      robotsByHost.set(host, parseRobots(res && res.text ? res.text : ''));
    }
    try {
      return robotsByHost.get(host).allowed(new URL(url).pathname);
    } catch {
      return true;
    }
  };

  // Which works to open: a work with an openable address, no text yet, not in the
  // graph, not judged out, not already carrying an arXiv id (those come from the arXiv
  // / Semantic Scholar batch, A2).
  const candidates = [];
  const marked = [];
  for (const w of works) {
    if (w.abstract_cache || w.page_cache) continue;
    if (alreadyHaveText(w)) continue;
    if (w.arxiv_id) continue; // arXiv works never opened here
    if (known && (known.inGraph(w) || known.judgedOut(w))) continue;
    const addrs = addressesOf(w);
    if (!addrs.length) continue;
    const addr = addrs.find(openable);
    if (addr) candidates.push({ w, addr });
    else marked.push(w); // only non-openable addresses
  }
  for (const w of marked) w.text_skipped = whyUnopenable(addressesOf(w));

  const willOpen = Math.min(candidates.length, limit);
  logger.log(`open-pages: opening ${willOpen} of ${candidates.length} page(s) with no text.`);
  // Progress about once a minute (point 3), with how many of how many.
  const prog = startProgress(logger, 'open-pages', willOpen, { now, perItemMs: SECONDS_PER_PAGE * 1000 });

  // Hosts dropped for the rest of the run after two failures in a row (point 3), shared
  // through the requester so every openPages call honours the same list.
  const deadHosts = (requester && requester.deadHosts) || new Set();
  const consecutive = new Map(); // host -> failures in a row this call

  let opened = 0;
  let skippedLimit = 0;
  let failed = 0;
  let skippedDeadHost = 0;
  let done = 0;
  for (let i = 0; i < candidates.length; i++) {
    const { w, addr } = candidates[i];
    if (i >= limit) {
      w.text_skipped = 'limit';
      skippedLimit += 1;
      continue;
    }
    const host = hostOf(addr);
    if (host && deadHosts.has(host)) {
      w.text_skipped = `host skipped (${host} failed twice this run)`;
      skippedDeadHost += 1;
      continue;
    }
    let reason;
    try {
      reason = await openOne(w, addr, { requester, cacheDir, robotsAllowed });
    } catch (err) {
      reason = err.message;
    }
    if (reason) {
      w.text_skipped = reason;
      failed += 1;
      const n = (consecutive.get(host) || 0) + 1;
      consecutive.set(host, n);
      // After two failed pages in a row, skip that host for the rest of the run (point 3).
      if (host && n >= 2 && !deadHosts.has(host)) {
        deadHosts.add(host);
        logger.log(`open-pages: ${host} failed twice in a row; skipping it for the rest of the run.`);
      }
    } else {
      delete w.text_skipped;
      opened += 1;
      consecutive.set(host, 0);
    }
    done += 1;
    prog.tick(done);
  }
  prog.done();
  if (skippedDeadHost) logger.log(`open-pages: skipped ${skippedDeadHost} page(s) on hosts dropped after two failures.`);
  return { opened, skippedLimit, failed, skippedDeadHost, unopenable: marked.length };
}
