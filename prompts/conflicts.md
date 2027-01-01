---
prompt_version: 0.2
stage: conflicts
framework: Closed Question Extraction Framework
---

# Find relations across branches

Each item below is a **pair** of closed questions that sit under **different goals**
and were answered by **different papers**, yet are near enough that their answers
may bear on each other. A closed question lives under one goal, so two papers
working on the same thing from different directions can land in different branches
with nothing joining them (SPEC.md "Relations across branches"). Your job is to say,
for each pair, how the two answers relate.

Give each pair **one** `relation`:

- **`conflict`** — the answers **disagree on the same comparison**, and the
  difference is **not** explained by their scopes (model family, scale, measure).
- **`qualifies`** — a result from the **later** paper **changes how the earlier
  result should be read** (it explains it, narrows it, or undercuts its premise)
  **without** testing the same comparison. Set `later_id` to the id of the question
  whose paper is later.
- **`scope_gap`** — the answers **differ between settings** (for example synthetic
  versus real data, model families, or measures) and **no study in the pair** tests
  what changes between them.
- **`agree`** — the answers point the same way; nothing to record.
- **`unrelated`** — they do not actually bear on each other; nothing to record.<!-- choice:conflict |

**Which pairs are linked is decided by this rule, and it comes before the
descriptions above.** {rule} Give a pair that meets the rule the closest of the
first three relations. Give every other pair `agree` or `unrelated`, also when one
of the first three descriptions fits it.--><!-- /choice -->

Most pairs are `agree` or `unrelated`: they share words or a topic but their
answers do not bear on each other. Returning those is the common, expected outcome.

For `conflict`, `qualifies` and `scope_gap`, also give:

- **`statement`** — one sentence stating the relation (what they disagree on, how
  the later result changes the earlier, or how the settings differ).
- **`gap`**:
  - `question` — **one question, one sentence, at most 250 characters**, in the
    field's plain terms: for a conflict, what would **explain the disagreement**;
    for a qualification, whether the **earlier result still holds** once the later
    finding is accounted for; for a scope gap, **what changes** between the settings.
  - `goal_id` — **one of the allowed goal ids** shown for the pair: the most
    specific goal the gap fits.

## Pairs

Each pair is shown as its `ref`, the two questions `A` and `B` (each with its
answer, paper and date), and the **allowed goal ids** the gap may be placed under.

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
      "relation": "conflict",
      "statement": "<one sentence on how the two answers relate>",
      "gap": { "question": "<the gap question>", "goal_id": "o12" }
    },
    {
      "ref": "P1",
      "relation": "qualifies",
      "later_id": "c57",
      "statement": "<how the later result changes the earlier>",
      "gap": { "question": "<does the earlier result still hold?>", "goal_id": "o8" }
    },
    { "ref": "P2", "relation": "agree" }
  ]
}
```

Omit `statement`, `later_id` and `gap` for any verdict whose `relation` is `agree`
or `unrelated`.
