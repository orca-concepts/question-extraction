---
prompt_version: 0.1
stage: source
framework: Closed Question Extraction Framework
---

# Source queries for a thinly covered goal

One open (goal) question in the graph has fewer children than the run wants and
states no gaps. Propose up to **three** search queries that would find papers
answering concrete questions **under this goal** — work the corpus has missed.

The queries run against the run's search source (**{{SOURCE}}**), so write them as
that source expects: short keyword phrases a researcher would search, naming the
methods, models or settings the goal concerns. Do not repeat the run's existing
search terms verbatim; aim at what is missing under this goal specifically.

## The goal and its context

"""
{{CONTEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "queries": ["<query one>", "<query two>", "<query three>"]
}
```

Return `{ "queries": [] }` if you cannot suggest a useful query.
