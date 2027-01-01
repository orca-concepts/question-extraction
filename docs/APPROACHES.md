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
- **Stable approaches.** Each approach gets an `id` (`a1`, `a2`, ...) that is never reused within its question. When a page changed, the model also sees the earlier approaches with their ids, and returns the same `id` for one that is still the same. Its color in Orca depends on this. When the model gives no id for an approach whose name is the same as an earlier one's, it keeps that id too (since January 1, 2027).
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

## W4a. Corrections before the trial

December 30, 2026, from a review of the code run against the real graph. Points 1 to 5 would have spoiled the trial; the rest matter for the full run. The prompt becomes `prompt_version` 0.2.

1. **The prompt gives away o8's answer.** Test 1 uses "what to optimize instead of sparsity" as its example, and o8 is a trial page. Use an example from outside machine learning. No example in the prompt may come from this field.
2. **Unanswered questions count as questions.** The check "at least 2 questions" and the sorting count only closed questions, so 650 of the 3,173 children count as nothing, and two unanswered questions cannot form an approach. Count the child itself plus every active question beneath it, open or closed.
3. **Show what sits beneath an open child.** W1 asks for up to 4 of the questions beneath it, and the code shows only their number. Take the direct children in graph order, each cut to 150 characters. In the trial, a question left out because it holds the answer key is left out here too.
4. **Short names are refused.** `reasonTextProblem` wants at least 10 characters, so "Masking" fails. For `name` the minimum is 3 characters. Everything else about the check stays the same, and `reasons` does not change.
5. **Allow the field's own words that the model was shown.** A technical word such as "graph" is accepted only when it appears in a question on the page, but the model also sees sub-questions, answers, aspects, routes and disputes. Use all of those texts, without the labels the code adds around them.
6. **A useful retry.** Report every problem found, not only the first (at most 10), and include the previous answer in the retry prompt.
7. **Ids are never reused.** `id_seq` and the earlier approaches are lost when a page is later judged to have no rivals, or fails. Keep both through those states, and show the earlier approaches the next time.
8. **A new prompt means a new trial.** Put the prompt version in the names of the trial files: `approaches-trial-0.2.json` and `approaches-trial-0.2.md`. Otherwise a rerun after a prompt change would find the old answers and ask nothing.
9. **Use both answers in the first two measures** of W4, because only 9 pages have an answer key.
10. **A third example in the prompt, for `positions`:** two claims about the past from a field such as geology that cannot both be true. One or two lines are enough.

## W4b. What the first trial showed, and the second trial

December 30, 2026. The trial with prompt 0.2 cost $2.00, against an estimate of $1.36 (80 calls, and 87 with retries).

**What worked.** Where the model found rivals, the groups were good. The `judge` model put 91% of the answer key's pairs in different approaches, and 86% of the sub-questions got the same color in both of its answers.

**What did not.** Both models answered "no rivals" on 5 of the 9 answer-key pages (o540, o567, o471, o318, o607), apart from one `place` answer on o540, and `place` also missed o480. Claude read all five. On o318 and o607 the model is right: the sub-questions solve different problems, and the answer key only asks for a comparison. On o540, o567 and o471 there are rivals and they were missed. Four rules in this document work against finding them:

- **The minimum of 2 questions for an approach.** On 79 of the 90 answer-key pages, fewer than two of the named alternatives reach it on their own, because each rival is usually one study. The bridge example in the prompt breaks the rule too.
- **Test 4 lists "measures".** On o540 the question is which similarity measure to use, so the measures are the rivals.
- **Nothing says that a choice may concern only part of a page.** On o471, about 7 of the 23 sub-questions try rival designs, and the model judged the page as a whole.
- **Test 5 pushes toward "no"**, and one answer gave "none has been tested against the others" as its reason. That is the usual state of rivals here.

### Changes to the prompt (`prompt_version` 0.3)

1. **An approach may stand on one question**, when it is a clearly different route and not a variant of another one. Remove the minimum from the prompt and from `checkApproaches`. `other` becomes "fits none of these".
2. **Test 4:** remove "measures", and add: when the goal itself asks how to do that thing (how to measure it, how to group it), the different ways of doing it are the rivals.
3. **Part of a page is enough.** The choice may concern only some of the children. The rest go in `shared` or `other`. That most children cover something else is not a reason to answer "no rivals".
4. **Test 5 becomes:** do not invent a contest where children answer different parts of the goal. But that no study compares two routes, or that they were tried on different models, is not a reason to answer "no rivals".
5. **Keep test 2 as the deciding test**, and say so.
6. **A fourth example, from outside this field,** showing points 1 to 3 together. For instance archaeology, "How old is the settlement at the river bend, and how did people live there?": radiocarbon dating of charcoal, luminescence dating of pottery and tree-ring dating of posts are three approaches with one child each; how the site's soil layers were disturbed is `shared`; two children about diet and trade are `other`.
7. **Lengths:** ask for a `description` of at most 130 characters and a `name` of at most 40. The checks stay at 160 and 50. One page failed twice on length.

### Changes to the code

8. **Expected answers for the trial.** If `runs/<run>/approaches-expected.json` exists, `--trial` uses the pages it lists, in its order, instead of the seeded choice. Each page is `rivals`, `none` or `unclear`. Stop with a clear message if a page does not qualify. The labels must never reach a prompt. Without the file, everything works as before.
9. **Two new measures, first in the table:** answers that found rivals on pages labelled `rivals` (hope for 80% or more), and answers that found none on pages labelled `none` (hope for 85% or more). `unclear` pages count in neither. The old answer-key row stays, without a target.
10. **A short table under the measures:** one line for each page with its label and the four answers (number of approaches, "none" or "failed").
11. **Better cost estimates:** 3 characters for a token instead of 4, 500 output tokens instead of 400, and 10% added for retries. "Estimated cost for all pages" multiplies the estimate for every qualifying page by (real trial cost / estimated trial cost) for that model, because the trial's pages are larger than average (13.8 children against 9.0).

The files are `approaches-trial-0.3.json` and `.md`. The 0.2 files stay.

### The second trial's 20 pages

8 pages from the first trial and 12 the model has not seen. The unseen ones are the first 6 with an answer key and the first 6 without one, in a fixed random order. Claude read them and set the labels before the run, with test 2.

| Label | Pages |
|---|---|
| `rivals` (12) | seen: o8, o480, o540, o471, o567; unseen: o267, o218, o263, o332, o1121, o599, o598 |
| `none` (7) | seen: o318, o607, o15; unseen: o569, o568, o204, o228 |
| `unclear` (1) | unseen: o294 |

The seen pages were used to write these changes, so the unseen ones are the real test. Judge them separately.

## W4c. The second trial: good enough

December 30, 2026. Prompt 0.3, 80 calls, $2.35. The bar was set before the run: rivals found on 80% of the `rivals` answers, none found on 85% of the `none` answers, and no group that would mislead a reader when read in full. A missed page shows no colors, which is harmless; a wrong color misleads.

| | `place` (claude-sonnet-5-5) | `judge` (claude-opus-5-5) |
|---|---|---|
| Rivals found where expected | 22 of 24 (92%) | 24 of 24 (100%) |
| None found where none expected | 13 of 14 (93%) | 10 of 14 (71%) |
| The 11 labelled pages it had not seen, both answers | 22 of 22 | 22 of 22 |
| Answer-key pairs in different approaches | 91% | 95% |
| Sub-questions with the same color in both answers | 83% | 78% |
| Estimated full run, today's graph | about $6.40 | about $13.70 |

**Decided: use the `place` model and prompt 0.3, and stop adjusting.** The `judge` model invents a contest on two pages (on o15, two different ones, each covering a small part of the page). For every page where the `place` model found rivals, Claude read one answer question by question and compared the group names of the other.

**Known and accepted:**
- o567 is missed: two of its four studies are rivals.
- One of two answers on o607 colors two questions that are hardly rivals.
- A few questions sit in a neighboring group: o333 under o218, c2059 and c2062 under o8, c140 under o471 (its timestep design is not separated from standard autoencoders).
- c103 and c969 under o480 compare two approaches and get only one color.
- On pages with many "standard method" studies, the two answers differ in how many they color (o471: 15 or 4). A stored answer is kept until its page changes, so readers do not see this.

## W5. Next: the export and the full run

Not specified yet. It is one part of the single import change that `ORCA_STATUS.md` (To-Do List, "One import rule") describes, planned together with tasks 1, 2, 3b, 3c, 4c, 4d, 4f, 8b and 9. What this part needs:

- An optional `approaches` on a question: `kind`, `choice`, and for each approach its stable `id`, `name`, `description` and the keys of its questions. `shared` and `other` both mean "no color" for a reader, so decide whether Orca needs to tell them apart.
- Questions that are not exported (the AI-written ones, while they are paused) are left out of their approach. An approach left with no questions is dropped, and a page left with one approach exports none.
- What the importer does when an approach is renamed, disappears, or loses a question that moved to another page.

**The full run:** `qx approaches mechinterp-decomposition`, about $6.40 on today's graph and more after the missing papers. Once, after they are placed and `qx consolidate` has run, and before the one export. Nothing is gained by running it earlier: pages that change would be asked again.
