import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootDir } from './paths.js';
import { QxError } from './errors.js';

// Read prompts/<name>.md and pull the prompt_version from its front matter.
export function loadPromptByName(name) {
  const path = join(rootDir, 'prompts', `${name}.md`);
  const text = readFileSync(path, 'utf8');
  const version = parsePromptVersion(text);
  if (!version) {
    throw new QxError(`Prompt ${path} is missing prompt_version in its front matter.`);
  }
  return { text, version };
}

// Read prompts/stage<N>.md.
export function loadPrompt(stage) {
  return loadPromptByName(`stage${stage}`);
}

export function parsePromptVersion(text) {
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!front) return null;
  const m = front[1].match(/^\s*prompt_version:\s*(\S+)\s*$/m);
  return m ? m[1] : null;
}

// Replace every {{PLACEHOLDER}} with its value, then confirm none are left.
export function fillPlaceholders(template, values) {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    out = out.split(`{{${key}}}`).join(value);
  }
  const leftover = out.match(/\{\{[A-Z0-9_]+\}\}/g);
  if (leftover) {
    throw new QxError(`Prompt still has unfilled placeholders: ${[...new Set(leftover)].join(', ')}`);
  }
  return out;
}
