import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/validate.js';
import { configTemplate } from '../src/init.js';

test('the init config template validates', () => {
  const { valid, errors } = validateConfig(configTemplate('myrun'));
  assert.equal(valid, true, errors.join('; '));
});

test('config template carries the run name', () => {
  assert.equal(configTemplate('abc').name, 'abc');
});

test('config template includes a non-empty scope', () => {
  const config = configTemplate('myrun');
  assert.equal(typeof config.scope, 'string');
  assert.ok(config.scope.length > 0);
});

test('config rejects a config with no scope', () => {
  const config = configTemplate('myrun');
  delete config.scope;
  const { valid, errors } = validateConfig(config);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /scope/.test(e)));
});

test('config rejects a model that has no price, naming the model', () => {
  const config = configTemplate('myrun');
  config.models.extract = 'claude-no-price-5-5';
  const { valid, errors } = validateConfig(config);
  assert.equal(valid, false);
  assert.ok(errors.some((e) => /claude-no-price-5-5/.test(e)));
});

test('config rejects a missing required section', () => {
  const config = configTemplate('myrun');
  delete config.budgets;
  assert.equal(validateConfig(config).valid, false);
});

test('config rejects an unknown top-level field', () => {
  const config = configTemplate('myrun');
  config.surprise = true;
  assert.equal(validateConfig(config).valid, false);
});

test('config requires the screen and extract models', () => {
  const config = configTemplate('myrun');
  delete config.models.screen;
  assert.equal(validateConfig(config).valid, false);
});

test('config accepts null shape values (filled by the seed step later)', () => {
  const config = configTemplate('myrun');
  config.shape = { fan_out_min: null, fan_out_max: null, max_depth: null };
  assert.equal(validateConfig(config).valid, true);
});

test('config rejects a non-arxiv source', () => {
  const config = configTemplate('myrun');
  config.search.source = 'pubmed';
  assert.equal(validateConfig(config).valid, false);
});

test('config rejects a malformed window date', () => {
  const config = configTemplate('myrun');
  config.window.from = 'January 2025';
  assert.equal(validateConfig(config).valid, false);
});
