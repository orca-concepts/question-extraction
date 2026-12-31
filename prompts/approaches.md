---
prompt_version: 0.3
stage: approaches
framework: Closed Question Extraction Framework
---

# Find the rival approaches among one goal's sub-questions

Below is one **goal question** from a published question map, together with the
**sub-questions** filed beneath it. The sub-questions relate to one another in two
different ways (SPEC.md, "Aspects and alternatives"):

- **Complementary parts** — each answers a different side of the goal. All of them
  are needed; none competes with another.
- **Rival approaches** — different ways of doing the same thing, or claims that
  cannot both be true. A reader choosing between them is choosing *one route* to the
  same end.

Your job is to decide whether the children hold **rival approaches to one shared
choice**, and if so, to group them into those approaches. "No rivals here" is a
normal, correct answer — do not invent a contest where the children merely cover
different ground. But a real choice among **some** of the children is just as normal:
not every child has to be a rival for there to be rivals.

## The tests, in order

1. **Is there a choice?** Name, in a short phrase, the one thing the rivals compete
   for ("how to suppress the deck's flutter", "which route the new railway should
   take"). If you cannot name it in a short phrase, **there are no rivals**. The
   choice may concern only **part of the page**: only some of the children need be
   rivals, and the rest are complementary parts. That most of the children cover
   something else is **not** a reason to answer "no rivals".
2. **Rivals or parts? — this is the deciding test.** For two candidate approaches ask:
   *"If this one fully worked, would the other still be needed to answer the goal
   above?"* If **yes**, they are complementary **parts**, not rivals. When the other
   tests pull one way and this one the other, **follow this test**.
3. **Approaches or positions?** If the rivals are **claims that cannot both be true**,
   the `kind` is `positions`. If they are **ways of doing something**, it is
   `approaches`.
4. Different **models, datasets, layers, fields of application or settings** of *one*
   method are **not** rival approaches. But when the goal itself asks **how to do a
   thing** — how to measure it, how to group it — the different ways of doing it
   **are** the rivals.
5. **Do not invent a contest** where the children merely answer different parts of the
   goal. But that **no study has yet compared two routes**, or that they were **tried
   on different models or data**, is **not** a reason to answer "no rivals": that is
   the usual state of rivals here.

## What you see

- The goal question.
- Hints from the goal's working note — its aspects, the routes tried for each, and
  any disputes. These **mix complementary and rival kinds**, so treat them only as
  hints, never as the answer.
- Every child, with its id. A **closed** child shows its question and its first
  answer. An **open** child shows its question, how many questions sit beneath it,
  and up to four of those questions. A child marked **(not studied yet)** has no work
  under it yet.

## The rules for your answer

- **2 to 8 approaches**, all rivals for the **same** `choice`. If the page holds two
  separate choices, take the one that covers **more** children and name the second in
  `other_choice`.
- **Place every child.** Each child goes in **one** approach; or in **several** — but
  only when the child's own question compares them; or in `shared` — needed whichever
  approach wins; or in `other` — a child that fits none of these. No child may be in
  both an approach and `shared` or `other`.
- **An approach may stand on a single question**, when it is a clearly different route
  and not just a variant of another approach.
- `name`: **3 to 40 characters**, plain words from the field. For a position, the
  claim itself.
- `description`: **one sentence**, at most **130 characters**, on what the approach
  does or claims. **Never** say which approach is better, and add no result, number or
  claim that is not in the text given.
- Never write an internal id (like `o12` or `c12`) in `choice`, a `name` or a
  `description`; name things by what they are about. Do not use the arrangement words
  *goal*, *sub-goal*, *node*, *child*, *parent*, *branch*, *fan-out* or *flat list*.

## Four worked examples (all from outside this field)

**With rivals** — a goal in bridge engineering, "How can a suspension bridge deck be
stopped from fluttering in high wind?" Its children try genuinely different routes to
the *same* end, so there is a choice:

```
{ "rivals": true,
  "choice": "How to suppress the deck's wind-driven flutter",
  "kind": "approaches",
  "approaches": [
    { "name": "Aerodynamic deck shaping",
      "description": "Give the deck a streamlined cross-section so the wind sheds past it without feeding the oscillation.",
      "children": ["c11", "c12"] },
    { "name": "Tuned mass dampers",
      "description": "Hang calibrated masses that swing out of phase with the deck and soak up its motion.",
      "children": ["c13"] },
    { "name": "Active control surfaces",
      "description": "Fit movable flaps that sense the motion and move to cancel the forces driving it.",
      "children": ["c14"] } ],
  "shared": ["c15"],
  "other": [],
  "other_choice": null }
```

**A choice over part of the page** — a goal in archaeology, "How old is the settlement
at the river bend, and how did people live there?" Three of its children date the site
by genuinely different routes — any one of them would answer *how old it is* — so they
are rivals, each standing on a single question; the rest of the page is about something
else and is not forced into the contest:

```
{ "rivals": true,
  "choice": "How to date the settlement",
  "kind": "approaches",
  "approaches": [
    { "name": "Radiocarbon dating",
      "description": "Date charcoal from the hearths by its remaining carbon-14.",
      "children": ["c1"] },
    { "name": "Luminescence dating",
      "description": "Date the fired pottery by the light its grains release when heated.",
      "children": ["c2"] },
    { "name": "Tree-ring dating",
      "description": "Date the timber posts by matching their growth rings to a dated sequence.",
      "children": ["c3"] } ],
  "shared": ["c4"],
  "other": ["c5", "c6"],
  "other_choice": null }
```

Here `c4` asks how the site's soil layers were disturbed — it bears on every dating
route, so it is `shared`; `c5` and `c6` ask about diet and trade, a different side of
the goal, so they are `other`.

**Only parts** — a goal in public health, "What determines whether a vaccination
campaign curbs an outbreak?" Its children — how well one dose protects a person, how
long that protection lasts, and how much of the population is reached — are different
*necessary parts*: answering any one fully still leaves the others needed. There is no
choice between them:

```
{ "rivals": false,
  "why": "Each child covers a different necessary part of the same campaign — per-dose protection, how long it lasts, and population reach — so answering one fully still leaves the others needed." }
```

**Positions** — when the rivals are rival *claims about the past* that cannot both be
true, set `kind` to `positions` and make each `name` the claim itself. A goal in
geology, "What drained the Mediterranean before the Zanclean flood?", might hold two
positions: "The basin dried out almost completely" and "The basin stayed largely
filled".

## Earlier approaches on this question

If this goal was examined before, its earlier approaches are listed here with their
ids. Return the **same `id`** for an approach that is still essentially the same one,
so its colour in the reader's map is kept. Give no `id` to an approach that is new.

"""
{{EARLIER}}
"""

## The goal and its children

"""
{{CONTEXT}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code fences.
Either:

```
{ "rivals": true,
  "choice": "<the one thing the rivals compete for>",
  "kind": "approaches",
  "approaches": [ { "name": "<name>", "description": "<one sentence>", "children": ["c7"] } ],
  "shared": ["c8"],
  "other": [],
  "other_choice": null }
```

or:

```
{ "rivals": false, "why": "<one sentence on why there is no real choice here>" }
```
