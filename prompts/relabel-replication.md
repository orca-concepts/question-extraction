---
prompt_version: 0.1
stage: relabel
framework: Closed Question Extraction Framework
---

# Relabel — does this "replication" name an earlier study?

A question-extraction run labeled one of a paper's answers a **replication**, but
its record names no earlier study. Under the framework, an answer is a
`replication` **only when the paper itself names the earlier study it repeats**
(SPEC.md "Definition of a closed question"). A test that merely resembles earlier
work, without naming a specific study, is `direct`, `partial` or `null` — not a
replication.

Read the question, its recorded answer, and the surrounding paper text below, and
decide:

- If the paper **names a specific earlier study** that this result repeats (an
  author-and-year citation, a title, an arXiv id or a DOI), return
  `answer_type: "replication"` and put that named study in `replicates` — exactly
  as the paper names it (for example "Gorton and Lewis (2025)" or
  "arXiv:2501.16496").
- If the paper **names no specific earlier study**, return the **correct** answer
  type instead: `direct` (a clear answer within scope), `partial` (answers only
  part of the scope, or with stated limits) or `null` (finds no effect). Do not
  invent a study.

## The answer in question

Question: {{QUESTION}}

Recorded answer: {{ANSWER}}

Evidence anchor: {{ANCHOR}}

## Paper text (around the evidence)

"""
{{PAPER_TEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "answer_type": "replication",
  "replicates": "<the named study; omit unless answer_type is replication>",
  "reason": "<one sentence>"
}
```
