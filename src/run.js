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

// Run one model call, parse, merge the tool-filled fields, and validate.
// On failure, retry exactly once with the validation errors fed back to the model.
// Returns { ok, record, errors }. `record` is the best merged record we produced,
// so the caller can write it out as <name>.invalid.json on failure.
export async function runStageWithRetry({ config, basePrompt, stage, mergeFields, fetchImpl }) {
  let prompt = basePrompt;
  let lastErrors = ['No response produced.'];
  let lastRecord = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel(config, prompt, { fetchImpl });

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

    const { valid, errors } = validateRecord(record, stage);
    if (valid) {
      return { ok: true, record, errors: [] };
    }

    lastErrors = errors;
    prompt = retryPrompt(basePrompt, errors);
  }

  return { ok: false, record: lastRecord, errors: lastErrors };
}
