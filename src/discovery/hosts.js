// Phase V (docs/MISSING_SOURCES.md) V4, route 3: sites. Nobody has to know the
// sites in advance — the reference lists name them. Count, for each web host in
// route 1's reference lists, how many of the graph's papers cite it; a host cited
// by two or more of the graph's papers is a site, and so is any host already in the
// graph. Code and model hosts, publishers, DOI and preprint servers and general
// news are ignored.

// The host of a URL, lower-cased with a leading "www." dropped, or null when the
// URL cannot be parsed.
export function hostOf(url) {
  try {
    const h = new URL(String(url)).hostname.toLowerCase();
    return h.replace(/^www\./, '');
  } catch {
    return null;
  }
}

// Normalize a URL for comparison (item 4): drop the protocol, a leading "www.", a
// trailing slash, "index.html", and any query or anchor. So the same page cited
// three different ways compares equal.
export function normalizeUrl(url) {
  let s = String(url || '').trim();
  s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  s = s.replace(/[?#].*$/, '');
  s = s.replace(/\/index\.html?$/i, '/');
  s = s.replace(/\/+$/, '');
  return s.toLowerCase();
}

// Whether a string is a real host (point 2): it has a dot and a letter ending, so
// "www", "arxiv", "openaipublic", "transformer-" and "{https:" (all from a URL that
// was mis-split in a reference) are rejected.
export function isValidHost(host) {
  if (!host) return false;
  return /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(String(host).toLowerCase());
}

// Whether a host is on the ignore list: an exact match or a subdomain of a listed
// host (so "raw.githubusercontent.com" is covered by "githubusercontent.com").
export function isIgnoredHost(host, ignoreHosts = []) {
  if (!host) return true;
  return ignoreHosts.some((ig) => {
    const g = String(ig).toLowerCase().replace(/^www\./, '');
    return host === g || host.endsWith(`.${g}`);
  });
}

// Count host citations across the graph's papers. `refsByPaper` maps a graph paper
// id to its reference entries ([{ text, urls }]). Returns a Map of host ->
// { papers: Set<paperId>, entries: [{ paperId, text }] }, skipping ignored hosts.
// Each host is counted at most once per citing paper.
export function collectHostCitations(refsByPaper, ignoreHosts = []) {
  const map = new Map();
  for (const [paperId, entries] of Object.entries(refsByPaper || {})) {
    for (const entry of entries || []) {
      const hostsUrls = new Map(); // host -> the URLs on this entry for that host
      for (const u of entry.urls || []) {
        const h = hostOf(u);
        // A mis-split host ("www", "transformer-", "{https:") is not a real address (point 2).
        if (h && isValidHost(h) && !isIgnoredHost(h, ignoreHosts)) {
          if (!hostsUrls.has(h)) hostsUrls.set(h, []);
          hostsUrls.get(h).push(u);
        }
      }
      for (const [h, urls] of hostsUrls) {
        if (!map.has(h)) map.set(h, { papers: new Set(), entries: [] });
        const rec = map.get(h);
        rec.papers.add(paperId);
        // Keep the URLs (item 4), so the completeness check can tell whether the
        // listing covered the pages the graph's papers actually cite.
        rec.entries.push({ paperId, text: entry.text, urls });
      }
    }
  }
  return map;
}

// Classify counted hosts into sites and single-cited hosts (V4). A host is a site
// when two or more of the graph's papers cite it, or it is already a host in the
// graph (`graphHosts`). Hosts cited by exactly one paper (and not already in the
// graph) are returned separately so the report can list them with the citing entry.
export function classifySites(hostMap, { ignoreHosts = [], graphHosts = [] } = {}) {
  const graphSet = new Set(graphHosts.map((h) => String(h).toLowerCase().replace(/^www\./, '')));
  const sites = [];
  const single = [];
  for (const [host, rec] of hostMap) {
    if (isIgnoredHost(host, ignoreHosts)) continue;
    const paperCount = rec.papers.size;
    if (paperCount >= 2 || graphSet.has(host)) {
      sites.push({ host, paper_count: paperCount });
    } else {
      // Cited by exactly one paper: list it with the entry that cites it.
      single.push({ host, paper_count: paperCount, entry: rec.entries[0] || null });
    }
  }
  // Any graph host not cited at all is still a site (it is "already in the graph").
  for (const g of graphSet) {
    if (!hostMap.has(g) && !sites.some((s) => s.host === g)) {
      sites.push({ host: g, paper_count: 0 });
    }
  }
  sites.sort((a, b) => b.paper_count - a.paper_count || a.host.localeCompare(b.host));
  single.sort((a, b) => a.host.localeCompare(b.host));
  return { sites, single };
}
