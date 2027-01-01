import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { QxError } from './errors.js';

// Every call to Git in the tool goes through this one module (Phase Z1). It always
// uses execFile('git', [...]) with an argument array, never a shell, so a run name,
// an address or a commit message can never be interpreted as a shell command.
//
// Git never receives an API key: it runs with process.env (the asked keys live only
// in go's own env object, never in process.env), and GIT_TERMINAL_PROMPT=0 stops it
// from ever pausing for a password, so a missing right fails fast instead of hanging.

// Run git once. Resolves { code, stdout, stderr } for any exit code (never rejects
// for a non-zero exit); rejects only when git itself cannot be launched.
export function gitRaw(args, { cwd = process.cwd(), env = process.env, maxBuffer = 64 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      // LC_ALL=C: the reasons below are read from Git's own English texts.
      { cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', LANGUAGE: 'C' }, maxBuffer, windowsHide: true },
      (err, stdout, stderr) => {
        if (err && typeof err.code !== 'number') {
          // git not found, or it could not be spawned at all.
          reject(new QxError(`Could not run git (${err.message}). Is Git installed and on the PATH?`));
          return;
        }
        resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
      }
    );
  });
}

// Run git and throw a QxError when it exits non-zero. Returns the trimmed stdout.
export async function git(args, opts = {}) {
  const { code, stdout, stderr } = await gitRaw(args, opts);
  if (code !== 0) {
    const detail = (stderr || stdout || '').trim();
    throw new QxError(`git ${args[0]} failed: ${detail}`);
  }
  return stdout;
}

// Whether git can run at all (for the setup check).
export async function gitAvailable(opts = {}) {
  try {
    const { code } = await gitRaw(['--version'], opts);
    return code === 0;
  } catch {
    return false;
  }
}

// A folder is a git working tree when it holds a .git (folder or file).
export function isRepo(dir) {
  return existsSync(join(dir, '.git'));
}

// Read a git config value (e.g. user.name), or '' when it is not set.
export async function configGet(dir, key, opts = {}) {
  const { code, stdout } = await gitRaw(['config', '--get', key], { cwd: dir, ...opts });
  return code === 0 ? stdout.trim() : '';
}

export async function init(dir, opts = {}) {
  // -b main so the first branch is always "main", whatever the user's git default.
  const { code } = await gitRaw(['init', '-b', 'main'], { cwd: dir, ...opts });
  if (code !== 0) {
    // Older git without -b: init then rename.
    await git(['init'], { cwd: dir, ...opts });
    await gitRaw(['branch', '-M', 'main'], { cwd: dir, ...opts });
  }
}

export async function setRemote(dir, url, name = 'origin', opts = {}) {
  const { code } = await gitRaw(['remote', 'add', name, url], { cwd: dir, ...opts });
  if (code !== 0) await git(['remote', 'set-url', name, url], { cwd: dir, ...opts });
}

export async function getRemoteUrl(dir, name = 'origin', opts = {}) {
  const { code, stdout } = await gitRaw(['remote', 'get-url', name], { cwd: dir, ...opts });
  return code === 0 ? stdout.trim() : '';
}

// Stage only the given paths (never "git add ." — Phase Z1). Paths are relative to
// the project folder; a path that does not exist is skipped by git's pathspec.
export async function add(dir, paths, opts = {}) {
  const list = (Array.isArray(paths) ? paths : [paths]).filter(Boolean);
  if (!list.length) return;
  await git(['add', '--', ...list], { cwd: dir, ...opts });
}

// Commit with a message passed as an argument (never through a shell), under the
// given author identity when provided. Returns true when a commit was made, false
// when there was nothing staged.
// `only`: commit just these paths, whatever else is staged or changed.
export async function commit(dir, message, { only = null, ...opts } = {}) {
  const args = ['commit', '-m', message];
  if (only) args.push('--only', '--', ...only);
  const { code, stdout, stderr } = await gitRaw(args, { cwd: dir, ...opts });
  if (code === 0) return true;
  const text = `${stdout}\n${stderr}`;
  if (/nothing to commit|no changes added|nothing added/i.test(text)) return false;
  throw new QxError(`git commit failed: ${(stderr || stdout).trim()}`);
}

// Why GitHub could not be reached at all, in the words `go` can act on, or null.
export function accessProblem(text) {
  if (/could not resolve host|failed to connect|couldn't connect|connection (?:timed out|refused|reset)|network is unreachable|operation timed out/i.test(text)) {
    return { reason: 'offline', message: 'GitHub could not be reached' };
  }
  if (/terminal prompts disabled|could not read (?:username|password)|authentication failed|invalid username or (?:password|token)/i.test(text)) {
    return { reason: 'not-signed-in', message: 'this computer is not signed in to GitHub' };
  }
  return null;
}

// Push a branch. Returns { ok, reason } — ok:false with a plain reason when the
// push is refused (someone pushed first, or no right to write), so the caller can
// stop without spending. A transport or unknown failure throws.
export async function push(dir, { remote = 'origin', branch = 'main', dryRun = false, env, force = false } = {}) {
  const args = ['push'];
  if (dryRun) args.push('--dry-run');
  if (force) args.push('--force-with-lease');
  args.push(remote, `HEAD:${branch}`);
  const { code, stdout, stderr } = await gitRaw(args, { cwd: dir, env });
  if (code === 0) return { ok: true };
  const text = `${stdout}\n${stderr}`;
  const other = accessProblem(text);
  if (other) return { ok: false, ...other };
  if (/non-fast-forward|fetch first|tip of your current branch is behind|\[rejected\]/i.test(text)) {
    return { ok: false, reason: 'behind', message: 'someone else pushed first' };
  }
  if (/permission|denied|403|not authorized|protected branch|hook declined/i.test(text)) {
    return { ok: false, reason: 'no-right', message: 'this computer may not write to the project' };
  }
  throw new QxError(`git push failed: ${(stderr || stdout).trim()}`);
}

export async function fetch(dir, { remote = 'origin', env } = {}) {
  await git(['fetch', remote], { cwd: dir, env });
}

// Fast-forward the current branch to the remote's branch. Returns false when the
// local branch is not a clean fast-forward (the caller then decides).
export async function fastForward(dir, { remote = 'origin', branch = 'main', env } = {}) {
  const { code } = await gitRaw(['merge', '--ff-only', `${remote}/${branch}`], { cwd: dir, env });
  return code === 0;
}

export async function clone(url, dest, { env } = {}) {
  await git(['clone', url, dest], { env });
}

// List the refs of a remote without cloning (to see whether a project is empty).
// Returns an array of ref names ([] for an empty project).
export async function lsRemote(url, { env } = {}) {
  const { code, stdout, stderr } = await gitRaw(['ls-remote', url], { env });
  if (code !== 0) throw new QxError(`Could not read the GitHub project at ${url}: ${(stderr || stdout).trim()}`);
  return stdout.split('\n').map((l) => l.trim()).filter(Boolean);
}

// Read a file's content from a remote-tracking branch (e.g. origin/main) without
// touching the working tree, so `go` can see the project's running.json before it
// decides to fast-forward. Returns null when the file is not there. Assumes a prior
// fetch.
export async function remoteFile(dir, path, { remote = 'origin', branch = 'main', env } = {}) {
  const { code, stdout } = await gitRaw(['show', `${remote}/${branch}:${path}`], { cwd: dir, env });
  return code === 0 ? stdout : null;
}

// Remove a file in the next commit (git rm). `--ignore-unmatch` so removing a file
// that is not tracked is not an error.
export async function rm(dir, path, { env, cached = false } = {}) {
  const args = ['rm', '--ignore-unmatch', '-q'];
  if (cached) args.push('--cached');
  args.push('--', path);
  await git(args, { cwd: dir, env });
}

export async function revParse(dir, ref, opts = {}) {
  const { code, stdout } = await gitRaw(['rev-parse', ref], { cwd: dir, ...opts });
  return code === 0 ? stdout.trim() : '';
}

// The number of commits on `remote/branch` that are not on HEAD (how far behind we
// are). 0 means up to date. Assumes a prior fetch.
export async function behindCount(dir, { remote = 'origin', branch = 'main', env } = {}) {
  const { code, stdout } = await gitRaw(['rev-list', '--count', `HEAD..${remote}/${branch}`], { cwd: dir, env });
  return code === 0 ? Number(stdout.trim()) || 0 : 0;
}

// How many commits here are not on the remote branch yet. Assumes a prior fetch.
export async function aheadCount(dir, { remote = 'origin', branch = 'main', env } = {}) {
  const { code, stdout } = await gitRaw(['rev-list', '--count', `${remote}/${branch}..HEAD`], { cwd: dir, env });
  return code === 0 ? Number(stdout.trim()) || 0 : 0;
}

// Go back to an earlier commit and leave every file as it is.
export async function resetKeepingFiles(dir, ref, { env } = {}) {
  await git(['reset', '-q', '--mixed', ref], { cwd: dir, env });
}

// Put the commits made here on top of the remote's. False (and nothing changed) when
// the two do not fit together.
export async function rebaseOnRemote(dir, { remote = 'origin', branch = 'main', env } = {}) {
  const { code } = await gitRaw(['rebase', `${remote}/${branch}`], { cwd: dir, env });
  if (code === 0) return true;
  await gitRaw(['rebase', '--abort'], { cwd: dir, env });
  return false;
}

// A file's content at any commit, or null.
export async function fileAt(dir, ref, path, { env } = {}) {
  if (!ref) return null;
  const { code, stdout } = await gitRaw(['show', `${ref}:${path}`], { cwd: dir, env });
  return code === 0 ? stdout : null;
}

// Stage these paths with everything that happened to them, deletions included. A path
// that neither exists nor is tracked is left out (Git would refuse the whole call).
export async function addAll(dir, paths, { env } = {}) {
  const known = [];
  for (const p of paths) {
    if (existsSync(join(dir, p))) known.push(p);
    else if ((await git(['ls-files', '--', p], { cwd: dir, env })).trim()) known.push(p);
  }
  if (known.length) await git(['add', '-A', '--', ...known], { cwd: dir, env });
}

// The project files changed here and not committed: changed, deleted or new. Anything
// ignored (cache/) never counts. Restricted to the given pathspecs. Returns the list
// of paths ([] when the working tree is clean).
export async function changedTracked(dir, paths = [], { env } = {}) {
  const args = ['status', '--porcelain', '--untracked-files=all'];
  if (paths.length) args.push('--', ...paths);
  const { stdout } = await gitRaw(args, { cwd: dir, env });
  return stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^\S+\s+/, ''));
}

// Set the unfinished work aside without losing it (Phase Z4 "sets aside"): a named
// stash that includes untracked files. Returns true when something was stashed.
export async function stashPush(dir, message, { env } = {}) {
  const { code, stdout, stderr } = await gitRaw(['stash', 'push', '--include-untracked', '-m', message], { cwd: dir, env });
  if (code === 0) return !/No local changes to save/i.test(`${stdout}${stderr}`);
  throw new QxError(`git stash failed: ${(stderr || stdout).trim()}`);
}
