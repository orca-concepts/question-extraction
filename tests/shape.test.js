import { test } from 'node:test';
import assert from 'node:assert/strict';
import { median, computeShape } from '../src/shape.js';

const NULLS = { fan_out_min: null, fan_out_max: null, max_depth: null };

test('median handles odd and even counts', () => {
  assert.equal(median([5]), 5);
  assert.equal(median([1, 3, 5]), 3);
  assert.equal(median([2, 4]), 3);
  assert.equal(median([]), null);
});

test('computeShape derives the band from the median cited papers', () => {
  // median([4,8,8]) = 8 → min = max(2, round(4)) = 4, max = round(12) = 12
  const shape = computeShape(NULLS, { citedCounts: [4, 8, 8], nPapers: 60, nRoots: 1 });
  assert.equal(shape.fan_out_min, 4);
  assert.equal(shape.fan_out_max, 12);
  // ceil(log_8(60/1)) = ceil(1.97) = 2 → depth 4
  assert.equal(shape.max_depth, 4);
});

test('computeShape falls back to the default band and depth with no estimate', () => {
  const shape = computeShape(NULLS, { citedCounts: [0, 0], nPapers: 0, nRoots: 0 });
  assert.equal(shape.fan_out_min, 3);
  assert.equal(shape.fan_out_max, 12);
  assert.equal(shape.max_depth, 5);
});

test('computeShape keeps values the owner already set', () => {
  const shape = computeShape(
    { fan_out_min: 2, fan_out_max: 20, max_depth: null },
    { citedCounts: [8], nPapers: 100, nRoots: 2 }
  );
  assert.equal(shape.fan_out_min, 2);
  assert.equal(shape.fan_out_max, 20);
  assert.equal(typeof shape.max_depth, 'number');
});

test('the band is at least 2 for small fan-out', () => {
  // median([2]) = 2 → min = max(2, round(1)) = 2
  const shape = computeShape(NULLS, { citedCounts: [2], nPapers: 4, nRoots: 1 });
  assert.equal(shape.fan_out_min, 2);
});
