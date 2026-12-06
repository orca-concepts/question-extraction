import { QxError } from './errors.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const MAX_TOKENS = 4096;

// Read provider settings from the environment, failing with a clear message
// that names the first missing variable. API keys are never logged.
export function getProviderConfig(env = process.env) {
  const provider = env.QX_PROVIDER;
  if (!provider) {
    throw new QxError('Missing required environment variable: QX_PROVIDER (set it to "anthropic" or "openai").');
  }
  if (provider !== 'anthropic' && provider !== 'openai') {
    throw new QxError(`Unsupported QX_PROVIDER: "${provider}" (expected "anthropic" or "openai").`);
  }

  const model = env.QX_MODEL;
  if (!model) {
    throw new QxError('Missing required environment variable: QX_MODEL.');
  }

  if (provider === 'anthropic') {
    const apiKey = env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new QxError('Missing required environment variable: ANTHROPIC_API_KEY.');
    }
    return { provider, model, apiKey };
  }

  const apiKey = env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new QxError('Missing required environment variable: OPENAI_API_KEY.');
  }
  const baseUrl = (env.OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, '');
  return { provider, model, apiKey, baseUrl };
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
          max_tokens: MAX_TOKENS,
          messages: [{ role: 'user', content: prompt }]
        })
      }
    };
  }

  // openai (and OpenAI-compatible services via OPENAI_BASE_URL)
  return {
    url: `${config.baseUrl}/chat/completions`,
    options: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: prompt }]
      })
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

// Send one prompt and return the assistant's text. fetchImpl is injectable for tests.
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
  return extractText(config, body);
}
