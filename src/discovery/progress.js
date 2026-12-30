// Phase V (point 7): a tiny progress reporter. Any step that can run longer than a
// minute prints how much there is to do and the expected time at the start, then a
// line about every minute (what it is doing, how many of how many), so the developer
// can tell from the window that it is still working. `now` returns milliseconds and
// is injectable so tests drive a fake clock.

function fmtDur(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${(m / 60).toFixed(1)} h`;
}

// Start a step. `total` is the number of items; `perItemMs` the expected time per item
// (from the service's rate limit), used only for the opening estimate. Returns
// `{ tick(done), done() }`.
export function startProgress(logger, label, total, { now = () => Date.now(), perItemMs = 0, intervalMs = 60000 } = {}) {
  const t0 = now();
  let lastLog = t0;
  if (total > 0) {
    const eta = perItemMs ? `, about ${fmtDur((total * perItemMs) / 1000)} at this rate` : '';
    logger.log(`${label}: ${total} to do${eta}.`);
  }
  return {
    tick(done) {
      const t = now();
      if (t - lastLog < intervalMs || done >= total) return;
      lastLog = t;
      const elapsed = (t - t0) / 1000;
      const left = done > 0 ? (elapsed / done) * (total - done) : 0;
      logger.log(`${label}: ${done}/${total} (${fmtDur(elapsed)} elapsed${left ? `, about ${fmtDur(left)} left` : ''}).`);
    },
    done() {
      if (total <= 0) return;
      logger.log(`${label}: done, ${total}/${total} in ${fmtDur((now() - t0) / 1000)}.`);
    }
  };
}

export { fmtDur };
