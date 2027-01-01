import { QxError } from './errors.js';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { join } from 'node:path';
import { rootDir, readJson } from './paths.js';

let ajv = null;
const validators = {};

function getValidator(stage) {
  if (stage !== 1 && stage !== 2) {
    throw new Error(`Unknown stage: ${stage} (expected 1 or 2)`);
  }
  if (!ajv) {
    ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
  }
  if (!validators[stage]) {
    const schema = readJson(join(rootDir, 'schema', `stage${stage}.schema.json`));
    validators[stage] = ajv.compile(schema);
  }
  return validators[stage];
}

function formatErrors(validate) {
  return (validate.errors || []).map((e) => `${e.instancePath || '(root)'} ${e.message}`.trim());
}

// Validate a record against the stage schema. Returns { valid, errors: [string] }.
export function validateSchema(record, stage) {
  const validate = getValidator(stage);
  const valid = validate(record);
  return { valid, errors: valid ? [] : formatErrors(validate) };
}

const namedValidators = {};

// Validate a record against schema/<name>.schema.json (e.g. "config", "screen").
export function validateNamed(record, name) {
  if (!ajv) {
    ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
  }
  if (!namedValidators[name]) {
    namedValidators[name] = ajv.compile(readJson(join(rootDir, 'schema', `${name}.schema.json`)));
  }
  const validate = namedValidators[name];
  const valid = validate(record);
  return { valid, errors: valid ? [] : formatErrors(validate) };
}

// Validate a graph record against schema/graph.schema.json.
// Throw before anything is paid for when the graph on disk breaks its own rules:
// every later graph operation would be refused, one paid call after another.
export function assertValidGraph(graph) {
  const { valid, errors } = validateGraph(graph);
  if (valid) return;
  const more = errors.length > 5 ? `\n  - and ${errors.length - 5} more` : '';
  throw new QxError(`graph.json is not valid, so nothing was started and nothing was spent:\n${errors.slice(0, 5).map((e) => `  - ${e}`).join('\n')}${more}`);
}

export function validateGraph(graph) {
  return validateNamed(graph, 'graph');
}

// Config rules the schema cannot express: every model named in `models` must
// have a price in `prices_usd_per_mtok`, so the cost limit always applies.
export function configSemanticErrors(config) {
  const errors = [];
  const prices = config.prices_usd_per_mtok || {};
  const models = config.models || {};
  for (const [step, model] of Object.entries(models)) {
    if (!(model in prices)) {
      errors.push(`models.${step} is "${model}", which has no entry in prices_usd_per_mtok.`);
    }
  }
  return errors;
}

// Validate a run's config.json: schema first, then the semantic checks.
export function validateConfig(config) {
  const { valid, errors } = validateNamed(config, 'config');
  if (!valid) return { valid: false, errors };
  const semantic = configSemanticErrors(config);
  if (semantic.length) return { valid: false, errors: semantic };
  return { valid: true, errors: [] };
}

// Stage 1 rules the schema cannot express (SPEC.md "The paper's own framing"):
// exactly one question is the central contribution, and it is listed first.
export function stage1SemanticErrors(record) {
  const errors = [];
  const questions = record.questions || [];
  if (questions.length === 0) return errors; // a paper may yield no closed questions
  const centralCount = questions.filter((q) => q.central === true).length;
  if (centralCount !== 1) {
    errors.push(`Exactly one question must be central (central: true); found ${centralCount}.`);
  } else if (questions[0].central !== true) {
    errors.push('The central question must be listed first.');
  }
  return errors;
}

// Stage 2 rules that the schema cannot express:
// ids unique within the record, and every closed_question_ids entry resolves.
export function stage2SemanticErrors(record) {
  const errors = [];

  const closedIds = (record.closed_questions || []).map((q) => q.id);
  const seenClosed = new Set();
  for (const id of closedIds) {
    if (seenClosed.has(id)) errors.push(`Duplicate closed_question id: "${id}"`);
    seenClosed.add(id);
  }

  const seenOpen = new Set();
  for (const oq of record.open_questions || []) {
    if (seenOpen.has(oq.id)) errors.push(`Duplicate open_question id: "${oq.id}"`);
    seenOpen.add(oq.id);
  }

  const known = new Set(closedIds);
  for (const oq of record.open_questions || []) {
    for (const cid of oq.closed_question_ids || []) {
      if (!known.has(cid)) {
        errors.push(`open_question "${oq.id}" references unknown closed_question id: "${cid}"`);
      }
    }
  }

  return errors;
}

// Full validation for a stage: schema plus, for stage 2, the semantic checks.
export function validateRecord(record, stage) {
  const { valid, errors } = validateSchema(record, stage);
  if (!valid) return { valid: false, errors };
  const semantic = stage === 1 ? stage1SemanticErrors(record) : stage === 2 ? stage2SemanticErrors(record) : [];
  if (semantic.length) return { valid: false, errors: semantic };
  return { valid: true, errors: [] };
}
