---
prompt_version: 0.1
stage: screen
framework: Closed Question Extraction Framework
---

# Relevance screen — is this paper in scope?

You are screening a candidate paper for a question-extraction run. A run builds a
question graph for one **goal** — the scope of a seed review section. Judge the
paper from its **title and abstract only**: decide whether it plausibly answers a
closed question that would be filed under this goal.

Be inclusive at the margin: screening is a cheap first pass, and later extraction
will discard papers that turn out not to fit. Exclude a paper only when its title
and abstract clearly place it outside the goal (a different problem, a different
field, or no original evidence of its own).

## The run's scope

Field: **{{FIELD}}**

Seed review: **{{SEED_TITLE}}**
Section this run covers: **{{SEED_SECTION}}**

## The candidate paper

Title: {{PAPER_TITLE}}

Abstract:
"""
{{PAPER_ABSTRACT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "in_scope": true,
  "reason": "<one sentence: why it is or is not in scope>"
}
```
