# Phase T: tidying up after late papers (`qx consolidate`)

Replaces Phase P2 in GRAPH_MODE_BUILD.md. SPEC v0.14 → v0.15.

## Why P2 changes

P2 ended with one restructure pass over the whole graph. On `mechinterp-decomposition` the outline alone is about 174,000 tokens, before any goal notes. That is over the 150,000 limit, so the step would skip itself and nothing would move. The graph is also live in Orca now, so existing questions must keep their ids and wording. Phase T works on one goal at a time and only moves and groups.

## T1. The command

`qx consolidate <run>` with:
- `--dry-run`: no model call, writes nothing. Prints the late papers waiting, the goals that would be examined, how many are over-full, and an estimated cost.
- `--max-cost` (default: `update.max_cost_usd`, 30), `--yes`, and the same "Continue? (y/n)" question and non-interactive behavior as `qx update`.

It uses the update records. A consolidation gets the next number in `updates/<NNN>/`, with `type: "consolidation"` in `update.json` (existing records without a type are `"update"`). It has its own spending limit counted from usage lines carrying its number, resumes when rerun, and stops cleanly at the limit.

- If the latest record is open and of the other type, stop and say which command finishes it. The same check goes in `qx update`.
- No late papers waiting: say so and exit. No record, no export.
- Everything in `update.js` that looks at earlier records must keep working when a consolidation is among them. The deferred papers, the given-up count and the failed papers come from the latest records of type `update`. `previous_export_id` comes from the latest complete record of either type.

## T2. Which goals

- Late papers waiting: `late: true` and `placed_seq` above `consolidated_through_seq` (default 0).
- Touched goals: each active open question, not a gap, that is a parent of an active closed question answered by one of those papers, or of a raised question sourced from one. Add each touched goal's own parents.
- Fix this list when the record opens and store it.

## T3. Order of work

1. **Notes.** Deepest first, rewrite each touched goal's note as a first note: no previous note in the context, nothing marked, nothing checked. Keep its `surprises`, `surprise_load`, `check_counts` and `check_counts_late`, and raise its revision.
2. **Split** over-full touched goals only, with the `onlyGoals` option `splitRun` already has. Ignore `split_examined.json` for this choice, and update it afterwards.
3. **Notes** for goals whose children changed (the normal rule).
4. **Tidy**, T4. Goals created by step 2 are examined too.
5. **Notes** again (the normal rule).
6. **Match** the raised questions that came from the late papers being handled, against all candidates, ignoring earlier done files.
7. **Notes** again, then the report and the export.
8. Set `consolidated_through_seq` to the highest `placed_seq` handled. This happens only when everything before it has finished.

Each step records its progress in the record's folder, so a rerun never repeats a finished call.

## T4. Tidy one goal at a time

New prompt `prompts/tidy.md` and schema `schema/tidy.schema.json`. The place model proposes, and the judge model reviews with `reviewProposals`, as splitting does. One proposal call for each goal, deepest first, and one batched review for each goal that has proposals.

**The prompt.** A fixed part and a part for this goal, sent with prompt caching exactly as placement does.
- Fixed: the rules, the field, the shape, and an indented list of all goals: id, number of children, question. Goals only: no closed questions and no gaps. Take it once and reuse it word for word for the whole step. Goals created since then are listed at the start of the other part.
- For this goal: its question, ideal and note; its parent; the notes' aspects of its sibling goals; and every child with its id, kind, question, relation, answer types, date, and a mark on those from late papers.

**What it may propose.**
- `move`: one child of this goal goes under another existing goal, with a corrected `relation` (required: one sentence on the partial answer the child gives its new goal). The child may be a closed question, a raised question or a goal. The review is shown what the move is moving *from* — the current goal's question and the child's current `relation` — and is told to accept only when the new goal is clearly the better place, since readers have saved links to the current one.
- `intermediate`: a new goal that groups some of this goal's children.
- `possible_duplicate`: two goals that seem to state the same aim. It is only listed in the report, never applied.

**The instruction that matters most:** the question is whether these children would be arranged this way if all of them had arrived in order of publication. Propose a change only when the new place is clearly better. Leaving things as they are is a normal answer. Readers have saved links to these places.

**Checked in code, before review, and again immediately before each accepted proposal is applied.** The same checks run twice, against the graph as it is at that moment, because an earlier accepted change can invalidate a later one (for example "move X under Y" and "move Y under X" each pass on their own, but the second makes the first node's new parent its own descendant). Accepted moves are applied before accepted intermediates, so an intermediate is judged against the children that remain. Reject and record the reason:
- a move with no `relation`, or a move to the same parent, to the child itself or anything beneath it, to a gap, or to a node that is not an active open question
- a closed question moved directly under a structured root (use the Phase S helper)
- a change that would leave this goal with no children, or take it past `max_depth`
- a second move of the same node in one consolidation
- an intermediate over 250 characters, one with fewer than three children, one whose closed children come from fewer than two papers, or one that would take every remaining child and leave the goal holding only the new intermediate (counting changes already applied this consolidation)

**Never:** merge, delete or reword a question, or change an answer. Every node active at the start is still active at the end, with the same id, question text and answers.

A goal whose call fails after its retry is recorded and skipped. The consolidation still finishes, and the report lists it.

## T5. Prompt size

If the prompt for one goal passes `restructure.max_prompt_tokens`, skip that goal, record it, and list it in the report. Do not shorten the prompt silently.

## T6. Export

Write `orca-import.json` as an update does, with a new `export_id`, the right `previous_export_id` and this record's number. The existing check that stops when a question's text changed stays. Add one more: stop without writing if any question or answer id in the old file is missing from the new one.

As a last safeguard, before the export is written or `consolidated_through_seq` is advanced, check that every active node reaches a root through its parents and that every node active at the start is still active. If not, stop with a clear message naming the nodes, and write no export.

## T7. Report

`updates/<NNN>/report.md`, in plain words:
- late papers handled, and goals examined
- questions moved: the question, from which goal, to which goal, and the one-sentence reason
- questions moved beneath a question a paper raised (by the matching step): the question and the raised question it now sits under, worked out by comparing the graph at the start with the graph at the end
- new goals — both those made while tidying and those made by the split step — each with the questions it groups as they stand at the end
- possible duplicate goals, for a person to decide
- proposals rejected: how many, and the five most common reasons
- goals skipped or failed
- raised questions that gained an answer
- cost by step, and the next step (import the file into Orca)

The line in the update report about late papers waiting now names the command to run.

## T8. The estimate

Use this run's own usage lines: the mean cost of a `notes`, a `split` and a `review` call, times the number of goals. Until there are `tidy` lines, use the mean `split` cost for a proposal call. Say that it is approximate.

## T9. Text for SPEC.md

1. Set the version to **0.15**.
2. Replace the paragraph that begins "**Consolidation.**" in "Late papers" with:

> **Consolidation.** After late papers have been placed, the goals they touched are consolidated: the parent goals of every closed question and raised question a late paper added, and those goals' parents. Deepest first, each touched goal's note is rewritten from all of its children in publication order, as a first note is (nothing is checked), and over-full touched goals are split. Then each touched goal is examined by itself, asking whether its children would be arranged this way had every paper arrived in order. A child may move to a goal that fits it clearly better, and children from at least two papers may be grouped under a new goal; every change passes self-review. Consolidation never merges, rewords or removes a question, so a published graph keeps its questions. Goals that look like duplicates are reported for a person to decide. Questions a late paper raised are then matched again. The run records how far it has consolidated (`consolidated_through_seq`), so each batch of late papers is consolidated once.

3. Replace the status line that begins "*Status (v0.12):*" with:

> *Status (v0.15):* implemented (`qx consolidate`).

In docs/GRAPH_MODE_BUILD.md, add one line under the "### P2." heading: "Replaced by Phase T, `docs/CONSOLIDATION.md`."

## Not in this phase

Changing `qx restructure`, merging goals, order tests (P3), AI-written gaps, reading owner edits or feedback from Orca, adding `consolidate` to `qx run`, and any change to the Orca app.

END OF SPEC
