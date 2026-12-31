import { mergeWorks } from './merge.js';
import { workKeys, resolvePublished, workFields } from './works.js';
import { suggestWords } from './words.js';

// Phase V (docs/MISSING_SOURCES.md) V5/V6: the measurement — the coverage table, the
// held-out-list recall, and the suggested search words.

const ROUTES = ['citations', 'venues', 'sites', 'words'];

// Held-out reference entries + their S2 refs as work records, and the read stats.
export function heldOutWorks(entries, s2refs, listId) {
  const works = [];
  let readable = 0;
  for (const e of entries) {
    const id = (e.arxiv_ids || [])[0] || null;
    const doi = (e.dois || [])[0] || null;
    const hasText = Boolean(id || doi || e.title);
    if (hasText) readable += 1;
    if (!hasText) continue;
    works.push(mkHeldOut({ arxiv_id: id, doi, title: e.title, year: e.year, abstract: e.abstract }, listId));
  }
  for (const r of s2refs || []) {
    if (!r.arxiv_id && !r.doi && !r.title) continue;
    works.push(mkHeldOut({ arxiv_id: r.arxiv_id, doi: r.doi, title: r.title, year: r.year, abstract: r.abstract, published: r.published }, listId));
  }
  return { works: mergeWorks(works), readable, total: entries.length };
}
function mkHeldOut(f, listId) {
  return {
    arxiv_id: f.arxiv_id || null,
    doi: f.doi || null,
    title: f.title || null,
    abstract: f.abstract || null,
    published: f.published || (f.year ? `${f.year}-01-01` : null),
    routes: [],
    found_by: [{ route: 'held_out_list', via: listId }]
  };
}

// The coverage table (step 3): for each route, the topic-passing works, how many have
// text, how many lack it because of a limit, and how many lack it for another reason
// (with the reasons — this last column must be near zero).
export function buildCoverage(works, dir, paths) {
  const out = {};
  for (const route of ROUTES) {
    const list = works.filter((w) => w.status === 'new' && w.topic_pass && (w.routes || []).includes(route));
    const hasText = (w) => {
      const f = workFields(dir, w, paths);
      return f.abstract && f.abstract.length > 40;
    };
    const withText = list.filter(hasText);
    const noLimit = list.filter((w) => !hasText(w) && w.text_skipped === 'limit');
    // Everything else without text goes here — including works nobody tried to open
    // ("never opened"), so the four columns always add up to the total (step 7).
    const noOther = list.filter((w) => !hasText(w) && w.text_skipped !== 'limit');
    out[route] = {
      topic_passing: list.length,
      with_text: withText.length,
      no_text_limit: noLimit.length,
      no_text_other: noOther.length,
      other_reasons: [...new Set(noOther.map((w) => w.text_skipped || 'never opened'))].slice(0, 12)
    };
  }
  return out;
}

// Measure each held-out list against the merged works (E1/E2).
export function measureHeldOut(merged, { windowFrom, heldOutStats }) {
  // Index every work by all its keys — including every title it absorbed when works were
  // merged (alt_titles) — and let a ROUTED work win a shared key over a routeless one, so
  // a held-out paper that was genuinely found is credited even if a routeless duplicate
  // (e.g. the held-out list's own copy) shares its title.
  const byKey = new Map();
  const hasRoute = (w) => (w.routes || []).some((r) => ROUTES.includes(r));
  const setKey = (k, w) => {
    const ex = byKey.get(k);
    if (!ex || (!hasRoute(ex) && hasRoute(w))) byKey.set(k, w);
  };
  for (const w of merged) {
    for (const k of workKeys(w)) setKey(k, w);
    for (const t of w.alt_titles || []) setKey(`title:${t}`, w);
  }

  const lists = [];
  for (const stat of heldOutStats) {
    const inWindow = stat.works.filter((w) => !resolvePublished(w) || resolvePublished(w) >= windowFrom);
    let found = 0;
    const byRoute = Object.fromEntries(ROUTES.map((r) => [r, 0]));
    let topicInWindow = 0;
    let topicFound = 0;
    let inscopeInWindow = 0;
    let inscopeFound = 0;
    let inclGraphInWindow = 0;
    let inclGraphFound = 0;
    const notFound = [];
    for (const w of inWindow) {
      const hit = workKeys(w).map((k) => byKey.get(k)).find(Boolean);
      const routesOfHit = hit ? (hit.routes || []).filter((r) => ROUTES.includes(r)) : [];
      const wasFound = routesOfHit.length > 0;
      if (wasFound) {
        found += 1;
        for (const r of routesOfHit) byRoute[r] += 1;
      } else {
        notFound.push({ title: w.title, arxiv_id: w.arxiv_id, reason: w.title || w.arxiv_id ? null : 'no title or id to match on' });
      }
      if (hit && hit.topic_pass) {
        topicInWindow += 1;
        if (wasFound) topicFound += 1;
      }
      const inScopeNew = hit && hit.screen === 'in_scope';
      const inGraph = hit && hit.status === 'in_graph';
      if (inScopeNew) {
        inscopeInWindow += 1;
        if (wasFound) inscopeFound += 1;
      }
      if (inScopeNew || inGraph) {
        inclGraphInWindow += 1;
        if (wasFound || inGraph) inclGraphFound += 1;
      }
    }
    lists.push({
      id: stat.id,
      references_read: stat.readable,
      references_total: stat.total,
      in_window: inWindow.length,
      found,
      share: inWindow.length ? found / inWindow.length : null,
      by_route: byRoute,
      topic_share: topicInWindow ? topicFound / topicInWindow : null,
      inscope_found: inscopeFound,
      inscope_in_window: inscopeInWindow,
      inscope_share: inscopeInWindow ? inscopeFound / inscopeInWindow : null,
      inscope_incl_graph_found: inclGraphFound,
      inscope_incl_graph_in_window: inclGraphInWindow,
      inscope_incl_graph_share: inclGraphInWindow ? inclGraphFound / inclGraphInWindow : null,
      not_found: notFound
    });
  }
  const totIn = lists.reduce((a, l) => a + l.inscope_in_window, 0);
  const totFound = lists.reduce((a, l) => a + l.inscope_found, 0);
  return { lists, inscope_share: totIn ? totFound / totIn : null, inscope_found: totFound, inscope_in_window: totIn };
}

// Suggested words (V5): from the unseen, topic-passing arXiv papers the routes found.
export function computeSuggestions(dir, works, { config, settings, paths }) {
  const texts = works
    .filter((w) => w.arxiv_id && w.status === 'new' && w.topic_pass && !(w.found_by || []).some((f) => /openalex-no-restriction/.test(f.via || '') || f.route === 'words'))
    .map((w) => {
      const { title, abstract } = workFields(dir, w, paths);
      return `${title} ${abstract}`;
    });
  return suggestWords(texts, { searchTerms: config.search.terms || [], extraWords: settings.extra_words || [] });
}
