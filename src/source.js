import { readConfig, readGraph, readPapers, runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { getRunProviderConfig } from './provider.js';
import { createRunModel, BudgetReachedError } from './usage.js';
import { runWithRetry } from './run.js';
import { loadPromptByName, fillPlaceholders } from './prompts.js';
import { validateNamed } from './validate.js';
import { childrenOf, isGap } from './graph.js';
import { buildGoalContext } from './gaps.js';
import { buildSearchClient, searchOneTerm, newPaperRecord, passesRequiredTerms } from './corpus.js';
import { QxError } from './errors.js';

// qx source: for each goal below the fan-out minimum with no stated gaps, ask the
// place model for up to three search queries, run them through the configured
// search source (same subject filter and pre-filter as corpus search), and add
// new candidates with `found_by: <open id>`. Capped at `max_sourcing_searches`.
export async function sourceRun({
  dir,
  env = process.env,
  fetchImpl,
  client,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  const config = readConfig(dir);
  const graph = readGraph(dir);
  if (!graph) throw new QxError('This run has no graph.json yet. Run "qx seed" and "qx place" first.');
  const { papers: papersPath, usage: usagePath } = runPaths(dir);
  const state = readPapers(dir);
  const placeProvider = getRunProviderConfig(env, config.models.place);
  const source = config.search.source;
  const fields = config.search.openalex_fields || [];
  const requiredTerms = config.search.required_terms || [];
  const maxSearches = config.budgets.max_sourcing_searches;
  const band = graph.run.shape;
  const { text: template } = loadPromptByName('source-queries');

  const searchClient = buildSearchClient(source, { client, fetchImpl, env, now, logger });

  // Goals below the fan-out minimum with no stated gap already there.
  const underfilled = graph.nodes.filter((n) => {
    if (n.status !== 'active' || n.kind !== 'open' || isGap(graph, n)) return false;
    const kids = childrenOf(graph, n.id);
    const hasStatedGap = kids.some((k) => k.kind === 'open' && k.origin === 'stated_in_paper');
    return kids.length < band.fan_out_min && !hasStatedGap;
  });

  const known = new Set(state.papers.map((p) => p.id));
  let searches = 0;
  let added = 0;
  let preFiltered = 0;
  try {
    for (const goal of underfilled) {
      if (searches >= maxSearches) break;
      const prompt = fillPlaceholders(template, { SOURCE: source, CONTEXT: buildGoalContext(graph, goal) });
      const runModel = createRunModel({
        usagePath,
        prices: config.prices_usd_per_mtok,
        step: 'source',
        id: goal.id,
        maxCostUsd: config.budgets.max_cost_usd,
        now,
        callModelImpl
      });
      const result = await runWithRetry({
        config: placeProvider,
        basePrompt: prompt,
        mergeFields: (parsed) => parsed,
        validate: (record) => validateNamed(record, 'source'),
        fetchImpl,
        callModelImpl: runModel
      });
      if (!result.ok) {
        logger.error(`Source-query call for ${goal.id} failed after retry: ${result.errors.join('; ')}`);
        continue;
      }
      const queries = (result.record.queries || []).slice(0, 3);
      for (const q of queries) {
        if (searches >= maxSearches) break;
        searches += 1;
        // Keyword search: the model writes multi-word queries, which rarely
        // match as an exact phrase. (phrase search is for the config's terms.)
        const res = await searchOneTerm(source, searchClient, {
          term: q,
          categories: config.search.categories,
          from: config.window.from,
          to: config.window.to,
          fields,
          mode: 'keyword'
        });
        let newHere = 0;
        let preFilteredHere = 0;
        for (const entry of res.entries) {
          const record = newPaperRecord(entry);
          if (known.has(record.id)) continue;
          if (entry.published && (entry.published < config.window.from || entry.published > config.window.to)) continue;
          record.found_by_term = q;
          record.found_by = goal.id;
          if (!passesRequiredTerms(record, requiredTerms)) {
            record.screen = 'out_of_scope';
            record.screen_reason = 'Automatic pre-filter: no machine-learning terms in title or abstract';
            preFilteredHere += 1;
          }
          state.papers.push(record);
          known.add(record.id);
          newHere += 1;
        }
        added += newHere;
        preFiltered += preFilteredHere;
        logger.log(`Query "${q}": ${res.found} found, ${newHere} new, ${preFilteredHere} pre-filtered.`);
        writeJsonAtomic(papersPath, state);
      }
    }
  } catch (err) {
    if (err instanceof BudgetReachedError) {
      writeJsonAtomic(papersPath, state);
      logger.error(err.message);
      return { stopped: true, searches, added, preFiltered };
    }
    throw err;
  }

  writeJsonAtomic(papersPath, state);
  logger.log(`Sourcing: ran ${searches} search(es); added ${added} candidate(s); pre-filtered ${preFiltered}.`);
  return { stopped: false, searches, added, preFiltered, graph };
}
