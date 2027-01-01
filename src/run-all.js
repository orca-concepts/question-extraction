import { readGraph } from './runs.js';
import { BudgetReachedError } from './usage.js';
import { corpusSearch, corpusScreen, corpusFetch } from './corpus.js';
import { extractRun } from './extract-run.js';
import { verifyRun } from './verify.js';
import { seedRun } from './seed.js';
import { placeRun } from './place.js';
import { notesRun } from './notes.js';
import { matchRun } from './match.js';
import { splitRun } from './split.js';
import { sourceRun } from './source.js';
import { restructureRun } from './restructure.js';
import { conflictsRun } from './conflicts.js';
import { gapsRun } from './gaps.js';
import { rootsRun } from './roots.js';
import { writeReport } from './report.js';
import { takeUpChoices } from './choices.js';
import { followOrca, askOnTerminal } from './follow-orca.js';
import { QxError } from './errors.js';

// The full pipeline in order (SPEC.md "Building a graph", K2). `notes` runs five
// times: once before place (to write the seeded goals' first notes, cheap and
// idempotent), and once after each of place, match, split and restructure. It is
// idempotent — it refreshes only goals whose children changed or whose note was
// flagged by surprise flowing up, so the extra runs are cheap. `match` moves closed
// questions beneath the open questions a paper raised; `split` turns over-full
// goals' aspects into intermediate questions.
export const ORDER = ['search', 'screen', 'fetch', 'extract', 'verify', 'seed', 'notes', 'place', 'notes', 'match', 'notes', 'split', 'notes', 'source', 'restructure', 'notes', 'conflicts', 'gaps', 'roots', 'report'];
const STEP_NAMES = [...new Set(ORDER)];

// qx run: run every step in order, skipping work already done, stopping cleanly at
// any budget, and always writing the report at the end (including after a budget
// stop) when the run reaches the report step. `--until <step>` stops after a named
// step; `--steps a,b,c` runs only the named steps. Injectables are threaded to the
// steps so tests can run it with a mocked model and no network.
export async function runAll({
  dir,
  env = process.env,
  until = null,
  steps = null,
  yes = false,
  askRemoved = process.stdin && process.stdin.isTTY ? askOnTerminal : null, // as in `qx update`
  fetchImpl,
  orcaFetchImpl,
  client,
  webFetchImpl,
  extractImpl,
  callModelImpl,
  now = () => new Date(),
  logger = console
}) {
  // Phase AA: build on what people changed in Orca since the last import. A run without
  // a graph or an `orca` address has nothing to ask.
  const followed = await followOrca({ dir, fetchImpl: orcaFetchImpl, askRemoved, logger });
  if (followed.stopped) return { stopped: true, stoppedAt: 'orca' };

  // Phase X2: take up the owner's choices from Orca before the search, so changed
  // search phrases, dates, models and group size take effect this run. A network
  // problem never stops the run; a run with no `orca` address is a no-op here.
  await takeUpChoices({ dir, yes, fetchImpl: orcaFetchImpl, now, logger });

  let selected;
  if (steps && steps.length) {
    const unknown = steps.filter((s) => !STEP_NAMES.includes(s));
    if (unknown.length) throw new QxError(`Unknown step(s): ${unknown.join(', ')} (expected ${STEP_NAMES.join(', ')}).`);
    const set = new Set(steps);
    // Run each named step once, in canonical order.
    selected = STEP_NAMES.filter((s) => set.has(s));
  } else if (until) {
    const idx = ORDER.indexOf(until);
    if (idx === -1) throw new QxError(`Unknown step: ${until} (expected ${STEP_NAMES.join(', ')}).`);
    selected = ORDER.slice(0, idx + 1);
  } else {
    selected = ORDER;
  }

  const common = { dir, env, fetchImpl, callModelImpl, now, logger };
  const stepFns = {
    search: () => corpusSearch({ dir, client, fetchImpl, env, now, logger }),
    screen: () => corpusScreen(common),
    fetch: () => corpusFetch({ dir, client, fetchImpl, webFetchImpl, extractImpl, now, logger }),
    extract: () => extractRun(common),
    verify: () => verifyRun(common),
    seed: async () => {
      if (readGraph(dir)) {
        logger.log('seed: graph already exists; skipping.');
        return { skipped: true };
      }
      return seedRun({ ...common, client, extractImpl });
    },
    place: () => placeRun(common),
    notes: () => notesRun(common),
    match: () => matchRun(common),
    split: () => splitRun(common),
    source: () => sourceRun({ dir, env, fetchImpl, client, callModelImpl, now, logger }),
    restructure: () => restructureRun(common),
    conflicts: () => conflictsRun(common),
    gaps: () => gapsRun(common),
    roots: () => rootsRun(common)
  };

  let stopped = false;
  let stoppedAt = null;
  for (const step of selected) {
    if (step === 'report') continue; // the report is always written at the end, below
    logger.log(`== ${step} ==`);
    try {
      const res = await stepFns[step]();
      if (res && res.stopped) {
        stopped = true;
        stoppedAt = step;
        break;
      }
    } catch (err) {
      if (err instanceof BudgetReachedError) {
        stopped = true;
        stoppedAt = step;
        logger.error(err.message);
        break;
      }
      throw err;
    }
  }

  // Always write the report at the end when it is among the selected steps and a
  // graph exists — including after a budget stop.
  if (selected.includes('report') && readGraph(dir)) {
    writeReport({ dir, logger });
  }
  if (stopped) logger.log(`Run stopped at the "${stoppedAt}" step (budget reached). Re-run to resume.`);
  else logger.log('Run complete.');
  return { stopped, stoppedAt };
}
