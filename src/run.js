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
// `postCheck(record)` is an optional hook run on a record that already passed
// validation. When it returns `{ retry: true, append }`, the one remaining call is
// spent re-prompting with `append` added, and the valid record is kept so that an
// invalid retry falls back to it (SPEC.md v0.14 S3: ask the model to rewrite
// questions that point back at the paper, without ever failing the paper or making
// a third call). It is only consulted while a retry is still available.
export async function runWithRetry({
  config,
  basePrompt,
  stage,
  mergeFields,
  fetchImpl,
  validate,
  cachePrefix = null,
  callModelImpl = callModel,
  postCheck = null
}) {
  const check = validate || ((record) => validateRecord(record, stage));
  let prompt = basePrompt;
  let lastErrors = ['No response produced.'];
  let lastRecord = null;
  let usage = { inputTokens: 0, outputTokens: 0 };
  let validFallback = null; // a valid record set aside while a postCheck retry runs

  for (let attempt = 0; attempt < 2; attempt++) {
    // The correction is appended to the end, so `cachePrefix` stays a byte-identical
    // leading slice of the prompt and the cached block still hits on the retry (R6).
    let raw, callUsage;
    try {
      ({ text: raw, usage: callUsage } = await callModelImpl(config, prompt, { fetchImpl, cachePrefix }));
    } catch (err) {
      // A postCheck-requested retry that itself throws (an HTTP error or the
      // spending limit) must not lose the valid, already-paid first response
      // (SPEC.md v0.14 S6.2): fall back to it. If a budget stop was the cause, the
      // next paid call stops the run as usual. Any throw on the first call (no
      // fallback yet) still propagates.
      if (validFallback) return { ok: true, record: validFallback, errors: [], usage };
      throw err;
    }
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
      // Spend the remaining call on a postCheck-requested rewrite, if any.
      if (postCheck && attempt < 1 && !validFallback) {
        const pc = postCheck(record);
        if (pc && pc.retry) {
          validFallback = record;
          prompt = basePrompt + pc.append;
          continue;
        }
      }
      return { ok: true, record, errors: [], usage };
    }

    lastErrors = errors;
    prompt = retryPrompt(basePrompt, errors);
  }

  // A postCheck retry that came back invalid falls back to the valid first record.
  if (validFallback) return { ok: true, record: validFallback, errors: [], usage };
  return { ok: false, record: lastRecord, errors: lastErrors, usage };
}

// Backward-compatible alias for the stage-schema path.
export function runStageWithRetry(args) {
  return runWithRetry(args);
}
