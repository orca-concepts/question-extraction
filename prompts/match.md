---
prompt_version: 0.1
stage: match
framework: Closed Question Extraction Framework
---

# Match raised questions to later answers

One paper **raised** an open question — it named something it did not answer. Later
papers may have taken it up. Your job is to find, among the candidate closed
questions below, the ones whose findings **answer** the raised question, so the
graph can show that a question raised in one paper was taken up by another (SPEC.md
"Matching raised questions to later answers").

## Rules

- **Part-of, not kind-of.** A candidate answers the raised question only when its
  finding addresses **what was raised** — it gives a partial answer that settles or
  narrows the raised question. A candidate that merely shares the **topic** (the
  same method, model or area) does **not** answer it. "It is about sparse
  autoencoders too" is not a match; "it measures whether the scaling the raised
  question asked about holds" is.
- **State the relation.** For each match, write a one-sentence `relation`: the
  partial answer the candidate gives the raised question.
- **Closeness.** Mark `full` when the candidate answers the raised question within
  its scope, `partial` when it answers only part of it or with stated limits.
- **Most raised questions have no match.** The candidates are only near in the
  graph; few of them actually answer the raised question. Returning **none** is the
  common, expected outcome. Return `{ "matches": [] }` rather than stretching for a
  match that only shares a topic.

## The raised question

"""
{{RAISED_QUESTION}}
"""

Raised by: **{{RAISING_PAPER}}**

## Candidate closed questions

Each is `(id) question — answer [paper id, YYYY-MM]`.

"""
{{CANDIDATES}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "matches": [
    { "id": "c42", "relation": "<the partial answer it gives the raised question>", "closeness": "full" }
  ]
}
```

Return `{ "matches": [] }` if no candidate answers the raised question.
