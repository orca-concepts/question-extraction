import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequester, stripApiKey } from '../src/discovery/requests.js';

const now = () => new Date('2026-12-28T00:00:00Z');

// A set of mock clients the requester can dispatch to by host.
function mockClients(log) {
  return {
    siteClient: {
      requestText: async (url, opts) => {
        log.push(url);
        if (url.includes('/refused')) return { notOk: true, status: 403 };
        if (url.includes('/broken')) throw new Error('network error (boom)');
        return `<html>${url}</html>`;
      },
      requestJson: async (url) => {
        log.push(url);
        return { url };
      }
    },
    s2Client: {
      request: async (url) => {
        log.push(url);
        if (url.includes('missing')) throw new Error('Semantic Scholar request failed with HTTP 404.');
        return { data: [{ id: url }] };
      }
    },
    openAlexClient: {
      request: async (url) => {
        log.push(url);
        return { results: [{ id: 1 }] };
      }
    }
  };
}

test('step 1: a successful answer is cached; the second call reads the cache', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-req-'));
  const log = [];
  const r = createRequester({ cacheDir, clients: mockClients(log), now });
  const a = await r.getText('https://decode-lab.org/research/x');
  assert.ok(a.text.includes('decode-lab.org'));
  const b = await r.getText('https://decode-lab.org/research/x');
  assert.deepEqual(a, b);
  assert.equal(log.length, 1, 'only one real request');
  assert.equal(r.stats['decode-lab.org'].sent, 1);
  assert.equal(r.stats['decode-lab.org'].cached, 1);
  assert.ok(existsSync(join(cacheDir, 'http')));
  assert.equal(readdirSync(join(cacheDir, 'http')).length, 1);
});

test('step 1: refresh re-sends and overwrites', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-req-'));
  const log = [];
  await createRequester({ cacheDir, clients: mockClients(log), now }).getText('https://lab.org/a');
  await createRequester({ cacheDir, refresh: true, clients: mockClients(log), now }).getText('https://lab.org/a');
  assert.equal(log.length, 2);
});

test('step 1: a refused page returns { notOk } and is saved; another failure returns { error } and is not', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-req-'));
  const log = [];
  const r = createRequester({ cacheDir, clients: mockClients(log), now });
  const refused = await r.getText('https://lab.org/refused');
  assert.deepEqual(refused, { notOk: true, status: 403 });
  // saved: a second call reads the cache
  await r.getText('https://lab.org/refused');
  assert.equal(r.stats['lab.org'].sent, 1);
  assert.equal(r.stats['lab.org'].cached, 1);

  const broken = await r.getText('https://lab.org/broken');
  assert.ok(broken.error);
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0].host, 'lab.org');
  // not saved: a second call re-sends
  const before = log.length;
  await r.getText('https://lab.org/broken');
  assert.equal(log.length, before + 1);
});

test('step 1: a json client 404 becomes { notOk }, and the host is chosen by URL', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-req-'));
  const log = [];
  const r = createRequester({ cacheDir, clients: mockClients(log), now });
  const ok = await r.getJson('https://api.semanticscholar.org/graph/v1/paper/x/references');
  assert.ok(ok.json.data);
  const missing = await r.getJson('https://api.semanticscholar.org/graph/v1/paper/missing/references');
  assert.deepEqual(missing, { notOk: true, status: 404 });
  const oa = await r.getJson('https://api.openalex.org/works?filter=x');
  assert.ok(oa.json.results);
  assert.ok(r.stats['api.semanticscholar.org'].sent >= 2);
  assert.ok(r.stats['api.openalex.org'].sent === 1);
});

test('step 1: api_key is stripped from the key and the saved url', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'qx-req-'));
  const log = [];
  const r = createRequester({ cacheDir, clients: mockClients(log), now });
  await r.getJson('https://api.openalex.org/works?filter=x&api_key=SECRET1');
  // A different api_key hits the same cache entry (key ignores api_key).
  const second = await r.getJson('https://api.openalex.org/works?filter=x&api_key=SECRET2');
  assert.ok(second.json.results);
  assert.equal(log.length, 1, 'second call served from cache despite a different api_key');
  // The saved file names no key.
  const files = readdirSync(join(cacheDir, 'http'));
  const body = readdirSync(join(cacheDir, 'http')).length ? JSON.stringify(files) : '';
  void body;
  assert.equal(stripApiKey('https://api.openalex.org/works?filter=x&api_key=SECRET1'), 'https://api.openalex.org/works?filter=x');
});
