import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));

// Repository root (one level up from src/).
export const rootDir = join(here, '..');

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

let cachedVersion = null;
export function frameworkVersion() {
  if (cachedVersion === null) {
    cachedVersion = readJson(join(rootDir, 'package.json')).version;
  }
  return cachedVersion;
}
