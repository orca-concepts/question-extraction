---
prompt_version: 0.2
stage: restructure
framework: Closed Question Extraction Framework
---

# Restructure — tidy the graph's shape

You are reshaping a question graph so it reads as a set of goals, not a list. You
propose changes; a separate reviewer judges each one, so propose freely but only
where a change earns its place.

Field: **{{FIELD}}**

Shape bounds for this run: **{{SHAPE}}**

## When to propose a change (SPEC.md "Graph shape", "Building a graph" step 6)

- **Over-full parents.** When an open question has more children than the fan-out
  maximum, look for an **intermediate** question that groups some of them under a
  narrower shared goal. **Use the goal note below:** a useful intermediate often
  gathers the **alternatives that attack one aspect** of the parent (the note's
  `aspects` list names them), so grouping them exposes what the aspect still
  needs. Partial grouping is fine — the other children stay under the parent. If no
  intermediate exposes a gap the full list did not, leave the parent over the band;
  **an over-full parent is better than a superfluous level.** Never propose an
  intermediate that would take *all* of a parent's children (that only renames the
  parent).
- **Near-duplicate goals.** When two open questions state the same goal in
  different words, propose a **merge** of one into the other.
- **Same-paper siblings.** When several closed questions from the **same paper**
  sit under one parent, either (a) group them under an **intermediate** question
  that passes the gap-gain test, or (b) **merge** them into one closed question
  (`merge_closed`) when they serve the same goal (the divergence test, applied
  against the actual graph) — the merged question is broad enough to cover their
  shared evidence and still scoped to what the paper tested.
- **Misplacements.** When a closed question fits a sibling or cousin goal better
  than its current parent (for example a sparse-autoencoder study filed under a
  dimensionality-reduction goal), propose a **move**, and state the **corrected
  `relation`**: one sentence on the partial answer it gives the new parent's goal.

## Tests (applied again in self-review)

Gap gain and shape come first: a change must expose a gap that was not visible
before, and must keep the graph within its bounds or move it toward them. A merge
of closed siblings must satisfy the divergence test (they truly share one goal).

{{FEEDBACK}}

{{NOTES}}

## The graph so far

An indented tree. Each line is `id · kind · child count · question`; gap questions
are marked `[gap]`; closed questions show their answer types.

"""
{{GRAPH_OUTLINE}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Each proposal names its `kind` and carries a one-sentence `rationale`.

```
{
  "proposals": [
    { "kind": "intermediate", "parent_id": "o3", "question": "<narrower goal>", "child_ids": ["c7", "c9"], "rationale": "..." },
    { "kind": "merge", "source_id": "o5", "target_id": "o4", "rationale": "..." },
    { "kind": "merge_closed", "parent_id": "o2", "question": "<merged closed question>", "child_ids": ["c2", "c3"], "rationale": "..." },
    { "kind": "move", "node_id": "c8", "new_parent_id": "o6", "relation": "<corrected partial answer to o6's goal>", "rationale": "..." }
  ]
}
```

Return `{ "proposals": [] }` if the graph needs no change.
