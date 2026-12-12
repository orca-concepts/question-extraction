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
export function buildRequest(config, prompt) {
  if (config.provider === 'anthropic') {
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
          messages: [{ role: 'user', content: prompt }]
        })
      }
    };
  }

  // openai (and OpenAI-compatible services via OPENAI_BASE_URL). Only send
  // max_tokens when QX_MAX_TOKENS was set; otherwise let the service default.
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
// { inputTokens, outputTokens }, each a number or null when absent.
export function extractUsage(config, body) {
  const usage = body.usage || {};
  if (config.provider === 'anthropic') {
    return {
      inputTokens: usage.input_tokens ?? null,
      outputTokens: usage.output_tokens ?? null
    };
  }
  return {
    inputTokens: usage.prompt_tokens ?? null,
    outputTokens: usage.completion_tokens ?? null
  };
}

// Send one prompt and return { text, usage }. fetchImpl is injectable for tests.
export async function callModel(config, prompt, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  const { url, options } = buildRequest(config, prompt);
  const res = await fetchImpl(url, options);
  if (!res.ok) {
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
