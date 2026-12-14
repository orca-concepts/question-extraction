---
prompt_version: 0.2
stage: source
framework: Closed Question Extraction Framework
---

# Source queries for a thinly covered goal

One open (goal) question in the graph has fewer children than the run wants and
states no gaps. Propose up to **three** search queries that would find papers
answering concrete questions **under this goal** — work the corpus has missed.

The queries run against the run's search source (**{{SOURCE}}**) as **keyword
searches**: every word must appear in a paper's title or abstract, but not as one
exact phrase. So write each query as **2 to 5 keywords** naming the specific
method, model or setting under this goal — not a full sentence or question.
Prefer the distinctive technical term over common words. Do not repeat the run's
existing search terms verbatim; aim at what is missing under this goal
specifically.

Good: `crosscoder feature alignment`, `sparse autoencoder vision transformer`.
Too broad or sentence-like: `how do sparse autoencoders work`, `interpretability`.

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
