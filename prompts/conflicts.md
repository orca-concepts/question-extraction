---
prompt_version: 0.1
stage: conflicts
framework: Closed Question Extraction Framework
---

# Find conflicts across branches

Each item below is a **pair** of closed questions that sit under **different goals**
and were answered by **different papers**, yet share enough wording that they may
test the **same comparison**. A closed question lives under one goal, so two papers
testing the same thing from different directions can land in different branches with
nothing joining them (SPEC.md "Conflicts across branches"). Your job is to find the
pairs whose answers genuinely **conflict**.

For each pair, decide:

1. **`same_comparison`** — do the two questions test the **same or an overlapping
   comparison** (the same quantities, methods or models weighed against each other)?
   If they merely share a topic, set this `false` and stop there.
2. **`relation`** — if they do test the same comparison, how do the **answers**
   relate?
   - `agree` — the answers point the same way.
   - `conflict` — the answers disagree on the shared comparison.
   - `scope_explains` — the answers differ, but the difference is explained by the
     questions' **scopes** (different model family, scale, or measure), so it is not
     a real disagreement.
3. For a **`conflict`** only: write a one-sentence **`statement`** of the conflict
   (what the two answers disagree on), and propose an **`unresolved_dispute` gap**:
   - `question` — one question, one sentence, at most 250 characters, in the field's
     plain terms: what would **explain the disagreement**.
   - `ideal` — one sentence on what resolving the dispute would look like.
   - `relation` — one sentence on the partial answer the gap gives its goal.

Most pairs are **not** conflicts: they share words but test different things, or
their answers agree, or the scopes explain the difference. Returning `agree`,
`scope_explains`, or `same_comparison: false` is the common, expected outcome. Only
a genuine, unexplained disagreement on the same comparison is a conflict.

## Pairs

Each pair is shown as its `ref` and the two questions `A` and `B`, with each
question's answer, paper and date.

"""
{{PAIRS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one verdict per `ref`.

```
{
  "verdicts": [
    {
      "ref": "P0",
      "same_comparison": true,
      "relation": "conflict",
      "statement": "<one sentence on what the two answers disagree on>",
      "gap": {
        "question": "<what would explain the disagreement>",
        "ideal": "<what resolving the dispute would look like>",
        "relation": "<the partial answer the gap gives its goal>"
      }
    },
    {
      "ref": "P1",
      "same_comparison": false,
      "relation": "agree"
    }
  ]
}
```

Omit the `gap` (and `statement`) for any verdict whose `relation` is not `conflict`.
