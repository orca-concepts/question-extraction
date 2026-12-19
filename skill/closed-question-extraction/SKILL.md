---
name: closed-question-extraction
description: Use when extracting the closed questions a research paper answers, or grouping those closed questions under the open (goal) questions they serve. Covers the two-stage question-extraction framework, its writing rules, and the stage 1 and stage 2 output formats.
---

# Closed question extraction

This skill extracts the **closed questions** a research paper answers and groups
them under **open questions** (broader goals). It is the reference consumer of the
Closed Question Extraction Framework. The full specification is in `../../SPEC.md`;
this skill restates the working rules so it can be used on its own.

## When to use

- A user wants to know what concrete questions a specific paper answers.
- A user wants to group closed questions from several papers under shared goals.
- A user is filling the stage 1 or stage 2 JSON records defined below.

Do **not** use it to summarize a paper or to list its claims. The unit is the
question, not the finding.

## Key definitions

- **Closed question:** a concrete question a specific paper presents its own
  evidence or argument on (a leaf question).
- **Open question:** a broader goal that cannot be answered directly; its closed
  questions are work done in support of it. An open question must be a genuine
  abstraction over its children, never a conjunction ("X and Y").
- **Answer type:** how the paper bears on a closed question — one of `direct`,
  `partial`, `null`, `method`, `replication`, `dispute`, `theoretical`. Use
  `dispute` only when the paper names the earlier result it conflicts with (put it
  in `disputes`), and `replication` only when it names the earlier study it repeats
  (put it in `replicates`); otherwise a contrary or repeated result is `direct`,
  `partial` or `null`.
- **Evidence anchor:** a pointer (section, figure or table) where the evidence
  can be checked — never a copied passage.

A question qualifies only when the paper presents its own evidence. It does **not**
qualify if it is merely raised in discussion/future work, answered only by citing
others, or a restated background fact.

## Stage 1 — one paper at a time

1. Read the paper (full text preferred; abstract or abstract+captions are
   fallbacks with coarser anchors and lower confidence).
2. Extract every closed question that passes all three granularity tests:
   - **Evidence test** — specific evidence/argument exists and an anchor can point to it.
   - **Search test** — a researcher could look for this question without knowing the paper.
   - **Divergence test** (core rule) — it would be filed under a *different* open
     question than every other extracted question. Apply it by listing the goal
     each candidate serves, then merging every candidate that serves the same
     goal into one question. Results that vary one setting of the same experiment
     (a layer, a dictionary size, a sparsity level, a baseline) are one question,
     with the variation in the answer — never one per setting.
3. Write each question to the **writing rules**: self-contained, scope included,
   one question only, neutral (no answer baked in), plain field terms (no labels
   coined in the paper), no result inside the question text, and **at most 250
   characters** (move detail such as specific models, datasets or settings into
   the answer when a question runs long). Prefer yes/no, "which", "how much",
   "under what conditions" forms; leave "why"/"how" to the open-question level.
4. For each question record: `question`, `answer` (one or two plain sentences),
   `central` (`true` for exactly one question, listed first; `false` otherwise),
   `answer_type`, `disputes` (only for a `dispute` answer), `replicates` (only for
   a `replication` answer), optional `scope` tags,
   `evidence_anchor`, optional `suggested_open_questions` (at most three),
   `confidence` (`low`/`medium`/`high`), and `review_status` = `proposed`.
5. Record the paper's own framing: exactly one **central** question (the abstract's
   main claim, listed first), and `stated_motivation` — one sentence on the open
   problem the paper says it addresses, with `cites_seed_review` (boolean).
6. Record the paper's **stated open questions** — the gaps it names itself — in a
   separate list (see below). Record `goal_link`: whether the paper connects its
   work to a larger goal (`explicit`, `vague` or `none`).
7. A separate **verification** pass then checks each answer against the paper at
   its anchor, marking it `faithful`, `corrected` or `removed`; it never adds
   questions.

This is a rule, not a number: no count is set, expected or targeted. A paper that
serves one goal yields one question; a paper that serves three yields three. Avoid
one question that restates the title (too coarse) and one question per figure or
setting (too fine).

## Stated open questions

Papers also state what they did not answer; these are the best evidence for gaps.
Record each separately from the closed questions (they are not closed questions),
rewritten to the writing rules — except `vague` ones, kept as stated:

- `explicit` — poses a specific open question.
- `future_work` — names a specific next step.
- `dependency` — says one question must be answered before another; put the
  prerequisite in `depends_on`.
- `vague` — calls for more work without a specific question.
- `implementation` — a follow-up that only concerns the paper's own implementation
  (a hyperparameter, a larger calibration set); recorded but never placed as a gap.
- `scope_extension` — asks whether the paper's own method or result holds at larger
  scale, or on other models, datasets or tasks; recorded but never placed as a gap.

Rewrite each (except `vague`) with no name the paper coined for its own method,
model or benchmark. Each has a `question`, a `kind`, an optional `depends_on`, and
an `evidence_anchor`. Return an empty list if the paper states none. When a graph
is built, only `explicit`, `future_work` and `dependency` statements are considered
for placement, and each is kept only if it passes self-review; `vague`,
`implementation` and `scope_extension` statements are never placed.

## Stage 2 — across a corpus

1. **Match:** merge closed questions that are truly the same across papers into one
   entry, keeping each paper's own answer and answer type. This is how
   replications and disputes stay visible instead of looking like near-duplicates.
2. **Group:** propose the open questions the closed questions serve, and file each
   closed question under the open question(s) it advances (a closed question may
   sit under more than one). Keep the writing rules in the merged wording.
3. Record `closed_questions` (each with a unique `id`, merged `question`, an
   `answers` list of `{paper_doi, answer, answer_type, evidence_anchor}`,
   `confidence`, and `review_status` = `proposed`) and `open_questions` (each with
   a unique `id`, `question`, `closed_question_ids`, one-sentence `rationale`,
   `confidence`, and `review_status` = `proposed`).

## Output formats

- **Stage 1 record (one per paper):** `paper_doi`, `input_type`, `provenance`
  (`model`, `prompt_version`, `framework_version`, `run_date`), `goal_link`,
  `stated_motivation`, `questions[]` (each with `central`), `stated_open_questions[]`
  as above, and a `verification[]` list added by the verification pass. JSON Schema:
  `../../schema/stage1.schema.json`.
- **Stage 2 record (one per corpus):** `input_papers`, `provenance`,
  `closed_questions[]`, `open_questions[]` as above. JSON Schema:
  `../../schema/stage2.schema.json`.

AI only proposes; an author or editor confirms, edits or rejects before anything
is published as confirmed. The ready-to-paste prompts are in `../../prompts/`.
