---
prompt_version: 0.4
stage: notes
framework: Closed Question Extraction Framework
---

# Goal note — a working note for one open question

You keep a working **note** for one open (goal) question in a question graph. The
note is not part of the graph; it is scratch material that the place, restructure
and gap steps reread, so it should capture the current hypothesis about the goal
and the work done under it (SPEC.md "Goal notes").

The note is also the goal's **expectation**: its ideal and aspects say what the
goal's children should provide. Each child that has arrived since the previous
note is **checked against that previous note** before you revise it (SPEC.md
"Prediction and surprise"). Well-supported surprise is the most valuable signal a
graph produces, so classify honestly — do not smooth a surprise into an
expectation.

Revise the note from the goal's current children and the previous note. Keep it
honest and provisional: the `aspects` list is a **working hypothesis about the
goal's sides, never a claim to be complete**, and you revise it as papers arrive.

## Check the marked children first (before revising)

The context marks some children as **[NEW]** (arrived since the previous note) or
**[CHANGED]** (a child goal whose own note has changed since this goal last saw
it). For **each marked child**, return one `check`, judged against the
**previous** note's aspects and routes — not against the note you are about to
write:

| `outcome` | The child… |
| --- | --- |
| `outcome` | The child… | Is it a surprise? |
| --- | --- | --- |
| `expected` | addresses an aspect the previous note already lists, by a route consistent with it | no |
| `new_route` | addresses an aspect the previous note lists, by a route not yet tried under it | **no** — recorded, and its route added to the aspect, but not a surprise |
| `new_aspect` | addresses a side of the goal the previous note does not list | **yes** |
| `conflict` | gives an answer that conflicts with an existing child's answer on the same aspect | **yes** |

Only **`new_aspect`** and **`conflict`** are surprises. Classify `new_route` just
as carefully — and add the route it brings to the right aspect's `routes` — but it
is **not** a surprise: almost every new paper brings a method not tried before, so
treating new routes as surprise would flag most of the field. Give each check a
`child` (its id), an `outcome`, the `aspect` it concerns (a short name), and a
one-sentence `reason` on what was or was not expected. Check **only** the marked
children: do not check a child that is not marked, and do not leave a marked child
out.

Only **closed children** and **changed child goals** are ever marked. **Gap
questions are not checked** — a gap states what an author or the tool *expects* is
still missing, not evidence the goal has received — so a gap child is never marked
and never gets a check.

If the context marks no children (this is the goal's **first note**, or nothing
has changed), return `checks: []` and simply write the note. A first note sets the
expectation; it checks nothing.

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
- `checks` — one entry per marked child, as above (or `[]`).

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
  "dependencies": "<stated dependencies among the children, or empty>",
  "checks": [
    { "child": "c7", "outcome": "new_aspect", "aspect": "<aspect name>", "reason": "<one sentence on what was or was not expected>" }
  ]
}
```
