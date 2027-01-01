import { createOpenAlexClient, OPENALEX_API_BASE } from './openalex.js';
import { QxError } from './errors.js';

export { creditHint } from './provider.js';

// Phase Z3 — the keys a `go` run needs, without ever writing one to a file, a log or
// a commit. Keys are used from the environment when they are there; a missing one is
// asked for and kept only in the `env` object handed from step to step, never in
// process.env.

// Thrown when the owner presses Ctrl+C at a hidden prompt.
export class InputCancelled extends QxError {
  constructor() {
    super('Cancelled.');
    this.name = 'InputCancelled';
  }
}

// The provider for a run. QX_PROVIDER is used when set; when it is missing and every
// model in the config starts with "claude-", it is "anthropic" (Z3). Otherwise the
// owner must set QX_PROVIDER, so we leave it unset and let the key check report it.
export function resolveProvider(env, config) {
  if (env.QX_PROVIDER) return env.QX_PROVIDER;
  const models = Object.values((config && config.models) || {});
  if (models.length && models.every((m) => String(m).startsWith('claude-'))) return 'anthropic';
  return null;
}

// The API-key variable a provider needs.
export function providerKeyName(provider) {
  if (provider === 'anthropic') return 'ANTHROPIC_API_KEY';
  if (provider === 'openai') return 'OPENAI_API_KEY';
  return null;
}

// The key variables a run needs: the provider's, plus OpenAlex (the search source
// for updates). Returns [{ name, why }].
export function requiredKeys(provider) {
  const keys = [];
  const pk = providerKeyName(provider);
  if (pk) keys.push({ name: pk, why: provider === 'anthropic' ? 'Anthropic' : 'the model provider' });
  keys.push({ name: 'OPENALEX_API_KEY', why: 'OpenAlex (the free paper search)' });
  return keys;
}

// Read one line from a terminal without showing it (Z3). Handles backspace, Ctrl+C
// and Windows line ends. Works on any stream with on/removeListener/resume/pause and
// an optional setRawMode, so tests drive it without a real TTY. Releases the stream
// on the way out so a readline question straight after reads the same keyboard.
export function readHidden(promptText, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve, reject) => {
    if (promptText) output.write(promptText);
    let buf = '';
    const couldRaw = typeof input.setRawMode === 'function';
    const wasRaw = Boolean(input.isRaw);
    if (couldRaw) input.setRawMode(true);
    if (typeof input.resume === 'function') input.resume();
    if (typeof input.setEncoding === 'function') input.setEncoding('utf8');

    const cleanup = () => {
      input.removeListener('data', onData);
      if (couldRaw) {
        try {
          input.setRawMode(wasRaw);
        } catch {
          /* ignore */
        }
      }
      if (typeof input.pause === 'function') input.pause();
    };

    const NL = String.fromCharCode(10);
    const onData = (chunk) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      for (const c of text) {
        const code = c.codePointAt(0);
        if (code === 10 || code === 13) {
          cleanup();
          output.write(NL);
          resolve(buf);
          return;
        }
        if (code === 3) {
          cleanup();
          output.write(NL);
          reject(new InputCancelled());
          return;
        }
        if (code === 4) {
          cleanup();
          output.write(NL);
          resolve(buf);
          return;
        }
        if (code === 8 || code === 127) {
          buf = buf.slice(0, -1);
          continue;
        }
        buf += c;
      }
    };
    input.on('data', onData);
  });
}

// Make sure every needed key is in the returned env, asking for a missing one with a
// hidden prompt. The asked key goes only into the returned env (a fresh object),
// never into process.env. Stops, naming the variable, when a key is missing and
// there is no keyboard.
export async function ensureKeys({
  config,
  baseEnv = process.env,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  input = process.stdin,
  output = process.stdout,
  readKey = readHidden,
  logger = console
}) {
  const env = { ...baseEnv };
  const provider = resolveProvider(env, config);
  if (!provider) {
    throw new QxError('Set QX_PROVIDER to "anthropic" or "openai" (it is not needed when every model name starts with "claude-").');
  }
  env.QX_PROVIDER = provider;

  const needed = requiredKeys(provider);
  for (const { name, why } of needed) {
    if (env[name]) continue;
    if (!interactive) {
      throw new QxError(`Missing ${name} (${why}). Set it in the environment, or run in a terminal so it can be typed.`);
    }
    const label =
      name === 'ANTHROPIC_API_KEY'
        ? 'Paste your Anthropic key. It is not shown, not saved, and forgotten when this run ends.\n> '
        : `Paste your ${why} key. It is not shown, not saved, and forgotten when this run ends.\n> `;
    const value = (await readKey(label, { input, output })).trim();
    if (!value) throw new QxError(`No ${name} was entered.`);
    env[name] = value;
  }
  return { env, provider };
}

// The key values in use, for redaction and the pre-commit scan.
export function keyValuesInUse(env) {
  return ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENALEX_API_KEY']
    .map((n) => env[n])
    .filter((v) => typeof v === 'string' && v.length >= 8);
}

// A logger that replaces every key in use by "[key]" before anything is shown (Z3).
export function redactingLogger(logger, keys) {
  const list = (keys || []).filter(Boolean);
  const scrub = (arg) => {
    if (typeof arg !== 'string') return arg;
    let out = arg;
    for (const k of list) out = out.split(k).join('[key]');
    return out;
  };
  return {
    log: (...args) => logger.log(...args.map(scrub)),
    error: (...args) => logger.error(...args.map(scrub))
  };
}

// Whether a string looks like an Anthropic key (for the pre-commit scan, which also
// searches for the exact keys in use).
export function looksLikeAnthropicKey(text) {
  return /sk-ant-[A-Za-z0-9_\-]{8,}/.test(String(text || ''));
}

// Check the keys before anything is spent, for free (Z3). Anthropic: GET
// /v1/models/<model> for each model (401 wrong key; 404 model not available).
// OpenAlex: one small request through the existing client. Returns
// { ok, problems: [...] }. Credit cannot be checked in advance.
export async function checkKeys({ env, config, fetchImpl = globalThis.fetch, logger = console }) {
  const problems = [];
  // No answer within 20 seconds counts as not reachable.
  const fetchSoon = (url, options = {}) => fetchImpl(url, { ...options, signal: AbortSignal.timeout(20000) });
  const provider = env.QX_PROVIDER;
  const models = [...new Set(Object.values((config && config.models) || {}))];

  if (provider === 'anthropic') {
    for (const model of models) {
      let res;
      try {
        res = await fetchSoon(`https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`, {
          method: 'GET',
          headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }
        });
      } catch (err) {
        problems.push(`Anthropic could not be reached (${err.message}). Check your internet connection.`);
        break;
      }
      if (res.status === 401) {
        problems.push('the Anthropic key was refused. Check that it was pasted whole.');
        break; // one 401 is enough; every model would say the same
      } else if (res.status === 404) {
        problems.push(`the model "${model}" is not available to this Anthropic key.`);
      } else if (!res.ok) {
        problems.push(`Anthropic answered ${res.status} when checking "${model}".`);
      }
    }
  } else if (provider === 'openai') {
    // OpenAI-compatible providers have no free per-model check; the first paid call
    // will report a bad key. Nothing to do here.
  }

  // OpenAlex: one tiny request.
  try {
    const client = createOpenAlexClient({ apiKey: env.OPENALEX_API_KEY, fetchImpl, logger: { log() {} }, minIntervalMs: 0, timeoutMs: 20000, maxRetries: 1 });
    await client.request(`${OPENALEX_API_BASE}?per_page=1&api_key=${encodeURIComponent(env.OPENALEX_API_KEY || '')}`);
  } catch (err) {
    // The client's message never contains the key.
    problems.push(`the OpenAlex key could not be used (${err.message}).`);
  }

  return { ok: problems.length === 0, problems };
}
