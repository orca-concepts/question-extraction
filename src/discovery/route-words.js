import { openAlexSearchTerm } from '../openalex.js';
import { writeRouteCache } from './settings.js';

// Phase V (docs/MISSING_SOURCES.md) route 4: wider words against OpenAlex, with the
// arXiv restriction kept (as the configured search). Uses the OpenAlex client's own
// searchPage, which builds its own URLs. Writes the `words` route cache and returns
// { read, reason }.
export async function runWords(dir, { config, settings, clients, paths, logger }) {
  const works = [];
  if (!clients.openAlexClient) {
    writeRouteCache(dir, 'words', { works }, paths);
    return { read: false, reason: 'OPENALEX_API_KEY not set; route 4 was skipped' };
  }
  const fields = config.search.openalex_fields || [];
  const requiredTerms = config.search.required_terms || [];
  for (const term of settings.extra_words || []) {
    try {
      const { entries } = await openAlexSearchTerm(clients.openAlexClient, { term, from: config.window.from, to: config.window.to, fields, arxivOnly: true });
      for (const e of entries) {
        const text = `${e.title || ''} ${e.abstract || ''}`.toLowerCase();
        if (requiredTerms.length && !requiredTerms.some((t) => text.includes(String(t).toLowerCase()))) continue;
        e.routes = ['words'];
        e.found_by = [{ route: 'words', via: term }];
        works.push(e);
      }
    } catch (err) {
      logger.log(`discover: OpenAlex word "${term}" unavailable (${err.message}).`);
    }
  }
  writeRouteCache(dir, 'words', { works }, paths);
  return { read: true, reason: null };
}
