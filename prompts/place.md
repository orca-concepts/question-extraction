---
prompt_version: 0.2
stage: place
framework: Closed Question Extraction Framework
---

# Place — file one paper's questions into the graph

You are adding one paper's questions to a growing **question graph**. The graph
files *closed questions* (concrete questions a paper answers) under *open
questions* (goals). You decide, for each of this paper's questions, where it
belongs.

## Placement order (SPEC.md "Building a graph", step 4)

For each **closed question**, in this order:

1. **Same question already in the graph?** If an existing closed question has the
   same meaning and scope, do not duplicate it — attach this paper as another
   answer. Decision `same_as` with its id. (This is how replications and disputes
   collect on one node.)
2. **Otherwise place it under the most specific open question it fits.** Decision
   `place_under` with that open question's id. It fits when answering the closed
   question advances that open question's goal (the **Fit** test).
3. **If no open question fits,** propose a new open question under the most
   specific ancestor that does fit. Decision `propose_open` with the new
   `question`, its `parent_id` (an existing open node), and a one-sentence
   `rationale`. The new open question must be a genuine goal (not a topic, not a
   conjunction) and must make a gap visible that its siblings did not (the
   **Gap-gain** and **Meaningfulness** tests). A separate reviewer will judge it.
4. **If nothing fits and no good parent can be proposed,** decision `unplaced`
   with a one-sentence `reason`.

For each **stated open question** (a gap the paper names): place it as a gap
question under the open question it belongs to — decision `place_under` with that
open id — **only if** the graph does not already state or answer it (the
**Novelty** test). If it is already covered, or it is vague, decision `skip` with
a reason. A `dependency` statement names a prerequisite goal; if that goal is
already a node, prefer placing the gap near it and say so in the reason.

## Open-question writing rules

Any open question you propose must be: a **goal** ("How…?", "What determines…?"),
an **abstraction** over its children (never "X and Y"), broad enough to leave room
but specific enough to group, and **meaningful** to a researcher in the field.

## The graph so far

An indented tree from the roots down. Each line is `id · kind · child count ·
question`, and children are indented under their parent, so you can see which
open question sits under which and pick the **most specific** one that fits. A
node with several parents appears under each. Gap questions are marked `[gap]`;
closed questions show their answer types. Questions held as unplaced are listed
separately at the end — do not treat them as parents.

"""
{{GRAPH_OUTLINE}}
"""

## This paper

Paper id: **{{PAPER_ID}}**

Closed questions and stated open questions, each with a `ref` you must echo:

"""
{{PAPER_QUESTIONS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one decision per `ref` above.

```
{
  "decisions": [
    {
      "ref": "C0",
      "decision": "place_under",
      "target_id": "o3",
      "reason": "<one sentence>"
    }
  ]
}
```

Fields by decision: `same_as` → `target_id` (a closed id); `place_under` →
`target_id` (an open id); `propose_open` → `question`, `parent_id`, `rationale`;
`unplaced` → `reason`; `skip` → `reason`.
