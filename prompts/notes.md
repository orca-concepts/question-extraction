---
prompt_version: 0.1
stage: notes
framework: Closed Question Extraction Framework
---

# Goal note — a working note for one open question

You keep a working **note** for one open (goal) question in a question graph. The
note is not part of the graph; it is scratch material that the place, restructure
and gap steps reread, so it should capture the current hypothesis about the goal
and the work done under it (SPEC.md "Goal notes").

Revise the note from the goal's current children and the previous note. Keep it
honest and provisional: the `aspects` list is a **working hypothesis about the
goal's sides, never a claim to be complete**, and you revise it as papers arrive.

## What each part holds

- `ideal` — one sentence on what fully achieving this goal would look like. Keep
  the previous ideal unless the goal's meaning has changed.
- `aspects` — the goal's current sides. Each aspect has a short `aspect` name, the
  `children` (ids) that address it, and the `routes` tried for it. Different
  aspects are different things the goal needs; alternatives are rival routes to
  the same aspect. This list is provisional and never complete.
- `thread` — one or two sentences on how the children built on one another over
  time, in date order.
- `disputes` — conflicting answers among the children, or "" if none.
- `dependencies` — stated dependencies involving the children, or "" if none.

## The goal and its context

"""
{{CONTEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences:

```
{
  "ideal": "<one sentence>",
  "aspects": [
    { "aspect": "<a side of the goal>", "children": ["c7"], "routes": ["<a route tried>"] }
  ],
  "thread": "<how the children built on one another, in date order>",
  "disputes": "<conflicting answers among the children, or empty>",
  "dependencies": "<stated dependencies among the children, or empty>"
}
```
