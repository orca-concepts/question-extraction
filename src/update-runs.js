import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './paths.js';
import { runPaths } from './runs.js';
import { writeJsonAtomic } from './atomic.js';

// One update lives in runs/<run>/updates/<NNN>/ (001, 002, …) with an update.json
// record (Phase R2). These helpers find, read and write those records; the record
// is written atomically after every change so an interrupted update resumes
// cleanly.

// The three-digit folder name for an update number (1 -> "001").
export function updateFolderName(number) {
  return String(number).padStart(3, '0');
}

// The kind of a record (Phase T1). A consolidation carries `type: "consolidation"`;
// every other record — including those written before Phase T, which have no
// `type` — is an ordinary update.
export function recordType(record) {
  return record && record.type === 'consolidation' ? 'consolidation' : 'update';
}

// The folder and the files for one update.
export function updatePaths(dir, number) {
  const folder = join(runPaths(dir).updatesDir, updateFolderName(number));
  return { dir: folder, json: join(folder, 'update.json'), reportMd: join(folder, 'report.md') };
}

// The update numbers present on disk (a subfolder named NNN with an update.json),
// sorted ascending.
export function listUpdateNumbers(dir) {
  const { updatesDir } = runPaths(dir);
  if (!existsSync(updatesDir)) return [];
  const numbers = [];
  for (const name of readdirSync(updatesDir)) {
    if (!/^\d{3}$/.test(name)) continue;
    const full = join(updatesDir, name);
    if (!statSync(full).isDirectory()) continue;
    if (existsSync(join(full, 'update.json'))) numbers.push(Number(name));
  }
  return numbers.sort((a, b) => a - b);
}

// Read one update's record, or null when absent.
export function readUpdate(dir, number) {
  const { json } = updatePaths(dir, number);
  return existsSync(json) ? readJson(json) : null;
}

// The most recent update record (highest number), or null when none exist.
export function latestUpdate(dir) {
  const numbers = listUpdateNumbers(dir);
  if (!numbers.length) return null;
  return readUpdate(dir, numbers[numbers.length - 1]);
}

// The number the next new update would take.
export function nextUpdateNumber(dir) {
  const numbers = listUpdateNumbers(dir);
  return numbers.length ? numbers[numbers.length - 1] + 1 : 1;
}

// The earlier updates in which an optional step (`field` of the record) was begun or
// due and did not finish, newest first (Phase AB). An update in which it finished, or
// one from before the step existed, ends the search.
export function unfinishedBefore(dir, number, field) {
  const out = [];
  for (const n of [...listUpdateNumbers(dir)].reverse()) {
    if (n >= number) continue;
    const u = readUpdate(dir, n);
    if (!u || recordType(u) !== 'update' || !(u.chosen_paper_ids || []).length) continue;
    if (!u[field] || u[field].finished) break;
    out.push(u);
  }
  return out;
}

// The export_id of the most recent *complete* update (Phase R9): what the next
// export records as its `previous_export_id`. Null when there is no complete
// update yet.
export function lastCompleteExportId(dir) {
  for (const n of [...listUpdateNumbers(dir)].reverse()) {
    const u = readUpdate(dir, n);
    if (u && u.status === 'complete' && u.export_id) return u.export_id;
  }
  return null;
}

// The values a plain `qx export orca` should record when the latest update is
// complete (Phase R9): it repeats that update's three source fields. Returns null
// when the latest update is not complete (then the export omits the fields).
export function exportSourceFields(dir) {
  const latest = latestUpdate(dir);
  // If an update is still open (in progress), a plain export carries no version
  // fields (R9). If the latest update is complete, carry the fields of the latest
  // complete update that has an export_id — an empty update completes without one,
  // so fall back past it (R12#9).
  if (!latest || latest.status !== 'complete') return null;
  for (const n of [...listUpdateNumbers(dir)].reverse()) {
    const u = readUpdate(dir, n);
    if (u && u.status === 'complete' && u.export_id) {
      return { export_id: u.export_id, previous_export_id: u.previous_export_id ?? null, update_number: u.number };
    }
  }
  return null;
}

// The optional `update` settings from config.json with defaults applied (Phase R1).
// Command-line values override these in the caller.
export function updateConfig(config) {
  const u = (config && config.update) || {};
  const int = (v, d) => (Number.isInteger(v) && v >= 0 ? v : d);
  const num = (v, d) => (typeof v === 'number' && v >= 0 ? v : d);
  return {
    max_cost_usd: num(u.max_cost_usd, 30),
    max_papers: int(u.max_papers, 60),
    split_after_new_children: int(u.split_after_new_children, 3)
  };
}

// A fresh, open update record. `type` is "update" (the default) or "consolidation"
// (Phase T1); a record written before Phase T has no `type` and is read as an
// update by `recordType`.
export function newUpdateRecord({ number, started, previousExportId = null, searchEndDate = null, nodeIdsAtStart = [], type = 'update' }) {
  return {
    number,
    type,
    started,
    finished: null,
    status: 'open',
    search_end_date: searchEndDate,
    chosen_paper_ids: [],
    deferred_paper_ids: [],
    failed_papers: [],
    node_ids_at_start: nodeIdsAtStart,
    counts: {},
    cost_by_step: {},
    export_id: null,
    previous_export_id: previousExportId
  };
}

// Write an update record atomically (creating its folder on first write).
export function writeUpdate(dir, record) {
  const { dir: folder, json } = updatePaths(dir, record.number);
  mkdirSync(folder, { recursive: true });
  writeJsonAtomic(json, record);
  return record;
}
