import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPrompt, loadPromptByName, fillPlaceholders, parsePromptVersion } from '../src/prompts.js';

test('stage 1 declares prompt_version 0.9 and stage 2 declares 0.2', () => {
  assert.equal(loadPrompt(1).version, '0.9');
  assert.equal(loadPrompt(2).version, '0.2');
});

test('stage 1 prompt (v0.9) tells the rewrite never to point back at the paper (S3)', () => {
  const { text } = loadPrompt(1);
  assert.ok(/never point back to the paper/i.test(text));
  assert.ok(/"here"/.test(text) && /this\s+approach/i.test(text));
  // A before/after example is given.
  assert.ok(/Before \(points back\)/i.test(text) && /After \(stands alone\)/i.test(text));
});

test('stage 1 prompt assembly fills every placeholder', () => {
  const { text } = loadPrompt(1);
  const filled = fillPlaceholders(text, { INPUT_TYPE: 'full_text', SEED_REVIEW: '(none given)', PAPER_TEXT: 'Some paper body.' });
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(filled), false);
  assert.ok(filled.includes('full_text'));
  assert.ok(filled.includes('Some paper body.'));
});

test('stage 1 prompt covers stated open questions and goal_link', () => {
  const { text } = loadPrompt(1);
  assert.ok(/## Stated open questions/.test(text));
  assert.ok(/goal_link/.test(text));
  assert.equal(/one to five/.test(text), false);
});

test('stage 1 prompt (v0.4) states the list-then-merge divergence rule and the implementation kind', () => {
  const { text } = loadPrompt(1);
  // List the goal each candidate serves, then merge same-goal candidates.
  assert.ok(/listing, then merging/i.test(text));
  assert.ok(/serves? the same goal/i.test(text));
  // Rule, not a number.
  assert.ok(/no count is set, expected or targeted/i.test(text));
  // The new stated-open-question kind.
  assert.ok(/`implementation`/.test(text));
});

test('stage 1 prompt (v0.4) covers the central question, stated motivation, and the dispute rule', () => {
  const { text } = loadPrompt(1);
  assert.ok(/exactly one closed question/i.test(text) || /exactly one question/i.test(text));
  assert.ok(/central/i.test(text));
  assert.ok(/stated_motivation/.test(text));
  assert.ok(/cites_seed_review/.test(text));
  // Dispute only when the paper names the conflicting result.
  assert.ok(/names the earlier result/i.test(text));
});

test('review prompt (v0.10) states part-of fit, the grounding test, same_as scope, merge_closed, match, conflict, qualifies and scope_gap', () => {
  const { text, version } = loadPromptByName('review');
  assert.equal(version, '0.10');
  assert.ok(/part-of, not kind-of/i.test(text));
  assert.ok(/shared topic\s+is\s+not fit/i.test(text));
  assert.ok(/\*\*Grounding\*\*/.test(text));
  assert.ok(/\bmerge_closed\b/.test(text));
  assert.ok(/\bsame_as\b/.test(text) && /scope/i.test(text));
  // The match kind (K1) is described and judged by fit and grounding.
  assert.ok(/\bmatch\b/.test(text) && /raised/i.test(text));
  // The conflict kind (Q2) is described and judged on grounding and scope.
  assert.ok(/\bconflict\b/.test(text) && /same comparison/i.test(text));
  // The qualifies and scope_gap relation kinds (Q2c).
  assert.ok(/\bqualifies\b/.test(text) && /bear on the earlier/i.test(text));
  assert.ok(/\bscope_gap\b/.test(text) && /differ between settings/i.test(text));
});

test('place prompt (v0.8) states part-of vs kind-of, a relation, answering raised questions, the cached-outline split, and the S1/S2 rules', () => {
  const { text, version } = loadPromptByName('place');
  assert.equal(version, '0.8');
  assert.ok(/Part-of, not kind-of/i.test(text));
  assert.ok(/`relation`/.test(text));
  assert.ok(/\{\{STATED_MOTIVATION\}\}/.test(text));
  // The raised-question placement target (SPEC v0.10 step 4.2).
  assert.ok(/answer_raised/.test(text));
  assert.ok(/raised by/i.test(text));
  // R6: the per-paper part carries the paper's month and the "added since" block,
  // and the "## This paper" split marker exists.
  assert.ok(/\{\{PAPER_MONTH\}\}/.test(text));
  assert.ok(/\{\{ADDED_SINCE\}\}/.test(text));
  assert.ok(/## This paper/.test(text));
  // S1: do not place a closed question directly under a root that has sub-goals.
  assert.ok(/directly under a root that already has sub-goals/i.test(text));
  // S2: target_ref for a raised question under a goal proposed in the same answer.
  assert.ok(/`target_ref`/.test(text));
  assert.ok(/proposing in this same answer/i.test(text) || /proposing that goal for/i.test(text));
});

test('notes prompt (v0.4) marks only new_aspect and conflict as surprises', () => {
  const { text, version } = loadPromptByName('notes');
  assert.equal(version, '0.4');
  for (const outcome of ['expected', 'new_route', 'new_aspect', 'conflict']) {
    assert.ok(new RegExp(`\`${outcome}\``).test(text), `names the ${outcome} outcome`);
  }
  assert.ok(/marked children first/i.test(text) || /check the marked children/i.test(text));
  assert.ok(/first note/i.test(text) && /checks nothing/i.test(text));
  // new_route is classified but is not a surprise (SPEC v0.10).
  assert.ok(/not\*\*\s*a surprise/i.test(text) || /not a surprise/i.test(text));
  assert.ok(/`new_aspect`\*\*\s*and\s*\*\*`conflict`/.test(text) || /new_aspect.*and.*conflict.*are surprises/i.test(text));
});

test('restructure prompt (v0.5) has the Accumulated surprise item and the surprise block', () => {
  const { text, version } = loadPromptByName('restructure');
  assert.equal(version, '0.5');
  assert.ok(/Accumulated surprise/.test(text));
  assert.ok(/\{\{SURPRISE\}\}/.test(text));
  assert.ok(/where to look, not what to change/i.test(text));
});

test('roots prompt (v0.2) proposes candidate roots with member_ids', () => {
  const { text, version } = loadPromptByName('roots');
  assert.equal(version, '0.2');
  assert.ok(/candidate root/i.test(text));
  assert.ok(/member_ids/.test(text));
  assert.ok(/two or more/i.test(text));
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

test('fillPlaceholders validates the template only, so "{{...}}" inside a value passes through', () => {
  const template = 'Type: {{INPUT_TYPE}}\n"""\n{{PAPER_TEXT}}\n"""';
  const paper = 'We set the loss to {{AMAD}} and also write {{PAPER_TEXT}} in the body.';
  const out = fillPlaceholders(template, { INPUT_TYPE: 'full_text', PAPER_TEXT: paper });
  // The real template placeholders are filled...
  assert.ok(out.startsWith('Type: full_text'));
  // ...and the value's own "{{...}}" sequences are left intact, not flagged.
  assert.ok(out.includes('We set the loss to {{AMAD}} and also write {{PAPER_TEXT}} in the body.'));
});

test('fillPlaceholders still fails when a template placeholder has no value', () => {
  assert.throws(
    () => fillPlaceholders('a {{A}} b {{B}} c', { A: '1' }),
    /unfilled placeholders: \{\{B\}\}/
  );
});

test('fillPlaceholders never substitutes an inserted value twice', () => {
  // A's value contains {{B}}; it must stay literal, not be replaced by B's value.
  assert.equal(fillPlaceholders('{{A}}{{B}}', { A: '{{B}}', B: 'X' }), '{{B}}X');
});

test('parsePromptVersion reads the front matter', () => {
  assert.equal(parsePromptVersion('---\nprompt_version: 9.9\nstage: 1\n---\nbody'), '9.9');
});
