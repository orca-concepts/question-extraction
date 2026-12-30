import { QxError, RateLimitError, MAX_SLEEP_MS } from '../errors.js';

// Phase V (docs/MISSING_SOURCES.md): a shared rate-limited HTTP client, the same
// shape as the arXiv and OpenAlex clients (one connection at a time, a minimum
// interval between requests, retry on throttling/transport errors honoring
// Retry-After). Used by the OpenReview, ACL Anthology, LessWrong and site clients
// so each does not re-implement the pattern. `fetchImpl`, `now` and `sleep` are
// injectable so tests drive a fake clock with no real network.

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DEFAULT_RETRYABLE = new Set([429, 500, 502, 503, 504]);
const DEFAULT_TIMEOUT_MS = 60000;
// Pages and site lists (OpenReview, ACL, LessWrong, generic sites) are cheap and plenty:
// at most two short retries (point 3), so a dead address or a 503 costs ~25 s, not the 15
// minutes the old 30/60/120/240/480 s backoff cost. Retry-After is NOT sat out here; the
// long waits stay only for arXiv, OpenAlex and Semantic Scholar, which have their own
// clients. Override with `backoffsMs` for a test.
const DEFAULT_PAGE_BACKOFFS_MS = [5000, 20000];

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
  // The short page/list backoff schedule (point 3). The number of retries is its length.
  backoffsMs = DEFAULT_PAGE_BACKOFFS_MS,
  maxRetries = backoffsMs.length,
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
          // Two short retries only (point 3): the fixed 5 s / 20 s schedule, not the
          // server's (possibly huge) Retry-After. A dead address costs ~25 s, not minutes.
          const ms = backoffsMs[Math.min(retries, backoffsMs.length - 1)];
          if (ms > maxWaitMs) {
            throw new RateLimitError(label, Math.round(ms / 1000), { resetAtMs: now() + ms });
          }
          retries += 1;
          logger.log(`${label} ${reason}; waiting ${Math.round(ms / 1000)} s before retrying (${retries}/${maxRetries}).`);
          await sleep(ms);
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
