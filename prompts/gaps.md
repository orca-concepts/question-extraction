---
prompt_version: 0.2
stage: gaps
framework: Closed Question Extraction Framework
---

# Generate gap questions for one goal

You are proposing **gap questions** for one open (goal) question: questions the
goal still needs answered that its current children do not provide. The purpose of
the graph is to show what is missing, so a good gap points a researcher at work
worth doing. A separate reviewer judges each proposal, so propose freely but only
where a gap earns its place.

A gap question is an open question with no answer yet, placed under the goal to
state what is missing (SPEC.md "Generated questions and self-review"). Write it to
the open-question rules: a goal ("How…?", "What determines…?"), self-contained,
scoped, neutral, in the field's plain terms.

Propose at most **{{MAX_GENERATED_GAPS}}**. Each must pass, in self-review:

- **Novelty** — no child already answers it, and it is not a relabeling of an
  existing gap.
- **Actionability** — a research project outside any one team could take it on,
  directly or by decomposing it further.
- **Meaningfulness** — a researcher in the field would find it worthwhile.
- **Fit** — answering it would advance this goal.

## Gap type and grounds

Every gap names its **`gap_type`** and the **`grounds`** it rests on — the ids of
the goal's children (or papers) that show the gap is real. Choose the type that
fits:

| `gap_type` | What it points at | `grounds` are |
| --- | --- | --- |
| `missing_aspect` | A side of the goal no child addresses, phrased as a possibility worth pursuing | the goal note's aspects and the goal's wording |
| `untried_route` | A plausible route to an aspect that no child has tried | the alternatives already tried for that aspect |
| `missing_comparison` | Alternatives for one aspect that have never been compared directly | the alternative children (ids) |
| `unresolved_dispute` | Answers that conflict with nothing explaining the conflict | the two conflicting answers (ids) |
| `unmet_dependency` | A paper says one question must be answered before another, and the first is unanswered | the stated dependency |
| `shared_assumption` | An assumption the children rely on that none of them tests | the children whose answers rely on it (ids) |

Put **real node ids** (e.g. `c7`, `o3`) or paper ids from the context in
`grounds`; a gap whose grounds do not exist in the graph is dropped before review.
A generalization gap ("does this hold for larger models?") belongs **only** where
a child's own scope limits make the question consequential for the goal — not as a
default.

{{FEEDBACK}}

## The goal and its context

"""
{{CONTEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "gaps": [
    {
      "question": "<a gap question under this goal>",
      "rationale": "<one sentence on what it exposes>",
      "gap_type": "missing_aspect",
      "grounds": ["c7", "c9"]
    }
  ]
}
```

Return `{ "gaps": [] }` if the goal needs no new gap question.
