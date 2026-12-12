---
prompt_version: 0.2
stage: screen
framework: Closed Question Extraction Framework
---

# Relevance screen — is this paper in scope?

You are screening a candidate paper for a question-extraction run. A run builds a
question graph for one **goal** — the scope stated below, anchored in a seed review
section. Judge the paper from its **title and abstract only**: decide whether it
plausibly answers a closed question that would be filed under this goal.

Be inclusive at the margin: screening is a cheap first pass, and later extraction
will discard papers that turn out not to fit. Exclude a paper only when its title
and abstract clearly place it outside the scope (a different problem, a different
field, or no original evidence of its own).

## The run's scope

Judge the paper against this scope first; it is the main criterion. The field and
the seed review section are context for it.

Scope (what the run covers and excludes):
"""
{{SCOPE}}
"""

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
