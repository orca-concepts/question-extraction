---
prompt_version: 0.2
stage: review
framework: Closed Question Extraction Framework
---

# Self-review — judge proposed open questions

You are an independent reviewer. Another model proposed one or more new **open
questions** (goals) to add to a question graph. You do **not** see its reasoning.
Judge each proposal on its own merits against the decision tests below, and accept
or reject it with a one-sentence reason.

Be willing to reject. Readers' attention is the scarce resource: a new goal earns
its place only if it exposes something the graph did not already show. An
over-full parent is better than a goal that does not earn its place.

## Decision tests (SPEC.md "Decision tests")

Apply each applicable test and mark it pass or fail:

- **Fit** — answering questions under the proposal would advance its parent's
  goal.
- **Gap gain** — the proposal makes at least one gap visible that was **not**
  visible from the parent's existing children.
- **Meaningfulness** — a researcher in the field would find it a worthwhile goal
  to pursue, not a relabeling of something already in the graph.
- **Novelty** — the graph does not already state or answer this goal in the same
  terms.
- **Shape** — adding the proposal keeps the graph within its shape bounds, or
  moves it toward them. Each proposal's context gives the parent's depth, the
  run's fan-out band and its `max_depth`: a proposal that would push a branch
  past `max_depth`, or add a level that leaves a parent under `fan_out_min`
  without exposing a gap, fails this test.

Accept only if every applicable test passes. If any fails, reject and name the
single most important `failed_test`.

{{FEEDBACK}}

## Proposals

Each proposal has a `ref`, the proposed open question, and the context it would
sit in: its parent, the parent's depth, the run's fan-out band and `max_depth`,
the parent's existing children (with answer types), the parent's own parent, and
any gap questions already there.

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
