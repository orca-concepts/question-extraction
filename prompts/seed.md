---
prompt_version: 0.4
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
- **At most 250 characters.** Keep each open question within 250 characters.
  State the goal plainly; detail such as specific models, datasets or settings
  belongs in the closed questions and answers filed beneath it, not in the goal.

## Mirror the review's own hierarchy

Keep the review's nesting. Build a tree, not a flat list:

- The section is the **root**.
- Each **subsection** becomes an open question under the root.
- When a subsection **names specific problems or sub-goals**, those become the
  **children of that subsection's question** — never siblings of it, and never
  placed directly under the root.

A subsection that names no sub-problems is itself a lowest-level open question.
`children` is a recursive list: a child may have its own `children`.

## Give every goal an ideal

For **every** open question (root, subsection and problem alike), write an
`ideal`: one sentence on what **fully achieving that goal** would look like. The
ideal is the standard its children are later measured against — what the field
would have if the goal were met. Keep it to one sentence, specific to the goal.

For example, if a subsection "sparse dictionary learning" names eight specific
problems, the tree is: root → "How can activations be decomposed with sparse
dictionary learning?" → the eight problems as its children. Do not put the eight
problems under the root as siblings of the sparse-dictionary-learning question.

## Fan-out estimate

For each **lowest-level** open question (one with no `children`), report **how
many papers the review cites under it** (`cited_papers`). This sets the graph's
fan-out band, so give your best count from the section's citations; use 0 if it
cites none there. Omit `cited_papers` on questions that have children.

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Each node has a `question`, an `anchor`, an `ideal`, optionally `children`
(nested open questions), and `cited_papers` only on leaves:

```
{
  "roots": [
    {
      "question": "<root goal question>",
      "anchor": "<the section heading>",
      "ideal": "<one sentence: what fully achieving this goal would look like>",
      "children": [
        {
          "question": "<subsection goal question>",
          "anchor": "<the subsection heading>",
          "ideal": "<one sentence>",
          "children": [
            {
              "question": "<a problem the subsection names>",
              "anchor": "<where the subsection states it>",
              "ideal": "<one sentence>",
              "cited_papers": 0
            }
          ]
        },
        {
          "question": "<a subsection goal that names no sub-problems>",
          "anchor": "<the subsection heading>",
          "ideal": "<one sentence>",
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
