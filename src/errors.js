// A user-facing error: the CLI prints its message without a stack trace.
export class QxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QxError';
  }
}

// A rate-limit refusal whose wait is too long to sit out (Phase V, point 5): the
// service asked us to wait more than `maxWaitMs`, so we do NOT sleep. The caller
// stops asking that service for this run and carries on (discover), or stops with a
// clear message (corpus search / update). `seconds` is the wait the service asked
// for; `resetAtMs` is when the allowance comes back (epoch ms), when known.
export class RateLimitError extends QxError {
  constructor(service, seconds, { resetAtMs = null } = {}) {
    const hrs = seconds != null ? seconds / 3600 : null;
    const when = resetAtMs ? ` It comes back at about ${new Date(resetAtMs).toISOString()}.` : '';
    super(
      `${service}: today's allowance is used up — it asked us to wait ` +
        `${seconds != null ? `${Math.round(seconds)} s (about ${hrs.toFixed(1)} h)` : 'a very long time'}.` +
        `${when} Not waiting.`
    );
    this.name = 'RateLimitError';
    this.service = service;
    this.retryAfterSeconds = seconds ?? null;
    this.resetAtMs = resetAtMs;
    this.rateLimited = true;
  }
}

// Whether an error is a long-wait rate-limit refusal (so the caller stops asking
// that service rather than treating it as an ordinary failure).
export function isRateLimit(err) {
  return Boolean(err) && err.rateLimited === true;
}

// The threshold above which a wait is "too long to sit out": ten minutes. Used by
// every rate-limited client (Phase V, point 5).
export const MAX_SLEEP_MS = 600000;
