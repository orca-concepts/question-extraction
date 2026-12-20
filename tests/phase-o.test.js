import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { linkNamedRun } from '../src/link-named.js';
import { buildOrcaImport } from '../src/export-orca.js';
import { readGraph, readStage1, readLinkNamedDone, runPaths } from '../src/runs.js';
import { writeJsonAtomic, writeFileAtomic } from '../src/atomic.js';
import { createGraph, addOpen, addClosed, getNode } from '../src/graph.js';
import { parseAuthorYear, resolveNamedWork } from '../src/named-work.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log: () => {}, error: () => {} };
const at = () => new Date('2026-12-05T00:00:00Z');
const review = { verdict: 'machine_accepted', tests: [], reason: 'seed' };

// --- Resolver: author-year, ambiguity, self-exclusion ----------------------

test('parseAuthorYear handles et al., two authors, comma forms and accents', () => {
  assert.deepEqual(parseAuthorYear('Wu et al. (2025)'), { surname: 'wu', year: '2025' });
  assert.deepEqual(parseAuthorYear('Gorton and Lewis (2025)'), { surname: 'gorton', year: '2025' });
  assert.deepEqual(parseAuthorYear('Chanin et al., 2026'), { surname: 'chanin', year: '2026' });
  assert.deepEqual(parseAuthorYear('Smith & Jones 2024'), { surname: 'smith', year: '2024' });
  assert.deepEqual(parseAuthorYear('López et al. (2025)'), { surname: 'lopez', year: '2025' });
  assert.equal(parseAuthorYear('more research is needed'), null);
});

test('resolveNamedWork matches first author and year, and returns all candidates when several match', () => {
  const papers = [
    { id: 'arxiv-a', arxiv_id: '2501.1', title: 'T a', authors: ['Alice Wú'], published: '2025-03-01' },
    { id: 'arxiv-b', arxiv_id: '2502.2', title: 'T b', authors: ['Bob Wu'], published: '2025-07-01' },
    { id: 'arxiv-c', arxiv_id: '2503.3', title: 'T c', authors: ['Carol Chanin'], published: '2026-01-01' }
  ];
  // Two "Wu (2025)" papers → both candidates (accent-insensitive surname match).
  assert.deepEqual(resolveNamedWork('Wu et al. (2025)', papers).sort(), ['arxiv-a', 'arxiv-b']);
  // A single match.
  assert.deepEqual(resolveNamedWork('Chanin et al., 2026', papers), ['arxiv-c']);
  // Self-exclusion: the naming paper is never a candidate.
  assert.deepEqual(resolveNamedWork('Wu et al. (2025)', papers, 'arxiv-a'), ['arxiv-b']);
  // No match.
  assert.deepEqual(resolveNamedWork('Nobody et al. (1999)', papers), []);
});

// --- The step: relabel, link, reject, resumability, export -----------------

// Build a run: root o1, goal o2; an earlier paper pA with a closed question, and a
// later paper pB with a dispute (or replication) closed question under o2.
function buildRun(dir, { laterType = 'dispute', named = 'contradicts arXiv:2501.00010', withReplicates = true } = {}) {
  initRun({ dir, name: 'run' });
  const paths = runPaths(dir);
  const g = createGraph({ name: 'run', field: 'f', seed_review: { id: 'arXiv:1', title: 'Open Problems', url: 'u', section: '2.1.2' }, window: { from: '2025-01-01', to: '2026-12-31' }, shape: { fan_out_min: 2, fan_out_max: 5, max_depth: 4 } });
  const o1 = addOpen(g, { question: 'How can a network be decomposed?', origin: 'seed_review', rationale: 'root', ideal: 'i', review }, { step: 'seed' });
  const o2 = addOpen(g, { question: 'How can activations be decomposed?', parentIds: [o1], origin: 'seed_review', rationale: 'c', ideal: 'i', review }, { step: 'seed' });
  const cEarlier = addClosed(g, { question: 'Does X hold in a small transformer?', parentIds: [o2], answers: [{ paper_id: 'arxiv-2501.00010', answer: 'Yes, clearly.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  const cLater = addClosed(g, { question: 'Does X hold in a small transformer?', parentIds: [o2], answers: [{ paper_id: 'arxiv-2502.00020', answer: 'No, it fails.', answer_type: laterType, evidence_anchor: 'R2' }], origin: 'extracted', rationale: 'leaf' }, { step: 'place' });
  g.papers = [
    { id: 'arxiv-2501.00010', title: 'Earlier paper', link: 'https://arxiv.org/abs/2501.00010', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [cEarlier] },
    { id: 'arxiv-2502.00020', title: 'Later paper', link: 'https://arxiv.org/abs/2502.00020', published: '2025-06-01', screen: 'in_scope', processed: true, closed_question_ids: [cLater] }
  ];
  writeJsonAtomic(paths.graph, g);
  writeJsonAtomic(paths.papers, {
    papers: [
      { id: 'arxiv-2501.00010', arxiv_id: '2501.00010', title: 'Earlier paper', authors: ['Ann Earlier'], published: '2025-01-01', url: 'https://arxiv.org/abs/2501.00010', processed: true, text_status: 'full_text' },
      { id: 'arxiv-2502.00020', arxiv_id: '2502.00020', title: 'Later paper', authors: ['Ben Later'], published: '2025-06-01', url: 'https://arxiv.org/abs/2502.00020', processed: true, text_status: 'full_text', abstract: 'We revisit X.' }
    ]
  });
  // Stage 1 for the later paper: its one question is the dispute/replication.
  const q = { question: 'Does X hold in a small transformer?', answer: 'No, it fails.', central: true, answer_type: laterType, evidence_anchor: 'R2', confidence: 'high', review_status: 'proposed' };
  if (laterType === 'dispute') q.disputes = named;
  if (laterType === 'replication' && withReplicates) q.replicates = named;
  const s1 = { paper_doi: 'arXiv:2502.00020', input_type: 'full_text', provenance: { model: 'm', prompt_version: '0.8', framework_version: '0.3.0', run_date: '2026-12-05' }, goal_link: 'none', stated_motivation: { statement: 's', cites_seed_review: false }, questions: [q], stated_open_questions: [], verification: [{ question: q.question, status: 'faithful' }] };
  writeFileAtomic(join(paths.stage1Dir, 'arxiv-2502.00020.stage1.json'), JSON.stringify(s1));
  return { paths, ids: { o2, cEarlier, cLater } };
}

// A model for the step: relabel, link and link-review prompts.
function linkModel({ relabel, sameId = null, verdict = 'accept', onCall } = {}) {
  return async (_config, prompt) => {
    if (onCall) onCall(prompt);
    const usage = { inputTokens: 50, outputTokens: 20 };
    if (/# Relabel/.test(prompt)) {
      return { text: JSON.stringify(relabel || { answer_type: 'direct', reason: 'names no earlier study' }), usage };
    }
    if (/# Link named/.test(prompt)) {
      return { text: JSON.stringify({ same_question_id: sameId, reason: sameId ? 'same question' : 'none match' }), usage };
    }
    if (/judge proposed links/.test(prompt)) {
      return {
        text: JSON.stringify({ reviews: [{ ref: 'L0', verdict, tests: [{ test: 'fit', pass: verdict === 'accept' }], failed_test: verdict === 'accept' ? '' : 'scope', reason: verdict === 'accept' ? 'same closed question' : 'different scope' }] }),
        usage
      };
    }
    throw new Error(`linkModel: unexpected prompt "${prompt.slice(0, 40)}"`);
  };
}

test('an accepted link moves the dispute answer onto the earlier question and removes the emptied one', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-o-link-'));
  const dir = join(base, 'run');
  try {
    const { ids } = buildRun(dir);
    const res = await linkNamedRun({ dir, env: ENV, callModelImpl: linkModel({ sameId: ids.cEarlier, verdict: 'accept' }), now: at, logger: silent });
    assert.equal(res.accepted, 1);
    assert.equal(res.removed, 1);
    const g = readGraph(dir);
    const earlier = getNode(g, ids.cEarlier);
    assert.equal(earlier.answers.length, 2, 'the dispute now sits beside the earlier answer');
    const moved = earlier.answers.find((a) => a.paper_id === 'arxiv-2502.00020');
    assert.equal(moved.answer_type, 'dispute');
    assert.equal(moved.disputes, 'contradicts arXiv:2501.00010', 'the named work is recorded on the moved answer');
    const later = getNode(g, ids.cLater);
    assert.equal(later.status, 'removed', 'the emptied later question is removed');
    // History records the add_answer and the remove under step link_named.
    assert.ok(g.history.some((h) => h.step === 'link_named' && h.action === 'add_answer'));
    assert.ok(g.history.some((h) => h.step === 'link_named' && h.action === 'remove' && h.node_ids.includes(ids.cLater)));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a rejected link changes nothing', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-o-reject-'));
  const dir = join(base, 'run');
  try {
    const { ids } = buildRun(dir);
    const before = JSON.stringify(readGraph(dir).nodes);
    const res = await linkNamedRun({ dir, env: ENV, callModelImpl: linkModel({ sameId: ids.cEarlier, verdict: 'reject' }), now: at, logger: silent });
    assert.equal(res.accepted, 0);
    assert.equal(res.rejected_by_test.scope, 1);
    const g = readGraph(dir);
    assert.equal(getNode(g, ids.cEarlier).answers.length, 1, 'the earlier question is unchanged');
    assert.equal(getNode(g, ids.cLater).status, 'active', 'the later question stays');
    assert.equal(JSON.stringify(g.nodes), before, 'the nodes are byte-identical');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a replication that names no study is relabeled to the correct type', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-o-relabel-'));
  const dir = join(base, 'run');
  try {
    // The later paper is a replication with no replicates field.
    const { ids } = buildRun(dir, { laterType: 'replication', withReplicates: false });
    const res = await linkNamedRun({ dir, env: ENV, callModelImpl: linkModel({ relabel: { answer_type: 'direct', reason: 'the paper names no earlier study' } }), now: at, logger: silent });
    assert.equal(res.relabeled, 1);
    const g = readGraph(dir);
    const later = getNode(g, ids.cLater);
    assert.equal(later.answers[0].answer_type, 'direct', 'the graph answer is relabeled');
    const s1 = readStage1(dir, 'arxiv-2502.00020');
    assert.equal(s1.questions[0].answer_type, 'direct', 'the stage 1 record is relabeled');
    assert.ok(s1.verification.some((v) => v.status === 'corrected' && /relabeled from replication/.test(v.reason)), 'the original is kept, like a verification correction');
    // Nothing was linked (it is no longer a replication).
    assert.equal(res.accepted, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the step is resumable via link_named_done.json', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-o-resume-'));
  const dir = join(base, 'run');
  try {
    const { ids } = buildRun(dir);
    await linkNamedRun({ dir, env: ENV, callModelImpl: linkModel({ sameId: ids.cEarlier, verdict: 'accept' }), now: at, logger: silent });
    const done = readLinkNamedDone(dir);
    assert.ok(done.includes(`${ids.cLater}:arxiv-2502.00020`), 'the processed answer is recorded');
    // A rerun must process nothing — the model throws if called.
    const res2 = await linkNamedRun({ dir, env: ENV, callModelImpl: async () => { throw new Error('should not be called on a rerun'); }, now: at, logger: silent });
    assert.equal(res2.examined, 0, 'nothing left to examine');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('export of a linked dispute has no "Conflicts with:" appended', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-o-export-'));
  const dir = join(base, 'run');
  try {
    const { ids } = buildRun(dir);
    await linkNamedRun({ dir, env: ENV, callModelImpl: linkModel({ sameId: ids.cEarlier, verdict: 'accept' }), now: at, logger: silent });
    const g = readGraph(dir);
    const papers = [
      { id: 'arxiv-2501.00010', arxiv_id: '2501.00010', title: 'Earlier paper', link: 'https://arxiv.org/abs/2501.00010', published: '2025-01-01' },
      { id: 'arxiv-2502.00020', arxiv_id: '2502.00020', title: 'Later paper', link: 'https://arxiv.org/abs/2502.00020', published: '2025-06-01' }
    ];
    const getStage1 = (id) => readStage1(dir, id);
    const { data } = buildOrcaImport({ graph: g, papers, getStage1, version: '0.10', generatedOn: '2026-12-19' });
    const disputeAnswer = data.answers.find((a) => a.id === `${ids.cEarlier}:arxiv-2502.00020`);
    assert.ok(disputeAnswer, 'the dispute answer now sits on the earlier question');
    assert.deepEqual(disputeAnswer.tags.answer_type, ['dispute']);
    assert.equal(/Conflicts with:/.test(disputeAnswer.comment), false, 'the named work is on the same question, so nothing is appended');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
