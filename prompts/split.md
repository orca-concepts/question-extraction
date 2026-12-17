---
prompt_version: 0.1
stage: split
framework: Closed Question Extraction Framework
---

# Split an over-full goal along its aspects

One open (goal) question has grown a long, flat list of children — more than the
fan-out maximum for this run. Your job is to turn the **aspects** the goal's note
already records into **intermediate questions**, each gathering the children that
address one side of the goal, so the goal reads as a set of narrower goals rather
than a list (SPEC.md "Splitting over-full goals").

Field: **{{FIELD}}**

Shape bounds for this run: **{{SHAPE}}**

## Rules (SPEC.md "Splitting over-full goals")

- **One intermediate per aspect that gathers enough work.** Use the goal note's
  aspects below: each aspect that several children address becomes one intermediate
  question. Do not invent aspects the note does not support, and do not split an
  aspect that only one child addresses.
- **The question names the aspect as an aim**, to the open-question writing rules:
  a goal ("How…?", "What determines…?"), self-contained, scoped, neutral, in the
  field's plain terms. **At most 250 characters.** It names **no method, model,
  dataset or testbed that only one paper uses** (the breadth test); leave such
  detail to the closed questions beneath it.
- **Members are the goal's own children.** List each intermediate's `member_ids`
  from the children shown below — at least **three** children, drawn from at least
  **two** different papers. Each child goes under **at most one** intermediate.
- **Gap questions go with their aspect.** A stated or generated gap question that
  belongs to an aspect moves under that aspect's intermediate; count it as a member.
- **Children that fit no aspect stay** directly under the goal. Partial grouping is
  fine — you need not place every child.
- **Return no intermediate when no grouping earns its place.** An over-full goal is
  better than a superfluous level: if no aspect gathers enough shared work to expose
  a gap the full list hid, return `{ "intermediates": [] }`.

Each intermediate also carries an `ideal` (one sentence on what fully achieving the
aspect would look like) and a `relation` (one sentence on the partial answer the
intermediate gives the goal). A separate reviewer judges each one against fit,
breadth, gap gain, meaningfulness and the writing rules.

## The goal and its children

"""
{{CONTEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "intermediates": [
    {
      "question": "<a narrower goal naming one aspect>",
      "ideal": "<one sentence on fully achieving this aspect>",
      "relation": "<one sentence on the partial answer it gives the goal>",
      "member_ids": ["c7", "c9", "c12"],
      "aspect": "<the goal-note aspect it comes from>",
      "rationale": "<one sentence on what grouping these children exposes>"
    }
  ]
}
```

Return `{ "intermediates": [] }` if no grouping earns its place.
