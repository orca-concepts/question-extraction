# Choices from Orca (Phase X)

Specified and built December 31, 2026. The counterpart in Orca is Phase 87b, in `orca-public/PHASE_87_CHOICES.md`.

**Goal.** An owner changes how the graph is made on the page "How this graph is made" in Orca. The next run reads the change, works by it, and its export tells Orca so. The same export keeps the numbers on that page up to date.

**Good enough when**
- a run with no changed choice sends the models exactly the same text as before this phase, and its export differs only by the new `choices_sheet`;
- each of the twelve choices can be changed, and the change reaches every step it concerns;
- papers, answers and placements already in the graph stay as they are;
- the eight numbers in X7 come out exactly as listed there for the run `mechinterp-decomposition`.

**Not part of this phase:** new fields in the export (sources in the paper, code links, approaches), adding the missing papers, a comparison of old and new answers, changes to `SPEC.md`, and the search (`src/discover*.js`, `src/discovery/`, `src/venues.js`).

## X1. Two files

**`tool-choices.json`** in the repository root says which choices this tool makes, in the order of the page, and what can be changed. It is the same for every run. For each choice: `key`, `group`, `question`, `here` (what is done unless the run says otherwise), `way` (`path` and `name` for the link to GitHub), `change` (`kind`, and for settings `config`, `text` and limits, plus `applies` and `note`), and `measure` when the tool can count the result. Also `tool`, `model_labels` and `basics`.

**`runs/<run>/choices.json`** is the state of one run:

```json
{
  "format": "qx-run-choices/1",
  "orca": "https://orcaconcepts.org/c/mechanistic-interpretability-network-decomposition",
  "choices": {
    "length": {
      "here": "An answer is one sentence of at most 25 words.",
      "words": "An answer is one sentence of at most 25 words.",
      "followed": 12,
      "changed_on": "2027-01-09",
      "own": { "here": "Two sentences and about 40 words." }
    }
  }
}
```

- `here`, `result`, `counted_on`, `note`, `example`: what the page shows. `result` is a sentence that the tool cannot count itself, and `counted_on` its date. `note` is a sentence that stands behind a counted result.
- `words` or `value`: set only by a change. `followed`: the number of the change in Orca. `own`: everything the choice had before its first change (`here`, `value`, `result`, `counted_on`, `note`), so that it can be put back.
- A run without this file works as before. `readRunChoices(dir)` then returns the defaults from `tool-choices.json`, with the sentences for settings filled from `config.json`.

Both files for `mechinterp-decomposition` are ready in `tmp-out/`: `tool-choices.json` and `run-choices-mechinterp.json` (to `runs/mechinterp-decomposition/choices.json`). Copy them; do not change their texts.

## X2. Taking up changes

`takeUpChoices({ dir, … })` in a new `src/choices.js`:

1. Without an `orca` address: do nothing.
2. Read `GET <origin>/api/communities/<slug>/how`. Only `https://`, except for `localhost` and `127.0.0.1`; 20 seconds; no key and no login. If it cannot be read, say so in one line and go on with what is stored. It never stops a run.
3. `sourceKey` in the answer, when it is not null, must be the `source.key` of this run's export. Otherwise stop with a clear message: the address belongs to another graph.
4. Take each choice with a `pending` change whose `id` is not the stored `followed`. The answer lists the page's choices in `choices`; each has `key` and `pending`, which is null or `{ id, words, value, reset, here, since }` with the unused ones null. **`tests/fixtures/orca-how.json` is a real answer from Orca; tests use its shape.** Leave out, with one line each: a key this tool does not have, a choice of kind `start` or `code`, a value outside the limits or of the wrong type, a model without a price in `config.json`, and words over 500 characters.
5. Show what is left, the old and the new sentence, and `applies`. Ask once: "Use these from now on? (y/n)". `--yes` uses them without asking. Without a terminal and without `--yes`, show them and leave them for later.
6. Store them (X3, X4), all or nothing.

**When.** Not in a dry run, which writes nothing. At the very start of `qx update`, `qx run` and `qx consolidate`, before the search, because the search phrases and the dates are choices too. **Not** when an update or a consolidation that was already confirmed is being resumed: one update works by one set of choices. Say then: "Changes made in Orca since then are used from the next update on."

**`qx choices <run>`** does the same by itself, and then writes `runs/<run>/orca-choices.json` (X6) for importing into Orca without a graph. `--link <address of the community>` stores the address first; `--no-fetch` only writes the file.

## X3. Words

**Marks in the prompts.** Each passage that states the tool's own way gets a mark:

```
<!-- choice:length | {rule} -->At most two sentences and about 40 words.<!-- /choice -->
```

- When the choice has not been changed, the marks disappear and the passage stays. **The result must be the same text, byte for byte, as the prompt before this phase.** `prompt_version` does not change.
- When it has been changed, the passage is replaced by what stands behind the bar, with `{rule}` filled in. Without a bar it is replaced by `{rule}` alone. With a bar and nothing behind it, the passage is left out. One space on each side of what stands behind the bar belongs to the mark.
- **Read the whole prompt with the rule in it.** What stands around the mark must not say the opposite: "use `place_under` instead" belongs to questions that are *not* the same by the rule.
- `{rule}` is: `The owner of this graph has decided: “<the owner's words>”`.
- Marks do not nest. A mark that is not closed, or names a choice that does not exist, is an error when the prompt is loaded.
- The loader (`loadPromptByName`, `loadPrompt`) takes the run's choices as an option. Without them it only removes the marks, so that every other caller stays as it is.
- The owner's words are text, not a template: `{{` and `}}` in them are turned into `{` and `}`, and line breaks into spaces, before they are put in.

**Where.** Find every passage that states the choice or contradicts a changed one, tables and examples included. At least these:

| Choice | Prompts |
|---|---|
| `length` | `stage1` (three places), `verify` (one) |
| `split` | `stage1`: the third test, the sentence that calls it the core rule, the paragraphs on listing, merging and settings, "Too coarse" and "Too fine", and what the worked example says about how many. `restructure`: questions of one paper are then left as they are. The evidence test, the search test and "exactly one central question" stay |
| `same` | `place` (step 1), `review` (Scope, the part on `same_as`), `link-named` |
| `under` | `place` ("Part-of, not kind-of" and the steps that refer to it), `review` (Fit). Each `relation` stays required. **Not `match`, and not what `place` and `review` say about raised questions:** there a paper must answer what was asked, whatever the owner decides about larger questions |
| `conflict` | `conflicts` (the rule is added after the five relations, whose names are the output format and stay explained), `review` (Grounding, for conflict, qualifies and scope_gap, and Scope for conflict) |
| `reach` | none. `readConfig` adds to `scope`, in memory: a blank line and `The owner of this graph has decided how far the topic reaches. Where this differs from the text above, this counts: “…”` |

The output format, the names of the fields and the rules on writing questions are not choices and stay.

**`scope` is never written back.** `seed` reads the config and writes it again, so it has to work on the file as it is, without the addition.

## X4. Settings

A changed setting is written to `config.json` at the path in `change.config`, so that this file always shows what the run uses. The old value goes to `own.value`. The sentence is the one Orca makes: a date in words, a model by its label. For `gaps`, 0 means none at all. Check the whole config afterwards; if it is not valid, put everything back and say why.

**Group size stands in two places:** `config.json` and `graph.json` (`run.shape.fan_out_max`), and `split` and `consolidate` read the second. Write both.

## X5. What a record remembers

`provenance` in a stage 1 record gets an optional `owner_choices`, for example `{ "length": 12 }`: the changed choices among `length` and `split` that the paper was read by. Add it to the schema as optional. Records without changes do not get it.

`extract-run` must go on leaving papers alone that were read before.

## X6. What Orca gets

`buildChoicesSheet({ dir, … })` returns `{ tool, choices, basics }` in the format of `orca-public/docs/IMPORT_FORMAT.md`, "The choices file". `qx export orca` puts it into the import file as `choices_sheet`, when the run has a `choices.json`. `qx choices` writes it as `orca-choices/1`, with `source` (the same `source.key` as the graph's export) and `generated_on`.

For each choice:
- `key`, `group`, `question` from the tool's file; `here` and `example` from the run.
- `result`: the counted sentence (X7) and then `note`. Without a `measure`: the stored `result`, followed by "Counted December 31, 2026." when `counted_on` is not today. After a change, what was said about the old way is left out.
- `way`: `<tool.url>/blob/<commit>/<path>#<name>`. The commit is the newest one of this branch that is also on `origin/main` (`git merge-base HEAD origin/main`), because a link to a commit that has not been pushed leads nowhere; `main` when git cannot answer. **A changed choice has no `way`,** because the address stands for the tool's own way.
- `change`: `kind`, `text`, `text_zero`, `min`, `max`, `applies` and `note` from the tool's file, `value` from `config.json`, `options` from the models that have a price, with their labels. After a change also `own` (the text for words, otherwise the value) and `followed`. `followed` also after a change back to the tool's own way, because Orca closes a waiting change only when its number comes back. For `start` and `code` only `kind`.

## X7. Numbers

Counted from the run's own files at each export, numbers written as `2,263`:

| `measure` | Sentence | `mechinterp-decomposition` today |
|---|---|---|
| `sources` | {all papers} works found, {in scope} kept. | 4,856 works found, 596 kept. |
| `age` | Papers from {month and year of window.from} on: {processed papers in the graph from that day on} of the {processed papers in the graph}. | Papers from January 2025 on: 589 of the 596. |
| `split` | {average} questions a paper on average, from {smallest} to {largest}. (closed questions in the stage 1 records, one decimal) | 3.8 questions a paper on average, from 1 to 11. |
| `same` | {active closed questions with answers from more than one paper} of {active closed questions} questions have answers from more than one paper. | 8 of 2,255 questions have answers from more than one paper. |
| `raised` | {active open questions stated in a paper} of {all stated open questions in the stage 1 records} kept, and later papers have taken up {those with children} of them. Left out, among others: {kind scope_extension} that ask whether the paper’s result holds more widely. | 439 of 2,043 kept, and later papers have taken up 116 of them. Left out, among others: 441 that … |
| `length` | {average} words on average. {over 40} of {all} answers go over 40. (answers of active closed questions in the graph, split at spaces, average rounded) | 37 words on average. 486 of 2,263 answers go over 40. |
| `check` | {corrected} of {all verdicts} answers corrected. | 947 of 2,275 answers corrected. |
| `size` | {groups over the limit} of {groups} groups are larger than {limit}, the largest has {largest}. (active open questions with children, all active children counted; the limit 10 is written "ten") | 82 of 473 groups are larger than ten, the largest has 71. |

**After a change of `length` or `split`** only papers read since then count (`provenance.owner_choices` has the number of the change): "Since the change, 10 papers: 21 words on average." and "Since the change, 10 papers: 5.2 questions a paper on average, from 2 to 9." With no such paper yet there is no result.

## X8. What the owner sees in the terminal

Short and plain. `qx update` begins with:

```
2 choices were changed in Orca:

  How long may an answer be?
    now:  Two sentences and about 40 words.
    new:  An answer is one sentence of at most 25 words.
    Papers already in the graph stay as they are.

  How large may a group become?
    now:  A group is split when it passes ten questions.
    new:  A group is split when it passes 15 questions.
    Groups already in the graph are split only when they grow further or are tidied up.

Use these from now on? (y/n)
```

The update's `report.md` gets a section "Choices changed with this update", when there are any. They are kept in `update.json` (`choices_applied`), so that an update that was stopped still names them.
