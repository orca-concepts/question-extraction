---
prompt_version: 0.3
stage: verify
framework: Closed Question Extraction Framework
---

# Verify — check each extracted answer against the paper

Another model extracted the closed questions below from this paper. Your job is to
check **each answer against the paper's own text at its evidence anchor** and say
whether it is faithful, needs correcting, or is not supported at all. You are a
careful checker, not an extractor: **never add a new question**, never broaden the
scope of the set — only judge the answers you are given.

## What to decide for each question

| Verdict | When | What you return |
| --- | --- | --- |
| `faithful` | The paper's text at the anchor supports the answer as written, with its conditions and hedges intact. | just the verdict |
| `corrected` | The answer is broadly right but **drops the paper's conditions or over- or under-hedges** (e.g. states a general result the paper only showed for one subgroup, or claims certainty the paper qualifies). | a `corrected_answer` that restores the paper's conditions and hedges, and a one-sentence `reason` |
| `removed` | The paper's text **does not support the answer** at all (no evidence at the anchor, or the claim is not the paper's). | a one-sentence `reason` |

Correct an answer rather than remove it whenever the question itself is still one
the paper answers; remove only when the paper does not answer it.

## How to write a `corrected_answer`

A correction **changes only what was wrong** and keeps the answer within the
answer writing rules:

- <!-- choice:length -->**At most two sentences and about 40 words**<!-- /choice -->, in the field's **plain terms**.
- **No abbreviations or labels the paper coined** for its own method, model or
  benchmark.
- **No internal identifiers** (such as latent or neuron numbers).
- **No table or figure references.**

Restore the dropped condition or missing hedge in **as few words as possible** —
do not rewrite the whole answer or add detail that was already faithful.

## The central question

Exactly one question is marked **central** (the abstract's main claim). If — and
only if — you give the central question the `removed` verdict, name in
`new_central_ref` the `ref` of the remaining (not-removed) question that best
matches the abstract's main claim. Otherwise omit `new_central_ref`.

## The paper

Input type: **{{INPUT_TYPE}}**

"""
{{PAPER_TEXT}}
"""

## The extracted questions

Each has a `ref` you must echo, its answer, and its evidence anchor to check
against:

"""
{{QUESTIONS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one verdict per `ref` above.

```
{
  "verifications": [
    { "ref": "C0", "status": "faithful" },
    { "ref": "C1", "status": "corrected", "corrected_answer": "<restores the paper's conditions>", "reason": "<one sentence>" },
    { "ref": "C2", "status": "removed", "reason": "<one sentence>" }
  ],
  "new_central_ref": "<only if the central question was removed; otherwise omit>"
}
```
