import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initRun } from '../src/init.js';
import { redateByArxivId, newPaperRecord, corpusRedate } from '../src/corpus.js';
import { readPapers, runPaths } from '../src/runs.js';
import { writeJsonAtomic } from '../src/atomic.js';

const silent = { log: () => {}, error: () => {} };

test('redateByArxivId: Jan 1 with a different id month is corrected to the id\'s month', () => {
  const r = { arxiv_id: '2507.08802', published: '2025-01-01' };
  assert.equal(redateByArxivId(r), true);
  assert.equal(r.published, '2025-07-01');
  assert.equal(r.published_source, '2025-01-01');
});

test('redateByArxivId: a year difference is corrected too (id year and month win)', () => {
  const r = { arxiv_id: '2511.18409', published: '2024-01-01' };
  assert.equal(redateByArxivId(r), true);
  assert.equal(r.published, '2025-11-01');
  assert.equal(r.published_source, '2024-01-01');
});

test('redateByArxivId: Jan 1 with a matching id month is left unchanged', () => {
  const r = { arxiv_id: '2501.16496', published: '2025-01-01' };
  assert.equal(redateByArxivId(r), false);
  assert.equal(r.published, '2025-01-01');
  assert.equal('published_source' in r, false);
});

test('redateByArxivId: a non-January date is left unchanged', () => {
  const r = { arxiv_id: '2507.08802', published: '2025-03-04' };
  assert.equal(redateByArxivId(r), false);
  assert.equal(r.published, '2025-03-04');
  assert.equal('published_source' in r, false);
});

test('redateByArxivId: an old-style or non-arXiv id is left unchanged', () => {
  const oldStyle = { arxiv_id: 'math/0309136', published: '2003-01-01' };
  assert.equal(redateByArxivId(oldStyle), false);
  assert.equal(oldStyle.published, '2003-01-01');

  const noId = { arxiv_id: null, published: '2025-01-01' };
  assert.equal(redateByArxivId(noId), false);
  assert.equal(noId.published, '2025-01-01');
});

test('redateByArxivId: a version suffix on the id is tolerated', () => {
  const r = { arxiv_id: '2507.08802v2', published: '2025-01-01' };
  assert.equal(redateByArxivId(r), true);
  assert.equal(r.published, '2025-07-01');
});

test('newPaperRecord applies the rule to an OpenAlex entry with a year-only date', () => {
  const entry = {
    arxiv_id: '2507.08802',
    title: 'A paper',
    abstract: 'x',
    authors: [],
    published: '2025-01-01',
    url: 'https://arxiv.org/abs/2507.08802',
    found_via: 'openalex'
  };
  const record = newPaperRecord(entry);
  assert.equal(record.published, '2025-07-01');
  assert.equal(record.published_source, '2025-01-01');
  // An entry whose id month already matches is untouched.
  const ok = newPaperRecord({ ...entry, arxiv_id: '2501.16496', published: '2025-01-01' });
  assert.equal(ok.published, '2025-01-01');
  assert.equal('published_source' in ok, false);
});

test('qx corpus redate fixes an existing papers.json and is idempotent', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qx-redate-'));
  const dir = join(base, 'run');
  try {
    initRun({ dir, name: 'run' });
    const { papers: papersPath } = runPaths(dir);
    // Three year-only mismatches, plus records the rule must leave alone.
    writeJsonAtomic(papersPath, {
      papers: [
        { id: 'arxiv-2507.08802', arxiv_id: '2507.08802', published: '2025-01-01' },
        { id: 'arxiv-2511.18409', arxiv_id: '2511.18409', published: '2025-01-01' },
        { id: 'arxiv-2501.16496', arxiv_id: '2501.16496', published: '2025-01-01' }, // id month matches → leave
        { id: 'arxiv-2503.00001', arxiv_id: '2503.00001', published: '2025-03-20' }, // not January → leave
        { id: 'manual-1', arxiv_id: null, published: '2025-01-01' } // no arXiv id → leave
      ]
    });

    // No paper needs the arXiv conference-date fix here (all are year-only), so only
    // the January-1 fix fires and no client is needed (Phase Y1).
    const first = await corpusRedate({ dir, logger: silent });
    assert.equal(first.janChanged, 2);
    assert.equal(first.changed.length, 0);
    const papers = readPapers(dir).papers;
    assert.equal(papers[0].published, '2025-07-01');
    assert.equal(papers[0].published_source, '2025-01-01');
    assert.equal(papers[1].published, '2025-11-01');
    assert.equal(papers[2].published, '2025-01-01');
    assert.equal('published_source' in papers[2], false);
    assert.equal(papers[3].published, '2025-03-20');
    assert.equal(papers[4].published, '2025-01-01');

    // Running it again changes nothing, and leaves the file byte-identical.
    const before = readFileSync(papersPath);
    const second = await corpusRedate({ dir, logger: silent });
    assert.equal(second.janChanged, 0);
    assert.equal(second.changed.length, 0);
    assert.deepEqual(readFileSync(papersPath), before);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
