---
prompt_version: 0.3
stage: review
framework: Closed Question Extraction Framework
---

# Self-review — judge proposed additions to the graph

You are an independent reviewer. Another model proposed one or more additions to a
question graph. You do **not** see its reasoning. Each proposal is one of two
kinds (stated as `proposal kind` in its block):

- a **goal** — a new open (goal) question proposed to hold one or more closed
  questions a paper answers;
- a **gap** — a question a paper states as still unanswered, proposed as a gap
  question under an existing goal.

Judge each proposal against the tests that apply to its kind, and accept or reject
it with a one-sentence reason.

Be willing to reject. Readers' attention is the scarce resource: an addition earns
its place only if it exposes something the graph did not already show.

## Decision tests (SPEC.md "Decision tests")

Apply each test that applies to the proposal's kind, and mark it pass or fail:

- **Fit** (goals and gaps) — answering questions under the proposal would advance
  its parent's goal.
- **Gap gain** (goals) — the proposal makes at least one gap visible that was
  **not** visible from the parent's existing children.
- **Meaningfulness** (goals and gaps) — a researcher in the field would find it a
  worthwhile goal to pursue, not a relabeling of something already in the graph.
- **Novelty** (goals and gaps) — the graph does not already state or answer this
  in the same terms. For a gap, reject a follow-up that only concerns the paper's
  own implementation (a hyperparameter, a larger calibration set).
- **Actionability** (gaps) — a research project *outside the paper's own team*
  could plausibly take it up, either directly (as a future closed question) or by
  decomposing it further.
- **Shape** (goals) — judge the proposal **against what happens without it**. The
  context gives the parent's depth, the run's fan-out band and its `max_depth`. A
  goal proposed to hold a question that would **otherwise go under the same parent**
  does **not** fail the shape test just because that parent is already over the
  fan-out band — the parent is over-full either way, so judge the goal on whether
  it exposes a gap. Fail shape only when the proposal pushes a branch past
  `max_depth`, or adds a level that exposes no gap.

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
