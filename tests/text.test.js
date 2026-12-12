import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToText, stripReferences } from '../src/text.js';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, 'fixtures', 'paper.html'), 'utf8');

test('htmlToText keeps section headings and drops script/style', () => {
  const text = htmlToText(html);
  assert.ok(text.includes('# Rooftop moss mats and summer surface cooling'));
  assert.ok(text.includes('## 2 Methods'));
  assert.ok(text.includes('## 3 Results'));
  assert.equal(text.includes('console.log'), false);
  assert.equal(text.includes('.hidden'), false);
});

test('htmlToText decodes entities', () => {
  const text = htmlToText(html);
  assert.ok(text.includes('rooftops & tracked'));
  assert.ok(text.includes('6.8°C'));
});

test('stripReferences removes the references heading and everything after it', () => {
  const text = stripReferences(htmlToText(html));
  assert.equal(/##\s*References/i.test(text), false);
  assert.equal(text.includes('must be stripped'), false);
  // the body before references is kept
  assert.ok(text.includes('## 3 Results'));
});

test('stripReferences leaves text with no references section unchanged', () => {
  const plain = 'Intro paragraph.\n\n## Results\n\nSome findings.\n';
  assert.equal(stripReferences(plain), plain);
});
