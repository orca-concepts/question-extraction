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

test('extractUsage reads each provider shape, including cache tokens for anthropic', () => {
  assert.deepEqual(
    extractUsage(
      { provider: 'anthropic' },
      { usage: { input_tokens: 12, output_tokens: 3, cache_creation_input_tokens: 100, cache_read_input_tokens: 200 } }
    ),
    { inputTokens: 12, outputTokens: 3, cacheWriteTokens: 100, cacheReadTokens: 200 }
  );
  assert.deepEqual(
    extractUsage({ provider: 'openai' }, { usage: { prompt_tokens: 7, completion_tokens: 9 } }),
    { inputTokens: 7, outputTokens: 9, cacheWriteTokens: null, cacheReadTokens: null }
  );
  assert.deepEqual(extractUsage({ provider: 'anthropic' }, {}), {
    inputTokens: null,
    outputTokens: null,
    cacheWriteTokens: null,
    cacheReadTokens: null
  });
});

test('buildRequest caches a prompt prefix as its own Anthropic content block', () => {
  const cfg = { provider: 'anthropic', model: 'claude-x', apiKey: 'k' };
  const prefix = 'FIXED OUTLINE\n\n';
  const prompt = prefix + '## This paper\nbody';
  const { options } = buildRequest(cfg, prompt, { cachePrefix: prefix });
  const content = JSON.parse(options.body).messages[0].content;
  assert.ok(Array.isArray(content));
  assert.equal(content[0].text, prefix);
  assert.deepEqual(content[0].cache_control, { type: 'ephemeral' });
  assert.equal(content[1].text, '## This paper\nbody');
  // OpenAI joins the two parts into one string.
  const openai = buildRequest({ provider: 'openai', model: 'm', apiKey: 'k', baseUrl: 'http://x/v1' }, prompt, { cachePrefix: prefix });
  assert.equal(JSON.parse(openai.options.body).messages[0].content, prompt);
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
  assert.deepEqual(usage, { inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null });
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
});

test('callModel throws on a non-ok HTTP response after exhausting retries', async () => {
  const cfg = { provider: 'anthropic', model: 'm', apiKey: 'k' };
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: false, status: 500, text: async () => 'boom' };
  };
  // 500 is retryable; a no-op sleep keeps the test fast.
  await assert.rejects(() => callModel(cfg, 'p', { fetchImpl, sleep: async () => {} }), /HTTP 500/);
  assert.equal(calls, 4, 'the request is tried once and retried three times');
});

test('callModel throws at once on a non-retryable HTTP status', async () => {
  const cfg = { provider: 'anthropic', model: 'm', apiKey: 'k' };
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: false, status: 400, text: async () => 'bad request' };
  };
  await assert.rejects(() => callModel(cfg, 'p', { fetchImpl, sleep: async () => {} }), /HTTP 400/);
  assert.equal(calls, 1, 'a 400 is not retried');
});

test('callModel retries a retryable status then succeeds, honoring Retry-After', async () => {
  const cfg = { provider: 'anthropic', model: 'claude-x', apiKey: 'k' };
  const waits = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 429, headers: { get: (h) => (h === 'retry-after' ? '2' : null) }, text: async () => 'slow down' };
    if (calls === 2) throw new Error('socket hang up'); // a dropped connection
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 2 } }) };
  };
  const { text, usage } = await callModel(cfg, 'p', { fetchImpl, sleep: async (ms) => waits.push(ms) });
  assert.equal(text, 'ok');
  assert.deepEqual(usage, { inputTokens: 1, outputTokens: 2, cacheWriteTokens: null, cacheReadTokens: null });
  assert.equal(calls, 3);
  assert.deepEqual(waits, [2000, 2000], 'first wait honored Retry-After (2s); second used the 2s backoff for attempt 1');
});
