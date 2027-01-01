import { QxError } from './errors.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MAX_TOKENS = 16000;

// Read the optional QX_MAX_TOKENS override. Returns a positive integer, or
// undefined when unset. Any other value is a clear error naming the variable.
export function parseMaxTokens(env = process.env) {
  const raw = env.QX_MAX_TOKENS;
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new QxError(`Invalid QX_MAX_TOKENS: "${raw}" (must be a positive integer).`);
  }
  return value;
}

// Read the provider, API key and token settings from the environment, failing
// with a clear message that names the first missing variable. The model is
// supplied by the caller (from QX_MODEL or a run's config). API keys are never
// logged.
function readProviderBase(env, model) {
  const provider = env.QX_PROVIDER;
  if (!provider) {
    throw new QxError('Missing required environment variable: QX_PROVIDER (set it to "anthropic" or "openai").');
  }
  if (provider !== 'anthropic' && provider !== 'openai') {
    throw new QxError(`Unsupported QX_PROVIDER: "${provider}" (expected "anthropic" or "openai").`);
  }
  if (!model) {
    throw new QxError('Missing required environment variable: QX_MODEL.');
  }

  const maxTokensOverride = parseMaxTokens(env);

  if (provider === 'anthropic') {
    const apiKey = env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new QxError('Missing required environment variable: ANTHROPIC_API_KEY.');
    }
    return { provider, model, apiKey, maxTokens: maxTokensOverride ?? DEFAULT_MAX_TOKENS };
  }

  const apiKey = env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new QxError('Missing required environment variable: OPENAI_API_KEY.');
  }
  const baseUrl = (env.OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, '');
  return { provider, model, apiKey, baseUrl, maxTokens: maxTokensOverride };
}

// The loose `extract`/`group` path: the model comes from QX_MODEL.
export function getProviderConfig(env = process.env) {
  return readProviderBase(env, env.QX_MODEL);
}

// A run step names its model in config.models.<step>; fall back to QX_MODEL.
// The provider and API key still come from the environment.
export function getRunProviderConfig(env, model) {
  return readProviderBase(env, model || env.QX_MODEL);
}

// Build the HTTP request (url + fetch options) for the chosen provider.
//
// `cachePrefix` (Phase R6) marks a leading slice of the prompt that is identical
// across many calls (the place prompt's fixed part through the graph outline). For
// Anthropic it is sent as its own content block with `cache_control: ephemeral`,
// so the provider caches it and later calls reread it cheaply; a validation retry
// appends only to the end, so the prefix stays byte-identical and still hits. For
// OpenAI-compatible providers the prompt is sent as one joined string.
export function buildRequest(config, prompt, { cachePrefix = null } = {}) {
  if (config.provider === 'anthropic') {
    let content = prompt;
    if (cachePrefix && typeof prompt === 'string' && cachePrefix.length > 0 && prompt.startsWith(cachePrefix)) {
      content = [
        { type: 'text', text: cachePrefix, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: prompt.slice(cachePrefix.length) }
      ];
    }
    return {
      url: 'https://api.anthropic.com/v1/messages',
      options: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: config.maxTokens ?? DEFAULT_MAX_TOKENS,
          messages: [{ role: 'user', content }]
        })
      }
    };
  }

  // openai (and OpenAI-compatible services via OPENAI_BASE_URL). The two parts are
  // already joined in `prompt`; cachePrefix is not used. Only send max_tokens when
  // QX_MAX_TOKENS was set; otherwise let the service default.
  const openaiBody = {
    model: config.model,
    messages: [{ role: 'user', content: prompt }]
  };
  if (typeof config.maxTokens === 'number') {
    openaiBody.max_tokens = config.maxTokens;
  }
  return {
    url: `${config.baseUrl}/chat/completions`,
    options: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify(openaiBody)
    }
  };
}

// Pull the assistant's text out of the provider's response body.
export function extractText(config, body) {
  if (config.provider === 'anthropic') {
    const parts = (body.content || []).filter((b) => b.type === 'text').map((b) => b.text);
    return parts.join('');
  }
  return body.choices?.[0]?.message?.content ?? '';
}

// Pull token usage out of the provider's response body. Returns
// { inputTokens, outputTokens, cacheWriteTokens, cacheReadTokens }. Anthropic
// reports the cached tokens separately (its `input_tokens` excludes them), so the
// cost must add them back (Phase R6); OpenAI-compatible providers report no cache
// split, so those fields are null.
export function extractUsage(config, body) {
  const usage = body.usage || {};
  if (config.provider === 'anthropic') {
    return {
      inputTokens: usage.input_tokens ?? null,
      outputTokens: usage.output_tokens ?? null,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? null,
      cacheReadTokens: usage.cache_read_input_tokens ?? null
    };
  }
  return {
    inputTokens: usage.prompt_tokens ?? null,
    outputTokens: usage.completion_tokens ?? null,
    cacheWriteTokens: null,
    cacheReadTokens: null
  };
}

// A plain hint for the owner when a paid call fails because the account has no
// credit. Returns a sentence, or null when the error is not about credit.
export function creditHint(err) {
  const m = String((err && err.message) || '');
  if (/credit balance|insufficient_quota|billing/i.test(m)) {
    return 'Your account with the model provider has no credit left. Add some (for Anthropic: https://console.anthropic.com/settings/billing).';
  }
  return null;
}

// Why no further call can succeed: no credit, a key that is refused, no internet.
// Null for an error that belongs to one call alone.
export function providerGone(err) {
  const m = String((err && err.message) || '');
  if (creditHint(err)) return creditHint(err);
  if (/failed with HTTP (401|403)\b/.test(m)) return 'The model provider does not accept your key (any more).';
  if (/\((ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH|ECONNREFUSED)\)/.test(m)) {
    return 'The model provider cannot be reached. Check your internet connection.';
  }
  return null;
}

// Transient provider failures worth retrying (Phase R10): rate limiting (429),
// server errors (500/502/503) and Anthropic's overloaded status (529). A dropped
// connection shows up as a thrown fetch error and is retried too. Everything else
// (e.g. 400, 401, 404) is a real error and is thrown at once.
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 529]);
const MAX_RETRIES = 3;

// Wait before the next attempt: honor a Retry-After header (seconds, or an HTTP
// date) when the provider sends one, else back off 1s, 2s, 4s.
function backoffMs(attempt) {
  return 1000 * 2 ** attempt;
}
function retryAfterMs(res) {
  const header = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const when = Date.parse(header);
  return Number.isNaN(when) ? null : Math.max(0, when - Date.now());
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Send one prompt and return { text, usage }. fetchImpl and sleep are injectable
// for tests; a retryable HTTP status or a dropped connection is retried up to
// `maxRetries` times with increasing waits, honoring Retry-After (Phase R10).
export async function callModel(
  config,
  prompt,
  { fetchImpl = globalThis.fetch, sleep = defaultSleep, maxRetries = MAX_RETRIES, cachePrefix = null } = {}
) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  const { url, options } = buildRequest(config, prompt, { cachePrefix });

  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, options);
    } catch (err) {
      // A dropped connection or other network error.
      if (attempt < maxRetries) {
        await sleep(backoffMs(attempt));
        continue;
      }
      const code = (err.cause && err.cause.code) || err.code;
      throw new QxError(`Provider request failed: ${err.message}${code ? ` (${code})` : ''}`.trim());
    }

    if (!res.ok) {
      if (RETRYABLE_STATUS.has(res.status) && attempt < maxRetries) {
        await sleep(retryAfterMs(res) ?? backoffMs(attempt));
        continue;
      }
      let detail = '';
      try {
        detail = await res.text();
      } catch {
        detail = '';
      }
      throw new QxError(`Provider request failed with HTTP ${res.status}. ${detail}`.trim());
    }

    const body = await res.json();
    return { text: extractText(config, body), usage: extractUsage(config, body) };
  }
}
