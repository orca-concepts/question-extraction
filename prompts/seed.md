---
prompt_version: 0.1
stage: seed
framework: Closed Question Extraction Framework
---

# Seed — root and open questions from a review section

You are reading one section of a review article to **seed a question graph**. The
graph organizes a field as a set of goals: *open questions* (goals that no single
project answers) with *closed questions* (concrete questions a paper answers)
filed beneath them. Your job now is only the top of the graph: the **root
questions** this section defines, and the **open questions** it states beneath
each root. Later steps file papers' closed questions under these.

Use only what this section of the review actually says. Do not invent goals it
does not treat.

## The run

Field: **{{FIELD}}**

Scope (what the run covers and excludes):
"""
{{SCOPE}}
"""

Seed review: **{{SEED_TITLE}}**
Section to read: **{{SEED_SECTION}}**

## What a root question is

A **root question** is a top-level goal the review treats as a distinct part of
the field — one root per section or distinct goal. Roots come only from the
review's own division of the field; do not create roots the section does not
support.

## What an open question is

An **open question** is a goal, written to these rules (SPEC.md "Writing rules >
Open questions"):

- **A goal, not a topic.** "How can X be achieved?" or "What determines X?", never
  a noun phrase such as "X methods".
- **An abstraction, not a list.** Never a conjunction of its children ("X and Y").
  A parent must be a genuine abstraction over its children.
- **Broad enough to leave room, specific enough to group.** It should sit at the
  level of a review subsection: it surveys what has been done toward one aim and
  suggests what is left.
- **Meaningful.** A researcher in the field would find it a worthwhile goal to
  pursue, not a relabeling of something already named.

Beneath each root, list the open questions the section states as the problems or
goals within that root. These are the "lowest-level" open questions.

## Fan-out estimate

For each lowest-level open question, also report **how many papers the review
cites under it** (`cited_papers`). This sets the graph's fan-out band, so give
your best count from the section's citations; use 0 if it cites none there.

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "roots": [
    {
      "question": "<root goal question>",
      "anchor": "<where in the section, e.g. the subsection heading>",
      "children": [
        {
          "question": "<open goal question under this root>",
          "anchor": "<where the section states it>",
          "cited_papers": 0
        }
      ]
    }
  ]
}
```

## Review section text

"""
{{SEED_TEXT}}
"""
