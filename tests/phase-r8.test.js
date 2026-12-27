// Phase R8: new answers reach old questions (match), and disputes link to newly
// added papers (link-named). No real API or network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { writeJsonAtomic } from '../src/atomic.js';
import { runPaths, readGraph } from '../src/runs.js';
import { matchRun } from '../src/match.js';
import { linkNamedRun } from '../src/link-named.js';
import { getNode, addGap, addClosed } from '../src/graph.js';
import { makeRun } from './fixtures/run-fixtures.js';

const ENV = { QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' };
const silent = { log() {}, error() {} };
const temp = () => ({ base: mkdtempSync(join(tmpdir(), 'qx-r8-')) });

test('R8 match re-examines an old raised question only against this update new answers', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    const ans = (pid) => [{ paper_id: pid, answer: 'a', answer_type: 'direct', evidence_anchor: 'R1' }];
    let raisedId, oldClosedId, newClosedId;
    makeRun(dir, {
      build: (g) => {
        raisedId = addGap(g, { question: 'Does X hold at scale?', parentIds: ['o2'], origin: 'stated_in_paper', sources: [{ source_id: 'pA', anchor: 'D' }], rationale: 'raised' }, { step: 'place' });
        oldClosedId = addClosed(g, { question: 'an older result under o2?', parentIds: ['o2'], answers: ans('pB'), origin: 'extracted', rationale: 'r' }, { step: 'place' });
        newClosedId = addClosed(g, { question: 'does X hold at scale, tested now?', parentIds: ['o2'], answers: ans('pC'), origin: 'extracted', rationale: 'r' }, { step: 'place' });
        g.papers = [
          { id: 'pA', title: 'A', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [] },
          { id: 'pB', title: 'B', link: 'u', published: '2025-02-01', screen: 'in_scope', processed: true, closed_question_ids: [oldClosedId] },
          { id: 'pC', title: 'C', link: 'u', published: '2025-03-01', screen: 'in_scope', processed: true, closed_question_ids: [newClosedId] }
        ];
      }
    });
    writeJsonAtomic(runPaths(dir).papers, {
      papers: [
        { id: 'pA', title: 'A', published: '2025-01-01', screen: 'in_scope', processed: true },
        { id: 'pB', title: 'B', published: '2025-02-01', screen: 'in_scope', processed: true },
        { id: 'pC', title: 'C', published: '2025-03-01', screen: 'in_scope', processed: true }
      ]
    });
    writeJsonAtomic(runPaths(dir).matchDone, [raisedId]); // already matched in the base run

    const perUpdateDone = join(base, 'match_done_update.json');
    let matchCalls = 0;
    const mock = async (config, prompt) => {
      const usage = { inputTokens: 1, outputTokens: 1 };
      if (prompt.includes('# Self-review')) {
        const refs = [...prompt.matchAll(/ref:\s*([A-Za-z]+\d+)/g)].map((m) => m[1]);
        return { text: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', tests: [], failed_test: '', reason: 'ok' })) }), usage };
      }
      matchCalls += 1;
      assert.ok(prompt.includes('does X hold at scale, tested now?'), 'the new answer is a candidate');
      assert.ok(!prompt.includes('an older result under o2?'), 'the pre-update answer is not offered');
      return { text: JSON.stringify({ matches: [{ id: newClosedId, relation: 'full', closeness: 'full' }] }), usage };
    };
    await matchRun({ dir, env: ENV, donePath: perUpdateDone, newNodeIds: [newClosedId], callModelImpl: mock, logger: silent });
    assert.equal(matchCalls, 1, 'exactly one match call, for the old raised question');
    assert.equal(getNode(readGraph(dir), newClosedId).parent_ids[0], raisedId, 'the new answer moved under the old raised question');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R8 match makes no call for a raised question with no new candidates', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    let raisedId;
    makeRun(dir, {
      build: (g) => {
        raisedId = addGap(g, { question: 'A lonely raised question?', parentIds: ['o2'], origin: 'stated_in_paper', sources: [{ source_id: 'pA', anchor: 'D' }], rationale: 'raised' }, { step: 'place' });
        g.papers = [{ id: 'pA', title: 'A', link: 'u', published: '2025-01-01', screen: 'in_scope', processed: true, closed_question_ids: [] }];
      }
    });
    writeJsonAtomic(runPaths(dir).papers, { papers: [{ id: 'pA', title: 'A', published: '2025-01-01', screen: 'in_scope', processed: true }] });
    writeJsonAtomic(runPaths(dir).matchDone, [raisedId]);
    let calls = 0;
    const mock = async () => {
      calls += 1;
      return { text: '{}', usage: { inputTokens: 1, outputTokens: 1 } };
    };
    await matchRun({ dir, env: ENV, donePath: join(base, 'mdu.json'), newNodeIds: [], callModelImpl: mock, logger: silent });
    assert.equal(calls, 0, 'no model call when there are no new candidates');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('R8 link-named re-examines an old dispute whose named work is a paper added in this update', async () => {
  const { base } = temp();
  try {
    const dir = join(base, 'run');
    let disputeId, smithId;
    makeRun(dir, {
      build: (g) => {
        disputeId = addClosed(
          g,
          { question: 'does the method work on model M?', parentIds: ['o2'], answers: [{ paper_id: 'arxiv-earlier', answer: 'No, contrary to earlier work.', answer_type: 'dispute', evidence_anchor: 'R3', disputes: 'arXiv:2402.00001' }], origin: 'extracted', rationale: 'r' },
          { step: 'place' }
        );
        smithId = addClosed(
          g,
          { question: 'does the method work on model M?', parentIds: ['o3'], answers: [{ paper_id: 'arxiv-2402.00001', answer: 'Yes.', answer_type: 'direct', evidence_anchor: 'R1' }], origin: 'extracted', rationale: 'r' },
          { step: 'place' }
        );
        g.papers = [
          { id: 'arxiv-earlier', title: 'Earlier disputer', link: 'u1', published: '2025-06-01', screen: 'in_scope', processed: true, closed_question_ids: [disputeId] },
          { id: 'arxiv-2402.00001', title: 'Smith method', link: 'u2', published: '2024-02-01', screen: 'in_scope', processed: true, closed_question_ids: [smithId] }
        ];
      }
    });
    writeJsonAtomic(runPaths(dir).papers, {
      papers: [
        { id: 'arxiv-earlier', arxiv_id: '2506.00001', title: 'Earlier disputer', published: '2025-06-01', authors: ['E. Writer'], screen: 'in_scope', processed: true },
        { id: 'arxiv-2402.00001', arxiv_id: '2402.00001', title: 'Smith method', published: '2024-02-01', authors: ['A. Smith'], screen: 'in_scope', processed: true }
      ]
    });
    writeJsonAtomic(runPaths(dir).linkNamedDone, [disputeId + ':arxiv-earlier']); // examined in the base run

    const mock = async (config, prompt) => {
      const usage = { inputTokens: 1, outputTokens: 1 };
      if (prompt.includes('ref: L0')) return { text: JSON.stringify({ reviews: [{ ref: 'L0', verdict: 'accept', tests: [], failed_test: '', reason: 'same question' }] }), usage };
      return { text: JSON.stringify({ same_question_id: smithId, reason: 'same closed question' }), usage };
    };
    await linkNamedRun({ dir, env: ENV, donePath: join(base, 'ln_update.json'), updatePaperIds: ['arxiv-2402.00001'], callModelImpl: mock, logger: silent });

    const smith = getNode(readGraph(dir), smithId);
    assert.ok((smith.answers || []).some((a) => a.paper_id === 'arxiv-earlier'), 'the disputing answer was linked onto the named paper question');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
