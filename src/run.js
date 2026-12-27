import { callModel } from './provider.js';
import { parseModelJson } from './response.js';
import { validateRecord } from './validate.js';

function retryPrompt(basePrompt, errors) {
  return (
    basePrompt +
    '\n\n## Correction needed\n\n' +
    'Your previous response did not pass validation. Fix every problem below and ' +
    'return ONLY the corrected JSON object, with no prose and no code fences:\n\n' +
    errors.map((e) => `- ${e}`).join('\n') +
    '\n'
  );
}

function addUsage(total, usage) {
  if (!usage) return total;
  return {
    inputTokens: (total.inputTokens ?? 0) + (usage.inputTokens ?? 0),
    outputTokens: (total.outputTokens ?? 0) + (usage.outputTokens ?? 0)
  };
}

// Run one model call, parse, merge the tool-filled fields, and validate.
// On failure, retry exactly once with the validation errors fed back to the model.
// Returns { ok, record, errors, usage }. `record` is the best merged record we
// produced, so the caller can write it out as <name>.invalid.json on failure.
// `validate(record)` defaults to the stage schema check; `callModelImpl` is
// injectable so a run can log usage and enforce its budget around each call.
export async function runWithRetry({
  config,
  basePrompt,
  stage,
  mergeFields,
  fetchImpl,
  validate,
  cachePrefix = null,
  callModelImpl = callModel
}) {
  const check = validate || ((record) => validateRecord(record, stage));
  let prompt = basePrompt;
  let lastErrors = ['No response produced.'];
  let lastRecord = null;
  let usage = { inputTokens: 0, outputTokens: 0 };

  for (let attempt = 0; attempt < 2; attempt++) {
    // The correction is appended to the end, so `cachePrefix` stays a byte-identical
    // leading slice of the prompt and the cached block still hits on the retry (R6).
    const { text: raw, usage: callUsage } = await callModelImpl(config, prompt, { fetchImpl, cachePrefix });
    usage = addUsage(usage, callUsage);

    let parsed;
    try {
      parsed = parseModelJson(raw);
    } catch (e) {
      lastErrors = [`Response was not valid JSON: ${e.message}`];
      lastRecord = { _raw_response: raw };
      prompt = retryPrompt(basePrompt, lastErrors);
      continue;
    }

    const record = mergeFields(parsed);
    lastRecord = record;

    const { valid, errors } = check(record);
    if (valid) {
      return { ok: true, record, errors: [], usage };
    }

    lastErrors = errors;
    prompt = retryPrompt(basePrompt, errors);
  }

  return { ok: false, record: lastRecord, errors: lastErrors, usage };
}

// Backward-compatible alias for the stage-schema path.
export function runStageWithRetry(args) {
  return runWithRetry(args);
}
