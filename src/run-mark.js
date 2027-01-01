import { existsSync, readFileSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runPaths } from './runs.js';
import { writeFileAtomic } from './atomic.js';

// Phase Z4 — never two owners spending on one graph at once. Two marks:
//   - running.json, in the GitHub project, seen by every owner: { id, started_at }.
//     It carries no name; who it was is in the commit that added it.
//   - cache/own-run.json, on this computer only: { id, status } where status is
//     "looking", "running" or "finished". cache/ is git-ignored, so a new owner's
//     computer has none.
// The table in `decideRunAction` turns the two marks (and whether GitHub is ahead,
// and whether files were changed by hand) into what `go` does. It is pure, so every
// row is a test with no model and no network.

// --- running.json (in the project) ------------------------------------------

export function runningPath(dir) {
  return join(dir, 'running.json');
}

export function readRunning(dir) {
  const p = runningPath(dir);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

export function writeRunning(dir, { id, startedAt }) {
  writeFileAtomic(runningPath(dir), JSON.stringify({ id, started_at: startedAt }, null, 2) + '\n');
}

export function removeRunning(dir) {
  const p = runningPath(dir);
  if (existsSync(p)) unlinkSync(p);
}

// --- cache/own-run.json (this computer) --------------------------------------

export function ownRunPath(dir) {
  return join(runPaths(dir).cacheDir, 'own-run.json');
}

export function readOwnRun(dir) {
  const p = ownRunPath(dir);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

// cache/ always exists in a run folder (init makes it), but a freshly cloned graph
// has none, so make sure it is there before writing.
// `more`: what a later "go" needs to go on, such as the commit it started from.
export function writeOwnRun(dir, { id, status, startedAt = null, ...more }) {
  const cacheDir = runPaths(dir).cacheDir;
  mkdirSync(cacheDir, { recursive: true });
  writeFileAtomic(ownRunPath(dir), JSON.stringify({ id, status, started_at: startedAt, ...more }, null, 2) + '\n');
}

export function clearOwnRun(dir) {
  const p = ownRunPath(dir);
  if (existsSync(p)) unlinkSync(p);
}

// --- The decision table (Z4) -------------------------------------------------

// Inputs:
//   localStatus  : "looking" | "running" | "finished" | null  (cache/own-run.json)
//   ours         : does the project's running.json carry OUR id?
//   remoteMark   : is there a running.json in the project at all?
//   remoteNewer  : is GitHub ahead of this computer (commits we do not have)?
//   localChanges : were tracked project files changed by hand here?
//   takeOver     : did the owner pass `take over`?
//
// Returns { action, message? } where action is one of:
//   'proceed'         start (or continue) a run from the current state
//   'take-newer'      fast-forward to GitHub, then start
//   'resume'          our own unfinished run; continue where it stopped
//   'send'            our run finished earlier; only send the results
//   'set-aside-looking' an unconfirmed earlier try; stash it and start anew
//   'ask-save'        hand changes, GitHub unchanged; ask to save them first
//   'ask-takeover'    someone else's running mark; ask, set aside, take newer
//   'stop-changed-diverged'  hand changes AND GitHub ahead; stop, list both
//   'stop-another'    another owner is running; stop (unless takeOver)
export function decideRunAction({
  localStatus = null,
  ours = false,
  remoteMark = false,
  remoteNewer = false,
  localChanges = false,
  takeOver = false
} = {}) {
  // An unconfirmed earlier try wins over everything: it was never paid for, so it is
  // set aside and the run starts anew (row 4, "any" on GitHub).
  if (localStatus === 'looking') {
    return { action: 'set-aside-looking' };
  }

  if (localStatus === 'running') {
    if (remoteMark && ours) return { action: 'resume' }; // row 5
    // Someone took over (no mark, or another one): set the unfinished work aside
    // after asking, and take the newer state (row 6).
    return { action: 'ask-takeover' };
  }

  if (localStatus === 'finished') {
    if (remoteMark && ours) return { action: 'send' }; // row 7
    // Our results are finished but the mark is gone or another owner's: someone took
    // over. Treat it as a take-over decision rather than silently re-sending.
    return { action: 'ask-takeover' };
  }

  // localStatus === null: nothing active on this computer.
  if (remoteMark) {
    // Another owner's mark (it cannot be ours — we hold no local id). Row 8.
    if (takeOver) return { action: 'take-newer' };
    return { action: 'stop-another' };
  }

  // No remote mark.
  if (localChanges && remoteNewer) return { action: 'stop-changed-diverged' }; // row 3
  if (localChanges) return { action: 'ask-save' }; // row 2 (GitHub unchanged)
  if (remoteNewer) return { action: 'take-newer' }; // row 1
  return { action: 'proceed' };
}
