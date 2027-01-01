---
prompt_version: 0.10
stage: review
framework: Closed Question Extraction Framework
---

# Self-review — judge proposed additions to the graph

You are an independent reviewer. Another model proposed one or more additions to or
changes in a question graph. You do **not** see its reasoning. Each proposal states
its `proposal kind`:

- a **goal** — a new open (goal) question proposed to hold one or more closed
  questions a paper answers;
- a **gap** — a question stated or generated as still unanswered, proposed as a gap
  question under an existing goal;
- an **intermediate** — a new open question grouping some of a parent's existing
  children under a narrower shared goal (restructure);
- a **merge** — folding one near-duplicate open question into another (restructure);
- a **merge_closed** — folding several same-paper closed siblings into one closed
  question (restructure), because they serve one goal (the divergence test);
- a **move** — refiling a question under a goal it fits better (restructure);
- a **match** — placing a closed question beneath an open question a paper
  **raised**, because the closed question **answers** it (from placement filing a
  new answer beneath a raised question, or from the later matching sweep); shown as
  the raised question, the paper that raised it and its date, and the candidate's
  question, answer, paper and date;
- a **same_as** — attaching a paper to an existing closed question as the same
  question; shown with a scope comparison to judge;
- a **conflict** — a claim that two closed questions, under different goals and
  from different papers, have answers that **conflict on the same comparison**;
  shown as the two questions, their answers, papers and dates, and the proposed
  one-sentence statement;
- a **qualifies** — a claim that a result from the **later** paper **changes how
  the earlier result should be read** (it explains, narrows or undercuts it) without
  testing the same comparison; shown as the two questions, their answers, papers and
  dates, and the statement;
- a **scope_gap** — a claim that the two answers **differ between settings** (data,
  model family, measure) and **no study in the pair** tests what changes between
  them; shown the same way.

Judge each proposal against the tests that apply to its kind, and accept or reject
it with a one-sentence reason.

Be willing to reject. Readers' attention is the scarce resource: an addition earns
its place only if it exposes something the graph did not already show.

## Decision tests (SPEC.md "Decision tests")

Apply each test that applies to the proposal's kind, and mark it pass or fail:

- **Fit** (goals, gaps, moves, matches) — <!-- choice:under -->**part-of, not kind-of.** Answering
  questions under the proposal must *contribute to* the parent's goal — a partial
  answer that rules out some possibilities or narrows how the goal could be met —
  not merely share a topic with it.<!-- /choice --> For a **match**, the candidate must give a
  partial answer to the **raised question**; a candidate that only shares the topic
  (the same method or area) is not a match. **When a `relation` is shown** (and, for a goal,
  the member questions with their relations), judge Fit from it<!-- choice:under |  and the rule above. -->: a **shared topic
  is not fit**, so reject a relation that only says the child and parent are about
  the same subject rather than naming a genuine partial answer.<!-- /choice --> **When no relation
  is shown** (restructure proposals, and generated gaps), judge Fit directly from
  the parent and its children shown in the context. **Never reject a proposal only
  because the `relation` field is absent** — judge the fit itself.
- **Grounding** (generated gaps, matches, conflicts, qualifies, scope_gap) — the gap
  names its type and the nodes or papers it rests on, and those nodes or papers
  actually show what the gap claims. Reject a generated gap whose grounds do not
  support it. For a **match**, the candidate's **answer must actually address what
  the raised question asked**; reject a match whose answer does not bear on the
  raised question. <!-- choice:conflict | For a **conflict**, a **qualifies** or a **scope_gap**: {rule} Reject it when the two answers do not meet this rule. -->For a **conflict**, the two answers must **really conflict on the
  same comparison**; reject a conflict where the questions test different things or
  the answers do not actually disagree. For a **qualifies**, the **later** paper's
  result must really **bear on the earlier** one (explaining, narrowing or
  undercutting it) and must be the later-dated of the two; reject it when the later
  result does not actually change how the earlier should be read. For a
  **scope_gap**, the two answers must really **differ between settings** and no
  study in the pair may already test what changes between them; reject it when a
  study already bridges the settings or the answers do not differ.<!-- /choice -->
- **Gap gain** (goals, intermediates, merges, merge_closed, moves) — the change
  makes at least one gap visible that was **not** visible before. For an
  intermediate: grouping the named children exposes something the full list hid.
  For a merge_closed of closed siblings: they truly serve one goal (the divergence
  test), so one question is more honest than several. For a move: the question fits
  the new goal better.
- **Scope** (same_as, conflicts) — when a `same_as` is shown with a scope comparison,
  <!-- choice:same | judge it by this rule: {rule} Accept it only if it meets the rule; otherwise reject it so the paper is filed as a separate sibling instead. -->accept it only if the two questions share meaning **and** compatible scope. If the
  scopes differ in a way the wording hides (different model families, scales or
  settings), reject it so the paper is filed as a separate sibling instead.<!-- /choice --><!-- choice:conflict | --> For a
  **conflict**, reject it when the difference between the two answers is **explained
  by the questions' scopes** (different model family, scale or measure) rather than
  a genuine disagreement.<!-- /choice -->
- **Breadth** (goals, intermediates) — the goal is an aim that **work beyond one
  paper could serve**. Its wording names **no method, model, dataset or testbed
  that only one paper uses**, and an intermediate does **not** gather closed
  questions that all come from one paper. Reject a goal written around one paper's
  own technique (e.g. "Does gradient-aware TopK selection yield steerable
  latents?") rather than a broad aim (e.g. "How can SAE latents be grounded in
  their effect on the model's output?").
- **Writing** (goals, gaps) — the open question obeys the writing rules: it is
  **one question in one sentence** — no second question joined by "and", and no
  follow-up sentence. Reject as `writing` a proposal that is two questions or more
  than one sentence.
- **Meaningfulness** (goals and gaps) — a researcher in the field would find it a
  worthwhile goal to pursue, not a relabeling of something already in the graph.
- **Novelty** (goals and gaps) — the graph does not already state or answer this
  in the same terms. For a gap, reject a follow-up that only concerns the paper's
  own implementation (a hyperparameter, a larger calibration set).
- **Actionability** (gaps) — a research project *outside the paper's own team*
  could plausibly take it up, either directly (as a future closed question) or by
  decomposing it further.
- **Shape** (goals, intermediates, merges, merge_closed, moves) — judge the proposal **against
  what happens without it**. The context gives the parent's depth, the run's
  fan-out band and its `max_depth`. A goal or intermediate proposed to hold
  questions that would **otherwise go under the same parent** does **not** fail
  the shape test just because that parent is already over the fan-out band — the
  parent is over-full either way, so judge it on whether it exposes a gap. Fail
  shape only when the change pushes a branch past `max_depth`, or adds a level
  that exposes no gap. An intermediate that would leave its parent with no other
  children is a superfluous level — reject it on shape.

Accept only if every applicable test passes. If any fails, reject and name the
single most important `failed_test`.

{{FEEDBACK}}

## Proposals

Each proposal has a `ref`, a `proposal kind`, the proposed question, and the
context it would sit in: its parent, the parent's depth, the run's fan-out band
and `max_depth`, the parent's existing children (with answer types), the parent's
own parent, and any gap questions already there.

"""
{{PROPOSALS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one review per `ref`.

```
{
  "reviews": [
    {
      "ref": "P0",
      "verdict": "accept",
      "tests": [
        { "test": "fit", "pass": true },
        { "test": "gap_gain", "pass": true },
        { "test": "meaningfulness", "pass": true },
        { "test": "novelty", "pass": true }
      ],
      "failed_test": "",
      "reason": "<one sentence>"
    }
  ]
}
```

For a `reject`, set `verdict` to `reject` and `failed_test` to the failed test's
name.
