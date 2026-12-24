#!/usr/bin/env node
// One-time recovery for the interrupted `qx conflicts <run> --recheck` run (Q2d).
// NOT part of the normal CLI — run it once by hand:
//
//   node scripts/recover-conflicts-done.js mechinterp-decomposition --dry-run
//   node scripts/recover-conflicts-done.js mechinterp-decomposition
//
// Background: the --recheck run under prompts/conflicts.md 0.2 began at
// 2026-12-24T18:29Z and ran until an HTTP 400 "credit balance is too low" error
// stopped it; along the way one batch failed ("Conflicts batch at 1640 failed
// after retry", so pairs 1640–1647 were never examined under 0.2). conflicts_done
// was then a flat list that already held every pair from the earlier 0.1 run, so
// it does not record which pairs the 0.2 run actually re-examined. This script
// rebuilds conflicts_done.json as the Q2d map { pair key -> prompt version }.
//
// How the 0.2 boundary is found: graph history carries no timestamps, but the 0.2
// --recheck run processes pairs in ascending index order and appends its entries
// last, so the furthest it reached is the highest pair index among the final
// non-decreasing run of mapped history entries. (Within a batch, pre-review
// rejects precede post-review links, so the full 0.2 region is not strictly
// monotone; but the tail — the highest indices — always is, and that is all the
// boundary needs. The earlier 0.1 run's entries sit at the array start and, even
// when they map to a high 0.2 index like 5445, fall outside this final run.) The
// boundary is that highest index rounded up to the end of its batch of 8, and is
// cross-checked against 8 × (conflicts place-model calls after 18:29Z in
// usage.jsonl). Pairs beyond the boundary, and the failed batch at 1640, stay
// "0.1", so the recovery errs toward re-examining and never skips an unexamined
// pair.

import { readFileSync } from 'node:fs';
import { computeConflictPairs } from '../src/conflicts.js';
import { runDirFor, runPaths, readCompareTags } from '../src/runs.js';
import { loadPromptByName } from '../src/prompts.js';
import { writeJsonAtomic } from '../src/atomic.js';

const BATCH = 8;
const FAILED_START = 1640; // the batch that "failed after retry"
const FAILED_END = FAILED_START + BATCH; // exclusive
const CUTOFF_MS = Date.parse('2026-12-24T18:29:00Z');

function main(argv) {
  const positionals = argv.filter((a) => !a.startsWith('--'));
  const dryRun = argv.includes('--dry-run');
  const runName = positionals[0];
  if (!runName) {
    process.stderr.write('usage: node scripts/recover-conflicts-done.js <run> [--dry-run]\n');
    process.exitCode = 1;
    return;
  }

  const dir = runDirFor(runName);
  const paths = runPaths(dir);
  const graph = JSON.parse(readFileSync(paths.graph, 'utf8'));
  const cache = readCompareTags(dir);

  // Reproduce the deterministic pair order that --recheck used (tag + word routes).
  const tagsById = new Map();
  for (const n of graph.nodes) {
    if (n.status === 'active' && n.kind === 'closed' && (n.answers || []).length > 0) {
      const c = cache[n.id];
      if (c) tagsById.set(n.id, { objects: new Set(c.objects || []), criteria: new Set(c.criteria || []) });
    }
  }
  const pairs = computeConflictPairs(graph, tagsById);
  const indexByKey = new Map(pairs.map((p, i) => [p.key, i]));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  // Map each conflicts-step history entry (link_relation / reject via node_ids,
  // add_gap via its grounds) to a pair index, in history (append) order.
  const conf = graph.history.filter((h) => h.step === 'conflicts');
  const mapped = []; // pair indices in history order
  for (const h of conf) {
    let aId;
    let bId;
    if (h.action === 'add_gap') {
      const gap = nodeById.get(h.node_ids[0]);
      const gr = (gap && gap.grounds) || [];
      if (gr.length >= 2) [aId, bId] = gr;
    } else if (h.node_ids.length >= 2) {
      [aId, bId] = h.node_ids;
    }
    if (!aId || !bId) continue;
    const i = indexByKey.get([aId, bId].sort().join('|'));
    if (i !== undefined) mapped.push(i);
  }

  // The furthest the 0.2 run reached is the highest index in the final
  // non-decreasing run of mapped entries (see the header note).
  let start = mapped.length ? mapped.length - 1 : 0;
  while (start > 0 && mapped[start - 1] <= mapped[start]) start -= 1;
  const suffix = mapped.slice(start);
  const prefix = mapped.slice(0, start); // earlier entries, not needed for the boundary
  const maxIndex = suffix.length ? Math.max(...suffix) : -1;
  // Round the highest examined index up to the end of its batch of 8.
  const batchEnd = maxIndex < 0 ? 0 : Math.min((Math.floor(maxIndex / BATCH) + 1) * BATCH, pairs.length);

  // Cross-check: 8 × (conflicts place-model batch calls since 18:29Z).
  const usageLines = readFileSync(paths.usage, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const callsAfter = usageLines.filter(
    (l) => l.step === 'conflicts' && String(l.id || '').startsWith('batch-') && Date.parse(l.timestamp) >= CUTOFF_MS
  ).length;
  const crossCheck = 8 * callsAfter;

  // The version to record the re-examined pairs under (the current conflicts
  // prompt, which is what the --recheck run used).
  const version = loadPromptByName('conflicts').version;

  // Build the map: every pair in [0, batchEnd) is examined under the current
  // version, except the failed batch (stays 0.1); everything else stays 0.1.
  const doneMap = {};
  let v02 = 0;
  let v01 = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    const examined02 = i < batchEnd && !(i >= FAILED_START && i < FAILED_END);
    doneMap[pairs[i].key] = examined02 ? version : '0.1';
    if (examined02) v02 += 1;
    else v01 += 1;
  }

  const log = (s) => process.stdout.write(s + '\n');
  log(`Recover conflicts_done for "${runName}"${dryRun ? ' (dry run)' : ''}:`);
  log(`  candidate pairs (0.2 order): ${pairs.length}`);
  log(`  conflicts history entries: ${conf.length}; mapped to pairs: ${mapped.length}`);
  log(`  entries before the final run (not needed for the boundary): ${prefix.length}${prefix.length ? ` (max index ${Math.max(...prefix)})` : ''}`);
  log(`  final non-decreasing run: ${suffix.length} entries; highest pair index: ${maxIndex}`);
  log(`  boundary (rounded up to batch end): ${batchEnd} pairs`);
  log(`  failed batch kept at 0.1: pairs ${FAILED_START}–${FAILED_END - 1}`);
  log(`  marked "${version}": ${v02} pairs; marked "0.1": ${v01} pairs`);
  log(`  pairs still to examine under ${version} (a plain run): ${v01}`);
  log(`  cross-check: place-model conflicts calls since 18:29Z = ${callsAfter}; 8 × that = ${crossCheck} (boundary ${batchEnd}, diff ${batchEnd - crossCheck})`);

  if (dryRun) {
    log('  --dry-run: nothing written.');
    return;
  }
  writeJsonAtomic(paths.conflictsDone, doneMap);
  log(`  wrote ${paths.conflictsDone}`);
}

main(process.argv.slice(2));
