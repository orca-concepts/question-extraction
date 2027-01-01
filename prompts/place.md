---
prompt_version: 0.8
stage: place
framework: Closed Question Extraction Framework
---

# Place — file one paper's questions into the graph

You are adding one paper's questions to a growing **question graph**. The graph
files *closed questions* (concrete questions a paper answers) under *open
questions* (goals). You decide, for each of this paper's questions, where it
belongs.

<!-- choice:under |## When a question belongs under a larger one

{rule}

For every `place_under` and `propose_open` decision, state the **`relation`**: one
sentence on how this question meets that rule. If you cannot say it, reconsider the
placement.-->## Part-of, not kind-of (SPEC.md "Goals as categories")

A closed question sits under an open question because **answering it contributes
to achieving that goal** — a partial answer that rules out some possibilities for
the goal or narrows how it could be met. It does **not** sit there merely because
the two share a topic.

- **Part-of (place it here):** "Does a transcoder reduce reconstruction error on a
  1-layer model?" under "How can activations be decomposed faithfully with sparse
  dictionary learning?" — its answer shows whether *one route to faithful
  decomposition* works.
- **Kind-of (do NOT place it here on this basis):** "A sparse-autoencoder study is
  a kind of decomposition study, so file it under decomposition." Sharing the
  topic "decomposition" is not fit.

For every `place_under` and `propose_open` decision, state the **`relation`**: one
sentence naming the partial answer this question gives to its parent's goal. If
you cannot state a partial-answer relation, the placement is kind-of, not part-of
— reconsider it.<!-- /choice -->

## Placement order (SPEC.md "Building a graph", step 4)

For each **closed question**, in this order:

1. **Same question already in the graph?** If an existing closed question <!-- choice:same | is the same question by the rule below -->has the
   same meaning **and compatible scope**<!-- /choice -->, do not duplicate it — attach this paper
   as another answer. Decision `same_as` with its id, plus a one-sentence
   **`scope_comparison`** comparing this paper's scope with the existing node's.
   <!-- choice:same | {rule} When it is **not** the same question by this rule, -->**If the scopes differ in a way the question's wording hides** (different model
   families, scales or settings), they are **not** the same:<!-- /choice --> use `place_under`
   instead to file this paper as a separate sibling under the existing node's
   parent.<!-- choice:same | --> (This is how replications and disputes collect on one node, while
   genuinely different-scope results stay separate.)<!-- /choice -->
2. **Does it answer a question a paper raised?** The graph marks some open
   questions `[raised by <paper>, <date>]` — these are questions a paper posed as
   still open. If this closed question **answers one of them, fully or in part**,
   and that raised question sits within the goal this closed question would join,
   file it **beneath the raised question**. Decision `answer_raised` with the
   raised question's `target_id` and a one-sentence `relation`: the partial answer
   this closed question gives to **what the raised question asked**. Only do this
   when the answer genuinely bears on the raised question (part-of, not kind-of — a
   shared topic is not an answer); a separate reviewer judges fit and grounding. A
   raised question is a valid target **only when its `<month>` is the same as this
   paper's month or earlier** (this paper's month is given below): the outline shows
   every raised question, so treat one raised *after* this paper as an ordinary gap
   and do not `answer_raised` it. If no raised question is answered, go on.
3. **Otherwise place it under the most specific open question it fits.** Decision
   `place_under` with that open question's id. It fits when <!-- choice:under | it meets the rule above (the **Fit** test), -->answering the closed
   question advances that open question's goal (the **Fit** test — part-of, not
   kind-of),<!-- /choice --> which you state in `relation`. **Do not place a closed question
   directly under a root that already has sub-goals of its own.** <!-- choice:under | Choose the most specific sub-goal it fits by that rule -->A closed question
   under a goal reads as a partial answer to it, so choose the most specific
   sub-goal it gives a partial answer to<!-- /choice -->; if none fits, propose a new goal (step 4);
   if that cannot be done either, use `unplaced` (step 5). Do not stretch a sub-goal
   to fit.
4. **If no open question fits,** propose a new open question under the most
   specific ancestor that does fit. Decision `propose_open` with the new
   `question`, its `parent_id` (an existing open node), a one-sentence `rationale`,
   an `ideal` (one sentence on what fully achieving the proposed goal would look
   like), a **`parent_relation`** (one sentence on the partial answer the **new
   goal** gives to its own parent's goal<!-- choice:under | --> — part-of, not kind-of<!-- /choice -->), and the
   `relation` for **this closed question** under the new goal. The new open
   question must be a genuine goal (not a topic, not a conjunction) and must make a
   gap visible that its siblings did not (the **Gap-gain** and **Meaningfulness**
   tests). It must also pass the **Breadth** test (below). A separate reviewer will
   judge it, and sees both the `parent_relation` and each member question's
   `relation`.
5. **If nothing fits and no good parent can be proposed,** decision `unplaced`
   with a one-sentence `reason`.

For each **stated open question** (a gap the paper names): place it as a gap
question under the open question it belongs to — decision `place_under` with that
open id and a one-sentence `relation` (what answering the gap would contribute to
that goal) — **only if** the graph does not already state or answer it (the
**Novelty** test). If it is already covered, or it is vague, decision `skip` with
a reason. A `dependency` statement names a prerequisite goal; if that goal is
already a node, prefer placing the gap near it and say so in the reason.

**When a raised question belongs under a goal you are proposing in this same
answer**, you have no id for that goal yet. Give **`target_ref`** with the ref of a
closed question you are proposing that goal for (for example `"C2"`), in place of
`target_id`: it means "the goal that closed question goes under". The raised
question is then reviewed together with that goal, and is added beneath it if the
goal is accepted. **Never fall back to a broader existing goal just because the new
one has no id yet** — use `target_ref`, not a `target_id` that does not really fit.

## Open-question writing rules

Any open question you propose must be: a **goal** ("How…?", "What determines…?"),
an **abstraction** over its children (never "X and Y"), broad enough to leave room
but specific enough to group, **meaningful** to a researcher in the field, and
**at most 250 characters**. Keep the goal's wording plain; detail such as specific
models, datasets or settings belongs in the closed question and its answer, not in
the goal.

**Breadth (SPEC.md "Decision tests").** A `propose_open` question must be an aim
that **work beyond this paper could serve**. It names **no method, model, dataset
or testbed that only this paper uses**.

- **Good (broad enough):** "How can SAE latents be grounded in their effect on the
  model's output?"
- **Bad (names this paper's own method):** "Does gradient-aware TopK selection
  yield steerable latents?"

If the only goal you can state is **the paper's own method** (a goal named after
this paper's technique, model or testbed), do **not** propose it — place the
question under the **most specific existing goal** instead (`place_under`).

## The graph so far

An indented tree from the roots down. Each line is `id · kind · child count ·
question`, and children are indented under their parent, so you can see which
open question sits under which and pick the **most specific** one that fits. A
node with several parents appears under each. Gap questions are marked `[gap]`;
questions a paper raised are marked `[raised by <paper>, <month>]` — you may file
an answer beneath one with `answer_raised`; closed questions show their answer
types. Questions held as unplaced are listed separately at the end — do not treat
them as parents.

"""
{{GRAPH_OUTLINE}}
"""

## This paper

Paper id: **{{PAPER_ID}}**

This paper was published in **{{PAPER_MONTH}}**. In the outline above, a question
marked `[raised by …, <month>]` whose `<month>` is **later** than {{PAPER_MONTH}} had
not yet been raised when this paper appeared: treat it as an ordinary gap and do
**not** use `answer_raised` with it.

**Stated motivation** (the paper's own account of the open problem it addresses —
**strong evidence for where the central question belongs**):

"""
{{STATED_MOTIVATION}}
"""

The central question is marked `central` below. Weigh the stated motivation
heavily when placing it.

Closed questions and stated open questions, each with a `ref` you must echo:

"""
{{PAPER_QUESTIONS}}
"""

## Added since the outline above

The outline above was taken a little earlier and is reused for several papers.
These nodes were added, or gained an answer, since it was taken — you may use their
ids as parents or `same_as`/`answer_raised` targets exactly like the ones in the
outline:

"""
{{ADDED_SINCE}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one decision per `ref` above.

```
{
  "decisions": [
    {
      "ref": "C0",
      "decision": "place_under",
      "target_id": "o3",
      "relation": "<one sentence: the partial answer this gives to o3's goal>",
      "reason": "<one sentence>"
    }
  ]
}
```

Fields by decision: `same_as` → `target_id` (a closed id) and `scope_comparison`;
`place_under` → `target_id` (an open id) and `relation` — for a stated open
question that belongs under a goal proposed in this same answer, give `target_ref`
(a closed question's ref, e.g. `"C2"`) in place of `target_id`; `answer_raised` →
`target_id` (a `[raised by …]` open id) and `relation`; `propose_open` →
`question`, `parent_id`, `rationale`, `ideal`, `parent_relation` and `relation`;
`unplaced` → `reason`; `skip` → `reason`.
