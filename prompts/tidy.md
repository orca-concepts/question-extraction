---
prompt_version: 0.2
stage: tidy
framework: Closed Question Extraction Framework
---

# Tidy one goal after late papers arrived

A question graph is built in publication order, but some papers arrive *late* —
after papers published later than them. Their questions were placed into a graph
that did not yet hold everything, so the arrangement under one goal may no longer
be the one you would choose had every paper arrived in order. Your job is to look
at **one goal** and decide whether a few of its children would sit better
elsewhere, or would be clearer grouped under a new narrower goal.

Field: **{{FIELD}}**

Shape bounds for this run: **{{SHAPE}}**

## The question that matters most

Ask: **would these children be arranged this way if all of them had arrived in
order of publication?** Propose a change only when the new place is **clearly
better**. Leaving things as they are is a normal, good answer — most goals need no
change. Readers have saved links to these questions where they are, so do not move
or regroup them for a small improvement.

## What you may propose

- **`move`** — one **child of this goal** goes under **another existing goal** that
  it fits clearly better. Give `node_id` (the child), `new_parent_id` (an existing
  **active open goal**, never a gap or a closed question), a corrected **`relation`**
  and a one-sentence `reason`. The **`relation` is required** — one sentence on the
  partial answer the child gives its *new* parent's goal; a move with no relation
  would leave the child describing its old goal, and is rejected. The child may be a
  closed question, a question a paper raised, or a goal with its own children. You
  may move it under one of this goal's own sub-goals, or under a goal elsewhere in
  the list.
- **`intermediate`** — a **new goal** that groups **some** of this goal's children
  under a narrower shared aim, so the goal reads as a set of goals rather than a
  flat list. Give `question` (the new goal, to the open-question writing rules, at
  most 250 characters, naming **no method, model, dataset or testbed that only one
  paper uses**), an `ideal`, a `relation` (the partial answer the new goal gives
  this goal), `member_ids` (**at least three** of this goal's children, whose closed
  questions come from **at least two** papers; it must **not** take *all* of this
  goal's children), and a one-sentence `rationale`.
- **`possible_duplicate`** — this goal and **another goal** (`other_goal_id`) seem
  to state the **same aim**. This is only reported for a person to decide; nothing
  is changed. Give a one-sentence `rationale`.

## What you must never do

- Never **merge, delete or reword** a question, and never change an answer. Every
  question keeps its id, its exact wording and its answers.
- Never move a child under **itself or anything beneath it**, under a **gap**, or
  under a node that is **not an active open goal**.
- Never place a **closed question directly under a root that already has sub-goals**
  of its own; choose a sub-goal it gives a partial answer to instead.
- Never move the **same node twice**, and never leave this goal with **no children**
  or push a branch **past the maximum depth**.

A separate reviewer judges each `move` and `intermediate` against fit, breadth, gap
gain, meaningfulness and the writing rules; a change it rejects is not made.

## All goals in the graph

An indented list of every goal (open question), each as `id (child count) ·
question`. Closed questions and gaps are not shown. Use these ids as `move`
targets or as `other_goal_id`.

"""
{{ALL_GOALS}}
"""

## Goals created since the list above

"""
{{NEW_GOALS}}
"""

## The goal to tidy

"""
{{GOAL}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Return `{ "proposals": [] }` when the goal's children are already arranged
well.

```
{
  "proposals": [
    { "kind": "move", "node_id": "c7", "new_parent_id": "o12", "relation": "<one sentence>", "reason": "<one sentence>" },
    { "kind": "intermediate", "question": "<a narrower goal>", "ideal": "<one sentence>", "relation": "<one sentence>", "member_ids": ["c1", "c2", "c3"], "rationale": "<one sentence>" },
    { "kind": "possible_duplicate", "other_goal_id": "o30", "rationale": "<one sentence>" }
  ]
}
```
