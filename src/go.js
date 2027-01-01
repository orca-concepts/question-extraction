import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runsBaseDir, runDirFor, runPaths, readGraph, readConfig, readPapers } from './runs.js';
import { readJson } from './paths.js';
import { writeFileAtomic } from './atomic.js';
import { latestUpdate, readUpdate, recordType } from './update-runs.js';
import { readUpdateTotal } from './usage.js';
import { updateRun, orcaGroupCount } from './update.js';
import { consolidateRun, latePapersWaiting, touchedGoals } from './consolidate.js';
import { estimateUpdate, estimateConsolidate, wouldBeLate } from './update-estimate.js';
import {
  ensureKeys,
  checkKeys,
  keyValuesInUse,
  redactingLogger,
  looksLikeAnthropicKey,
  creditHint
} from './keys.js';
import { toolVersion, compareVersions, keepIgnoreList, PROJECT_FILES } from './graph-project.js';
import {
  readOwnRun,
  writeOwnRun,
  clearOwnRun,
  writeRunning,
  removeRunning,
  decideRunAction
} from './run-mark.js';
import { validateOrcaImport, diffExport } from './export-orca.js';
import { orcaMarks } from './graph.js';
import { QxError } from './errors.js';
import * as Git from './git.js';

// Phase Z2 — one command to keep a graph current. `go` checks the setup, syncs with
// GitHub, makes sure no other owner is spending on this graph, asks once, runs the
// update (and the tidy-up when older papers are waiting) under one common limit,
// saves and sends the result, and says what to import. It calls updateRun and
// consolidateRun through the arguments they already take (env, ask, logger, maxCost,
// yes); it changes neither of them, beyond the better estimate they now share.

const DEFAULT_LIMIT = 30;
const BRANCH = 'main';

const CLAIM_MESSAGE = 'Start an update';

// Thrown when running.json cannot be pushed, so the run stops before it spends
// anything.
class PushRefused extends QxError {
  constructor(message) {
    super(message);
    this.name = 'PushRefused';
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function longDate(date) {
  const m = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(date || '');
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}
function monthYear(date) {
  const m = String(date || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return String(date || '');
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
function dateAndTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} at ${hh}:${mm}`;
}

// The single graph under runs/ (a folder with a qx-graph.json), when `go` is given
// no name. Throws when there is none or more than one.
function theOnlyGraph() {
  if (!existsSync(runsBaseDir)) throw new QxError('There is no runs/ folder. Fetch a graph first with "node src/cli.js get <address>".');
  const graphs = readdirSync(runsBaseDir).filter((name) => {
    const full = join(runsBaseDir, name);
    try {
      return statSync(full).isDirectory() && existsSync(join(full, 'qx-graph.json'));
    } catch {
      return false;
    }
  });
  if (graphs.length === 1) return graphs[0];
  if (graphs.length === 0) throw new QxError('No fetched graph found under runs/. Fetch one first with "node src/cli.js get <address>".');
  throw new QxError(`Several graphs are under runs/ (${graphs.join(', ')}); name the one to run: "node src/cli.js go <name>".`);
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function readExport(dir) {
  const p = runPaths(dir).orcaImport;
  return existsSync(p) ? parseJson(readFileSync(p, 'utf8')) : null;
}

// Search the files about to be committed for any key in use, or anything that looks
// like an Anthropic key (Z3). Returns the first offending path, or null when clean.
function scanForKeys(dir, paths, keys) {
  const list = (keys || []).filter(Boolean);
  const files = [];
  const walk = (rel) => {
    const full = join(dir, rel);
    if (!existsSync(full)) return;
    const st = statSync(full);
    if (st.isDirectory()) {
      for (const name of readdirSync(full)) walk(join(rel, name));
    } else {
      files.push({ rel, full });
    }
  };
  for (const p of paths) walk(p.replace(/\/$/, ''));
  for (const { rel, full } of files) {
    let text;
    try {
      text = readFileSync(full, 'utf8');
    } catch {
      continue; // unreadable/binary: skip
    }
    if (list.some((k) => text.includes(k))) return rel;
    if (looksLikeAnthropicKey(text)) return rel;
  }
  return null;
}

const SIGN_IN =
  'sign in once, for example with GitHub Desktop, or with "gh auth login" from https://cli.github.com';

// The checks before anything else (Z2 step 1). Prints one line per point. Returns
// the key-bearing env when everything is in order, or null when it stopped.
async function setupChecks({ dir, baseEnv, interactive, ask, readKey, input, output, fetchImpl, logger }) {
  const problems = [];
  // Plain letters: a Windows Command Prompt does not show every sign.
  const ok = (line) => logger.log(`  ok    ${line}`);
  const bad = (line, remedy) => {
    logger.log(`  STOP  ${line[0].toUpperCase()}${line.slice(1).replace(/\.+$/, '')}${remedy ? `: ${remedy}` : '.'}`);
    problems.push(line);
  };

  logger.log('Checking the setup:');

  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 18) ok(`Node ${process.versions.node} is new enough.`);
  else bad(`Node ${process.versions.node} is too old`, 'install Node 18 or newer');

  const gitOk = await Git.gitAvailable();
  if (gitOk) ok('Git is installed.');
  else bad('Git is not installed', 'install Git and try again');

  let userName = '';
  let userEmail = '';
  if (gitOk) {
    userName = await Git.configGet(dir, 'user.name');
    userEmail = await Git.configGet(dir, 'user.email');
  }
  if (userName && userEmail) ok(`Git will sign commits as ${userName}.`);
  else
    bad(
      'your Git name and email are not set',
      'set them with these two commands. Both are public in every commit; GitHub gives you a private address for this under Settings, Emails.\n          git config --global user.name "Your Name"\n          git config --global user.email "you@users.noreply.github.com"'
    );

  const isProject = gitOk && Git.isRepo(dir) && existsSync(join(dir, 'qx-graph.json'));
  const graph = readGraph(dir);
  if (isProject && graph) ok('This folder is a graph with a GitHub project.');
  else bad('this folder is not a graph with a GitHub project', 'fetch it first with "node src/cli.js get <address>"');

  // Tool not older than the graph.
  if (existsSync(join(dir, 'qx-graph.json'))) {
    try {
      const qx = readJson(join(dir, 'qx-graph.json'));
      const current = toolVersion();
      if (!qx.tool_version || compareVersions(current, qx.tool_version) >= 0) ok(`The tool (${current}) is current for this graph.`);
      else bad(`the graph was last run with a newer tool (${qx.tool_version})`, 'get the newest tool first: git pull, then npm install');
    } catch {
      bad('qx-graph.json could not be read', 'the project may be damaged');
    }
  }

  // Can this computer write?
  if (isProject) {
    try {
      const dry = await Git.push(dir, { branch: BRANCH, dryRun: true });
      if (dry.ok) ok('This computer can write to the project.');
      else if (dry.reason === 'behind') ok('This computer can write to the project.');
      else if (dry.reason === 'offline') bad('GitHub could not be reached', 'check your internet connection');
      else if (dry.reason === 'not-signed-in') bad('this computer is not signed in to GitHub', SIGN_IN);
      else bad('this computer may not write to the project', 'ask an owner to add you as a collaborator on GitHub');
    } catch (err) {
      bad(`the project could not be reached (${err.message})`, null);
    }
  }

  // Prices for every model.
  const config = graph ? readConfig(dir) : null;
  if (config) {
    const prices = config.prices_usd_per_mtok || {};
    const missing = [...new Set(Object.values(config.models || {}))].filter((m) => !prices[m]);
    if (!missing.length) ok('Every model has a price.');
    else bad(`these models have no price: ${missing.join(', ')}`, 'add them to prices_usd_per_mtok in config.json');
  }

  // Structural problems are fatal; do not go on to ask for keys.
  if (problems.length) {
    logger.log('Nothing was started. Fix the lines marked STOP and run the same command again.');
    return null;
  }

  // Keys: use from the environment, ask for a missing one; then check them for free.
  let env;
  try {
    ({ env } = await ensureKeys({ config, baseEnv, interactive, ask, readKey, input, output, logger }));
  } catch (err) {
    bad(err.name === 'InputCancelled' ? 'you stopped at the key' : err.message.replace(/\.$/, ''), null);
    logger.log('Nothing was started and nothing was spent.');
    return null;
  }
  logger.log('  Checking the keys.');
  const check = await checkKeys({ env, config, fetchImpl, logger });
  if (check.ok) ok('The keys work.');
  else {
    for (const p of check.problems) bad(p, null);
    logger.log('Nothing was started and nothing was spent.');
    return null;
  }

  return { env, config, graph };
}

// A default readline question (released between calls so the hidden-key reader and
// these questions share the one keyboard).
async function defaultAsk(promptText) {
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(promptText || '')).trim();
  } finally {
    rl.close();
  }
}

// --- Claiming the graph, and letting go of it (Z4) ----------------------------

// Commit running.json alone and push it, before the first paid step. The other
// changed files stay as they are. When GitHub does not take it, for whatever reason,
// the commit is undone, so the next start finds the folder as it was.
async function claim(dir, { id, now }) {
  const before = await Git.revParse(dir, 'HEAD');
  writeRunning(dir, { id, startedAt: now().toISOString() });
  let pushed;
  try {
    await Git.add(dir, ['running.json']);
    await Git.commit(dir, CLAIM_MESSAGE, { only: ['running.json'] });
    pushed = await Git.push(dir, { branch: BRANCH });
  } catch (err) {
    pushed = { ok: false, reason: 'other', message: err.message };
  }
  if (pushed.ok) return;
  await Git.resetKeepingFiles(dir, before);
  const earlier = await Git.fileAt(dir, before, 'running.json');
  if (earlier == null) removeRunning(dir);
  else writeFileAtomic(join(dir, 'running.json'), earlier);
  const text = {
    behind: 'Another owner was faster, so nothing was started. Run the same command again to take their state.',
    offline: 'GitHub could not be reached, so nothing was started. Check your internet connection and run the same command again.',
    'not-signed-in': `This computer is not signed in to GitHub, so nothing was started: ${SIGN_IN}.`,
    'no-right': 'This computer may not write to the project, so nothing was started. Ask an owner to add you as a collaborator on GitHub.'
  }[pushed.reason];
  throw new PushRefused(text || `GitHub did not take the mark, so nothing was started (${pushed.message}).`);
}

// A start that was broken off between the commit and the push leaves a mark that only
// this computer knows. Undo it.
async function dropUnsentClaim(dir) {
  const { stdout } = await Git.gitRaw(['log', '-1', '--format=%s'], { cwd: dir });
  if (stdout.trim() !== CLAIM_MESSAGE) return;
  if ((await Git.aheadCount(dir, { branch: BRANCH })) < 1) return;
  await Git.resetKeepingFiles(dir, 'HEAD~1');
  if ((await Git.fileAt(dir, 'HEAD', 'running.json')) == null) removeRunning(dir);
}

// Take the mark off the project when nothing came of the run.
async function dropMark(dir, logger) {
  if ((await Git.fileAt(dir, 'HEAD', 'running.json')) == null) {
    removeRunning(dir);
    return true;
  }
  removeRunning(dir);
  await Git.commit(dir, 'End the run', { only: ['running.json'] });
  const pushed = await send(dir);
  if (!pushed.ok) logger.log(`The mark could not be taken off the project (${pushed.message}). Run "go --stop" once you are back online.`);
  return pushed.ok;
}

// Push, and put our commits on top when someone changed the project by hand meanwhile.
async function send(dir) {
  try {
    let pushed = await Git.push(dir, { branch: BRANCH });
    if (!pushed.ok && pushed.reason === 'behind') {
      await Git.fetch(dir, {});
      if (!(await Git.rebaseOnRemote(dir, { branch: BRANCH }))) {
        return { ok: false, message: 'the project was changed in the same places meanwhile' };
      }
      pushed = await Git.push(dir, { branch: BRANCH });
    }
    return pushed;
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// Set unfinished work aside. Never a deletion: it stays in Git's stash.
async function setAside(dir, message) {
  return Git.stashPush(dir, `qx go: ${message}`);
}

// The update and the tidy-up were written as commands of their own. What they say
// about going on with them, and what "go" says itself in plainer words, is left out.
function insideGo(logger) {
  const said = [/^Update \d+: \d+ paper\(s\) to add/, /^Stopped; everything is saved/, /^Update \d+ stopped /, /^Consolidation \d+ stopped /];
  const trim = (line) => {
    const text = String(line);
    if (said.some((re) => re.test(text))) return null;
    const rest = text.replace(/[^.;]*"qx [^"]+"[^.]*\.?/g, '').trimEnd();
    return rest.trim() || !text.trim() ? rest : null;
  };
  const pass = (fn) => (line) => {
    const rest = trim(line);
    if (rest != null) fn(rest);
  };
  return { ...logger, log: pass((l) => logger.log(l)), error: pass((l) => logger.error(l)) };
}

const yesTo = (answer) => /^y(es)?$/i.test(String(answer == null ? '' : answer).trim());

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// -----------------------------------------------------------------------------

export async function goRun({
  run = null,
  dir = null,
  maxCost = null,
  yes = false,
  stop = false,
  takeOver = false,
  baseEnv = process.env,
  interactive = Boolean(process.stdin && process.stdin.isTTY),
  ask = defaultAsk,
  readKey,
  input = process.stdin,
  output = process.stdout,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  rawLogger = console,
  // injectable for tests, so no real update/consolidate/model is needed
  updateImpl = updateRun,
  consolidateImpl = consolidateRun
} = {}) {
  const runName = run || (dir ? basename(dir) : theOnlyGraph());
  dir = dir || runDirFor(runName);
  if (!existsSync(dir)) throw new QxError(`There is no graph at ${dir}. Fetch one first with "node src/cli.js get <address>".`);

  // Until the keys are known there is nothing to redact; once they are, everything
  // goes through a redacting logger.
  let logger = redactingLogger(rawLogger, []);
  const limit = maxCost != null ? maxCost : DEFAULT_LIMIT;

  if (stop) return stopRun({ dir, logger });

  if (!yes && !interactive) {
    logger.log('Nobody is there to answer. Run this in a terminal, or add --yes to agree to the cost beforehand.');
    return { stopped: true, reason: 'non-interactive' };
  }

  // 1. Setup checks (also resolves and validates the keys).
  const setup = await setupChecks({ dir, baseEnv, interactive, ask, readKey, input, output, fetchImpl, logger });
  if (!setup) return { stopped: true, reason: 'setup' };
  const { env, config } = setup;
  const keys = keyValuesInUse(env);
  logger = redactingLogger(rawLogger, keys);
  const say = (line = '') => logger.log(line);

  // 2. Get the newest state and see whether someone else is running (Z4).
  await Git.fetch(dir, { branch: BRANCH });
  await dropUnsentClaim(dir);
  const remoteRunning = parseJson(await Git.remoteFile(dir, 'running.json', { branch: BRANCH }));
  const remoteNewer = (await Git.behindCount(dir, { branch: BRANCH })) > 0;
  let ahead = await Git.aheadCount(dir, { branch: BRANCH });
  const changed = await Git.changedTracked(dir, PROJECT_FILES);
  let own = readOwnRun(dir);
  if (own && own.status === 'finished' && !remoteRunning && !ahead) {
    clearOwnRun(dir); // it was sent; only the note here was left
    own = null;
  }
  const ours = Boolean(remoteRunning && own && remoteRunning.id === own.id);

  const { action } = decideRunAction({
    localStatus: own ? own.status : null,
    ours,
    remoteMark: Boolean(remoteRunning),
    remoteNewer,
    localChanges: changed.length > 0,
    takeOver
  });

  let mode = 'fresh';
  // Whether the project carries a mark that is ours to take off when nothing comes of it.
  let holdsMark = ours;
  let runId = own && ours ? own.id : randomUUID();

  const takeNewest = async () => {
    if (!remoteNewer) return true;
    if (await Git.fastForward(dir, { branch: BRANCH })) {
      say('Took the newest state from GitHub.');
      return true;
    }
    say('This folder and the project on GitHub have both changed, and do not fit together by themselves. Nothing was started.');
    say('The simplest way out: rename this folder, fetch the graph again with "get", and repeat your change there.');
    return false;
  };

  switch (action) {
    case 'stop-another': {
      const { stdout } = await Git.gitRaw(['log', '-1', '--format=%an', `origin/${BRANCH}`, '--', 'running.json'], { cwd: dir });
      const who = stdout.trim();
      const started = remoteRunning.started_at ? dateAndTime(remoteRunning.started_at) : 'an unknown day';
      say(`Another run started on ${started}${who ? ` (by ${who})` : ''} and is not finished. Nothing was started.`);
      say('Wait until it is done. If you know that it was given up, go on from the last finished state with:');
      say(`  node src/cli.js go ${runName} take over`);
      return { stopped: true, reason: 'another-run' };
    }
    case 'stop-changed-diverged':
      say('These files were changed here by hand, and the project on GitHub is newer too. Nothing was started or joined:');
      for (const f of changed) say(`  - ${f}`);
      say('The simplest way out: rename this folder, fetch the graph again with "get", and repeat your change there.');
      return { stopped: true, reason: 'diverged' };
    case 'ask-save': {
      say('These files were changed here by hand since the last run:');
      for (const f of changed) say(`  - ${f}`);
      if (!yesTo(yes ? 'y' : await ask('Save them in the project first? (y/n) '))) {
        say('Nothing was started; your changes are still here.');
        return { stopped: true, reason: 'unsaved-changes' };
      }
      const key = scanForKeys(dir, PROJECT_FILES, keys);
      if (key) {
        say(`${key} seems to contain a key, so nothing was saved. Take the key out first.`);
        return { stopped: true, reason: 'key-in-file' };
      }
      keepIgnoreList(dir);
      await Git.addAll(dir, PROJECT_FILES);
      await Git.commit(dir, 'Changes made by hand');
      ahead += 1;
      break;
    }
    case 'set-aside-looking':
      if (await setAside(dir, 'a start that was never confirmed')) say('The last start was never confirmed. It was set aside, and this one begins anew.');
      clearOwnRun(dir);
      if (!(await takeNewest())) return { stopped: true, reason: 'diverged' };
      break;
    case 'ask-takeover': {
      say('You had a run going here, but the project no longer knows it: someone took it over or gave it up.');
      if (!yesTo(yes ? 'y' : await ask('Set your unfinished work aside and take the newest state? (y/n) '))) {
        say('Nothing was changed.');
        return { stopped: true, reason: 'declined-takeover' };
      }
      await setAside(dir, 'a run that someone took over');
      clearOwnRun(dir);
      if (ahead && remoteNewer) {
        say('Your results were finished but not sent, and the project has moved on. Fetch the graph again with "get" into a new folder.');
        return { stopped: true, reason: 'diverged' };
      }
      if (!(await takeNewest())) return { stopped: true, reason: 'diverged' };
      if (remoteRunning) {
        say('Another run is going on right now. Nothing was started.');
        return { stopped: true, reason: 'another-run' };
      }
      break;
    }
    case 'resume':
      mode = 'resume';
      say('Going on with your unfinished run. What was paid for is kept.');
      break;
    case 'send':
      mode = 'send';
      say('Your last run is finished but was not sent. Sending it now.');
      break;
    case 'take-newer':
      if (!(await takeNewest())) return { stopped: true, reason: 'diverged' };
      if (takeOver && remoteRunning) holdsMark = true;
      break;
    default:
      break;
  }

  // Commits made here by hand go to the project before anything new is built on them.
  if (mode === 'fresh' && ahead) {
    const pushed = await send(dir);
    if (!pushed.ok) {
      say(`Your earlier changes could not be sent (${pushed.message}). Nothing was started.`);
      return { stopped: true, reason: 'not-sent' };
    }
  }

  // What Orca has seen: the export of the last finished run. The numbers at the end
  // compare with it, also after an interruption, when the file here has moved on.
  const last = latestUpdate(dir);
  const note =
    mode === 'fresh'
      ? { base: await Git.revParse(dir, 'HEAD'), lastNumber: last ? last.number : 0 }
      : { base: own.base || null, lastNumber: own.lastNumber ?? null, update: own.update || null, tidy: own.tidy || null };
  const beforeExport = parseJson(await Git.fileAt(dir, note.base, 'orca-import.json'));
  const mark = (status, more = {}) => {
    Object.assign(note, more);
    writeOwnRun(dir, { id: runId, status, startedAt: now().toISOString(), ...note });
  };
  // A step stopped cleanly in the middle: at the limit, or because the account is
  // empty or the internet is gone (the line before says so).
  const atLimit = (number) => {
    const rec = readUpdate(dir, number);
    return Boolean(rec && rec.max_cost_usd != null && readUpdateTotal(runPaths(dir).usage, number) >= rec.max_cost_usd);
  };
  const paused = (number, more = '') => {
    const reached = atLimit(number);
    say(`${reached ? `The run reached the limit of $${limit} and stopped.` : 'The run stopped.'}${more} What was paid for is kept.`);
    sayHowToGoOn({ say, runName, limit: reached ? limit : null });
    return { stopped: true, reason: reached ? 'limit' : 'provider', number };
  };
  const finish = (results) => saveAndSend({ dir, runId, keys, beforeExport, mark, logger, ...results });

  if (mode === 'send') {
    return finish({
      updateResult: note.update ? resultOf(dir, note.update) : null,
      consolidateResult: note.tidy ? { number: note.tidy } : null
    });
  }

  if (mode === 'fresh') mark('looking');

  // Nothing came of it: the folder goes back to where it was.
  const putBack = async (why) => {
    await setAside(dir, why);
    clearOwnRun(dir);
    if (holdsMark) await dropMark(dir, logger);
  };

  // --- The update ---
  // After an interruption the update itself may be done already, and only the tidy-up
  // or the sending was left.
  const newest = latestUpdate(dir);
  let doneNumber = null;
  if (mode === 'resume') {
    if (note.update) doneNumber = note.update;
    else if (note.lastNumber != null) {
      for (let n = note.lastNumber + 1; n <= (newest ? newest.number : 0); n++) {
        const rec = readUpdate(dir, n);
        if (rec && recordType(rec) === 'update' && rec.status === 'complete') doneNumber = n;
      }
    }
  }

  let updateResult;
  let fromOrca = null; // what an update without new papers took over from Orca (Phase AA)
  if (doneNumber != null) {
    updateResult = resultOf(dir, doneNumber);
  } else {
    let declined = false;
    const goAsk = async () => {
      if (mode === 'resume') return 'y'; // agreed to when it was started
      for (const line of buildAskBlock({ dir, config, limit })) say(line);
      if (!yesTo(yes ? 'y' : await ask('Add them? (y/n) '))) {
        declined = true;
        return 'n';
      }
      await claim(dir, { id: runId, now });
      holdsMark = true;
      mark('running');
      return 'y';
    };
    const askChoices = async () => (yes ? 'y' : ask('Use these from now on? (y/n) '));
    try {
      updateResult = await updateImpl({
        dir,
        env,
        maxCost: limit,
        yes: false,
        interactive: true,
        ask: goAsk,
        askChoices,
        // `--yes` agrees to the cost, never to a graph that lost many of its questions.
        askRemoved: interactive ? ask : null,
        fetchImpl,
        orcaFetchImpl: fetchImpl,
        now,
        logger: insideGo(logger)
      });
    } catch (err) {
      if (err instanceof PushRefused) {
        await setAside(dir, 'a start that GitHub did not take');
        clearOwnRun(dir);
        say(err.message);
        return { stopped: true, reason: 'push-refused' };
      }
      return interrupted({ err, runName, say, started: readOwnRun(dir)?.status === 'running' });
    }

    if (declined) {
      await putBack('the cost was declined');
      say('Nothing was added. Everything is as it was.');
      return { stopped: true, reason: 'declined' };
    }
    if (updateResult && updateResult.stopped) {
      if (readOwnRun(dir)?.status !== 'running') {
        const reached = atLimit(updateResult.number);
        await putBack('it stopped before the start');
        say(`${reached ? `The limit of $${limit} was reached while looking for papers. ` : ''}Nothing was added. Everything is as it was.`);
        return { stopped: true, reason: reached ? 'limit' : updateResult.reason || 'provider' };
      }
      return paused(updateResult.number);
    }
    if (updateResult && updateResult.added === 0 && !updateResult.failed) {
      fromOrca = (readUpdate(dir, updateResult.number) || {}).from_orca || null;
      updateResult = null;
    }
    if (updateResult) mark('running', { update: updateResult.number });
  }

  // --- The tidy-up ---
  const graph = readGraph(dir);
  const waiting = latePapersWaiting(graph);
  const openTidy = (() => {
    const l = latestUpdate(dir);
    return Boolean(l && l.status === 'open' && recordType(l) === 'consolidation');
  })();
  let consolidateResult = null;

  if (waiting.length || openTidy) {
    const est = estimateConsolidate(dir, { paperCount: waiting.length, goalsCount: touchedGoals(graph, waiting.map((p) => p.id)).length });
    const spent = updateResult ? readUpdateTotal(runPaths(dir).usage, updateResult.number) : 0;
    const left = Math.max(0, Math.floor((limit - spent) * 100) / 100);
    let tidy = openTidy || left >= est.dollars;

    if (!updateResult && !openTidy) {
      // Nothing new, but older papers are waiting: the tidy-up alone, with its own question.
      say(`No new papers. ${plural(waiting.length, 'older paper is', 'older papers are')} waiting to be tidied up after.`);
      say(`That costs about $${est.dollars.toFixed(2)} and takes about ${plural(est.minutes, 'minute')}. It never goes above $${limit}.`);
      if (!yesTo(yes ? 'y' : await ask('Tidy up now? (y/n) '))) {
        await putBack('the tidy-up was declined');
        say('Nothing was changed.');
        return { stopped: true, reason: 'declined-tidy' };
      }
      try {
        await claim(dir, { id: runId, now });
      } catch (err) {
        await setAside(dir, 'a start that GitHub did not take');
        clearOwnRun(dir);
        say(err.message);
        return { stopped: true, reason: 'push-refused' };
      }
      holdsMark = true;
      mark('running');
      tidy = true;
    } else if (updateResult && !openTidy && tidy) {
      // The new papers are safe in the project before the tidy-up begins.
      const problem = await saveResults({ dir, keys, message: updateMessage(updateResult, diffExport(beforeExport || EMPTY, readExport(dir) || EMPTY, orcaMarks(graph))), keepMark: true });
      if (problem) say(problem);
    }

    if (!tidy) {
      say(`The tidy-up after older papers needs about $${est.dollars.toFixed(2)}, and $${left.toFixed(2)} of the limit is left. It waits for the next run.`);
    } else {
      try {
        consolidateResult = await consolidateImpl({
          dir,
          env,
          maxCost: left,
          yes: true,
          interactive: false,
          askOrca: false, // one run works with one state (Phase AA)
          fromOrca,
          fetchImpl,
          orcaFetchImpl: fetchImpl,
          now,
          logger: insideGo(logger)
        });
      } catch (err) {
        return interrupted({ err, runName, say, started: true, tidying: true });
      }
      if (consolidateResult && consolidateResult.stopped) {
        return paused(consolidateResult.number, updateResult ? ' The new papers are saved.' : '');
      }
    }
  } else if (!updateResult) {
    await putBack('nothing new was found');
    say('The graph is up to date. No new papers.');
    return { upToDate: true };
  }

  return finish({ updateResult, consolidateResult });
}

const EMPTY = { questions: [], answers: [] };

function sayHowToGoOn({ say, runName, limit = null }) {
  say(limit == null ? 'To go on:' : 'To go on with a higher limit:');
  say(`  node src/cli.js go ${runName}${limit == null ? '' : ` --max-cost ${Math.ceil(limit * 1.5) || 10}`}`);
  say('To give it up:');
  say(`  node src/cli.js go ${runName} --stop`);
}

// Something went wrong in the middle. What is paid for stays, and the mark too.
function interrupted({ err, runName, say, started, tidying = false }) {
  say(creditHint(err) || `The run was interrupted: ${err.message}`);
  if (!started) {
    say('Nothing was added yet. Run the same command again.');
    return { stopped: true, reason: 'interrupted' };
  }
  say(`What was paid for is kept${tidying ? ', and the new papers are saved' : ''}.`);
  sayHowToGoOn({ say, runName });
  return { stopped: true, reason: creditHint(err) ? 'no-credit' : 'interrupted' };
}

// `go --stop`: give our unfinished run up.
async function stopRun({ dir, logger }) {
  const own = readOwnRun(dir);
  if (!own) {
    logger.log('No run of yours is going on here. Nothing was changed.');
    return { stopped: true, reason: 'nothing-to-stop' };
  }
  await setAside(dir, 'a run that was given up');
  await Git.fetch(dir, { branch: BRANCH });
  await dropUnsentClaim(dir);
  const remote = parseJson(await Git.remoteFile(dir, 'running.json', { branch: BRANCH }));
  if (remote && remote.id === own.id && !(await dropMark(dir, logger))) return { stopped: true, reason: 'not-sent' };
  clearOwnRun(dir);
  logger.log('The run was given up. Its unfinished work is set aside in Git (git stash), and others can run again.');
  return { stopped: true, reason: 'stop' };
}

// What an update or a tidy-up did, from its own record.
function resultOf(dir, number) {
  const rec = readUpdate(dir, number);
  const counts = (rec && rec.counts) || {};
  return { number, added: counts.added || 0, deferred: counts.deferred || 0, failed: counts.failed || 0 };
}

// Build go's one question (Z2 step 5): the new papers with their dates, what it costs
// and how long it takes. Read from the open update record and the run's own files.
function buildAskBlock({ dir, config, limit }) {
  const lines = [];
  const chosen = (latestUpdate(dir) || {}).chosen_paper_ids || [];
  const byId = new Map(readPapers(dir).papers.map((p) => [p.id, p]));
  const graph = readGraph(dir);

  lines.push('');
  lines.push(`${plural(chosen.length, 'new paper belongs', 'new papers belong')} in this graph:`);
  let older = 0;
  for (const id of chosen) {
    const p = byId.get(id) || { title: id };
    const late = wouldBeLate(graph, p.published);
    if (late) older += 1;
    const title = String(p.title || id);
    const date = late ? monthYear(p.published) : longDate(p.published);
    lines.push(`  - ${title.length > 80 ? `${title.slice(0, 79)}…` : title} (${date || 'date unknown'})${late ? ', older than what is here' : ''}`);
  }

  const est = estimateUpdate(dir, { graph, config, paperCount: chosen.length, orcaGroups: orcaGroupCount(latestUpdate(dir)) });
  const waiting = latePapersWaiting(graph);
  const tidyPapers = older + waiting.length;
  lines.push(`Adding ${chosen.length === 1 ? 'it' : 'them'} costs about $${est.paperDollars.toFixed(2)}.`);
  if (est.groupsDue) lines.push(`${plural(est.groupsDue, 'group has', 'groups have')} grown large and may be divided: about $${est.splitDollars.toFixed(2)}.`);
  if (est.orcaGroups) lines.push(`${plural(est.orcaGroups, 'group that people changed is', 'groups that people changed are')} looked at again: about $${est.orcaDollars.toFixed(2)}.`);
  let minutes = est.minutes;
  if (tidyPapers) {
    const tidy = estimateConsolidate(dir, { paperCount: tidyPapers, goalsCount: touchedGoals(graph, waiting.map((p) => p.id)).length });
    lines.push(`Tidying up after ${plural(tidyPapers, 'older paper')} costs about $${tidy.dollars.toFixed(2)}.`);
    minutes += tidy.minutes;
  }
  lines.push(`It never goes above $${limit}. It takes about ${plural(minutes, 'minute')}; leave this window open.`);
  return lines;
}

function updateMessage(updateResult, diff) {
  return `Update ${updateResult.number}: ${plural(updateResult.added, 'paper')}, ${plural(diff.newQuestions, 'new question')}`;
}

// Commit the results and send them. With `keepMark`, the run goes on and the mark
// stays. Returns a plain sentence when something kept it from being sent, else null.
async function saveResults({ dir, keys, message, keepMark }) {
  const key = scanForKeys(dir, PROJECT_FILES, keys);
  if (key) return `${key} seems to contain a key, so nothing was saved on GitHub. Take the key out and run the same command again.`;

  const qxPath = join(dir, 'qx-graph.json');
  const qx = parseJson(readFileSync(qxPath, 'utf8'));
  if (qx && qx.tool_version !== toolVersion()) writeFileAtomic(qxPath, `${JSON.stringify({ ...qx, tool_version: toolVersion() }, null, 2)}\n`);

  if (!keepMark) removeRunning(dir);
  keepIgnoreList(dir);
  await Git.addAll(dir, keepMark ? PROJECT_FILES : [...PROJECT_FILES, 'running.json']);
  await Git.commit(dir, message);
  const pushed = await send(dir);
  return pushed.ok ? null : `The results could not be sent to GitHub (${pushed.message}). They are safe on this computer.`;
}

// Save and send (Z4), then say what to do now (Z2 step 8).
async function saveAndSend({ dir, keys, beforeExport, mark, logger, updateResult = null, consolidateResult = null }) {
  const finalExport = readExport(dir);
  const invalid = finalExport ? validateOrcaImport(finalExport) : ['there is none'];
  if (invalid.length) {
    logger.log(`The file for Orca is not in order (${invalid[0]}), so nothing was sent. What was paid for is kept.`);
    return { stopped: true, reason: 'invalid-export' };
  }

  const fromOrca = orcaMarks(readGraph(dir) || {});
  const diff = diffExport(beforeExport || EMPTY, finalExport, fromOrca);
  mark('finished', { tidy: consolidateResult ? consolidateResult.number : null }); // from here on, the next "go" only has to send
  let message = updateResult ? updateMessage(updateResult, diff) : null;
  if (consolidateResult) message = message ? `${message}, tidied up` : `Tidy-up ${consolidateResult.number}: ${plural(diff.movedQuestions, 'question')} moved`;

  let problem;
  try {
    problem = await saveResults({ dir, keys, message: message || 'Results of the last run', keepMark: false });
  } catch (err) {
    problem = `The results could not be saved on GitHub (${err.message}). They are safe on this computer.`;
  }
  if (!problem) clearOwnRun(dir);

  reportToOwner({ dir, beforeExport, finalExport, diff, fromOrca, updateResult, consolidateResult, logger });
  if (problem) {
    logger.log('');
    logger.log(problem);
    logger.log('Run the same command again to send them. Until then, nobody else can run this graph.');
  }
  return { done: true, sent: !problem, added: updateResult ? updateResult.added : 0, diff };
}

// The closing report (Z2 step 8).
function reportToOwner({ dir, beforeExport, finalExport, diff, fromOrca, updateResult, consolidateResult, logger }) {
  const say = (line = '') => logger.log(line);
  const records = [updateResult, consolidateResult].filter((r) => r && r.number != null).map((r) => readUpdate(dir, r.number)).filter(Boolean);

  say();
  say('Done.');
  if (updateResult) {
    const more = [updateResult.deferred ? `${updateResult.deferred} left for next time` : null, updateResult.failed ? `${updateResult.failed} failed` : null].filter(Boolean);
    say(`  Papers added:   ${updateResult.added}${more.length ? ` (${more.join(', ')})` : ''}`);
  }
  say(`  New questions:  ${diff.newQuestions}`);
  say(`  New answers:    ${diff.newAnswers}`);
  say(`  Moved:          ${diff.movedQuestions}`);
  const cost = records.reduce((sum, r) => sum + Object.values(r.cost_by_step || {}).reduce((a, b) => a + (b || 0), 0), 0);
  if (records.length) say(`  Cost:           $${cost.toFixed(2)}`);

  // Have a look before you import: new questions with an answer first.
  const beforeIds = new Set(((beforeExport || EMPTY).questions || []).map((q) => q.id));
  const answers = new Map();
  for (const a of finalExport.answers || []) if (!answers.has(a.question)) answers.set(a.question, a);
  // Up to five, from as many papers as possible.
  const seen = new Map();
  const turn = (q) => {
    const paper = answers.get(q.id).url || answers.get(q.id).title;
    seen.set(paper, (seen.get(paper) || 0) + 1);
    return seen.get(paper);
  };
  const fresh = (finalExport.questions || [])
    .filter((q) => !beforeIds.has(q.id) && !fromOrca.added.has(q.id) && !fromOrca.restored.has(q.id) && answers.has(q.id))
    .map((q) => ({ q, turn: turn(q) }))
    .sort((a, b) => a.turn - b.turn)
    .slice(0, 5)
    .map((x) => x.q);
  const notFit = collectNotFit(dir, updateResult);
  const reports = records.map((r) => join(runPaths(dir).updatesDir, String(r.number).padStart(3, '0'), 'report.md')).filter((p) => existsSync(p));
  if (fresh.length || notFit.failed.length || notFit.held || reports.length) {
    say();
    say('Have a look before you import:');
    for (const q of fresh) {
      const a = answers.get(q.id);
      say(`  - ${q.text}`);
      say(`      ${a.comment || '(no answer text)'}`);
      say(`      ${a.title || a.url}`);
    }
    if (notFit.failed.length) say(`  These papers failed and are tried again next time: ${notFit.failed.map((f) => f.id || f).join(', ')}`);
    if (notFit.held) say(`  ${plural(notFit.held, 'answer fits', 'answers fit')} nowhere in the graph and ${notFit.held === 1 ? 'is' : 'are'} held back.`);
    if (reports.length) say('  Everything that changed:');
    for (const p of reports) say(`    ${p}`);
  }

  const qx = parseJson(readFileSync(join(dir, 'qx-graph.json'), 'utf8'));
  say();
  if (!anyChange(beforeExport, finalExport)) {
    say('Nothing in the graph changed, so there is nothing to import in Orca.');
    return;
  }
  say('Now import this file in Orca:');
  say(`  ${runPaths(dir).orcaImport}`);
  if (qx && qx.orca) say(`  Your graph: ${qx.orca}`);
  say(`  The preview there should say ${plural(diff.newQuestions, 'new sub-question')}, ${plural(diff.newAnswers, 'new answer')} and ${diff.movedQuestions} moved.`);
}

// Whether an import would bring anything to Orca at all. The source block (the export's
// own number and date) and the counts beside the choices differ every time.
function anyChange(before, after) {
  const own = new Set(['source', 'result', 'as_of']);
  const content = (e) => JSON.stringify(e || EMPTY, (key, value) => (own.has(key) ? undefined : value));
  return content(before) !== content(after);
}

// Held answers and failed papers for this update.
function collectNotFit(dir, updateResult) {
  const out = { failed: [], held: 0 };
  if (!updateResult || updateResult.number == null) return out;
  const folder = join(runPaths(dir).updatesDir, String(updateResult.number).padStart(3, '0'));
  const read = (name) => (existsSync(join(folder, name)) ? parseJson(readFileSync(join(folder, name), 'utf8')) : null) || {};
  out.failed = read('update.json').failed_papers || [];
  out.held = (read('not_fit.json').heldAnswers || []).length;
  return out;
}
