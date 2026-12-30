import { QxError, RateLimitError, MAX_SLEEP_MS } from '../errors.js';

// Phase V (docs/MISSING_SOURCES.md): a shared rate-limited HTTP client, the same
// shape as the arXiv and OpenAlex clients (one connection at a time, a minimum
// interval between requests, retry on throttling/transport errors honoring
// Retry-After). Used by the OpenReview, ACL Anthology, LessWrong and site clients
// so each does not re-implement the pattern. `fetchImpl`, `now` and `sleep` are
// injectable so tests drive a fake clock with no real network.

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DEFAULT_RETRYABLE = new Set([429, 500, 502, 503, 504]);
const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_TIMEOUT_MS = 60000;

function isTimeoutError(err) {
  return Boolean(err) && (err.name === 'TimeoutError' || err.name === 'AbortError');
}
function describeTransportError(err) {
  if (isTimeoutError(err)) return 'request timed out';
  return `network error (${(err && err.message) || err})`;
}
function getHeader(res, name) {
  const headers = res.headers;
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  return headers[name] ?? headers[name.toLowerCase()] ?? null;
}
function retryAfterSeconds(res) {
  const raw = getHeader(res, 'retry-after');
  if (raw == null) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

export function createRateLimitedClient({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  minIntervalMs = 1000,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  headers = {},
  retryableStatuses = DEFAULT_RETRYABLE,
  maxRetries = DEFAULT_MAX_RETRIES,
  // A wait longer than this is not sat out (point 5): the client throws instead.
  maxWaitMs = MAX_SLEEP_MS,
  label = 'request',
  logger = console
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new QxError('No fetch implementation available (Node 18+ provides a global fetch).');
  }
  let chain = Promise.resolve();
  let lastRequestAt = -Infinity;

  // Read `url` with the chosen reader. `allowStatuses` lists non-ok statuses the
  // caller wants handled rather than thrown (e.g. 404 for a missing robots.txt);
  // the resolved value then carries { notOk: true, status }. `init` adds per-request
  // fetch options (method, body, extra headers) for POST endpoints such as GraphQL.
  function schedule(url, read, { allowStatuses = [], init = {} } = {}) {
    const task = chain.then(async () => {
      let retries = 0;
      for (;;) {
        const wait = minIntervalMs - (now() - lastRequestAt);
        if (wait > 0) await sleep(wait);
        lastRequestAt = now();

        let res = null;
        let caught = null;
        try {
          res = await fetchImpl(url, {
            ...init,
            headers: { ...headers, ...(init.headers || {}) },
            signal: AbortSignal.timeout(timeoutMs)
          });
        } catch (err) {
          caught = err;
        }
        if (!caught && res.ok) return read(res);
        if (!caught && allowStatuses.includes(res.status)) return { notOk: true, status: res.status };

        const status = caught ? null : res.status;
        const retryable = caught != null || retryableStatuses.has(status);
        const reason = caught ? describeTransportError(caught) : `returned HTTP ${status}`;
        if (retryable && retries < maxRetries) {
          const seconds = (caught ? null : retryAfterSeconds(res)) ?? 30 * 2 ** retries;
          if (seconds * 1000 > maxWaitMs) {
            throw new RateLimitError(label, seconds, { resetAtMs: now() + seconds * 1000 });
          }
          retries += 1;
          logger.log(`${label} ${reason}; waiting ${seconds} s before retrying.`);
          await sleep(seconds * 1000);
          continue;
        }
        if (retryable) {
          throw new QxError(
            caught
              ? `${label} failed (${describeTransportError(caught)}) after ${maxRetries} retries.`
              : `${label} failed with HTTP ${status} after ${maxRetries} retries.`
          );
        }
        throw new QxError(`${label} failed with HTTP ${status}.`);
      }
    });
    chain = task.then(
      () => {},
      () => {}
    );
    return task;
  }

  return {
    requestJson: (url, opts) => schedule(url, (res) => res.json(), opts),
    requestText: (url, opts) => schedule(url, (res) => res.text(), opts)
  };
}
