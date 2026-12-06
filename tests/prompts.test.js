import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPrompt, fillPlaceholders, parsePromptVersion } from '../src/prompts.js';

test('stage 1 declares prompt_version 0.1 and stage 2 declares 0.2', () => {
  assert.equal(loadPrompt(1).version, '0.1');
  assert.equal(loadPrompt(2).version, '0.2');
});

test('stage 1 prompt assembly fills every placeholder', () => {
  const { text } = loadPrompt(1);
  const filled = fillPlaceholders(text, { INPUT_TYPE: 'full_text', PAPER_TEXT: 'Some paper body.' });
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(filled), false);
  assert.ok(filled.includes('full_text'));
  assert.ok(filled.includes('Some paper body.'));
});

test('stage 2 prompt assembly fills every placeholder', () => {
  const { text } = loadPrompt(2);
  const filled = fillPlaceholders(text, { STAGE1_RECORDS: '[{"paper_doi":"x"}]' });
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(filled), false);
  assert.ok(filled.includes('"paper_doi":"x"'));
});

test('fillPlaceholders throws when a placeholder is left unfilled', () => {
  assert.throws(() => fillPlaceholders('before {{PAPER_TEXT}} after', {}), /unfilled placeholders/i);
});

test('parsePromptVersion reads the front matter', () => {
  assert.equal(parsePromptVersion('---\nprompt_version: 9.9\nstage: 1\n---\nbody'), '9.9');
});
