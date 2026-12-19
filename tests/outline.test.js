import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGraphOutline } from '../src/graph.js';
import { buildThreeLevelGraph } from './fixtures/graph-fixtures.js';

test('buildGraphOutline renders an indented three-level tree', () => {
  const outline = buildGraphOutline(buildThreeLevelGraph());
  const lines = outline.split('\n');

  // Root at depth 0, with its two open children (the multi-parent leaf is not a
  // child of the root).
  assert.match(lines[0], /^- o1 · open · 2 children · How can a neural network/);
  // o2 is indented one level under the root.
  assert.ok(lines.some((l) => /^ {2}- o2 · open · 3 children · How can a model's activations/.test(l)));
  // A closed leaf sits two levels in and shows its answer type.
  assert.ok(
    lines.some((l) => /^ {4}- c1 · closed · 0 children · Do sparse autoencoders recover.*\[answers: direct\]$/.test(l))
  );
  // A question a paper raised is marked with the raising paper and month, so
  // placement can file an answer beneath it (SPEC v0.10 step 4.2).
  assert.ok(
    lines.some((l) => /^ {4}- o4 · open · 0 children · Do sparse autoencoders scale.*\[raised by arxiv-2501\.00010, .*\]$/.test(l))
  );
});

test('buildGraphOutline marks a generated gap (not a raised question) with [gap]', () => {
  const g = buildThreeLevelGraph();
  // Turn o4 into a generated gap: it should show [gap], not a raised marker.
  const o4 = g.nodes.find((n) => n.id === 'o4');
  o4.origin = 'generated';
  o4.gap_type = 'missing_aspect';
  const outline = buildGraphOutline(g);
  assert.ok(outline.split('\n').some((l) => /^ {4}- o4 · open · 0 children · Do sparse autoencoders scale.*\[gap\]$/.test(l)));
});

test('buildGraphOutline shows a multi-parent node under each parent', () => {
  const outline = buildGraphOutline(buildThreeLevelGraph());
  const occurrences = outline.split('\n').filter((l) => /c2 · closed/.test(l));
  assert.equal(occurrences.length, 2, 'the multi-parent closed node appears under both o2 and o3');
});

test('buildGraphOutline lists unplaced nodes separately at the end', () => {
  const outline = buildGraphOutline(buildThreeLevelGraph());
  assert.ok(outline.includes('Unplaced (fit no goal yet):'));
  assert.ok(/- c3 · closed · Does feature splitting/.test(outline));
  // The unplaced node is not indented into the tree.
  const idx = outline.indexOf('Unplaced (fit no goal yet):');
  assert.ok(outline.slice(0, idx).includes('o1 · open'));
});

test('buildGraphOutline on an empty graph says so', () => {
  const empty = buildThreeLevelGraph();
  empty.nodes = [];
  assert.equal(buildGraphOutline(empty), '(the graph has no nodes yet)');
});
