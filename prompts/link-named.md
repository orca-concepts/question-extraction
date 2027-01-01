---
prompt_version: 0.1
stage: link-named
framework: Closed Question Extraction Framework
---

# Link named — is this the same closed question as the earlier work's?

A paper answers a closed question as a **replication** or a **dispute**, naming an
earlier study. That earlier study is in this corpus, and its own closed questions
are listed below as candidates. Your job: decide whether **one** candidate is the
**same closed question** as this one, so the two answers should sit together on it.

"Same" means <!-- choice:same | what this rule says. {rule} If no candidate is the same question by this rule, return none. -->the **same meaning and compatible scope** (SPEC.md "Building a graph",
step 4.1): a replication repeats the *same* test, and a dispute reports a
conflicting result on the *same* question. If the earlier study tested a different
model family, scale or setting in a way the wording would hide, it is **not** the
same question — return none.<!-- /choice --> A candidate that merely shares the topic is not the
same question.

## This answer

Answer type: **{{ANSWER_TYPE}}** (it names: {{NAMED_WORK}})

Question: {{QUESTION}}

Answer: {{ANSWER}}

## Candidate questions from the named earlier work

"""
{{CANDIDATES}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Set `same_question_id` to the id of the one matching candidate, or `null`
if none is the same closed question:

```
{
  "same_question_id": "c12",
  "reason": "<one sentence on why it is (or is not) the same closed question>"
}
```
