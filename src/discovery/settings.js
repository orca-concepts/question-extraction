import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { readJson } from '../paths.js';
import { writeJsonAtomic } from '../atomic.js';

// Phase V (docs/MISSING_SOURCES.md) V1: the files that sit beside a run for the
// `qx discover` step. Everything here is committed EXCEPT the cache, which holds
// raw responses, reference lists, abstracts and page openings. Abstracts and page
// text go only into the cache, never into a committed file, because the repository
// is public.
export function discoveryPaths(dir, opts = {}) {
  const base = opts.outDir || join(dir, 'discovery');
  const cache = opts.cacheDir || join(dir, 'cache', 'discovery');
  return {
    dir: base,
    cache,
    settings: join(base, 'settings.json'),
    candidates: join(base, 'candidates.json'),
    sites: join(base, 'sites.json'),
    byHand: join(base, 'by-hand.json'),
    usage: join(base, 'usage.jsonl'),
    report: join(base, 'report.md'),
    // Screening verdicts, committed and keyed by every id/title of a work, so a paid
    // screening is never repeated even when a work's record is merged or gains an id
    // (V, D1).
    screened: join(base, 'screened.json'),
    // Per-route progress markers inside the cache, so a rerun repeats no finished
    // request unless --refresh is given.
    progress: join(cache, 'progress.json')
  };
}

// The cache file holding one route's raw work records (D2). The committed list is
// always re-assembled from every route's cache, so a `--only` rerun or an
// interrupted route never loses the others' results.
export function routeCachePath(dir, route, opts = {}) {
  return join(discoveryPaths(dir, opts).cache, 'routes', `${route}.json`);
}
export function readRouteCache(dir, route, opts = {}) {
  const path = routeCachePath(dir, route, opts);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(parsed.works) ? parsed : { works: [], meta: {} };
  } catch {
    return null;
  }
}
export function writeRouteCache(dir, route, value, opts = {}) {
  const path = routeCachePath(dir, route, opts);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}

// Screening verdicts (committed; D1), keyed by every id and normalized title of a
// work. `{ "<key>": { in_scope, reason } }`.
export function readScreened(dir, opts = {}) {
  const { screened } = discoveryPaths(dir, opts);
  return existsSync(screened) ? readJson(screened) : {};
}
export function writeScreened(dir, value, opts = {}) {
  const { screened, dir: base } = discoveryPaths(dir, opts);
  mkdirSync(base, { recursive: true });
  writeJsonAtomic(screened, value);
}

// Set-aside works stay in the cache (D5); only their counts, by reason, are
// committed to candidates.json.
export function readSetAside(dir, opts = {}) {
  const path = join(discoveryPaths(dir, opts).cache, 'set-aside.json');
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(parsed.works) ? parsed.works : [];
  } catch {
    return [];
  }
}
export function writeSetAside(dir, works, opts = {}) {
  const path = join(discoveryPaths(dir, opts).cache, 'set-aside.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ works }, null, 2));
}

// The structure-check files (V8): report.md and result.json are committed; work/
// is a scratch run folder and is git-ignored.
export function structureCheckPaths(dir) {
  const base = join(dir, 'structure-check');
  return {
    dir: base,
    report: join(base, 'report.md'),
    result: join(base, 'result.json'),
    work: join(base, 'work')
  };
}

// The default extra words of V5: wider phrases the configured search does not use.
export const DEFAULT_EXTRA_WORDS = [
  'automated interpretability',
  'feature descriptions',
  'dictionary learning',
  'feature circuits',
  'circuit tracing',
  'attribution graph',
  'polysemantic',
  'monosemantic',
  'linear representation hypothesis',
  'concept manifold',
  'natural language autoencoder',
  'replacement model'
];

// The default held-out lists of V6: survey reference lists kept aside to measure
// what is still missing. By arXiv id.
export const DEFAULT_HELD_OUT_LISTS = ['2610.20139', '2503.05613', '2510.01048', '2604.16042'];

// The default venues of V3. `source` says how the list is fetched; `years` the
// calendar years (TMLR and the ACL venues run "from 2025", encoded as a from year).
export const DEFAULT_VENUES = [
  { id: 'NeurIPS', source: 'openreview', years: [2025, 2026], virtual_host: 'neurips.cc' },
  { id: 'NeurIPS Datasets and Benchmarks', source: 'openreview', years: [2025, 2026], openreview_track: 'Datasets_and_Benchmarks_Track', virtual_host: 'neurips.cc' },
  { id: 'ICLR', source: 'openreview', years: [2025, 2026], virtual_host: 'iclr.cc' },
  { id: 'ICML', source: 'openreview', years: [2025, 2026], virtual_host: 'icml.cc' },
  { id: 'ICML Position', source: 'openreview', years: [2025, 2026], openreview_track: 'Position_Paper_Track', virtual_host: 'icml.cc' },
  { id: 'COLM', source: 'openreview', years: [2026], virtual_host: 'colm.cc' },
  // COLM's accepted-paper lists, since OpenReview refuses the group and 2025 has no
  // virtual site (Section 1): colmweb.org for 2025, colm.cc for 2026.
  {
    id: 'COLM',
    source: 'accepted_list',
    lists: [
      { year: 2025, url: 'https://colmweb.org/2025/AcceptedPapers.html' },
      { year: 2026, url: 'https://colm.cc/Conferences/2026/AcceptedPapers' }
    ]
  },
  // TMLR from jmlr.org (one long page with title, authors and month), not OpenReview.
  { id: 'TMLR', source: 'tmlr', url: 'https://jmlr.org/tmlr/papers/', from_year: 2025 },
  { id: 'ACL', source: 'acl', from_year: 2025 },
  { id: 'EMNLP', source: 'acl', from_year: 2025 },
  { id: 'NAACL', source: 'acl', from_year: 2025 },
  { id: 'EACL', source: 'acl', from_year: 2025 },
  { id: 'TACL', source: 'acl', from_year: 2025 },
  { id: 'BlackboxNLP', source: 'acl', from_year: 2025 },
  // The Mechanistic Interpretability Workshop's own pages (abstracts on the page, so no
  // paper is opened one by one). NeurIPS 2025 was until now a by-hand entry.
  {
    id: 'NeurIPS 2025 MI Workshop',
    source: 'mechinterp_workshop',
    label: 'NeurIPS 2025 Mechanistic Interpretability Workshop',
    pages: ['https://mechinterpworkshop.com/neurips2025/posters-1/', 'https://mechinterpworkshop.com/neurips2025/posters-2/']
  },
  {
    id: 'ICML 2026 MI Workshop',
    source: 'mechinterp_workshop',
    label: 'ICML 2026 Mechanistic Interpretability Workshop',
    pages: ['https://mechinterpworkshop.com/posters/']
  },
  // Computer-vision conferences (CVPR/ICCV/WACV): sparse autoencoders for vision models
  // are often published here. openaccess.thecvf.com refuses the tool's User-Agent, so it
  // is left alone; these come through Semantic Scholar's bulk search instead (not a full
  // list). The venue names are Semantic Scholar's; the live probe was refused with 429,
  // so they are taken from its documented `venue` field.
  { id: 'CVF', source: 's2_bulk', venues: ['CVPR', 'ICCV', 'WACV'], from_year: 2025 }
];

// The explicit list of sites to read (Section 2): reviewed from `qx discover sites`.
// When set, only these hosts are listed as sites; all others stay "cited but not read".
export const DEFAULT_READ_SITES = [
  'transformer-circuits.pub', 'lesswrong.com', 'alignmentforum.org',
  'anthropic.com', 'alignment.anthropic.com', 'openai.com', 'alignment.openai.com', 'deepmind.google',
  'transluce.org', 'goodfire.ai', 'goodfire.com', 'blog.eleuther.ai', 'neelnanda.io', 'livgorton.com',
  'tilderesearch.com', 'apolloresearch.ai', 'peterlai.github.io',
  'belief-updates.pub', 'interp.open-moss.com', 'baulab.info', 'bilalchughtai.co.uk', 'kolaayonrinde.com',
  'mattkrzus.com', 'nsaphra.net', 'fbarez.github.io', 'jakeward.page', 'leonardbereska.github.io',
  'edwardf8.github.io', 'timaeus.co', 'confirmlabs.org'
];

// For a conference's full accepted-paper list, keep only titles containing one of
// these (whole words or stems) before fetching abstracts (V3, C2). An
// interpretability workshop keeps every paper regardless.
export const DEFAULT_VENUE_TITLE_KEYWORDS = [
  'interpretab',
  'mechanistic',
  'sparse autoencoder',
  'SAE',
  'superposition',
  'monosemantic',
  'polysemantic',
  'transcoder',
  'crosscoder',
  'dictionary',
  'feature',
  'circuit',
  'neuron',
  'concept',
  'latent',
  'disentangl',
  'activation',
  'steering',
  'probing',
  'decompos'
];

// Hosts to ignore when counting what the graph's papers cite (V4): code and model
// hosts, publishers, DOI and preprint servers, and general news. A host matches by
// suffix, so "www.github.com" and "raw.githubusercontent.com" are both covered.
export const DEFAULT_IGNORE_HOSTS = [
  // code and model hosts
  'github.com',
  'githubusercontent.com',
  'gitlab.com',
  'huggingface.co',
  'kaggle.com',
  'colab.research.google.com',
  'wandb.ai',
  'zenodo.org',
  'figshare.com',
  'osf.io',
  'pypi.org',
  // DOI and preprint servers
  'doi.org',
  'dx.doi.org',
  'arxiv.org',
  'biorxiv.org',
  'medrxiv.org',
  'ssrn.com',
  'preprints.org',
  'researchgate.net',
  'semanticscholar.org',
  'openreview.net',
  // publishers
  'openalex.org',
  'aclanthology.org',
  'proceedings.mlr.press',
  'proceedings.neurips.cc',
  'papers.nips.cc',
  'dl.acm.org',
  'acm.org',
  'ieee.org',
  'ieeexplore.ieee.org',
  'springer.com',
  'link.springer.com',
  'sciencedirect.com',
  'elsevier.com',
  'wiley.com',
  'nature.com',
  'science.org',
  'pnas.org',
  'jmlr.org',
  'mlr.press',
  'tandfonline.com',
  'mdpi.com',
  'frontiersin.org',
  'plos.org',
  'cambridge.org',
  'oup.com',
  'jstor.org',
  'ncbi.nlm.nih.gov',
  'pubmed.ncbi.nlm.nih.gov',
  'nist.gov',
  'mathoverflow.net',
  // general news and reference
  'wikipedia.org',
  'en.wikipedia.org',
  'medium.com',
  'youtube.com',
  'youtu.be',
  'twitter.com',
  'x.com',
  'reddit.com',
  'nytimes.com',
  'theguardian.com',
  'bbc.com',
  'wired.com',
  'techcrunch.com',
  'vox.com',
  'substack.com',
  'google.com',
  'docs.google.com',
  'drive.google.com',
  'slideshare.net'
];

// Hosts whose pages are not works for the graph (fix, point 3): code repositories, model
// and dataset pages, notebooks and shops. Such an address is not a candidate and is never
// opened; a work that ALSO has an arXiv id, a DOI or a real article address keeps its
// place, only without that address. Matched by host suffix, like ignore_hosts.
export const DEFAULT_NOT_WORKS = [
  'github.com',
  'gitlab.com',
  'huggingface.co',
  'kaggle.com',
  'colab.research.google.com',
  'pypi.org',
  'wandb.ai',
  'zenodo.org',
  'docs.google.com',
  'youtube.com',
  'youtu.be',
  'x.com',
  'twitter.com',
  'linkedin.com'
];

// The fixed extra topic words of V6, added on top of the search terms and the V5
// words when the topic-word list is built.
export const DEFAULT_FIXED_TOPIC_WORDS = [
  'sparse autoencoder',
  'SAE',
  'interpretab',
  'superposition',
  'steering vector'
];

// The default topic-word list (V6): the run's search terms, the V5 words, and the
// fixed extras, de-duplicated case-insensitively while keeping the first spelling.
export function defaultTopicWords(config, extraWords = DEFAULT_EXTRA_WORDS) {
  const terms = (config && config.search && config.search.terms) || [];
  const all = [...terms, ...extraWords, ...DEFAULT_FIXED_TOPIC_WORDS];
  const seen = new Set();
  const out = [];
  for (const w of all) {
    const k = String(w).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out;
}

// Build the default settings for a run from its config (V1/V3/V5/V6).
export function defaultSettings(config) {
  return {
    extra_words: [...DEFAULT_EXTRA_WORDS],
    venues: DEFAULT_VENUES.map((v) => ({ ...v })),
    venue_title_keywords: [...DEFAULT_VENUE_TITLE_KEYWORDS],
    held_out_lists: [...DEFAULT_HELD_OUT_LISTS],
    topic_words: defaultTopicWords(config),
    ignore_hosts: [...DEFAULT_IGNORE_HOSTS],
    not_works: [...DEFAULT_NOT_WORKS],
    read_sites: [...DEFAULT_READ_SITES],
    // Hosts the developer does not want listed as a site (V, point 3). Unlike
    // ignore_hosts, a skipped host's cited pages still stay candidates (from route 1).
    skip_hosts: [],
    // LessWrong tags to page through (route 3); the graph's cited tags are added at
    // run time.
    lesswrong_tags: ['sparse-autoencoders-saes', 'interpretability-ml-and-ai'],
    // LessWrong searches to page through as well (V4, step 4). The cited-post tags are
    // added at run time.
    lesswrong_searches: [
      'sparse autoencoder',
      'transcoder',
      'crosscoder',
      'superposition',
      'parameter decomposition',
      'monosemantic',
      'mechanistic interpretability'
    ],
    // Route 1 forwards (V2): how many pre-window works (that pass the topic filter)
    // the graph cites most often to also gather citing papers for.
    top_cited_before_window: 15
  };
}

// Read discovery/settings.json, writing it with defaults the first time (V1). The
// settings can then be edited by hand. `config` supplies the defaults' seeds.
export function readOrInitSettings(dir, config) {
  const { settings, dir: base } = discoveryPaths(dir);
  if (existsSync(settings)) return readJson(settings);
  mkdirSync(base, { recursive: true });
  const value = defaultSettings(config);
  writeJsonAtomic(settings, value);
  return value;
}

// Read discovery/settings.json if present, else return defaults WITHOUT writing
// (for read-only commands such as `report`).
export function readSettings(dir, config) {
  const { settings } = discoveryPaths(dir);
  return existsSync(settings) ? readJson(settings) : defaultSettings(config);
}

// Read a committed discovery JSON file, or a default when it is absent.
function readOr(path, fallback) {
  return existsSync(path) ? readJson(path) : fallback;
}

export function readCandidates(dir, opts = {}) {
  return readOr(discoveryPaths(dir, opts).candidates, { works: [] });
}
export function writeCandidates(dir, value, opts = {}) {
  const { candidates, dir: base } = discoveryPaths(dir, opts);
  mkdirSync(base, { recursive: true });
  writeJsonAtomic(candidates, value);
}
export function readSites(dir, opts = {}) {
  return readOr(discoveryPaths(dir, opts).sites, { sites: [], single_cited: [] });
}
export function writeSites(dir, value, opts = {}) {
  const { sites, dir: base } = discoveryPaths(dir, opts);
  mkdirSync(base, { recursive: true });
  writeJsonAtomic(sites, value);
}
// Entries the developer adds by hand for a site that could not be read (V4). Each
// has title, url, published, authors, venue. Always read from the real discovery
// folder (the developer never edits a small run's copy).
export function readByHand(dir) {
  const v = readOr(discoveryPaths(dir).byHand, []);
  return Array.isArray(v) ? v : v.entries || [];
}

// Per-route progress markers (in the git-ignored cache), so a rerun repeats no
// finished request unless --refresh is given.
export function readProgress(dir) {
  return readOr(discoveryPaths(dir).progress, {});
}
export function writeProgress(dir, value) {
  const { progress, cache } = discoveryPaths(dir);
  mkdirSync(cache, { recursive: true });
  writeJsonAtomic(progress, value);
}

// Write a raw response / reference list / abstract / page opening into the cache
// (never committed). `name` is a filesystem-safe key; returns the repo-relative
// path recorded on records that reference it.
export function writeCacheFile(dir, name, data, opts = {}) {
  const { cache } = discoveryPaths(dir, opts);
  const path = join(cache, name);
  mkdirSync(dirname(path), { recursive: true }); // name may contain subdirs (refs/, abstracts/)
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return relative(dir, path).split('\\').join('/');
}

export function readCacheFile(dir, name, opts = {}) {
  const { cache } = discoveryPaths(dir, opts);
  const path = join(cache, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function cacheFileExists(dir, name, opts = {}) {
  const { cache } = discoveryPaths(dir, opts);
  return existsSync(join(cache, name));
}

// Read every cached reference list (cache/discovery/refs/<paperId>.json) written by
// route 1's backwards pass, as { paperId: entries }. Empty when none cached.
export function readAllRefCaches(dir, opts = {}) {
  const { cache } = discoveryPaths(dir, opts);
  const refsDir = join(cache, 'refs');
  if (!existsSync(refsDir)) return {};
  const out = {};
  for (const name of readdirSync(refsDir)) {
    if (!name.endsWith('.json')) continue;
    const paperId = name.slice(0, -'.json'.length);
    try {
      const parsed = JSON.parse(readFileSync(join(refsDir, name), 'utf8'));
      out[paperId] = parsed.entries || [];
    } catch {
      /* skip unreadable cache */
    }
  }
  return out;
}
