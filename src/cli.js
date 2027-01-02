#!/usr/bin/env node
import { runExtract } from './extract.js';
import { runGroup } from './group.js';
import { validateRecord } from './validate.js';
import { readJson } from './paths.js';
import { QxError } from './errors.js';
import { runDirFor } from './runs.js';
import { initRun } from './init.js';
import { corpusSearch, corpusScreen, corpusFetch, corpusStatus, corpusRefetch, corpusRedate } from './corpus.js';
import { extractRun } from './extract-run.js';
import { verifyRun } from './verify.js';
import { seedRun } from './seed.js';
import { placeRun } from './place.js';
import { notesRun } from './notes.js';
import { matchRun } from './match.js';
import { linkNamedRun } from './link-named.js';
import { splitRun } from './split.js';
import { restructureRun } from './restructure.js';
import { conflictsRun } from './conflicts.js';
import { gapsRun } from './gaps.js';
import { rootsRun } from './roots.js';
import { sourceRun } from './source.js';
import { runAll } from './run-all.js';
import { updateRun } from './update.js';
import { discoverSearch, discoverScreen, discoverReport, discoverProbe, discoverSites } from './discover.js';
import { discoverCheck } from './discover-check.js';
import { structureCheck } from './structure-check.js';
import { consolidateRun } from './consolidate.js';
import { paperSummary } from './paper-summary.js';
import { reasonsRun } from './reasons.js';
import { laterWorkRun } from './later-work.js';
import { sentencesRun } from './sentences.js';
import { approachesRun } from './approaches.js';
import { choicesCommand } from './choices.js';
import { codeRun } from './code-links.js';
import { measuredRun } from './measured.js';
import { exportOrca } from './export-orca.js';
import { publishGraph, getGraph } from './graph-project.js';
import { goRun } from './go.js';
import { writeReport } from './report.js';
import { writeRetro } from './retro.js';
import { reportCost } from './cost.js';

const USAGE = `qx — closed question extraction

Batch mode (loose files):
  qx extract <file-or-folder> --out <folder> [--input-type full_text|abstract|abstract_captions] [--doi <doi>] [--dry-run]
  qx group <folder-of-stage1-json> --out <file> [--dry-run]
  qx validate <json-file> --stage 1|2

Run mode (corpus in runs/<name>/):
  qx init <run>                  create runs/<run>/ with a config template
  qx corpus search <run>         query arXiv for the config's terms; record candidates
  qx corpus screen <run>         judge each candidate in/out of scope
  qx corpus fetch <run>          fetch full text (HTML, then PDF, then abstract)
  qx corpus refetch <run> [--all]  re-fetch short (or all) cached papers; reset them for extraction
  qx corpus redate <run>         fix year-only (Jan 1) dates, and conference dates later than the arXiv id's month, from arXiv (free); updates papers.json and graph.json
  qx corpus status <run>         counts by screen result and text status
  qx extract-run <run> [--re-extract]   extract every fetched, unprocessed paper (--re-extract also redoes older-prompt records)
  qx verify <run>                check each extracted answer against the paper text
  qx seed <run> [--force]        create root and open questions from the seed review
  qx place <run>                 file each paper's questions into the graph
  qx notes <run>                 refresh goal notes for goals whose children changed
  qx match <run>                 move later answers beneath the questions a paper raised
  qx link-named <run>            link replications and disputes to the papers they name
  qx split <run>                 split over-full goals into intermediate questions
  qx source <run>                search for papers under thinly covered goals
  qx restructure <run>           group, merge and move to tidy the graph's shape
  qx conflicts <run> [--recheck] [--dry-run] link related answers across branches (--recheck re-examines done pairs; --dry-run prints counts and an estimate)
  qx gaps <run>                  generate gap questions and self-review them
  qx roots <run>                 propose candidate root questions for unplaced questions
  qx report <run>                write report.md and report.json
  qx retro <run>                 look back over a finished run; write retro.md and retro.json
  qx paper-summary <run> <paper-id> [--all]   plain-text summary for an author email (--all writes one file per paper)
  qx run <run> [--until <step>] [--steps a,b,c]   run every step in order, resuming and stopping at budgets
  qx update <run> [--max-cost <usd>] [--max-papers <n>] [--search-only] [--yes]   add newly found papers to a finished graph and write a new export

Keep a graph up to date (see docs/RUN_A_GRAPH.md):
  qx publish <run> <https-github-url>   the first owner: make the run folder the graph's GitHub project and push it (once)
  qx get <https-github-url>             a new owner: clone a graph's project into runs/<run>/ (once)
  qx go [<run>] [--max-cost <usd>] [--yes] [--stop] [take over]   add new papers and tidy up under one limit, then write an import file to send
  qx discover probe <run>        send one small request to every service; print ok/failed for each (free)
  qx discover search <run> --sample   a small LIVE run (8 papers, 2 conferences, LessWrong, Transformer Circuits, one held-out list); writes only to cache/discovery-sample/
  qx discover search <run> [--only citations|venues|sites|words] [--round <n>] [--refresh] [--sample] [--yes]   find what the search misses (--sample: a small live run)
  qx discover screen <run> [--max-cost <usd>] [--yes] [--dry-run]   screen the new, in-scope works the search missed
  qx discover sites <run>        from saved reference lists, print/write discovery/hosts.md (hosts that would be listed; no requests)
  qx discover check <run>        light live check of the Section 1 venues and read_sites: list each, with how many would be opened (no pages opened; no Semantic Scholar/OpenAlex)
  qx discover report <run>       rewrite discovery/report.md from the files
  qx structure-check <run> [--max-papers <n>] [--max-cost <usd>] [--dry-run] [--yes] [--restart]   test whether leaving out influential older papers cost the graph structure
  qx consolidate <run> [--max-cost <usd>] [--dry-run] [--yes]   tidy the goals late papers touched (move and group only), then write a new export
  qx reasons <run> [--max-cost <usd>] [--dry-run] [--yes] [--retry-failed]   reword, for readers, why each question was moved or grouped (--retry-failed also re-words entries recorded as failed)
  qx approaches <run> [--trial] [--model place|judge] [--max-cost <usd>] [--dry-run] [--yes] [--retry-failed]   group each goal's children into rival approaches (--trial runs a fixed 20-question sample with both models and measures it; a trial, not yet in the graph or export)
  qx choices <run> [--link <orca-url>] [--no-fetch] [--yes]   take up the owner's choices from Orca and write runs/<run>/orca-choices.json
  qx code <run>                  find each paper's own code repository in its saved text; write runs/<run>/code_links.json (free; asks GitHub)
  qx measured <run> [--max-cost <usd>] [--dry-run] [--yes]   tag every answered question with what it measured (for the "What was measured" group)
  qx later-work <run> [--dry-run] [--trial] [--max-cost <usd>] [--yes]   find later answers that change how an earlier one reads, for the papers that updates added (--trial reads the links that Claude read once more and compares; changes nothing)
  qx sentences <run> [--dry-run] [--max-cost <usd>] [--yes]   write the sentences above the sections of "What changed" for the latest update
  qx export orca <run>           write runs/<run>/orca-import.json in the orca-import/1 format
  qx cost <run> [--project]      recorded cost totals by step and model (--project estimates remaining)

Provider (not needed for --dry-run or validate) is read from the environment:
  QX_PROVIDER   anthropic | openai
  QX_MODEL      model name (run mode uses config.models.<step>, else QX_MODEL)
  ANTHROPIC_API_KEY | OPENAI_API_KEY
  OPENAI_BASE_URL   (default https://api.openai.com/v1)
`;

// Parse flags of the form --name value and boolean --flag. Returns { positionals, flags }.
function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[name] = true;
      } else {
        flags[name] = next;
        i++;
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

const INPUT_TYPES = new Set(['full_text', 'abstract', 'abstract_captions']);

async function main(argv) {
  const [command, ...rest] = argv;
  const { positionals, flags } = parseArgs(rest);

  if (!command || command === 'help' || flags.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  if (command === 'extract') {
    const input = positionals[0];
    if (!input) throw new QxError('extract needs a <file-or-folder> argument.');
    if (!flags.out) throw new QxError('extract needs --out <folder>.');
    const inputType = flags['input-type'] || 'full_text';
    if (!INPUT_TYPES.has(inputType)) {
      throw new QxError(`Invalid --input-type: "${inputType}" (expected full_text, abstract or abstract_captions).`);
    }
    await runExtract({
      input,
      outDir: flags.out,
      inputType,
      doi: flags.doi || null,
      dryRun: Boolean(flags['dry-run'])
    });
    return 0;
  }

  if (command === 'group') {
    const inputDir = positionals[0];
    if (!inputDir) throw new QxError('group needs a <folder-of-stage1-json> argument.');
    if (!flags.out) throw new QxError('group needs --out <file>.');
    await runGroup({
      inputDir,
      outFile: flags.out,
      dryRun: Boolean(flags['dry-run'])
    });
    return 0;
  }

  if (command === 'init') {
    const name = positionals[0];
    if (!name) throw new QxError('init needs a <run> name.');
    const { dir } = initRun({ dir: runDirFor(name), name });
    process.stdout.write(`Created run folder ${dir} with a config template and empty papers.json.\n`);
    process.stdout.write('Edit config.json before running "qx corpus search".\n');
    return 0;
  }

  if (command === 'corpus') {
    const sub = positionals[0];
    const name = positionals[1];
    if (!sub || !name) throw new QxError('corpus needs a subcommand and a <run> name (e.g. "qx corpus search myrun").');
    const dir = runDirFor(name);
    if (sub === 'search') {
      await corpusSearch({ dir });
    } else if (sub === 'screen') {
      await corpusScreen({ dir });
    } else if (sub === 'fetch') {
      await corpusFetch({ dir });
    } else if (sub === 'refetch') {
      await corpusRefetch({ dir, all: Boolean(flags.all) });
    } else if (sub === 'redate') {
      await corpusRedate({ dir });
    } else if (sub === 'status') {
      corpusStatus({ dir });
    } else {
      throw new QxError(`Unknown corpus subcommand: "${sub}" (expected search, screen, fetch, refetch, redate or status).`);
    }
    return 0;
  }

  if (command === 'extract-run') {
    const name = positionals[0];
    if (!name) throw new QxError('extract-run needs a <run> name.');
    await extractRun({ dir: runDirFor(name), reExtract: Boolean(flags['re-extract']) });
    return 0;
  }

  if (command === 'verify') {
    const name = positionals[0];
    if (!name) throw new QxError('verify needs a <run> name.');
    await verifyRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'seed') {
    const name = positionals[0];
    if (!name) throw new QxError('seed needs a <run> name.');
    await seedRun({ dir: runDirFor(name), force: Boolean(flags.force) });
    return 0;
  }

  if (command === 'place') {
    const name = positionals[0];
    if (!name) throw new QxError('place needs a <run> name.');
    await placeRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'notes') {
    const name = positionals[0];
    if (!name) throw new QxError('notes needs a <run> name.');
    await notesRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'match') {
    const name = positionals[0];
    if (!name) throw new QxError('match needs a <run> name.');
    await matchRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'link-named') {
    const name = positionals[0];
    if (!name) throw new QxError('link-named needs a <run> name.');
    await linkNamedRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'split') {
    const name = positionals[0];
    if (!name) throw new QxError('split needs a <run> name.');
    await splitRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'source') {
    const name = positionals[0];
    if (!name) throw new QxError('source needs a <run> name.');
    await sourceRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'restructure') {
    const name = positionals[0];
    if (!name) throw new QxError('restructure needs a <run> name.');
    await restructureRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'conflicts') {
    const name = positionals[0];
    if (!name) throw new QxError('conflicts needs a <run> name.');
    await conflictsRun({ dir: runDirFor(name), dryRun: Boolean(flags['dry-run']), recheck: Boolean(flags.recheck) });
    return 0;
  }

  if (command === 'gaps') {
    const name = positionals[0];
    if (!name) throw new QxError('gaps needs a <run> name.');
    await gapsRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'roots') {
    const name = positionals[0];
    if (!name) throw new QxError('roots needs a <run> name.');
    await rootsRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'run') {
    const name = positionals[0];
    if (!name) throw new QxError('run needs a <run> name.');
    const steps = typeof flags.steps === 'string' ? flags.steps.split(',').map((s) => s.trim()).filter(Boolean) : null;
    const until = typeof flags.until === 'string' ? flags.until : null;
    await runAll({ dir: runDirFor(name), until, steps, yes: Boolean(flags.yes) });
    return 0;
  }

  if (command === 'update') {
    const name = positionals[0];
    if (!name) throw new QxError('update needs a <run> name.');
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : null;
    if (maxCost !== null && !(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    const maxPapers = flags['max-papers'] !== undefined ? Number(flags['max-papers']) : null;
    if (maxPapers !== null && !(Number.isInteger(maxPapers) && maxPapers >= 0)) {
      throw new QxError(`Invalid --max-papers: "${flags['max-papers']}" (expected a non-negative integer).`);
    }
    await updateRun({
      dir: runDirFor(name),
      maxCost,
      maxPapers,
      searchOnly: Boolean(flags['search-only']),
      yes: Boolean(flags.yes)
    });
    return 0;
  }

  if (command === 'publish') {
    const name = positionals[0];
    const address = positionals[1];
    if (!name) throw new QxError('publish needs a <run> name and a GitHub https address.');
    if (!address) throw new QxError('publish needs the GitHub https address to publish to.');
    await publishGraph({ run: name, address, yes: Boolean(flags.yes) });
    return 0;
  }

  if (command === 'get') {
    const address = positionals[0];
    if (!address) throw new QxError('get needs a GitHub https address.');
    await getGraph({ address });
    return 0;
  }

  if (command === 'go') {
    const takeOver = positionals.includes('take') && positionals.includes('over');
    const name = positionals.find((p) => p !== 'take' && p !== 'over') || null;
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : null;
    if (maxCost !== null && !(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    await goRun({
      run: name,
      maxCost,
      yes: Boolean(flags.yes),
      stop: Boolean(flags.stop),
      takeOver
    });
    return 0;
  }

  if (command === 'discover') {
    const sub = positionals[0];
    const name = positionals[1];
    if (!sub || !name) throw new QxError('discover needs a subcommand and a <run> name (e.g. "qx discover search myrun").');
    const dir = runDirFor(name);
    if (sub === 'probe') {
      await discoverProbe({ dir });
    } else if (sub === 'search') {
      const only = typeof flags.only === 'string' ? flags.only : null;
      if (only && !['citations', 'venues', 'sites', 'words'].includes(only)) {
        throw new QxError(`Invalid --only: "${only}" (expected citations, venues, sites or words).`);
      }
      const round = flags.round !== undefined ? Number(flags.round) : 1;
      if (!(Number.isInteger(round) && round >= 1)) throw new QxError(`Invalid --round: "${flags.round}" (expected a positive integer).`);
      let extra = {};
      if (flags.sample) {
        const { sampleLimitsFor } = await import('./discovery/sample-limits.js');
        const { limits, outDir, cacheDir } = sampleLimitsFor(dir);
        extra = { limits, outDir, cacheDir };
      }
      await discoverSearch({ dir, only, round, refresh: Boolean(flags.refresh), yes: Boolean(flags.yes), ...extra });
    } else if (sub === 'screen') {
      const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : 15;
      if (!(Number.isFinite(maxCost) && maxCost >= 0)) throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
      await discoverScreen({ dir, maxCost, yes: Boolean(flags.yes), dryRun: Boolean(flags['dry-run']) });
    } else if (sub === 'report') {
      discoverReport({ dir });
    } else if (sub === 'sites') {
      discoverSites({ dir });
    } else if (sub === 'check') {
      await discoverCheck({ dir });
    } else {
      throw new QxError(`Unknown discover subcommand: "${sub}" (expected probe, search, sites, check, screen or report).`);
    }
    return 0;
  }

  if (command === 'structure-check') {
    const name = positionals[0];
    if (!name) throw new QxError('structure-check needs a <run> name.');
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : 15;
    if (!(Number.isFinite(maxCost) && maxCost >= 0)) throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    const maxPapers = flags['max-papers'] !== undefined ? Number(flags['max-papers']) : 25;
    if (!(Number.isInteger(maxPapers) && maxPapers >= 0)) throw new QxError(`Invalid --max-papers: "${flags['max-papers']}" (expected a non-negative integer).`);
    await structureCheck({ dir: runDirFor(name), maxCost, maxPapers, dryRun: Boolean(flags['dry-run']), yes: Boolean(flags.yes), restart: Boolean(flags.restart) });
    return 0;
  }

  if (command === 'consolidate') {
    const name = positionals[0];
    if (!name) throw new QxError('consolidate needs a <run> name.');
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : null;
    if (maxCost !== null && !(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    await consolidateRun({
      dir: runDirFor(name),
      maxCost,
      dryRun: Boolean(flags['dry-run']),
      yes: Boolean(flags.yes)
    });
    return 0;
  }

  if (command === 'reasons') {
    const name = positionals[0];
    if (!name) throw new QxError('reasons needs a <run> name.');
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : 3;
    if (!(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    await reasonsRun({
      dir: runDirFor(name),
      maxCost,
      dryRun: Boolean(flags['dry-run']),
      yes: Boolean(flags.yes),
      retryFailed: Boolean(flags['retry-failed'])
    });
    return 0;
  }

  if (command === 'approaches') {
    const name = positionals[0];
    if (!name) throw new QxError('approaches needs a <run> name.');
    const trial = Boolean(flags.trial);
    const model = flags.model !== undefined ? String(flags.model) : 'place';
    if (model !== 'place' && model !== 'judge') {
      throw new QxError(`Invalid --model: "${flags.model}" (expected "place" or "judge").`);
    }
    const defaultMax = trial ? 4 : 10;
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : defaultMax;
    if (!(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    await approachesRun({
      dir: runDirFor(name),
      trial,
      model,
      maxCost,
      dryRun: Boolean(flags['dry-run']),
      yes: Boolean(flags.yes),
      retryFailed: Boolean(flags['retry-failed'])
    });
    return 0;
  }

  if (command === 'paper-summary') {
    const name = positionals[0];
    if (!name) throw new QxError('paper-summary needs a <run> name.');
    const all = Boolean(flags.all);
    const paperId = positionals[1];
    if (!all && !paperId) throw new QxError('paper-summary needs a <paper-id> (or --all).');
    paperSummary({ dir: runDirFor(name), paperId, all });
    return 0;
  }

  if (command === 'choices') {
    const name = positionals[0];
    if (!name) throw new QxError('choices needs a <run> name.');
    await choicesCommand({
      dir: runDirFor(name),
      link: typeof flags.link === 'string' ? flags.link : null,
      noFetch: Boolean(flags['no-fetch']),
      yes: Boolean(flags.yes)
    });
    return 0;
  }

  if (command === 'code') {
    const name = positionals[0];
    if (!name) throw new QxError('code needs a <run> name.');
    await codeRun({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'measured') {
    const name = positionals[0];
    if (!name) throw new QxError('measured needs a <run> name.');
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : 5;
    if (!(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    await measuredRun({
      dir: runDirFor(name),
      maxCost,
      dryRun: Boolean(flags['dry-run']),
      yes: Boolean(flags.yes)
    });
    return 0;
  }

  if (command === 'later-work' || command === 'sentences') {
    const name = positionals[0];
    if (!name) throw new QxError(`${command} needs a <run> name.`);
    const maxCost = flags['max-cost'] !== undefined ? Number(flags['max-cost']) : command === 'sentences' ? 2 : 3;
    if (!(Number.isFinite(maxCost) && maxCost >= 0)) {
      throw new QxError(`Invalid --max-cost: "${flags['max-cost']}" (expected a non-negative number).`);
    }
    const common = { dir: runDirFor(name), maxCost, dryRun: Boolean(flags['dry-run']), yes: Boolean(flags.yes) };
    if (command === 'sentences') await sentencesRun(common);
    else await laterWorkRun({ ...common, trial: Boolean(flags.trial) });
    return 0;
  }

  if (command === 'export') {
    const sub = positionals[0];
    const name = positionals[1];
    if (sub !== 'orca') throw new QxError(`Unknown export target: "${sub || ''}" (expected "orca").`);
    if (!name) throw new QxError('export orca needs a <run> name.');
    exportOrca({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'report') {
    const name = positionals[0];
    if (!name) throw new QxError('report needs a <run> name.');
    writeReport({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'retro') {
    const name = positionals[0];
    if (!name) throw new QxError('retro needs a <run> name.');
    writeRetro({ dir: runDirFor(name) });
    return 0;
  }

  if (command === 'cost') {
    const name = positionals[0];
    if (!name) throw new QxError('cost needs a <run> name.');
    reportCost({ dir: runDirFor(name), project: Boolean(flags.project) });
    return 0;
  }

  if (command === 'validate') {
    const file = positionals[0];
    if (!file) throw new QxError('validate needs a <json-file> argument.');
    const stage = Number(flags.stage);
    if (stage !== 1 && stage !== 2) {
      throw new QxError('validate needs --stage 1 or --stage 2.');
    }
    const record = readJson(file);
    const { valid, errors } = validateRecord(record, stage);
    if (valid) {
      process.stdout.write(`valid: ${file} is a well-formed stage ${stage} record.\n`);
      return 0;
    }
    process.stderr.write(`invalid: ${file} failed stage ${stage} validation:\n`);
    for (const e of errors) process.stderr.write(`  - ${e}\n`);
    return 1;
  }

  throw new QxError(`Unknown command: "${command}".\n\n${USAGE}`);
}

// Set process.exitCode and return rather than calling process.exit(), so the
// process ends only once the event loop drains. Calling process.exit() while
// fetch connections are still closing crashes Node on Windows with a libuv
// assertion ("!(handle->flags & UV_HANDLE_CLOSING)").
main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    if (err instanceof QxError) {
      process.stderr.write(`${err.message}\n`);
    } else {
      process.stderr.write(`${err.stack || err}\n`);
    }
    process.exitCode = 1;
  });
