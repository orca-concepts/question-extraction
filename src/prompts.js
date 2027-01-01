import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootDir } from './paths.js';
import { applyChoiceMarks } from './choices.js';
import { QxError } from './errors.js';

// Read prompts/<name>.md and pull the prompt_version from its front matter.
//
// A prompt may carry choice marks (Phase X, docs/CHOICES.md X3) around passages
// that state the tool's own way. `options.choices` (a run's choices, from
// readRunChoices) resolves them: an unchanged choice's mark disappears and its
// passage stays byte for byte; a changed worded choice's passage is replaced by the
// owner's rule. Without `options.choices` the marks are only stripped, so every
// other caller is unchanged.
export function loadPromptByName(name, { choices = null } = {}) {
  const path = join(rootDir, 'prompts', `${name}.md`);
  const text = readFileSync(path, 'utf8');
  const version = parsePromptVersion(text);
  if (!version) {
    throw new QxError(`Prompt ${path} is missing prompt_version in its front matter.`);
  }
  return { text: applyChoiceMarks(text, choices, `${name}.md`), version };
}

// Read prompts/stage<N>.md.
export function loadPrompt(stage, options) {
  return loadPromptByName(`stage${stage}`, options);
}

export function parsePromptVersion(text) {
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!front) return null;
  const m = front[1].match(/^\s*prompt_version:\s*(\S+)\s*$/m);
  return m ? m[1] : null;
}

const PLACEHOLDER = /\{\{([A-Z0-9_]+)\}\}/g;

// Fill the {{PLACEHOLDER}} fields a template contains with their supplied values.
// Placeholders are validated against the *template only*, so "{{...}}" sequences
// inside the inserted values (for example a paper's own text) are never mistaken
// for unfilled markers. Substitution is a single pass over the template, so an
// inserted value is never scanned or substituted again.
export function fillPlaceholders(template, values) {
  const needed = new Set();
  for (const m of template.matchAll(PLACEHOLDER)) needed.add(m[1]);

  const missing = [...needed].filter((key) => !(key in values));
  if (missing.length) {
    throw new QxError(
      `Prompt still has unfilled placeholders: ${missing.map((k) => `{{${k}}}`).join(', ')}`
    );
  }

  // A function replacer inserts each value literally (no `$`-pattern handling),
  // and `replace` continues scanning after each match in the original template,
  // so inserted values pass through untouched.
  return template.replace(PLACEHOLDER, (_match, key) => String(values[key]));
}
