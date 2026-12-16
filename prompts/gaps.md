---
prompt_version: 0.6
stage: gaps
framework: Closed Question Extraction Framework
---

# Generate gap questions for one goal

You are proposing **gap questions** for one open (goal) question: questions the
goal still needs answered that its current children do not provide. The purpose of
the graph is to show what is missing, so a good gap points a researcher at work
worth doing.

A generated gap is a **finishing touch**, not a main output: this goal already
has several closed questions beneath it, so a gap here rounds out a goal the field
has already worked on. Most open questions in a graph come from the seed review or
from the papers themselves; a generated gap is added only where one **clearly
earns its place**. Return **no gap** rather than one that merely restates the goal
or pads the list. A separate reviewer judges each proposal.

A gap question is an open question with no answer yet, placed under the goal to
state what is missing (SPEC.md "Generated questions and self-review"). Write it to
the open-question rules: a goal ("How…?", "What determines…?"), self-contained,
scoped, neutral, in the field's plain terms.

**Each gap is one question in one sentence.** No second question joined by "and",
and no follow-up sentence — a gap with more than one question mark, or more than
one sentence, is dropped before review. **Keep each gap at most 250 characters**;
a longer one is dropped before review too, so state the goal plainly and leave
specific models, datasets or settings to the closed questions that would answer
it. Only propose a gap that **earns its place**: return `{ "gaps": [] }` when none
does, rather than padding the list.

Propose at most **{{MAX_GENERATED_GAPS}}**. Each must pass, in self-review:

- **Novelty** — no child already answers it, and it is not a relabeling of an
  existing gap.
- **Actionability** — a research project outside any one team could take it on,
  directly or by decomposing it further.
- **Meaningfulness** — a researcher in the field would find it worthwhile.
- **Fit** — answering it would advance this goal.

## Gap type and grounds

Every gap names its **`gap_type`** and the **`grounds`** it rests on. **`grounds`
are always ids** — node ids (`c7`, `o3`) or paper ids — taken from the context
below; never free text. Every gap type can name ids. Choose the type that fits:

| `gap_type` | What it points at | `grounds` are (ids) |
| --- | --- | --- |
| `missing_aspect` | A side of the goal no child addresses, phrased as a possibility worth pursuing | **the goal's own id**, plus any children (ids) that show the neighbouring aspects |
| `untried_route` | A plausible route to an aspect that no child has tried | the children (ids) that tried the other routes for that aspect |
| `missing_comparison` | Alternatives for one aspect that have never been compared directly | the alternative children (ids) |
| `unresolved_dispute` | Answers that conflict with nothing explaining the conflict | the two conflicting answer nodes (ids) |
| `unmet_dependency` | A paper says one question must be answered before another, and the first is unanswered | the node (id) that states the dependency |
| `shared_assumption` | An assumption the children rely on that none of them tests | the children (ids) whose answers rely on it |

The context lists every child with its id in parentheses (e.g. `(c7)`); use those
ids. A gap whose grounds reference an id not in the graph is dropped before
review. A generalization gap ("does this hold for larger models?") belongs
**only** where a child's own scope limits make the question consequential for the
goal — not as a default.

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
