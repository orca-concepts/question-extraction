#!/usr/bin/env node
import { runExtract } from './extract.js';
import { runGroup } from './group.js';
import { validateRecord } from './validate.js';
import { readJson } from './paths.js';
import { QxError } from './errors.js';

const USAGE = `qx — closed question extraction

Usage:
  qx extract <file-or-folder> --out <folder> [--input-type full_text|abstract|abstract_captions] [--doi <doi>] [--dry-run]
  qx group <folder-of-stage1-json> --out <file> [--dry-run]
  qx validate <json-file> --stage 1|2

Provider (not needed for --dry-run or validate) is read from the environment:
  QX_PROVIDER   anthropic | openai
  QX_MODEL      model name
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

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((err) => {
    if (err instanceof QxError) {
      process.stderr.write(`${err.message}\n`);
    } else {
      process.stderr.write(`${err.stack || err}\n`);
    }
    process.exit(1);
  });
