import { writeFileSync, renameSync } from 'node:fs';

// Write a file atomically: write a sibling temporary file, then rename over the
// target. A rename is atomic on a POSIX or NTFS filesystem, so an interrupted
// run never leaves a half-written state file.
export function writeFileAtomic(path, data) {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

export function writeJsonAtomic(path, value) {
  writeFileAtomic(path, JSON.stringify(value, null, 2) + '\n');
}
