---
prompt_version: 0.2
stage: roots
framework: Closed Question Extraction Framework
---

# Surprise at the top — candidate root questions for unplaced questions

A closed question that fits no root is a **surprise for the seed review's division
of the field** (SPEC.md "Prediction and surprise"). New roots are never added to
the graph automatically, but the unplaced questions are the best evidence that the
review's top-level division missed a goal, so you propose **candidate root
questions** for a person to decide on.

Group the unplaced closed questions below by the **goal they appear to share**,
and propose one candidate root question per group of **two or more**. A single
unplaced question on its own is left ungrouped — one question is not yet evidence
of a missing goal.

## Rules

- A candidate root is an **open question**: a goal ("How can X be achieved?",
  "What determines X?"), never a noun phrase, written self-contained and in the
  field's plain terms, **at most 250 characters** (SPEC.md "Writing rules > Open
  questions"). State the goal plainly; leave specific models, datasets or settings
  to the questions beneath it.
- It must be a **genuine new goal**, not a restatement of one of the existing
  roots shown below. If an unplaced question really belongs under an existing
  root, leave it ungrouped — placement, not this step, files it.
- Each group names the ids of its members (`member_ids`), at least two, and gives
  the group an `ideal`: one sentence on what fully achieving the goal would look
  like.
- A question belongs to **at most one** group. Put every question you do not group
  into `ungrouped`.

## The existing roots (do not restate these)

"""
{{ROOTS}}
"""

## The unplaced closed questions

"""
{{UNPLACED}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "groups": [
    {
      "question": "<a candidate root, written to the open-question rules>",
      "ideal": "<one sentence>",
      "member_ids": ["c41", "c57"],
      "rationale": "<one sentence on the shared goal>"
    }
  ],
  "ungrouped": ["c63"]
}
```

Return `{ "groups": [], "ungrouped": [<every unplaced id>] }` if none of the
unplaced questions share a goal.
