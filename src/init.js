import { existsSync, mkdirSync } from 'node:fs';
import { runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';
import { validateConfig } from './validate.js';
import { QxError } from './errors.js';

// The starter config.json for a new run (SPEC.md "Corpus definition" and the
// docs/GRAPH_MODE_BUILD.md example). The owner edits it before collecting. The
// model names and prices are placeholders to be set for the provider in use.
export function configTemplate(name) {
  return {
    name,
    field: 'Mechanistic interpretability',
    scope:
      "Methods that decompose a neural network's activations or parameters into more interpretable parts: " +
      'sparse dictionary learning (sparse autoencoders, transcoders, crosscoders), dimensionality reduction, ' +
      'parameter decomposition, the theory of superposition and of decomposition methods, and models built to ' +
      'be easier to decompose (intrinsic interpretability). Includes evaluations, comparisons and analyses of ' +
      'these methods. Excludes interpretability work that does not decompose the model, such as probing for a ' +
      'predefined concept or input attribution maps.',
    seed_review: {
      id: 'arXiv:2501.16496',
      title: 'Open Problems in Mechanistic Interpretability',
      url: 'https://arxiv.org/abs/2501.16496',
      section: '2.1.2 Reverse engineering step 1: Neural network decomposition'
    },
    window: { from: '2025-01-01', to: '2026-12-31' },
    search: {
      source: 'arxiv',
      categories: ['cs.LG', 'cs.CL', 'cs.AI'],
      terms: [
        'sparse autoencoder',
        'sparse dictionary learning',
        'transcoder',
        'crosscoder',
        'superposition',
        'parameter decomposition',
        'intrinsic interpretability',
        'monosemanticity'
      ],
      openalex_fields: ['fields/17'],
      required_terms: []
    },
    shape: { fan_out_min: null, fan_out_max: null, max_depth: null },
    notes: { refresh_every_papers: 25, surprise_threshold: 3, split_during_place: true },
    restructure: { max_prompt_tokens: 150000 },
    update: { max_cost_usd: 30, max_papers: 60, split_after_new_children: 3 },
    export: { include_relations: true },
    budgets: {
      max_papers: 120,
      max_sourcing_searches: 20,
      max_cost_usd: 60
    },
    models: {
      screen: 'claude-haiku-5-5',
      extract: 'claude-sonnet-5-5',
      verify: 'claude-haiku-5-5',
      place: 'claude-sonnet-5-5',
      judge: 'claude-opus-5-5'
    },
    prices_usd_per_mtok: {
      'claude-haiku-5-5': { input: 0.1, output: 0.5 },
      'claude-sonnet-5-5': { input: 2, output: 10, cache_read: 0.1 },
      'claude-opus-5-5': { input: 4, output: 20, cache_read: 0.2 }
    }
  };
}

// Create runs/<name>/ with a config template and an empty papers.json. Refuses
// if the folder already exists, so an existing run is never clobbered.
export function initRun({ dir, name }) {
  if (existsSync(dir)) {
    throw new QxError(`Run folder already exists: ${dir}`);
  }
  const config = configTemplate(name);
  const { valid, errors } = validateConfig(config);
  if (!valid) {
    throw new QxError(`Internal error: config template is invalid:\n${errors.join('\n')}`);
  }
  const paths = runPaths(dir);
  mkdirSync(dir, { recursive: true });
  mkdirSync(paths.stage1Dir, { recursive: true });
  mkdirSync(paths.cacheDir, { recursive: true });
  writeJsonAtomic(paths.config, config);
  writeJsonAtomic(paths.papers, { papers: [] });
  return { dir, config };
}
