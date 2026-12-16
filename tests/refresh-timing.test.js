import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';
import { initRun } from '../src/init.js';
import { placeRun } from '../src/place.js';
import { notesConfig } from '../src/notes.js';
import { validateConfig } from '../src/validate.js';
import { configTemplate } from '../src/init.js';
import { runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen } from '../src/graph.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

function stage1For(paperId) {
  return {
    paper_doi: `arXiv:${paperId}`,
    input_type: 'full_text',
    provenance: { model: 'm', prompt_version: '0.4', framework_version: '0.3.0', run_date: '2026-12-05' },
    goal_link: 'explicit',
    stated_motivation: { statement: 's', cites_seed_review: false },
    questions: [{ question: `Q from ${paperId}?`, answer: 'A.', central: true, answer_type: 'direct', evidence_anchor: 'R1', confidence: 'high', review_status: 'proposed' }],
    stated_open_questions: [],
    verification: [{ question: `Q from ${paperId}?`, status: 'faithful' }]
  };
}

// place + notes model: place each paper's one question under o2; write stable
// goal notes (expected checks) so refreshes do not cascade.
function model(onCall) {
  return async (_config, prompt) => {
    onCall(prompt);
    const usage = { inputTokens: 10, outputTokens: 5 };
    if (prompt.includes('# Place')) {
      return { text: JSON.stringify({ decisions: [{ ref: 'C0', decision: 'place_under', target_id: 'o2', reason: 'r', relation: 'contributes' }] }), usage };
    }
    if (prompt.includes('# Goal note')) {
      const markedLine = /marked children to check \(against the previous note\): ([^\n]+)/.exec(prompt);
      const marked = markedLine ? markedLine[1].split(',').map((s) => s.trim()) : [];
      return {
        text: JSON.stringify({
          ideal: 'met',
          aspects: [{ aspect: 'base', children: [], routes: [] }],
          thread: 't',
          disputes: '',
          dependencies: '',
          checks: marked.map((id) => ({ child: id, outcome: 'expected', aspect: 'base', reason: 'r' }))
        }),
        usage
      };
    }
    throw new Error(`unexpected prompt "${prompt.slice(0, 30)}"`);
  };
}

test('placeRun refreshes notes after every refresh_every_papers placed papers (2nd and 4th of 5)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-rt-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const paths = runPaths(dir);
    const config = JSON.parse(readFileSync(paths.config, 'utf8'));
    config.notes.refresh_every_papers = 2;
    writeJsonAtomic(paths.config, config);
    mkdirSync(paths.cacheDir, { recursive: true });

    const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
    const papers = ids.map((id, i) => {
      writeFileSync(join(paths.cacheDir, `${id}.txt`), 'text');
      writeFileAtomic(join(paths.stage1Dir, `${id}.stage1.json`), JSON.stringify(stage1For(id)));
      return { id, arxiv_id: id, title: id, abstract: 'a', authors: [], published: `2025-0${i + 1}-01`, primary_category: 'cs.LG', url: 'u', screen: 'in_scope', screen_reason: 'r', text_status: 'full_text', input_type: 'full_text', text_path: `cache/${id}.txt`, char_count: 100, processed: true };
    });
    writeJsonAtomic(paths.papers, { papers });

    const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 't', url: 'u', section: 's' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 3, max_depth: 4 } });
    const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'full', review }, { step: 'seed' });
    addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'acts', review }, { step: 'seed' });
    addOpen(g, { question: 'How can parameters be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'params', review }, { step: 'seed' });
    writeJsonAtomic(paths.graph, g);

    const events = [];
    const onCall = (p) => {
      if (p.includes('# Place')) events.push('place');
      else if (p.includes('# Goal note')) events.push('notes');
    };
    const res = await placeRun({ dir, env: ENV, callModelImpl: model(onCall), now: at, logger: silent });
    assert.equal(res.stopped, false);
    assert.equal(res.placed, 5);

    // The place-count at which a notes batch ran: only after the 2nd and 4th.
    const placesBeforeNotes = [];
    let placed = 0;
    for (const e of events) {
      if (e === 'place') placed += 1;
      else placesBeforeNotes.push(placed);
    }
    assert.deepEqual([...new Set(placesBeforeNotes)], [2, 4]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('notesConfig applies defaults when the config omits or misconfigures notes', () => {
  assert.deepEqual(notesConfig({}), { refresh_every_papers: 25, surprise_threshold: 3 });
  assert.deepEqual(notesConfig({ notes: {} }), { refresh_every_papers: 25, surprise_threshold: 3 });
  // Out-of-range (below 1) falls back to the default.
  assert.deepEqual(notesConfig({ notes: { refresh_every_papers: 0, surprise_threshold: 0 } }), { refresh_every_papers: 25, surprise_threshold: 3 });
  assert.deepEqual(notesConfig({ notes: { refresh_every_papers: 10, surprise_threshold: 5 } }), { refresh_every_papers: 10, surprise_threshold: 5 });

  // A config with no `notes` object still validates (the field is optional).
  const config = configTemplate('run');
  delete config.notes;
  assert.equal(validateConfig(config).valid, true);
});
