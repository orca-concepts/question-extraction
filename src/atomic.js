import { writeFileSync, renameSync, unlinkSync } from 'node:fs';

// Codes a rename can fail with transiently on Windows when a virus scanner, a
// backup agent or another process is briefly holding the target or the temporary
// file open. They are worth retrying; any other error is a real problem and is
// thrown at once.
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

// Block the current thread for `ms` milliseconds. Used only to space out rename
// retries, which are rare; a synchronous wait keeps writeFileAtomic synchronous
// so every existing caller is unchanged.
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Write a file atomically: write a sibling temporary file, then rename over the
// target. A rename is atomic on a POSIX or NTFS filesystem, so an interrupted
// run never leaves a half-written state file.
//
// On Windows the rename can fail transiently (EPERM, EACCES, EBUSY) while another
// process holds the file; retry for about two seconds before giving up (Phase R10).
// If it still fails, remove the temporary file so no `.tmp-*` litter is left
// behind, then rethrow. The fs operations and the sleep are injectable for tests.
export function writeFileAtomic(
  path,
  data,
  { retryMs = 2000, stepMs = 100, sleep = sleepSync, writeImpl = writeFileSync, renameImpl = renameSync, unlinkImpl = unlinkSync } = {}
) {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeImpl(tmp, data);
  const deadline = Date.now() + retryMs;
  for (;;) {
    try {
      renameImpl(tmp, path);
      return;
    } catch (err) {
      if (RENAME_RETRY_CODES.has(err && err.code) && Date.now() < deadline) {
        sleep(stepMs);
        continue;
      }
      // Give up: remove the temporary file so it is not left behind, then rethrow.
      try {
        unlinkImpl(tmp);
      } catch {
        /* the temporary file may already be gone; ignore */
      }
      throw err;
    }
  }
}

export function writeJsonAtomic(path, value) {
  writeFileAtomic(path, JSON.stringify(value, null, 2) + '\n');
}
