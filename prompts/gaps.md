---
prompt_version: 0.1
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
    { "question": "<a gap question under this goal>", "rationale": "<one sentence on what it exposes>" }
  ]
}
```

Return `{ "gaps": [] }` if the goal needs no new gap question.
