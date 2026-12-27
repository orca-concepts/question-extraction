import { existsSync } from 'node:fs';
import { readJson } from './paths.js';
import { writeJsonAtomic } from './atomic.js';

// SPEC.md v0.14 S4 "Say what was left out". During an update, placement records
// what did not fit the graph so the update report can list it. The record is a
// per-update file (`not_fit.json`) with three lists, each entry naming the paper,
// the question and the reason:
//
//   - `heldAnswers`     — closed answers held as unplaced because no goal covers
//                         them (S1);
//   - `raisedNotAdded`  — stated open questions not added, for the S2/S3 reasons
//                         only (a proposed goal that was not added, a target that
//                         did not resolve, a structured-root parent, or wording
//                         that points back at the paper);
//   - `flaggedAnswers`  — closed answers added whose wording still points at their
//                         paper (S3).
//
// Placement produces these per paper; `placeRun` merges them into the file after
// each successful paper, so a stopped-and-resumed update keeps a complete record
// and repeats no call. The lists are this update's only, never the whole graph.

export function emptyNotFit() {
  return { heldAnswers: [], raisedNotAdded: [], flaggedAnswers: [] };
}

export function readNotFit(path) {
  if (!path || !existsSync(path)) return emptyNotFit();
  const data = readJson(path) || {};
  return {
    heldAnswers: Array.isArray(data.heldAnswers) ? data.heldAnswers : [],
    raisedNotAdded: Array.isArray(data.raisedNotAdded) ? data.raisedNotAdded : [],
    flaggedAnswers: Array.isArray(data.flaggedAnswers) ? data.flaggedAnswers : []
  };
}

export function writeNotFit(path, record) {
  writeJsonAtomic(path, record);
}

// Append one paper's lists onto an accumulator (mutates and returns it).
export function mergeNotFit(acc, paperLists) {
  if (!paperLists) return acc;
  acc.heldAnswers.push(...(paperLists.heldAnswers || []));
  acc.raisedNotAdded.push(...(paperLists.raisedNotAdded || []));
  acc.flaggedAnswers.push(...(paperLists.flaggedAnswers || []));
  return acc;
}
