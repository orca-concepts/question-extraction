import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProviderConfig, getRunProviderConfig, buildRequest, extractText, extractUsage, callModel } from '../src/provider.js';
import { QxError } from '../src/errors.js';

test('getProviderConfig names a missing QX_PROVIDER', () => {
  assert.throws(() => getProviderConfig({}), (e) => e instanceof QxError && /QX_PROVIDER/.test(e.message));
});

test('getProviderConfig names a missing QX_MODEL', () => {
  assert.throws(
    () => getProviderConfig({ QX_PROVIDER: 'anthropic' }),
    (e) => /QX_MODEL/.test(e.message)
  );
});

test('getProviderConfig names a missing ANTHROPIC_API_KEY', () => {
  assert.throws(
    () => getProviderConfig({ QX_PROVIDER: 'anthropic', QX_MODEL: 'm' }),
    (e) => /ANTHROPIC_API_KEY/.test(e.message)
  );
});

test('getProviderConfig names a missing OPENAI_API_KEY and defaults the base URL', () => {
  assert.throws(
    () => getProviderConfig({ QX_PROVIDER: 'openai', QX_MODEL: 'm' }),
    (e) => /OPENAI_API_KEY/.test(e.message)
  );
  const cfg = getProviderConfig({ QX_PROVIDER: 'openai', QX_MODEL: 'm', OPENAI_API_KEY: 'k' });
  assert.equal(cfg.baseUrl, 'https://api.openai.com/v1');
});

test('getProviderConfig rejects an unknown provider', () => {
  assert.throws(() => getProviderConfig({ QX_PROVIDER: 'cohere', QX_MODEL: 'm' }), /Unsupported QX_PROVIDER/);
});

test('buildRequest builds a correct Anthropic request', () => {
  const cfg = { provider: 'anthropic', model: 'claude-x', apiKey: 'secret' };
  const { url, options } = buildRequest(cfg, 'hello');
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['x-api-key'], 'secret');
  assert.equal(options.headers['anthropic-version'], '2023-06-01');
  const body = JSON.parse(options.body);
  assert.equal(body.model, 'claude-x');
  assert.equal(body.messages[0].role, 'user');
  assert.equal(body.messages[0].content, 'hello');
  assert.ok(typeof body.max_tokens === 'number');
});

test('buildRequest builds a correct OpenAI request and respects OPENAI_BASE_URL', () => {
  const cfg = getProviderConfig({
    QX_PROVIDER: 'openai',
    QX_MODEL: 'gpt-x',
    OPENAI_API_KEY: 'secret',
    OPENAI_BASE_URL: 'http://localhost:1234/v1/'
  });
  const { url, options } = buildRequest(cfg, 'hello');
  assert.equal(url, 'http://localhost:1234/v1/chat/completions');
  assert.equal(options.headers.authorization, 'Bearer secret');
  const body = JSON.parse(options.body);
  assert.equal(body.model, 'gpt-x');
  assert.equal(body.messages[0].content, 'hello');
});

test('QX_MAX_TOKENS defaults to 16000 for anthropic', () => {
  const cfg = getProviderConfig({ QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k' });
  assert.equal(cfg.maxTokens, 16000);
  const body = JSON.parse(buildRequest(cfg, 'hi').options.body);
  assert.equal(body.max_tokens, 16000);
});

test('QX_MAX_TOKENS override is honoured for anthropic', () => {
  const cfg = getProviderConfig({
    QX_PROVIDER: 'anthropic',
    QX_MODEL: 'm',
    ANTHROPIC_API_KEY: 'k',
    QX_MAX_TOKENS: '32000'
  });
  assert.equal(cfg.maxTokens, 32000);
  const body = JSON.parse(buildRequest(cfg, 'hi').options.body);
  assert.equal(body.max_tokens, 32000);
});

test('QX_MAX_TOKENS rejects an invalid value, naming the variable', () => {
  for (const bad of ['abc', '0', '-5', '1.5']) {
    assert.throws(
      () =>
        getProviderConfig({ QX_PROVIDER: 'anthropic', QX_MODEL: 'm', ANTHROPIC_API_KEY: 'k', QX_MAX_TOKENS: bad }),
      (e) => e instanceof QxError && /QX_MAX_TOKENS/.test(e.message)
    );
  }
});

test('openai sends max_tokens only when QX_MAX_TOKENS is set', () => {
  const unset = getProviderConfig({ QX_PROVIDER: 'openai', QX_MODEL: 'm', OPENAI_API_KEY: 'k' });
  assert.equal(unset.maxTokens, undefined);
  const bodyUnset = JSON.parse(buildRequest(unset, 'hi').options.body);
  assert.equal('max_tokens' in bodyUnset, false);

  const set = getProviderConfig({ QX_PROVIDER: 'openai', QX_MODEL: 'm', OPENAI_API_KEY: 'k', QX_MAX_TOKENS: '8000' });
  assert.equal(set.maxTokens, 8000);
  const bodySet = JSON.parse(buildRequest(set, 'hi').options.body);
  assert.equal(bodySet.max_tokens, 8000);
});

test('extractText reads each provider shape', () => {
  assert.equal(
    extractText({ provider: 'anthropic' }, { content: [{ type: 'text', text: 'ab' }, { type: 'text', text: 'c' }] }),
    'abc'
  );
  assert.equal(
    extractText({ provider: 'openai' }, { choices: [{ message: { content: 'xyz' } }] }),
    'xyz'
  );
});

test('extractUsage reads each provider shape', () => {
  assert.deepEqual(
    extractUsage({ provider: 'anthropic' }, { usage: { input_tokens: 12, output_tokens: 3 } }),
    { inputTokens: 12, outputTokens: 3 }
  );
  assert.deepEqual(
    extractUsage({ provider: 'openai' }, { usage: { prompt_tokens: 7, completion_tokens: 9 } }),
    { inputTokens: 7, outputTokens: 9 }
  );
  assert.deepEqual(extractUsage({ provider: 'anthropic' }, {}), {
    inputTokens: null,
    outputTokens: null
  });
});

test('getRunProviderConfig uses the given model over QX_MODEL', () => {
  const cfg = getRunProviderConfig(
    { QX_PROVIDER: 'anthropic', QX_MODEL: 'env-model', ANTHROPIC_API_KEY: 'k' },
    'config-model'
  );
  assert.equal(cfg.model, 'config-model');
  const fallback = getRunProviderConfig(
    { QX_PROVIDER: 'anthropic', QX_MODEL: 'env-model', ANTHROPIC_API_KEY: 'k' },
    undefined
  );
  assert.equal(fallback.model, 'env-model');
});

test('callModel sends the built request through the injected fetch', async () => {
  const cfg = { provider: 'anthropic', model: 'claude-x', apiKey: 'secret' };
  let seen = null;
  const fetchImpl = async (url, options) => {
    seen = { url, options };
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'result' }] }) };
  };
  const { text, usage } = await callModel(cfg, 'prompt here', { fetchImpl });
  assert.equal(text, 'result');
  assert.deepEqual(usage, { inputTokens: null, outputTokens: null });
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
});

test('callModel throws on a non-ok HTTP response', async () => {
  const cfg = { provider: 'anthropic', model: 'm', apiKey: 'k' };
  const fetchImpl = async () => ({ ok: false, status: 500, text: async () => 'boom' });
  await assert.rejects(() => callModel(cfg, 'p', { fetchImpl }), /HTTP 500/);
});
