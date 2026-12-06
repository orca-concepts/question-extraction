import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripCodeFences, parseModelJson } from '../src/response.js';

test('stripCodeFences removes a ```json fence', () => {
  const text = '```json\n{"a":1}\n```';
  assert.equal(stripCodeFences(text), '{"a":1}');
});

test('stripCodeFences removes a bare ``` fence', () => {
  assert.equal(stripCodeFences('```\n{"a":1}\n```'), '{"a":1}');
});

test('stripCodeFences leaves unfenced text alone', () => {
  assert.equal(stripCodeFences('  {"a":1}  '), '{"a":1}');
});

test('parseModelJson parses fenced JSON', () => {
  assert.deepEqual(parseModelJson('```json\n{"a":[1,2]}\n```'), { a: [1, 2] });
});
