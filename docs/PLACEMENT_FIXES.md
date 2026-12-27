# Phase S: three placement fixes before the first real update

SPEC v0.13 → v0.14. Do this before `qx update` is run on a real graph, because every new paper goes through placement and existing questions are never placed again.

## What went wrong in the first full run

All three were found in `runs/mechinterp-decomposition` on December 20, 2026.

1. **Answers under the root.** Eight closed questions from four papers (`c87`, `c88`, `c89`, `c166`, `c592`, `c594`, `c596`, `c902`) sit directly under the root `o1`, which has 11 sub-goals of its own. Seven got there because a proposed goal was rejected and its parent was the root. One (`c166`) was placed there directly by the model. A closed question under a goal reads as a partial answer to it, so these claim something nobody judged to be true. They are really papers the graph's goals do not cover.
2. **A raised question that missed its goal.** `o219` belongs under `o218`, a goal proposed from the same paper in the same call. The goal had no id yet, so the model filed the raised question under the root. Its rationale says so.
3. **Questions that need their paper.** `o219` asks about "the loose bounds obtained here" and `o261` about "the linear transports used here". The prompt already asks for self-contained questions; nothing checks it.

## S1. No closed question directly under a root that has sub-goals

**The rule.** A *structured root* is an active open question with no parents and at least `shape.fan_out_min` active open children that themselves have an active child. A closed question is never placed directly under a structured root. It is held as unplaced (`markUnplaced`), with a reason that says which route led there.

It applies to every route in `placePaper` that can end at a root:

- `place_under` with the root as `target_id`;
- `propose_open` whose goal is rejected, or is over 250 characters, and whose proposed parent is the root;
- `answer_raised` that falls back to the raised question's parent (rejected, or raised after this paper) when that parent is the root;
- `answer_raised` whose target is not a raised question and is the root.

Put the check in one helper that every route calls, not in four copies. `same_as` is unaffected.

Roots with fewer sub-goals keep today's behavior: early in a build, or in a graph whose seed review gives several narrow roots, a closed question directly under a root is normal.

New goals may still be created directly under a root. This rule is only about closed questions, and S2 covers raised ones.

**Prompt.** In `prompts/place.md`, step 3 or 4, say: do not place a closed question directly under a root that has sub-goals. Choose the most specific sub-goal it gives a partial answer to; otherwise propose a new goal; otherwise use `unplaced`. Do not stretch a sub-goal to fit.

**Existing questions stay.** Do not move the eight questions already under `o1`. The export's "No sub-goal yet" tag stays for them.

## S2. A raised question can go under a goal proposed in the same call

**Schema.** Add an optional string `target_ref` to a decision in `schema/place.schema.json`. It is used only by a stated open question (`S…`) with `place_under`, in place of `target_id`. It holds the ref of one of this paper's closed questions (for example `"C2"`) and means "the goal that question goes under".

**Prompt.** Explain it where stated open questions are described: when a raised question belongs under a goal you are proposing in this same answer, give `target_ref` with the ref of a closed question you are proposing that goal for. Never fall back to a broader goal because the new one has no id yet.

**Resolving it.** For `target_ref` `C<i>`:

| Decision for `C<i>` | The raised question's parent |
| --- | --- |
| `propose_open`, matching an existing goal | that goal |
| `propose_open`, proposal accepted | the new goal |
| `propose_open`, proposal rejected or over-long | none: not added |
| `place_under` an active open question | that question |
| anything else, or no such ref | none: not added |

If both `target_id` and `target_ref` are given, `target_ref` wins when it resolves to a parent; otherwise use `target_id`.

**Review.** A raised question that waits on a proposed goal is reviewed in the same call as that goal, so both share a `parentId` group. Its block names the proposed goal's ref and text as its parent, and shows the other questions that would go under it, instead of the parent's existing children. Each still gets its own verdict. If the goal is rejected, the raised question is not added, whatever its own verdict.

**Raised questions and structured roots.** A raised question whose parent would be a structured root (S1) is not added either.

Every raised question not added for one of these reasons is recorded with `recordRejection` (step `place`, category `stated_gap`, failed test `fit`), so nothing disappears silently.

## S3. Questions that only make sense next to their paper

**The check.** One pure function, used on a closed question and on a stated open question of any kind except `vague`. It returns true when the question contains, ignoring case and as whole words:

- `here`;
- `this` followed by `paper`, `work`, `study`, `approach`, `method`, `setting`, `experiment`, `analysis` or `model`;
- `the present` or `the current` followed by `paper`, `work` or `study`;
- `the authors`, `our`.

Do not match `above`, `below`, `we` or `these`. Real questions use them properly ("transformers above 10 billion parameters").

Checked against the run's 2,115 closed and 1,897 stated questions, it should flag seven: one closed question ("for this model compared with IMV-LSTM") and six stated ones. Report the exact list, and say so if it differs.

**In `extract-run`.** If a valid first response contains flagged questions, use the one existing retry: tell the model which questions refer to their paper and ask it to rewrite only those so they stand alone. Then:

- the retry is valid: use it, even if a question is still flagged;
- the retry is invalid: use the first response;
- never fail a paper because of this check, and never make more than two extraction calls.

Do **not** put the check in `validateRecord` or `stage1SemanticErrors`. Existing stage 1 records are validated with those and would start failing.

**In placement.** A stated open question that is still flagged is not added to the graph; record the rejection with the failed test `writing`. A closed question that is still flagged is placed as usual, because it carries the paper's result, and is listed in the update report.

**Prompt.** In `prompts/stage1.md`, add to the rules for stated open questions: never point back to the paper ("here", "this approach", "our method"); say what is being compared with. Include one before-and-after example of your own, not one taken from the run.

## S4. Say what was left out

In `writeUpdateReport`, add a section after "Goals created": **Did not fit the graph**, with three short lists, each with the paper's title, the question and the reason:

- answers held because no goal covers them;
- raised questions not added, for the reasons in S2 and S3 only;
- answers added whose wording still points at their paper.

Say in one sentence that held answers are not in the export, so they will not appear on the site. In "Papers added", a paper with held questions says how many. Print the count of held answers at the end of `qx update`.

Take the lists from this update only, not from the whole graph: ten closed questions were already unplaced.

## S5. SPEC.md

The developer asks for these edits. Make only these.

1. Version 0.14.
2. "Building a graph", step 4.4: the rejected-proposal fallback goes to the ancestor "unless that ancestor is a root with sub-goals of its own, in which case the closed question is held as unplaced".
3. Step 4.5: hold as unplaced also when the only fitting ancestor is a root with at least `fan_out_min` developed sub-goals, with one sentence on why (a closed question under a goal claims to be a partial answer to it).
4. The sentence "Stated open questions are placed the same way": add that one may go under a goal proposed for the same paper, and is not added when that goal is rejected or when only such a root fits.
5. "Stated open questions": the rewrite never refers back to the paper ("here", "this approach").
6. "Updating a graph": one item, **What did not fit is listed.**

Bump `prompt_version` in `place.md` and `stage1.md`. A higher `stage1` version must not cause an update to extract an existing paper again (Phase R5 already prevents this; keep its test passing).

## S6. Corrections after review (December 26, 2026)

S1 and S2 were confirmed on a copy of the real run. Six corrections before commit.

1. **List every held answer.** The report and the count at the end of `qx update` include only answers held by the structured-root rule. When the model itself decides `unplaced`, which the new prompt now asks for, or its decision cannot be applied, the answer is held but listed nowhere. Every closed question this update holds as unplaced, by any route, goes in `heldAnswers` with its reason. "Papers added" then counts them too.
2. **A failed retry must not lose a good extraction.** When the S3 rewrite call itself throws (an HTTP error, or the spending limit), the paper fails although its first response was valid and paid for. Use the first response instead. If the limit was the cause, the next paid call stops the update as usual.
3. **Show the model what to rewrite.** The rewrite request says to leave every other question unchanged, but the prompt does not contain the first response, so the model has to extract the paper again from nothing and can drop or change good questions. Include the first response's JSON in the request, as the model returned it (without the fields the tool fills in).
4. **Plain reasons.** The held reason is shown to the community's owner. Write it for a reader who has not seen the code. For a rejected goal, name the goal that was proposed and give the reviewer's reason. For example: `No goal covers this yet. A new goal was proposed ("How can yaks be decomposed?") but not added: only one paper would sit under it.` Do the same for a raised question dropped because its proposed goal was not added. No decision names or phrases such as "reached by place_under".
5. **"Goals created" lists only goals.** It currently also lists raised questions. Leave those out and add one line with their number: "Raised questions added: N".
6. **Small text fixes.** In `prompts/stage1.md`, the before-and-after example reuses "the loose bounds obtained here" from the run; replace it with one on an unrelated subject. In `CLAUDE.md`, add `wording.js` and `not-fit.js` to the module list and mention `not_fit.json` with the other per-update files. The prompt versions stay at 0.8 and 0.9, since neither has been committed.

**Tests.** For each of 1 to 5, a test that fails on the code as it was before the fix:

- the model decides `unplaced`: listed with its reason, counted in the paper's line and in the final count;
- the rewrite call throws an HTTP error, and separately a `BudgetReachedError`: the paper keeps its first response, with at most two extraction calls;
- the rewrite prompt contains the first response's questions and answers;
- the reasons for a rejected goal, an over-long goal and a dropped raised question name the proposed goal and contain no decision names;
- an update that adds one goal and one raised question reports one of each.

## Tests

Mocked calls only. At least:

1. Each of the four routes in S1 ends in `unplaced` for a structured root, and stays under the root when it has fewer than `fan_out_min` developed sub-goals. A root whose open children have nothing beneath them is not structured.
2. A rejected goal whose parent is not a root still falls back to that parent.
3. S2: every row of the table; the raised question and the proposed goal are reviewed in one call; goal rejected and raised question accepted gives neither.
4. S3: the function on the examples above, both ways; first response flagged and retry clean; retry still flagged; retry invalid; clean first response makes one call.
5. An existing stage 1 record containing "here" still validates.
6. The update report's three lists, on an update of a graph that already had unplaced questions.
7. Export: held questions are absent and the file validates.
8. Stopping after placement and rerunning the update keeps the report's lists complete and repeats no call.

## Not in this phase

Moving or rewording existing questions, placing held questions again in a later update, proposing new goals for held questions (`qx roots` already groups them), consolidation (Phase P2, next), letting a split move questions into an existing sub-goal (it belongs with consolidation), and any change to the Orca app.
