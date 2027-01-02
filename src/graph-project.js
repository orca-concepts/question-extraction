import { existsSync, statSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, chmodSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { rootDir, readJson } from './paths.js';
import { runsBaseDir, runDirFor, runPaths, readGraph, readConfig } from './runs.js';
import { writeFileAtomic } from './atomic.js';
import { assertValidGraph } from './validate.js';
import { latestUpdate } from './update-runs.js';
import { QxError } from './errors.js';
import * as Git from './git.js';

// Phase Z1 — a graph's working files become their own GitHub project, so any owner
// can keep the graph up to date from their own computer. The run folder itself
// carries the project's `.git`; the tool's own repository ignores `runs/`.

// The one list of files that belong to the graph's project, used by `publish` and
// `go` (each file only if it exists). `git add` always names files from this list,
// never everything. Folders end in "/". Trials, look-backs, run-log.txt, report.*,
// discovery/ and cache/ are deliberately left out.
export const PROJECT_FILES = [
  'config.json',
  'choices.json',
  'sources.json',
  'feedback.md',
  'papers.json',
  'stage1/',
  'graph.json',
  'notes.json',
  'root_candidates.json',
  'restructure_skip.json',
  'match_done.json',
  'link_named_done.json',
  'gaps_done.json',
  'conflicts_done.json',
  'compare_tags.json',
  'split_examined.json',
  'reasons.json',
  'approaches.json',
  'code_links.json',
  'later_work.json',
  'sentences.json',
  'updates/',
  'usage.jsonl',
  'orca-import.json',
  'orca-choices.json',
  // The files `publish` writes (always present after a publish):
  'qx-graph.json',
  '.gitattributes',
  '.gitignore',
  'README.md'
];

const TOOL_ADDRESS = 'https://github.com/orca-concepts/question-extraction';

// SPEC.md's version (its "Version X.Y." line) — the tool version a published graph
// records. Read here (not imported from the exporter) to keep this module light.
export function toolVersion() {
  const text = readFileSync(join(rootDir, 'SPEC.md'), 'utf8');
  const m = text.match(/Version\s+([\d]+(?:\.[\d]+)*)/);
  return m ? m[1] : '0';
}

// Compare two dotted version strings. -1 if a<b, 0 if equal, 1 if a>b.
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => Number(n) || 0);
  const pb = String(b).split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

// Remove a folder tree, clearing the read-only bit first so a Windows temporary
// clone (whose .git pack files are read-only) can be deleted. Never throws.
export function rmrf(path) {
  if (!existsSync(path)) return;
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    if (!existsSync(path)) return;
  } catch {
    /* fall through to the chmod walk */
  }
  const clear = (p) => {
    let st;
    try {
      st = lstatSync(p);
    } catch {
      return;
    }
    try {
      chmodSync(p, 0o700);
    } catch {
      /* ignore */
    }
    if (st.isDirectory()) {
      let entries = [];
      try {
        entries = readdirSync(p);
      } catch {
        entries = [];
      }
      for (const e of entries) clear(join(p, e));
    }
  };
  clear(path);
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    /* give up quietly; it is a temporary folder */
  }
}

// On Windows a virus scanner can hold a new folder for a moment, and renaming fails.
async function renameWithPatience(from, to) {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      if (i >= 9 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
        rmrf(from);
        throw new QxError(`Could not put the graph into ${to} (${err.message}). Nothing was fetched.`);
      }
      await new Promise((done) => setTimeout(done, 300));
    }
  }
}

async function askOnTerminal(text) {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(text)).trim();
  } finally {
    rl.close();
  }
}

// Whether an address is an https GitHub URL with no name or key embedded in it.
// `allowAnyRemote` (tests and the Check harness only, never the CLI) drops the
// https/github requirement so a local `git init --bare` folder can stand in for
// GitHub; the name/key safety checks still apply.
export function isCleanGitHubHttps(address, { allowAnyRemote = false } = {}) {
  if (allowAnyRemote) {
    // A bare file path (no ://) is fine in this mode.
    let u;
    try {
      u = new URL(String(address));
    } catch {
      return { ok: true }; // a plain filesystem path
    }
    if (u.username || u.password) return { ok: false, reason: 'the address must not carry a name or a key' };
    if (u.search) return { ok: false, reason: 'the address must not carry a query (it could hide a key)' };
    return { ok: true };
  }
  let u;
  try {
    u = new URL(String(address));
  } catch {
    return { ok: false, reason: 'that is not a web address' };
  }
  if (u.protocol !== 'https:') return { ok: false, reason: 'the address must start with https://' };
  if (u.username || u.password) return { ok: false, reason: 'the address must not carry a name or a key' };
  if (u.search) return { ok: false, reason: 'the address must not carry a query (it could hide a key)' };
  const host = u.hostname.toLowerCase();
  if (host !== 'github.com' && !host.endsWith('.github.com')) return { ok: false, reason: 'the address must be on github.com' };
  return { ok: true };
}

// The project files that exist in a run folder, each with its size in bytes.
export function projectFilesWithSizes(dir) {
  const out = [];
  const add = (rel, full) => {
    const st = statSync(full);
    if (st.isDirectory()) {
      for (const name of readdirSync(full)) add(`${rel}${rel.endsWith('/') ? '' : '/'}${name}`, join(full, name));
    } else {
      out.push({ path: rel, bytes: st.size });
    }
  };
  for (const entry of PROJECT_FILES) {
    const full = join(dir, entry);
    if (existsSync(full)) add(entry.replace(/\/$/, ''), full);
  }
  return out;
}

// The project files (from the list) that currently exist, as pathspecs for git add.
export function existingProjectPaths(dir) {
  return PROJECT_FILES.filter((p) => existsSync(join(dir, p.replace(/\/$/, ''))));
}

function humanBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// The four files `publish` writes. `.gitattributes` must be in the first commit so
// no computer ever rewrites line ends; README.md is written only when absent.
export function writePublishFiles(dir, { address, now = () => new Date() }) {
  const graph = readGraph(dir);
  const config = readConfig(dir);
  const runName = (graph.run && graph.run.name) || config.name || 'run';
  const field = config.field || (graph.run && graph.run.field) || runName;

  const qxGraph = {
    format: 'qx-graph/1',
    run: runName,
    name: field,
    orca: orcaAddressOf(dir),
    tool_version: toolVersion()
  };
  writeFileAtomic(join(dir, 'qx-graph.json'), JSON.stringify(qxGraph, null, 2) + '\n');

  // `* -text` turns off every line-end conversion, so a 9 MB file has the same
  // bytes on every computer.
  writeFileAtomic(join(dir, '.gitattributes'), '* -text\n');

  // Everything that is not on the list is ignored, so that setting unfinished work
  // aside (git stash) never takes the first owner's other files out of the folder.
  const ignore = ['# Only the files of the graph belong to this project.', '/*', ...[...PROJECT_FILES, 'running.json'].map((p) => `!/${p}`), '*.tmp-*', ''].join('\n');
  writeFileAtomic(join(dir, '.gitignore'), ignore);

  const readmePath = join(dir, 'README.md');
  if (!existsSync(readmePath)) {
    const orca = qxGraph.orca ? `\n\nOn Orca: ${qxGraph.orca}` : '';
    const readme =
      `# ${field}\n\n` +
      `These are the working files of a question graph for **${field}**.${orca}\n\n` +
      `The graph holds the questions that research papers ask and answer, sorted under the larger ` +
      `questions they help with. Its owners keep it up to date with the ` +
      `[question-extraction](${TOOL_ADDRESS}) tool and publish it on Orca.\n\n` +
      `## Keep it up to date\n\n` +
      `Once:\n\n` +
      '```sh\n' +
      `git clone ${TOOL_ADDRESS}\n` +
      `cd question-extraction\n` +
      `npm install\n` +
      `node src/cli.js get ${String(address || '').replace(/\.git$/, '')}\n` +
      '```\n\n' +
      `For every update:\n\n` +
      '```sh\n' +
      `node src/cli.js go\n` +
      '```\n\n' +
      `What you need, what it costs and what it asks: [the guide](${TOOL_ADDRESS}/blob/main/docs/RUN_A_GRAPH.md).\n\n` +
      `The questions and answers are free to reuse with credit (CC BY 4.0), as on Orca. ` +
      `Titles and abstracts of papers are not covered.\n`;
    writeFileAtomic(readmePath, readme);
  }
  return qxGraph;
}

// A project that was published before a file joined PROJECT_FILES ignores that file, and
// Git then refuses to save anything. Add the missing names to its `.gitignore`, and
// leave the rest of it as it is. Called right before the project's files are saved.
export function keepIgnoreList(dir) {
  const path = join(dir, '.gitignore');
  if (!existsSync(path)) return false;
  const lines = readFileSync(path, 'utf8').split('\n');
  if (!lines.includes('/*')) return false; // not our list: nothing is ignored by it
  const missing = PROJECT_FILES.map((p) => `!/${p}`).filter((l) => !lines.includes(l));
  if (!missing.length) return false;
  const last = lines.reduce((at, l, i) => (l.startsWith('!/') ? i : at), lines.indexOf('/*'));
  lines.splice(last + 1, 0, ...missing);
  writeFileAtomic(path, lines.join('\n'));
  return true;
}

// The Orca address stored for a run (its choices.json), or null.
function orcaAddressOf(dir) {
  const file = join(runPaths(dir).dir, 'choices.json');
  if (!existsSync(file)) return null;
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8'));
    return stored && stored.orca ? stored.orca : null;
  } catch {
    return null;
  }
}

// The checks `publish` makes before it changes anything. Returns a list of plain
// problems ([] when everything is in order).
export async function publishProblems(dir, address, { env, allowAnyRemote = false } = {}) {
  const problems = [];
  const graph = readGraph(dir);
  if (!graph) {
    problems.push('this run has no graph.json, so there is nothing to publish');
    return problems; // nothing else can be checked
  }
  try {
    assertValidGraph(graph);
  } catch (err) {
    problems.push(`the graph is not valid (${err.message})`);
  }
  const latest = latestUpdate(dir);
  if (latest && latest.status === 'open') {
    problems.push(`an update is still open (number ${latest.number}); finish it first`);
  }
  const clean = isCleanGitHubHttps(address, { allowAnyRemote });
  if (!clean.ok) problems.push(`the address is not usable: ${clean.reason}`);
  if (Git.isRepo(dir)) problems.push('this folder is already a Git project; publish is only for the first hand-over');
  if (clean.ok) {
    let refs;
    try {
      refs = await Git.lsRemote(address, { env });
    } catch (err) {
      problems.push(err.message);
      refs = null;
    }
    if (refs && refs.length) problems.push('the GitHub project is not empty; publish needs an empty project');
  }
  return problems;
}

// `publish <run> <address>`: make the run folder a GitHub project and push it, once,
// for the first owner. Checks everything first and changes nothing when something is
// wrong. Returns a result object; never calls a model.
export async function publishGraph({
  run,
  dir = runDirFor(run),
  address,
  env = process.env,
  gitEnv = process.env,
  ask = askOnTerminal,
  logger = console,
  now = () => new Date(),
  yes = false,
  allowAnyRemote = false,
  interactive = Boolean(process.stdin && process.stdin.isTTY)
}) {
  const problems = await publishProblems(dir, address, { env: gitEnv, allowAnyRemote });
  if (problems.length) {
    logger.log('Cannot publish; nothing was changed:');
    for (const p of problems) logger.log(`  - ${p}`);
    return { published: false, problems };
  }

  // Write the four files before showing the list, so their sizes are shown too. What
  // this writes and makes is taken back when nothing is published in the end.
  const own = ['qx-graph.json', '.gitattributes', '.gitignore', 'README.md'].filter((f) => !existsSync(join(dir, f)));
  const takeBack = () => {
    for (const f of own) rmrf(join(dir, f));
    rmrf(join(dir, '.git'));
  };
  writePublishFiles(dir, { address, now });

  const files = projectFilesWithSizes(dir);
  logger.log('These files would be published:');
  let total = 0;
  for (const f of files) {
    total += f.bytes;
    logger.log(`  ${f.path} — ${humanBytes(f.bytes)}`);
  }
  logger.log(`  (${files.length} files, ${humanBytes(total)} in all)`);
  logger.log('');

  if (!yes) {
    if (!interactive) {
      takeBack();
      logger.log('Nobody is there to answer, so nothing was published. Run it in a terminal.');
      return { published: false, reason: 'non-interactive' };
    }
    const answer = await ask('Everyone who can see that project can see these files. Publish? (y/n) ');
    if (!/^y(es)?$/i.test(String(answer).trim())) {
      takeBack();
      logger.log('Nothing was published.');
      return { published: false, reason: 'declined' };
    }
  }

  let pushed;
  try {
    await Git.init(dir, { env: gitEnv });
    await Git.setRemote(dir, address, 'origin', { env: gitEnv });
    await Git.add(dir, existingProjectPaths(dir), { env: gitEnv });
    await Git.commit(dir, 'The graph so far', { env: gitEnv });
    logger.log('Sending the files to GitHub. This can take a minute.');
    pushed = await Git.push(dir, { env: gitEnv });
  } catch (err) {
    pushed = { ok: false, reason: 'other', message: err.message };
  }
  if (!pushed.ok) {
    takeBack();
    logger.log(`Nothing was published: ${pushed.message}. When that is solved, run the same command again.`);
    return { published: false, reason: pushed.reason };
  }
  // So that "git pull" and "git status" work as people expect.
  await Git.gitRaw(['branch', '--set-upstream-to=origin/main', 'main'], { cwd: dir, env: gitEnv });
  logger.log(`Published ${files.length} files to ${address}.`);
  logger.log(`From now on, run this graph with: node src/cli.js go ${readJson(join(dir, 'qx-graph.json')).run}`);
  return { published: true, files: files.length, address };
}

// `get <address>`: clone a graph's project into runs/<run>/, for a new owner. Stops
// and leaves nothing behind when the project is not a graph, the folder exists
// already, or the graph was last run with a newer tool. Never calls a model.
export async function getGraph({ address, env = process.env, gitEnv = process.env, logger = console, runsDir = runsBaseDir, allowAnyRemote = false }) {
  // `get` is more lenient than `publish` about the host (a new owner may paste any
  // https URL), but it must still be an https URL — unless a test stands a local
  // bare repo in for GitHub.
  if (!allowAnyRemote && (!address || !/^https:\/\//i.test(String(address)))) {
    throw new QxError(`The address must be an https GitHub URL (got "${address}").`);
  }
  const temp = join(runsDir, `.qx-get-${randomUUID().slice(0, 8)}`);
  rmrf(temp);
  logger.log('Fetching the graph. This can take a minute.');
  try {
    await Git.clone(address, temp, { env: gitEnv });
  } catch (err) {
    rmrf(temp);
    throw new QxError(`Could not clone ${address}: ${err.message}`);
  }

  const qxPath = join(temp, 'qx-graph.json');
  if (!existsSync(qxPath)) {
    rmrf(temp);
    throw new QxError('That GitHub project is not a graph (it has no qx-graph.json). Nothing was fetched.');
  }
  let qx;
  try {
    qx = readJson(qxPath);
  } catch {
    qx = null;
  }
  if (!qx || qx.format !== 'qx-graph/1' || !qx.run) {
    rmrf(temp);
    throw new QxError('That GitHub project is not a graph (its qx-graph.json is not in the qx-graph/1 format). Nothing was fetched.');
  }

  const current = toolVersion();
  if (qx.tool_version && compareVersions(qx.tool_version, current) > 0) {
    rmrf(temp);
    throw new QxError(
      `This graph was last run with a newer version of the tool (${qx.tool_version}; this tool is ${current}). ` +
        'Get the newest tool first: git pull, then npm install.'
    );
  }

  const target = join(runsDir, qx.run);
  if (existsSync(target)) {
    rmrf(temp);
    throw new QxError(`A run folder already exists at ${target}. Move or remove it first. Nothing was fetched.`);
  }

  await renameWithPatience(temp, target);
  logger.log(`Fetched the graph "${qx.name || qx.run}" into ${target}.`);
  logger.log(`Keep it up to date with: node src/cli.js go ${qx.run}`);
  return { run: qx.run, dir: target, qxGraph: qx };
}
