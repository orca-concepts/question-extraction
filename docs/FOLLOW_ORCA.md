# The next run builds on what people changed in Orca (Phase AA)

Specified, built and reviewed January 1, 2027. Number 9 of "The list since December 31, 2026" in `orca-public/ORCA_STATUS.md`. The Orca half is `orca-public/PHASE_90_EDITS_FOR_THE_NEXT_RUN.md`.

**Goal.** Before a run places any paper, it reads what people changed in Orca since the last import, and works with that: new wordings, new places, removed questions, and questions and answers that were added by hand or by accepting a suggestion.

**Why.** Today the import keeps what people changed, but the run does not know it. Tried on a copy of the real graph: two new papers filed under a question that an owner had removed were left out by the import, after they had been paid for. And a question added by hand can come in a second time in other words.

**Good enough when**
- each change in AA2 is followed, and a new paper can be filed under a question that a person added;
- the import afterwards shows no conflict, nothing twice, and only what is really new as new;
- **with nothing changed in Orca, every prompt and the import file are the same as before this phase, byte for byte** (the file except for its own ids, dates and version);
- the numbers in "Check" come out.

**Decided by Miles, January 1.** A question that a person placed stays where it is until a person moves it. Reading a whole paper because someone added it in Orca comes later, not in this phase.

**Not part of this phase:** reading papers that were added by hand, free-text comments, declined suggestions, tags, "raised by" lists and approaches changed in Orca, any change to a file in `prompts/`, to the search (`src/discover*.js`, `src/discovery/`, `src/venues.js`), or in `orca-public`.

## AA1. Reading it

A new `src/follow-orca.js` with `followOrca({ dir, … })`.

- Address: `GET <origin>/api/communities/<slug>/edits?source=<source.key of this run's export>`, built from the `orca` address in `choices.json`. The same rules as for the choices: only `https://` except for `localhost` and `127.0.0.1`, 20 seconds, no key, no login. Share the code with `fetchHow` in `choices.js` instead of copying it.
- **`tests/fixtures/orca-edits.json` is a real answer,** from a local Orca with a copy of the real graph, in which an owner made every kind of change. Tests use its shape.
- The answer is **the full difference between the last import and now,** not a log. Nothing has to be confirmed to Orca: a change leaves the list by itself once an import carries it. So the same answer may come several times, and taking it over twice must change nothing.
- A question is named `{ "id": "o261" }` when Orca got it from this run, and `{ "orca": 10040 }` (its number in Orca) when it did not.

| Orca answers | The run does |
|---|---|
| no address in `choices.json` | nothing, says nothing |
| no connection, no JSON, an error | says "Orca could not be read, so this run does not know what was changed there." and goes on |
| 404 without `code` (an Orca without this page) | says "This Orca cannot say yet what was changed there." and goes on |
| 404 `no_import` | nothing, says nothing |
| another `source_key` than asked for | stops, as for the choices |

## AA2. What is taken over, in this order

All on a copy of the graph, which is checked as a whole (AA7) and written once.

1. **Brought back.** A question that was removed because of Orca (`orca.removed`) and is not in `questions.removed` any more: `status` is `active` again.
2. **Added** (`questions.added`, parents first). Look for a question with this number (`orca.edge`). If there is one, its text and place follow Orca. If not, a new one with the next free id: `origin: "person"`, `rationale: "Added in Orca."`, `closed` when `answers.added` names it and no question in `added` or `moved` stands under it, otherwise `open`.
3. **Removed** (`questions.removed`): `status: "removed"`, `orca.removed: true`. Exactly the questions listed; Orca lists those beneath a removed one too. A number that this graph does not know is skipped.
4. **Moved** (`questions.moved`): `parent_ids` is the one new parent, or empty for null. The old `relation` is taken out, because it speaks of the old parent. `orca.placed: true`.
5. **Reworded** (`questions.reworded`): the new text, also kept as `orca.text`.
6. **Answers.**
   - *Removed:* the answer is taken out, and its paper's id goes into `orca.removed_answers` of the question. A `closed` question may have no answer left; it stays.
   - *Edited:* the answer gets `orca: { was, url, title, published_on, publisher, text }`, and `answer` becomes the new text, so that every step reads it. `was` is the text it had before its first change. `matchStage1Question` in `export-orca.js` compares with `was` when it is there, or the answer loses its place in the paper's record.
   - *Added:* kept beside the question as `orca.answers`: `[{ orca, url, title, published_on, text }]`. They belong to Orca, are never exported, and the list is replaced by what Orca says each time.
7. **Left over.** An active question whose parent is not active any more, and which Orca does not know (added by a run that was not imported yet): `status: "unplaced"`, `parent_ids: []`. It is listed in the report with "The question it was filed under was removed in Orca."

An id that is not active here for another reason (merged, unplaced) is skipped with one line.

**History.** Every change gets an entry with `step: "orca"`. New actions: `reword`, `edit_answer`, `remove_answer`, `restore`, `hold`. Nothing that is the same already gets an entry.

**Schema** (`graph.schema.json`): `origin` gets `person`; `action` gets the five names; a question gets an optional `orca` with the optional fields `edge`, `text`, `placed`, `removed`, `removed_answers`, `answers`; an answer gets an optional `orca` as above. A question added by a person has `edge`, `text` and `placed: true` from the start.

## AA3. What a person decided stays

No later step moves a question with `orca.placed`, and no step rewords one with `orca.text`. The checks stand in the code, not in a prompt:

- **`split` and the grouping in `tidy`:** such questions are taken out of a proposal's members first. Then all existing checks apply to what remains, also the smallest number of members.
- **`tidy`, a move:** turned down with the reason "a person placed this question".
- **`match`:** such a question is not a candidate for going beneath a raised question.
- **`link-named`:** leaves every answer alone that was edited in Orca, or whose question has `orca.text` or `orca.placed`.
- **`restructure`** (only run by hand): neither moves, merges nor groups them.

Moving a larger question with everything beneath it stays allowed: the question then still stands under the same parent.

## AA4. What the AI sees

- A question that was removed is not shown. This works already, because every step shows active questions only. Check also that a decision which names one that is not active is not followed (`same_as` and `place_under` in `place.js` do not look at `status`).
- **An open question added by a person, with nothing beneath it, counts as a gap,** like one that a paper raised: `isGap` includes `origin: "person"`. So it is shown as `[gap]`, a paper can be filed beneath it, and it gets no note of its own until something stands there. Where a step writes "gap, stated" or "gap, generated", it writes "gap, asked by a person".
- **Answers that people added** are shown after the question: ` [answered in Orca: <title>, <year-month>]`, at most three. One small function, used wherever a step lists questions: `buildGraphOutline`, `buildAddedSince`, `buildGoalContext`, and the lists of sub-questions for `notes`, `split` and `approaches`. Where such a list shows the texts of answers, it shows these too.

## AA5. The export

- **A question added by a person** is exported like any other, with its number: `"orca": 10040`. Orca connects it by this number, so it is neither new nor there twice. Without `reason`, `cause` and `raised_by`, and without `tags` as long as it has none.
- **An edited answer:** `url`, `title`, `published_on`, `publisher` and `comment` are Orca's, word for word. Nothing is added to the comment.
- **A question with `orca.placed`** gets neither `reason` nor `cause`. `reasonSources` and `causeByNode` leave out entries with `step: "orca"`, so no model is asked to word why a person moved something.
- **The two locks before writing:** a changed wording is allowed when it is exactly `orca.text`, and a missing question or answer is allowed when Orca removed it (or AA2.7 held it). Everything else still stops the export.
- **The numbers that `go` and the reports give** do not count what came from Orca: questions with `orca.edge` are not new, those with `orca.placed` not moved, edited answers not changed, removed ones not gone. `diffExport` gets what it needs for this as a third argument. They must be the numbers that Orca's preview shows.
- **The measures on "How this graph is made"** (`computeMeasures`): questions added by a person count for the size of groups and for nothing else.

## AA6. When, and what the owner sees

At the start of `qx update`, `qx run` and `qx consolidate`, **before** the changed choices and before the search. Not in a dry run. Not when an update or a tidy-up that was already confirmed goes on; the line that says so for the choices stands for both. In `go`, the tidy-up after an update does not ask Orca again: one run works with one state.

**It does not ask,** because these changes are live in Orca already. It shows them, with at most three examples of each kind and then "and 4 more":

```
People changed this in Orca since the last import. This run builds on it:
  1 question removed
    - Does a 33M-parameter model fine-tuned on basic text-to-SQL rely on…
  2 questions reworded
    - Do nonlinear transport maps give different shearing and holonomy…
  1 question moved
    - Can certified local Lipschitz bounds for full transformer blocks…
```

The other kinds: "questions added", "answers added", "answers edited", "answers removed", "questions brought back". With nothing changed, it says nothing.

- **The cost.** Each group that got or lost a question this way gets a new note, about $0.04. `estimateUpdate` counts these groups (the active parents, before and after, of what was added, removed or moved) with the mean cost of a `notes` call in the finished updates. In `go`, when there are any: "3 groups that people changed are looked at again: about $0.11."
- **The record.** `update.json` gets `from_orca`: the ids of each kind, and what AA2.7 held. The report gets a part "Taken over from Orca" with the old and the new wording, the old and the new parent.
- **A no to the cost,** or no new papers: `go` puts everything back as today. Nothing is lost, because Orca says the same again next time.

## AA7. Safety

- **Checked as a whole before it is written:** `validateGraph`, and every active question reaches a question without a parent (`consolidationIntegrityProblems`), which also finds circles. If not, nothing is taken over and the run stops before it spends anything: "What was changed in Orca does not fit this graph: …".
- **More than one question in ten removed:** the run asks. "In Orca, 1,204 of the 3,340 questions of this graph are gone. Take this over? (y/n)". Anything but y stops the run. `--yes` does not answer this question; without a keyboard the run stops. This keeps a mistake in Orca, or an address of a wrong community, from emptying a graph.

## AA8. Texts

**`SPEC.md`** (this section is the instruction to change it, and nothing else in it):
1. Version **0.19**.
2. In "Updating a graph", after "Existing work is kept.", a new point:

> - **What people changed is followed.** Before it adds anything, an update takes over what people changed on Orca since the last import: new wordings and places, removed questions, edited and removed answers, and the questions and answers they added. A question that a person worded or placed stays that way in every later step. Answers that people added are shown to the model but never exported, because they belong to Orca.

3. In "Graph record": `nodes[].origin` also names `person` (added by a person on Orca); new rows `nodes[].orca` ("What a person decided on Orca: the number, the wording, that it was placed or removed, and the answers added there") and `nodes[].answers[].orca` ("The answer as a person edited it on Orca"); in `history[]`, the actions `remove`, `link_relation`, `reword`, `edit_answer`, `remove_answer`, `restore` and `hold`, and the step `orca`.
4. In "Exporting to Orca": "A question that a person added on Orca is exported with its number there, so that the import connects the two."

**`tool-choices.json`,** at the end of `basics`, shown on "How this graph is made": "A question that a person worded or placed stays that way."

**`docs/RUN_A_GRAPH.md`,** after the paragraph on "How this graph is made" in "Every time":

> What people changed in the graph itself since the last import is shown first, and the run builds on it: new wordings and places, removed questions, and questions and answers that were added. There is nothing to answer, and a question that a person worded or placed stays that way.

`CLAUDE.md`: the new file, the `orca` records, and the rule from AA3. `README.md`: one line where `update` is described.

## Check

**Tests** (`tests/phase-aa.test.js`, no network, no model), at least:
1. Nothing changed in Orca: every prompt of a stand-in update and the import file are the same as without this phase.
2. Each row of AA2 alone, and the whole example file. Taking it over twice changes nothing and adds nothing to the history.
3. A question added by a person: a paper filed beneath it, a second paper as another answer to it, both in the export with the number.
4. Reworded again, moved again, brought back; removed before any import (`{ "orca": … }` in `removed`).
5. Each step of AA3, with a stand-in that proposes to move or group such a question.
6. Both locks of AA5: what Orca changed passes, and another changed wording or a missing question still stops the export.
7. The five rows of AA1, a circle, and more than one in ten removed (y, n, `--yes`, no keyboard).
8. `go` from start to end with the example file: the text, the cost, the numbers at the end, and a no that puts everything back.

**On a copy of the real run** `runs/mechinterp-decomposition`, never on the run itself, with the example file and no model call:

| | Before | After |
|---|---|---|
| Questions in the import file | 3,340 | 3,336 (6 removed, 2 added) |
| Answers | 2,270 | 2,264 (5 with their questions, 1 removed) |
| Pages with approaches | 173 | 173 |
| Other wording | | 1 question, 1 answer |
| Other parent | | 4 questions, three of them under a question that a person added |

Then **add a paper on this copy** with stand-in answers in their real form, filed under the question that a person added, as far as the finished export. A change to a run's files that passes alone has stopped a paid update before.

The report shows, for the example file, each question and answer that was changed, before and after. Claude then imports the file into a local Orca with the real graph.

## Reviewed January 1

Claude read the code and ran the whole chain: a local Orca with the full graph (3,311 questions, as before update 3), changes made there as an owner, `go` with the two papers of update 3 and stand-in answers, and the finished file imported back.

| Tried | `go` announced | Orca's preview |
|---|---|---|
| Every kind of change of AA2 at once | 3 new questions, 5 new answers, 0 moved | the same, 2 connected, no conflict, nothing twice |
| Nothing changed in Orca | 7, 7, 0 | the same |
| Four questions placed by hand in a group that is then divided | 25, 7, 89 | the same; the four stayed |
| 443 questions removed: n, no keyboard, y and then n | nothing started | folder unchanged each time |
| The same with y and y | 7, 7, 0 | the same |
| A second round: group dissolved, reworded again and back to the first wording, a question brought back | 0, 0, 0 | nothing to do |
| The group of the new papers removed before their import | 0, 0, 0 | nothing to do; the 8 questions are set aside |

With nothing changed in Orca, the version before this phase and this one sent the same 156 prompts and wrote the same questions and answers.

**Run again the same day with both halves as they were pushed** (Orca's Phase 90, `c81c7d5`, and this one, `1a6d00b`), on a fresh local Orca. Every case above gave the same result. New:

| Tried | `go` announced | Orca's preview |
|---|---|---|
| A reader's suggestions, accepted by an owner: a wording, a changed answer, two papers, a branch of three questions | 21 new questions, 7 new answers, 80 moved | the same, 3 connected |
| Reworded, reworded a second time and removed in Orca while the run was going on | 5, 7, 0 | the same; people's versions stay (one of them is listed as a conflict, once), and the next run takes them over |
| The live site's own answer, on a copy of the real graph | 0, 0, 0 | nothing to do; 3,339 questions in both |

**One fix in the review:** a question that was brought back counted as new in `go`, but not in Orca.

**Known, and left as it is:**
- A change that is undone in Orca **between a run and its import** is made again by the import, when it is exactly the old wording or place. Import soon after a run.
- A question that was set aside (AA2.7) stays aside when the question above it is brought back.
- Whether a question added by a person is `open` or `closed` is fixed when a run first takes it over.
- After `qx update` or `qx consolidate` without new papers or with a no, the changes stay in the graph and go out with the next export. Only `go` puts everything back.
