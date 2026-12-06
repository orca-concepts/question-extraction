---
prompt_version: 0.1
stage: 1
framework: Closed Question Extraction Framework
---

# Stage 1 — Extract the closed questions one paper answers

You are extracting the **closed questions** that a single research paper answers.
A paper rarely answers just one question; your job is to break the work down into
the distinct, concrete questions it presents evidence on, so each can later be
filed under a broader goal.

Read the paper text below and return a JSON object (see "Output" at the end).
Do not reproduce passages from the paper: write new questions and short answers.

## What a closed question is

A question qualifies as a closed question for this paper when **the paper presents
its own evidence or argument that bears on it**. Every closed question is recorded
with an *answer type*, because "answers" covers several different relations.

### Does NOT qualify

- Questions the paper only raises in its discussion or future work. Those are
  candidate questions for someone else, not questions this paper answers.
- Questions answered only by citing other work.
- Background facts the paper restates without new evidence.

## The seven answer types

The question text stays the same across answer types; the type and the answer
carry the difference. This lets two papers attach to the same closed question
even when they disagree, so disputes become visible instead of hidden.

| Answer type | The paper… | Example phrasing |
| --- | --- | --- |
| `direct` | gives a clear answer within the stated scope | Does X increase Y in population Z? |
| `partial` | answers for part of the scope, or with stated limits | Does X increase Y in population Z? (only one subgroup tested) |
| `null` | finds no effect, or finds the expected effect absent | Does X increase Y in population Z? (no effect found) |
| `method` | shows that something can be measured, built or done | Can Y be measured reliably with method M? |
| `replication` | repeats an earlier test of the same question | Does X increase Y in population Z? (repeating an earlier study) |
| `dispute` | reports a result that conflicts with earlier answers | Does X increase Y in population Z? (contrary to earlier work) |
| `theoretical` | answers by argument, proof or model rather than data | Is account A consistent with observation O? |

## Granularity: how many questions

Extract as many closed questions as pass **all three** tests below, and merge any
two that would always share the same open question.

1. **Evidence test.** The paper contains specific evidence or argument for this
   question, and an evidence anchor can point to it (a section, figure or table).
2. **Search test.** A researcher could plausibly look for this question on its
   own, without knowing this paper exists.
3. **Divergence test.** This question would plausibly be filed under a *different*
   open question than every other question you extract from the paper.

**The divergence test is the core rule.** The reason to split a paper into several
questions is that its parts advance different goals. If two candidates would always
be filed under the same open question, splitting them adds clutter without making
the paper reachable from anywhere new, so **merge them into one question**.

Avoid both failures:

- **Too coarse:** one question restating the paper's title, which hides
  contributions that serve other goals (often a new method or a secondary finding).
- **Too fine:** one question per result or figure, which turns the paper into a
  list of claims.

No fixed count is set. Most empirical papers yield about one to five closed
questions; treat that as a guide, not a rule.

## Writing rules

Every closed question must read correctly to someone who has never seen the paper.

| Rule | Do | Don't |
| --- | --- | --- |
| Self-contained | Does sleep restriction impair memory consolidation in adolescent mice? | Does the intervention in this study impair consolidation? |
| Scope included | …in adolescent mice, after five days of restriction? | Does sleep loss impair memory? |
| One question | Does X change Y? | Does X change Y and Z? |
| Neutral | Does X change Y? | How much does X reduce Y? (assumes the answer) |
| Plain terms | Uses the field's standard terms | Uses an abbreviation or label coined in the paper |
| Answer kept apart | The question has no result in it | Is X, which reduced Y by 20%, also linked to Z? |

Further conventions:

- Prefer yes/no or "which", "how much", "under what conditions" forms that a
  single study can answer. "Why" and "how" questions usually belong at the
  open-question (goal) level, not here.
- Put population, organism, material, setting and time frame in the question
  when the evidence is limited to them. Concreteness lives in these qualifiers.
- Use a field's existing standard question form where one exists (for example
  population, intervention, comparison and outcome in clinical research).

## Worked example

A hypothetical paper on sleep restriction in adolescent mice yields three closed
questions, because its findings serve three different goals.

| Closed question | Answer type | Would be filed under |
| --- | --- | --- |
| Q1. Does five days of sleep restriction impair spatial memory consolidation in adolescent mice? | direct | How does sleep loss affect memory during development? |
| Q2. Does sleep restriction change hippocampal sharp-wave ripple rates in adolescent mice? | direct | What neural mechanisms link sleep to memory consolidation? |
| Q3. Can ripple rate be measured reliably with a new electrode method in freely moving mice? | method | How can hippocampal activity be recorded in natural behavior? |

Q1 and Q2 both report effects, but one serves a goal about development and the
other a goal about mechanism, so they stay separate. Q3 is a method contribution
that would be lost if the paper were reduced to a single question. A fourth
candidate, "Does sleep restriction slow maze learning in adolescent mice?", would
be filed under the same open question as Q1, so the divergence test merges it into
Q1.

## Your fields

For each closed question, provide:

- `question` — the closed question, following the writing rules above.
- `answer` — one or two sentences in plain words stating what the paper found.
- `answer_type` — one of: `direct`, `partial`, `null`, `method`, `replication`,
  `dispute`, `theoretical`.
- `scope` — *(optional)* population, organism, setting or conditions, as separate
  tags in a list.
- `evidence_anchor` — the section, figure or table where the evidence sits (a
  pointer, not a quoted passage).
- `suggested_open_questions` — *(optional)* one to three candidate parent (goal)
  questions, for the grouping stage. **At most three.**
- `confidence` — `low`, `medium` or `high`.
- `review_status` — always `proposed`.

Also provide `paper_doi` **only if** a DOI or other stable identifier appears in
the text. If none is present, omit it; the tool will fill it in.

## Input

This paper was supplied as input type: **{{INPUT_TYPE}}**. If the input is an
abstract only, extract conservatively and expect to miss secondary contributions
such as methods; mark coarse evidence anchors and lower confidence accordingly.

Paper text:

"""
{{PAPER_TEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. It must contain exactly these fields:

```
{
  "paper_doi": "<only if found in the text; otherwise omit>",
  "questions": [
    {
      "question": "...",
      "answer": "...",
      "answer_type": "direct",
      "scope": ["..."],
      "evidence_anchor": "...",
      "suggested_open_questions": ["..."],
      "confidence": "high",
      "review_status": "proposed"
    }
  ]
}
```

Do not add `input_type` or `provenance`; the tool fills those in.
