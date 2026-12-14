import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToText, stripReferences } from '../src/text.js';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, 'fixtures', 'paper.html'), 'utf8');
const latexml = readFileSync(join(here, 'fixtures', 'arxiv-latexml.html'), 'utf8');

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

test('htmlToText on arXiv LaTeXML keeps the body and drops nav/TOC, bibliography and appendix', () => {
  const text = htmlToText(latexml);
  // Body sections and their headings survive.
  assert.ok(text.includes('## 1 Introduction'));
  assert.ok(text.includes('INTRO BODY'));
  assert.ok(text.includes('## 2 Method'));
  assert.ok(text.includes('METHOD BODY'));
  // The navigation table of contents is gone (including its "References" link).
  assert.equal(text.includes('References'), false);
  // The bibliography and the appendix that follows it are dropped.
  assert.equal(text.includes('CITATION ONE'), false);
  assert.equal(text.includes('CITATION TWO'), false);
  assert.equal(text.includes('APPENDIX content'), false);
  // The arXiv site header and footer (outside the article) are dropped.
  assert.equal(text.includes('SITE HEADER'), false);
  assert.equal(text.includes('SITE FOOTER'), false);
});

test('stripReferences ignores an early contents-list match and cuts at the later heading', () => {
  // A short "References" entry near the top (a table of contents), then a long
  // body, then the real references heading near the end.
  const body = Array.from({ length: 40 }, (_, i) => `Body sentence number ${i} with some content.`).join('\n');
  const text = `# Title\n\nReferences\n\n${body}\n\n## References\n\nCitation that must be dropped.\n`;
  const out = stripReferences(text);
  // The early contents-list "References" is not where it cut: the body is kept.
  assert.ok(out.includes('Body sentence number 20'));
  assert.ok(out.includes('Body sentence number 39'));
  // The real references section is dropped.
  assert.equal(out.includes('Citation that must be dropped'), false);
  // It did not cut at the early entry (which sits in the first 30%).
  assert.ok(out.includes('Body sentence number 0'));
});
