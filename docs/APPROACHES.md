# Phase W: approaches

December 30, 2026. Not in `SPEC.md` yet: W1 to W4 are a trial, and the spec changes only if it works.

## Why

Sub-questions of the same question relate in two ways (SPEC.md, "Aspects and alternatives"). Some are **complementary**: each answers a different part. Others are **alternatives**: rival ways to do the same thing. Orca will show rival approaches as colored dots with a name and a description, and let readers filter by them (To-Do List task 11 in `ORCA_STATUS.md`).

Nobody will sort questions by hand, not Miles and not a community's owners. So the grouping has to be good enough to publish without editing, and "no rivals here" has to be a normal answer.

The goal notes do not hold this. Their `aspects` mix both kinds: under o8 ("What optimization target, if not sparsity..."), seven of nine aspects are rivals and two are needed by all; under o15 (superposition), nearly all are complementary. Their `routes` are rivals, but free text that names no sub-questions.

## W1. What the model decides

One call for each active question with at least 4 active children, following first parents (353 in `mechinterp-decomposition`). New prompt `prompts/approaches.md` (`prompt_version` 0.1) and schema `schema/approaches.schema.json`.

**What it sees:** the question; the note's aspects with their routes, and its disputes, marked as hints that mix both kinds; and every child with its id. A closed child has its question and its first answer (up to 200 characters). An open child has its question, how many questions sit beneath it, and up to 4 of them. A child with `origin` `generated` is marked "(not studied yet)".

**It must not see** the `gap_type`, `grounds` or `rationale` of any question: W4 uses them as the answer key.

**The tests, in the prompt:**
1. *Is there a choice?* Name the one thing the rivals compete for. If you cannot name it in a short phrase, there are no rivals.
2. *Rivals or parts?* "If this approach fully worked, would the other still be needed to answer the question above?" Yes: they are parts, not rivals.
3. *Approaches or positions?* If the rivals are claims that cannot both be true, the kind is `positions`. If they are ways of doing something, it is `approaches`.
4. Different models, datasets, layers, measures, fields of application or settings of one method are not rival approaches.
5. When unsure, answer that there are no rivals. Most pages may have none.

**It returns:**
```json
{ "rivals": true,
  "choice": "What to optimize instead of sparsity",
  "kind": "approaches",
  "approaches": [
    { "name": "Nested or hierarchical objectives",
      "description": "Train several dictionary sizes inside one another, so that broad and narrow features each have a place.",
      "children": ["o21", "o615"] } ],
  "shared": ["o493", "o645"],
  "other": ["o121"],
  "other_choice": null }
```
or `{ "rivals": false, "why": "<one sentence>" }`.

- 2 to 8 approaches, all rivals for the same `choice`. If the page holds two separate choices, take the one that covers more children and name the second in `other_choice`.
- **Every child is placed.** In one approach. Or in several, only when the question itself compares them. Or in `shared`: needed whichever approach wins. Or in `other`: a rival with too little here to stand alone, or a question that fits none of these.
- An approach needs at least 2 questions, counting those beneath its children.
- `name`: at most 50 characters, plain words from the field. For a position, the claim itself.
- `description`: one sentence, at most 160 characters, saying what the approach does or claims. It never says which approach is better, and adds no result, number or claim that is not in the text given.

**Checks in code:** ids are children of this question and each one is placed; no id is in both an approach and `shared` or `other`; the limits above; no duplicate names; and the wording rules of `reasonTextProblem` (no ids, no building words) for `choice`, `name` and `description`. A page that fails is asked for once more, with the reason. A page that fails twice is stored as `failed`.

Code sorts the approaches by number of questions, largest first, then by name.

## W2. `qx approaches <run>`

- Uses the `place` model. `--model judge` uses the `judge` model instead.
- Writes `runs/<run>/approaches.json` after each call, atomically: question id → the result with `source_hash` and `model`. `source_hash` covers the question, its children's ids and questions, and the prompt version. A rerun asks only for what is new, changed or missing. Entries for questions that no longer qualify are dropped.
- **Stable approaches.** Each approach gets an `id` (`a1`, `a2`, ...) that is never reused within its question. When a page changed, the model also sees the earlier approaches with their ids, and returns the same `id` for one that is still the same. Its color in Orca depends on this.
- `--dry-run`, `--yes`, `--max-cost` (default 10), `--retry-failed`, the question before starting, and the usage lines (step `approaches`) work as in `qx reasons`.
- `graph.json`, `notes.json` and `orca-import.json` do not change.

## W3. The trial: `qx approaches <run> --trial`

20 questions, chosen by code with a fixed seed, so that every trial uses the same ones:
- o8 and o15;
- 8 more with an answer key (W4), other than o8;
- 10 others with at least 4 children.

Each is asked twice with the `place` model and twice with the `judge` model: 80 calls, about $1.30. It writes `runs/<run>/approaches-trial.json` and `approaches-trial.md`, resumes when stopped, and never touches `approaches.json`. `--max-cost` defaults to 4 here.

`approaches-trial.md` starts with the table from W4, then the 20 pages. For each page and model: the first answer in full, with every child's question under its approach, `shared` or `other`; and one line on how the second answer differed.

## W4. How we judge it

**The answer key.** The graph has 92 AI-written questions of type `missing_comparison`. Their `grounds` name the questions that are alternatives never compared. For 90 of them, those lead to at least two different children of a question with 4 or more children. The model never sees this. **In the trial, that `missing_comparison` question is also left out of the page**, because its wording ("How do the proposed alternatives compare...") would give the answer away. It is not left out in the full run.

For each model, print:

| Measure | What we hope for |
|---|---|
| Pages with an answer key that were judged to have rivals | 80% or more |
| Pairs named as alternatives by the answer key that ended up in different approaches (among pages judged to have rivals, leaving out pairs with a child in `shared`, `other` or several approaches, and saying how many were left out) | 75% or more |
| Pages where both answers agree on whether there are rivals | 85% or more |
| Pairs of children on which both answers agree (together or apart), where both found rivals | 80% or more |
| Failed pages, average number of approaches, share of children in an approach, cost for a page, estimated cost for all pages | |

These targets are a first guess. The answer key was itself written by a model, so a miss is a reason to look, not proof of a mistake. Miles and Claude read the 20 pages before anything else is built.

## Later, only if the trial works

W5, the export (`orca-import/1` gains an optional `approaches` on a question) and Orca's side, as one Orca phase. The full run, about $4 with the `place` model or $8 with the `judge` model, happens once, after the missing papers are added. Then `qx update` and `qx consolidate` refresh the pages they changed.
