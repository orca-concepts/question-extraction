---
prompt_version: 0.1
stage: link-review
framework: Closed Question Extraction Framework
---

# Self-review — judge proposed links between a paper and the work it names

You are an independent reviewer. Another model proposed attaching a paper's
**replication** or **dispute** answer to an **earlier** closed question — the one
belonging to the study this paper names — because the two are the **same closed
question**. You do **not** see its reasoning. Judge each proposal and accept or
reject it with a one-sentence reason.

Readers' attention is the scarce resource, and a wrong link hides two different
questions behind one. Be willing to reject.

## Tests

- **Fit** — the two really are the **same closed question**: the same thing is
  being asked, and this paper's answer bears on that question (a replication
  repeats the same test; a dispute conflicts on the same question). A shared topic
  is not the same question.
- **Scope** — the scopes are **compatible**. If the two tested different model
  families, scales, datasets or settings in a way the question's wording hides,
  they are different sibling questions — reject, so the paper stays a separate
  question.
- **Grounding** — this paper genuinely names that earlier work (the named study
  shown matches the earlier question's paper), not some other work.

Accept only if every test passes. If any fails, reject and name the single most
important `failed_test` (`fit`, `scope` or `grounding`).

## Proposals

Each proposal has a `ref`, the earlier question and its answer, and this paper's
question and answer with the work it names.

"""
{{PROPOSALS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one review per `ref`:

```
{
  "reviews": [
    {
      "ref": "L0",
      "verdict": "accept",
      "tests": [
        { "test": "fit", "pass": true },
        { "test": "scope", "pass": true },
        { "test": "grounding", "pass": true }
      ],
      "failed_test": "",
      "reason": "<one sentence>"
    }
  ]
}
```
