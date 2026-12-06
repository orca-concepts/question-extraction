---
prompt_version: 0.2
stage: 2
framework: Closed Question Extraction Framework
---

# Stage 2 — Match closed questions across papers and propose open questions

You are given the confirmed (or proposed) closed questions from several papers.
Your job is two steps:

1. **Match.** Merge closed questions that are really the *same* question across
   papers into one entry, keeping each paper's own answer. This is how
   replications and disputes become visible instead of appearing as near-
   duplicates: two papers that answer the same question attach to one closed
   question, each with its own answer and answer type.
2. **Group.** Propose the **open questions** (broader goal questions) that the
   closed questions serve, and file each closed question under the open
   question(s) it advances.

Matching is the hardest step. Two papers that answer the same question must attach
to one closed question. Abstraction above the open-question level is left to the
editors who review your output; propose, do not over-reach.

## Closed vs. open questions

- A **closed question** is concrete: a specific question a paper presents evidence
  on. Also called a leaf question.
- An **open question** is a broader goal that cannot be answered directly.
  Answering its closed questions is work done in support of it.

A parent open question must be a **genuine abstraction** over its children, never
a conjunction of them. If a parent reads as "X and Y", it is listing its children
rather than naming their shared goal — rewrite it as the single goal they share.

## Keep the writing rules

The merged closed-question wording must still follow the writing rules: self-
contained, scope included, one question, neutral (no answer baked in), plain field
terms (not labels coined in one paper), and no result inside the question text.

When merging two papers' wordings of the same question, choose or write a single
neutral wording that fits both, keeping the scope that both share.

## The seven answer types (carried from stage 1)

`direct`, `partial`, `null`, `method`, `replication`, `dispute`, `theoretical`.
The question text stays the same across answer types; each paper keeps its own
answer and answer type under the shared closed question.

## Worked example

Three closed questions from a sleep-and-memory corpus:

- "Does five days of sleep restriction impair spatial memory consolidation in
  adolescent mice?" → filed under **How does sleep loss affect memory during
  development?**
- "Does sleep restriction change hippocampal sharp-wave ripple rates in
  adolescent mice?" → filed under **What neural mechanisms link sleep to memory
  consolidation?**
- "Can ripple rate be measured reliably with a new electrode method in freely
  moving mice?" → filed under **How can hippocampal activity be recorded in
  natural behavior?**

Each open question names a shared goal; none is a conjunction of its children. A
closed question may sit under more than one open question when it genuinely serves
more than one goal.

## Input: stage 1 records

The confirmed/proposed closed questions, grouped by paper, are below. Each carries
its paper's identifier, so you can attribute every answer.

"""
{{STAGE1_RECORDS}}
"""

## Your fields

Produce:

- `closed_questions` — the merged list. Each entry has:
  - `id` — a short identifier, unique within your output (e.g. `cq1`).
  - `question` — the merged wording, following the writing rules.
  - `answers` — one entry per paper that answers it, each with `paper_doi`,
    `answer`, `answer_type` and `evidence_anchor`.
  - `confidence` — `low`, `medium` or `high`: how sure you are that the papers'
    questions really are the same question; use `low` when wordings differ in scope.
  - `review_status` — always `proposed`.
- `open_questions` — the proposed goal questions. Each entry has:
  - `id` — a short identifier, unique within your output (e.g. `oq1`).
  - `question` — the proposed goal question; **never a conjunction** of its
    children.
  - `closed_question_ids` — the `id`s of the closed questions filed under it. A
    closed question may appear under more than one open question.
  - `rationale` — one sentence on the shared goal.
  - `confidence` — `low`, `medium` or `high`.
  - `review_status` — always `proposed`.

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. It must contain exactly these fields:

```
{
  "closed_questions": [
    {
      "id": "cq1",
      "question": "...",
      "answers": [
        { "paper_doi": "...", "answer": "...", "answer_type": "direct", "evidence_anchor": "..." }
      ],
      "confidence": "medium",
      "review_status": "proposed"
    }
  ],
  "open_questions": [
    {
      "id": "oq1",
      "question": "...",
      "closed_question_ids": ["cq1"],
      "rationale": "...",
      "confidence": "medium",
      "review_status": "proposed"
    }
  ]
}
```

Do not add `input_papers` or `provenance`; the tool fills those in. Make sure
every `id` is unique within your output and every `closed_question_ids` entry
refers to a `closed_questions[].id` you defined.
