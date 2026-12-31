import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './paths.js';
import { writeFileAtomic } from './atomic.js';
import { runPaths } from './runs.js';
import { discoveryPaths, readCandidates, readSites } from './discovery/settings.js';

// Phase V (docs/MISSING_SOURCES.md) V7: rewrite discovery/report.md from the files,
// in plain words, in the spec's order. Both `discover search` and `discover screen`
// call this. No model call.

// A work's primary source label (E6): name the source, not only the route.
function sourceLabel(work) {
  const fb = (work.found_by || [])[0];
  if (!fb) return (work.routes || [])[0] || 'unknown';
  if (fb.route === 'venues') return fb.via && !/openalex/.test(fb.via) ? fb.via : 'OpenAlex (no restriction)';
  if (fb.route === 'sites') {
    if (/lesswrong/i.test(fb.via)) return 'LessWrong / Alignment Forum';
    if (/transformer-circuits/i.test(fb.via)) return 'Transformer Circuits';
    return `site: ${fb.via}`;
  }
  if (fb.route === 'words') return 'arXiv (wider words)';
  if (fb.route === 'citations') return 'arXiv / citations';
  if (fb.route === 'held_out_list') return `held-out list ${fb.via}`;
  return fb.route;
}

function yearOf(work) {
  return work.published ? String(work.published).slice(0, 4) : 'unknown';
}

// A work with no title at all is shown by its address (point 4): its URL, else its arXiv
// id or DOI, so it is never a bare "(untitled)" the reader cannot look up.
function displayName(work) {
  if (work.title) return work.title;
  if (work.url) return work.url;
  if (work.arxiv_id) return `arXiv:${work.arxiv_id}`;
  if (work.doi) return `doi:${work.doi}`;
  return '(untitled — no address)';
}

// The estimated cost of adding the in-scope works, from the first update's cost per
// paper (updates/001/update.json), with and without the notes refresh (V7).
function costEstimate(dir, inScopeCount) {
  const path = join(runPaths(dir).updatesDir, '001', 'update.json');
  if (!existsSync(path)) return null;
  let update;
  try {
    update = readJson(path);
  } catch {
    return null;
  }
  const added = (update.counts && update.counts.added) || (update.chosen_paper_ids || []).length;
  if (!added) return null;
  const byStep = update.cost_by_step || {};
  const total = Object.values(byStep).reduce((a, c) => a + (c || 0), 0);
  const notes = byStep.notes || 0;
  const perPaper = total / added;
  const perPaperNoNotes = (total - notes) / added;
  return { added, perPaper, perPaperNoNotes, withNotes: perPaper * inScopeCount, withoutNotes: perPaperNoNotes * inScopeCount };
}

function pct(x) {
  return x == null ? 'n/a' : `${Math.round(x * 100)}%`;
}

export function writeDiscoveryReport({ dir, config, paths = {} }) {
  const c = readCandidates(dir, paths);
  const sites = readSites(dir, paths);
  const works = c.works || [];
  const newWorks = works.filter((w) => w.status === 'new');
  const inScopeTopic = newWorks.filter((w) => w.topic_pass);
  const screenedIn = newWorks.filter((w) => w.screen === 'in_scope');
  const notScreened = newWorks.filter((w) => w.screen === 'not_screened');
  const m = c.measurement || {};
  const lines = [];

  lines.push('# What the search misses');
  lines.push('');
  // Point 2: a sharp fall in new works against the last report is flagged at the very top
  // — the tell-tale of a route cache that was wiped by a refused service.
  if (c.drop_warning) {
    lines.push(
      `> ⚠ **WARNING: new works fell ${c.drop_warning.drop_pct}%** (from ${c.drop_warning.previous} to ${c.drop_warning.current}) against the last report. ` +
        'A route cache may have been wiped by a refused service; re-run the same command (only `--refresh` starts the routes from scratch).'
    );
    lines.push('');
  }
  // E2: the held-out in-scope recall is the number that matters — at the top.
  if (m.inscope_share != null) {
    lines.push(`**Held-out recall (in scope): ${pct(m.inscope_share)}** — of the in-scope works on the held-out survey lists, the routes found ${m.inscope_found} of ${m.inscope_in_window}.`);
  } else {
    lines.push('**Held-out recall (in scope): n/a** — no held-out list works have been screened yet.');
  }
  lines.push('');
  lines.push(
    `${newWorks.length} work(s) the configured search missed; ${inScopeTopic.length} pass the topic filter; ${screenedIn.length} screened in scope so far. ` +
      (c.chapman ? `Capture–recapture estimate still missed: about ${c.chapman.missedEstimate} (an undercount — the routes are not independent).` : '')
  );
  lines.push('');

  // Venue failures at the top (Section 1): a venue whose list came back empty or far
  // shorter than expected is a failure, not a quiet "not public yet" line lower down.
  const venueFailures = (c.venues || []).filter((v) => !v.absent && (v.failure || (!v.read && !v.incomplete)));
  if (venueFailures.length) {
    lines.push(`## ⚠ Venue failures (${venueFailures.length}) — read nothing, or far less than expected`);
    for (const v of venueFailures) lines.push(`- **${v.venue}**: ${v.reason || 'empty'}${v.listed != null ? ` (listed ${v.listed}, kept ${v.count != null ? v.count : 0})` : ''}`);
    lines.push('');
  }

  // The coverage table (step 3): per route, topic-passing works, with text, without
  // text because of a limit, and without text for another reason (this last near zero).
  if (c.coverage && Object.keys(c.coverage).length) {
    lines.push('## Coverage by route (topic-passing | with text | no text: limit | no text: other)');
    for (const [route, cov] of Object.entries(c.coverage)) {
      lines.push(`- ${route}: ${cov.topic_passing} | ${cov.with_text} | ${cov.no_text_limit} | ${cov.no_text_other}${cov.no_text_other && cov.other_reasons && cov.other_reasons.length ? ` (${cov.other_reasons.join('; ')})` : ''}`);
    }
    lines.push('');
  }

  // Requests sent and read from the cache, by host (step 6, item 2).
  if (Array.isArray(c.request_stats) && c.request_stats.length) {
    lines.push('## Requests, by host (sent / from cache)');
    for (const s of c.request_stats) lines.push(`- ${s.host}: ${s.sent} sent, ${s.cached} from cache`);
    lines.push('');
  }
  if (Array.isArray(c.request_failures) && c.request_failures.length) {
    lines.push('## Request failures');
    for (const f of c.request_failures.slice(0, 50)) lines.push(`- ${f.host}: ${f.url} — ${f.error}`);
    lines.push('');
  }
  // Code repos / model / dataset / shop pages dropped as not works (fix, point 3).
  if (c.not_works_dropped) {
    lines.push(`## Not works (dropped): ${c.not_works_dropped}`);
    lines.push('- Code repositories, model/dataset pages, notebooks and shops are not works for the graph; a work that also had an arXiv id, a DOI or a real article address kept its place without that address.');
    lines.push('');
  }
  // Hosts dropped after two failed page opens in a row (point 3).
  if (Array.isArray(c.dead_hosts) && c.dead_hosts.length) {
    lines.push(`## Hosts skipped after two failures (${c.dead_hosts.length})`);
    for (const h of c.dead_hosts) lines.push(`- ${h} — two page opens failed in a row, so it was left alone for the rest of the run.`);
    lines.push('');
  }

  if (Array.isArray(c.rounds) && c.rounds.length) {
    lines.push('## Rounds');
    for (const r of c.rounds) lines.push(`- Round ${r.round}: ${r.in_scope_screened ?? r.in_scope ?? 0} new work(s) screened in scope.`);
    lines.push('Advice: stop when a round adds fewer than 2% of the in-scope total.');
    lines.push('');
  }

  lines.push('## The missing, by source');
  for (const [src, list] of sortedEntries(groupBy(newWorks, sourceLabel))) lines.push(`- ${src}: ${list.length}`);
  lines.push('');
  lines.push('## The missing, by year');
  for (const [year, list] of [...sortedEntries(groupBy(newWorks, yearOf))].sort((a, b) => String(b[0]).localeCompare(String(a[0])))) lines.push(`- ${year}: ${list.length}`);
  lines.push('');
  if (c.set_aside_counts && Object.keys(c.set_aside_counts).length) {
    lines.push('## Set aside by the topic filter (counts only; kept in the cache)');
    for (const [reason, n] of Object.entries(c.set_aside_counts)) lines.push(`- ${reason}: ${n}`);
    lines.push('');
  }

  lines.push('## Test against the held-out lists');
  if (m.lists && m.lists.length) {
    for (const l of m.lists) {
      lines.push(
        `- **${l.id}**: read ${l.references_read} of ${l.references_total} references; of ${l.in_window} in-window works the routes found ${l.found} (${pct(l.share)}); ` +
          `topic-passing recall ${pct(l.topic_share)}; in-scope recall ${l.inscope_found}/${l.inscope_in_window} (${pct(l.inscope_share)}).`
      );
      const by = l.by_route || {};
      lines.push(`  by route: ${Object.entries(by).map(([r, n]) => `${r} ${n}`).join(', ')}`);
      if (l.not_found && l.not_found.length) {
        lines.push(`  not found by any route (${l.not_found.length}):`);
        for (const nf of l.not_found.slice(0, 50)) lines.push(`  - ${nf.title || nf.arxiv_id || '(untitled)'}${nf.reason ? ` — ${nf.reason}` : ''}`);
      }
    }
  } else {
    lines.push('- No held-out lists were read.');
  }
  lines.push('');
  if (c.overlaps) {
    lines.push('### Route overlaps (topic-passing works)');
    for (const o of c.overlaps) lines.push(`- ${o.a} ∩ ${o.b}: ${o.count}`);
    lines.push('');
  }
  if (c.chapman) {
    lines.push('### Capture–recapture estimate');
    lines.push(`- Route 1 found ${c.chapman.n1}; routes 2–4 found ${c.chapman.n2}; ${c.chapman.m} in both. Chapman total ≈ ${c.chapman.total}; observed ${c.chapman.observed}; ≈ ${c.chapman.missedEstimate} still missed.`);
    lines.push('- The routes are not fully independent, so the true number missed is probably higher.');
    lines.push('');
  }

  if (c.s2_still_missing) {
    lines.push(`**Semantic Scholar still did not answer for ${c.s2_still_missing} work(s)/list(s)** — run the same command again and only those will be asked for.`);
    lines.push('');
  }
  if (c.openalex_exhausted) {
    lines.push(
      `**OpenAlex's daily allowance was used up this run** — ${c.openalex_exhausted.reason}` +
        `${c.openalex_exhausted.reset_at ? ` It comes back at about ${c.openalex_exhausted.reset_at}.` : ''} ` +
        'Re-run the same command once it is back; only the works not yet answered will be asked for.'
    );
    lines.push('');
  }
  if (c.abstract_fill) {
    const f = c.abstract_fill;
    lines.push('### Abstracts filled in');
    lines.push(
      `- Of ${f.new_works} new work(s), ${f.needed} needed an abstract; asked arXiv ${f.arxiv_asked}, Semantic Scholar batch ${f.s2_asked} + by title ${f.s2_title_asked || 0}, ` +
        `OpenAlex by DOI ${f.openalex_doi_asked}, OpenAlex by title ${f.openalex_title_asked}` +
        `${f.openalex_title_left ? `; ${f.openalex_title_left} title search(es) left for the next run` : ''}.`
    );
    lines.push('');
  }
  if (c.route1 && Array.isArray(c.route1.shared_lists) && c.route1.shared_lists.length) {
    lines.push(`### Shared bibliographies not counted for hosts (${c.route1.shared_lists.length})`);
    lines.push(`- ${c.route1.shared_lists.join(', ')} — no \`<d-cite>\` in the page, so the whole shared file was kept as candidates but not counted toward sites, cites_count, or the 15 most-cited older works.`);
    lines.push('');
  }
  const fc = c.route1 && c.route1.forward_coverage;
  if (fc && fc.s2_seeds != null) {
    lines.push('### Forward-citation sources');
    lines.push(`- Of ${fc.s2_seeds} seed(s): Semantic Scholar answered ${fc.s2_answered}; OpenAlex answered ${fc.openalex_answered || 0}; ${fc.neither || 0} answered by neither; ${fc.incomplete || 0} came back incomplete (a later page failed).`);
    lines.push('');
  }
  const ts = c.route1 && c.route1.title_seeds;
  if (ts && (ts.found || ts.not_found)) {
    lines.push('### Non-arXiv articles seeded by title (step 3)');
    lines.push(`- Found ${((ts.found) || []).length}; not found ${((ts.not_found) || []).length}.`);
    for (const f of (ts.found || []).slice(0, 40)) lines.push(`  - found: "${f.title}"${f.arxiv_id ? ` (arXiv:${f.arxiv_id})` : f.doi ? ` (doi:${f.doi})` : ''}`);
    for (const f of (ts.not_found || []).slice(0, 40)) lines.push(`  - not found: "${f.title}"`);
    lines.push('');
  }
  if (c.route1 && Array.isArray(c.route1.incomplete) && c.route1.incomplete.length) {
    lines.push(`### Reference lists that came back incomplete (${c.route1.incomplete.length})`);
    for (const id of c.route1.incomplete.slice(0, 30)) lines.push(`- ${id}`);
    lines.push('');
  }

  lines.push('## Sites');
  for (const s of sites.sites || []) {
    lines.push(`- ${s.host}: cited by ${s.papers_citing} graph paper(s); listed by ${s.listed_by || 'n/a'}; ${s.pages_found || 0} page(s).${s.incomplete ? ' **incomplete**' : ''}${s.reason ? ` (${s.reason})` : ''}`);
    // Every LessWrong tag and search used, with the count the page gives, the number
    // read, and which ended early (step 9).
    for (const l of s.lists || []) {
      const note = l.error ? `error: ${l.error}` : l.skipped ? `skipped (${l.skipped})` : `read ${l.read}${l.total != null ? ' of ' + l.total : ''}${l.short ? ' — ended early' : ''}${l.cited_by ? `, from ${l.cited_by} cited post(s)` : ''}`;
      lines.push(`  - ${l.source}: ${note}`);
    }
  }
  const byHand = (sites.sites || []).filter((s) => s.listed_by === 'by_hand');
  if (byHand.length) {
    lines.push('');
    lines.push('### Sites to list by hand');
    for (const s of byHand) lines.push(`- ${s.host} — ${s.reason || 'could not be read'}`);
  }
  if (sites.single_cited && sites.single_cited.length) {
    lines.push('');
    lines.push(`### Hosts cited by only one paper (${sites.single_cited.length}), for a person to look through`);
    for (const s of sites.single_cited.slice(0, 100)) lines.push(`- ${s.host}${s.entry ? ` — cited by ${s.entry.paperId}: ${truncate(s.entry.text, 120)}` : ''}`);
  }
  lines.push('');

  lines.push('## Venues that could not be read (or were incomplete)');
  const unread = (c.venues || []).filter((v) => (!v.read || v.incomplete) && !v.absent);
  if (unread.length) for (const v of unread) lines.push(`- ${v.venue} — ${v.incomplete ? 'incomplete: ' : ''}${v.reason || 'not read'}`);
  else lines.push('- None; every configured venue was read in full.');
  const absent = (c.venues || []).filter((v) => v.absent);
  if (absent.length) {
    lines.push('');
    lines.push(`### Taken out — not on the ACL Anthology (did not take place) (${absent.length})`);
    for (const v of absent) lines.push(`- ${v.venue}`);
  }
  if (c.openalex_no_restriction && c.openalex_no_restriction.reason) lines.push(`- OpenAlex (no restriction): ${c.openalex_no_restriction.reason}`);
  if (c.route4 && c.route4.reason) lines.push(`- Route 4 (wider words): ${c.route4.reason}`);
  lines.push('');

  lines.push('## In-scope works (after screening)');
  if (screenedIn.length) {
    for (const [src, list] of sortedEntries(groupBy(screenedIn, sourceLabel))) {
      lines.push(`### ${src}`);
      for (const w of [...list].sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')))) {
        lines.push(`- **${displayName(w)}** (${w.published || 'date unknown'}) — ${w.url || w.arxiv_id || w.doi || ''}`);
        lines.push(`  routes: ${(w.routes || []).join(', ') || 'none'}${w.held_out_only ? ' [from a held-out list]' : ''}; screened in scope because: ${w.screen_reason || '(no reason recorded)'}`);
      }
    }
  } else {
    lines.push('- None yet (run "qx discover screen").');
  }
  const titleOnly = screenedIn.filter((w) => w.screened_on === 'title');
  if (titleOnly.length) {
    lines.push('');
    lines.push(`### In scope, judged on the title alone (no abstract from any service) — ${titleOnly.length}`);
    for (const w of titleOnly.slice(0, 50)) lines.push(`- ${displayName(w)}${w.doi ? ` (doi:${w.doi})` : ''}`);
  }
  if (notScreened.length) {
    lines.push('');
    lines.push(`### Not screened — ${notScreened.length}`);
    // One line per reason, with a few examples, so a wrong rule can be seen by reading.
    const byReason = new Map();
    for (const w of notScreened) {
      const reason = w.screen_reason || 'no abstract or page text';
      if (!byReason.has(reason)) byReason.set(reason, []);
      byReason.get(reason).push(w);
    }
    for (const [reason, list] of byReason) {
      lines.push(`- **${list.length}**: ${reason}`);
      const step = Math.max(1, Math.floor(list.length / 15));
      for (const w of list.filter((_, i) => i % step === 0).slice(0, 15)) lines.push(`  - ${displayName(w)}`);
    }
  }
  lines.push('');

  lines.push('## Estimated cost of adding the in-scope works');
  const target = screenedIn.length || inScopeTopic.length;
  const est = costEstimate(dir, target);
  if (est) {
    lines.push(
      `Using the first update's cost per paper ($${est.perPaper.toFixed(4)} with the notes refresh, $${est.perPaperNoNotes.toFixed(4)} without), ` +
        `adding ${target} work(s) would cost about $${est.withNotes.toFixed(2)} with the notes refresh, or $${est.withoutNotes.toFixed(2)} without.`
    );
  } else {
    lines.push('- The first update (updates/001/update.json) is not available, so no per-paper estimate could be made.');
  }
  lines.push('');

  const dups = works.filter((w) => w.possible_duplicate && w.possible_duplicate.length);
  lines.push('## Possible duplicates');
  if (dups.length) {
    for (const w of dups.slice(0, 100)) for (const d of w.possible_duplicate) lines.push(`- "${truncate(w.title, 80)}" ~ "${truncate(d.title, 80)}" (overlap ${d.overlap}${d.in_graph ? ', already in the graph' : ''})`);
  } else {
    lines.push('- None detected.');
  }
  lines.push('');

  lines.push('## Suggested search words');
  const sug = c.suggestions || { unigrams: [], bigrams: [] };
  if ((sug.unigrams && sug.unigrams.length) || (sug.bigrams && sug.bigrams.length)) {
    lines.push('Words and two-word phrases common in the unseen in-scope arXiv papers that no search term covers (suggestions only):');
    for (const u of (sug.bigrams || []).slice(0, 20)) lines.push(`- "${u.phrase}" (${u.count})`);
    for (const u of (sug.unigrams || []).slice(0, 20)) lines.push(`- ${u.word} (${u.count})`);
  } else {
    lines.push('- None suggested.');
  }
  lines.push('');

  lines.push('---');
  lines.push('Forward and backward citation data from [Semantic Scholar](https://www.semanticscholar.org/product/api).');
  lines.push('');

  writeFileAtomic(discoveryPaths(dir, paths).report, lines.join('\n'));
  return discoveryPaths(dir, paths).report;
}

function groupBy(list, keyFn) {
  const m = new Map();
  for (const x of list) {
    const k = keyFn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}
function sortedEntries(map) {
  return [...map.entries()].sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])));
}
function truncate(s, n) {
  const t = String(s || '');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
