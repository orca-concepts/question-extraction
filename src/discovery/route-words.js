import { openAlexSearchTerm } from '../openalex.js';
import { unionRouteWorks } from './works.js';
import { writeRouteCache, readRouteCache } from './settings.js';

// Phase V (docs/MISSING_SOURCES.md) route 4: wider words against OpenAlex, with the
// arXiv restriction kept (as the configured search). Uses the OpenAlex client's own
// searchPage, which builds its own URLs. Writes the `words` route cache and returns
// { read, reason }. `read` is honest (point 3): it is true only when at least one word
// was actually answered — not when every word was refused because OpenAlex is used up.
export async function runWords(dir, { config, settings, clients, paths, refresh = false, now = () => new Date(), logger }) {
  const works = [];
  const persist = () => {
    const prev = readRouteCache(dir, 'words', paths);
    writeRouteCache(dir, 'words', { works: unionRouteWorks(prev && prev.works, works, { refresh }), generated: now().toISOString() }, paths);
  };
  if (!clients.openAlexClient) {
    persist();
    return { read: false, reason: 'OPENALEX_API_KEY not set; route 4 was skipped' };
  }
  const fields = config.search.openalex_fields || [];
  const requiredTerms = config.search.required_terms || [];
  const terms = settings.extra_words || [];
  let answered = 0;
  let failed = 0;
  let lastErr = null;
  for (const term of terms) {
    try {
      const { entries } = await openAlexSearchTerm(clients.openAlexClient, { term, from: config.window.from, to: config.window.to, fields, arxivOnly: true });
      answered += 1;
      for (const e of entries) {
        const text = `${e.title || ''} ${e.abstract || ''}`.toLowerCase();
        if (requiredTerms.length && !requiredTerms.some((t) => text.includes(String(t).toLowerCase()))) continue;
        e.routes = ['words'];
        e.found_by = [{ route: 'words', via: term }];
        works.push(e);
      }
    } catch (err) {
      failed += 1;
      lastErr = err;
    }
  }
  // One line for the whole route, not one per word (point 3).
  if (failed) logger.log(`discover: OpenAlex answered ${answered} of ${terms.length} wider word(s); ${failed} refused (${(lastErr && lastErr.message) || 'unavailable'}).`);
  persist();
  if (answered === 0 && terms.length) {
    return { read: false, reason: `no word was answered (OpenAlex ${(lastErr && lastErr.message) || 'unavailable'}); saved results kept` };
  }
  return { read: true, reason: answered < terms.length ? `${terms.length - answered} of ${terms.length} word(s) were not answered this run` : null };
}
