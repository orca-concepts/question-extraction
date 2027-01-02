---
prompt_version: 0.2
stage: later-work
framework: Closed Question Extraction Framework
---

# Would the later answer change how a reader takes the earlier one?

Each item below holds two answers from two papers: an **EARLIER** one and a **LATER**
one, each with its question. Their order comes from the papers' dates and is right.
With them stands a **proposal**: a sentence, written at a first look, on how the later
answer bears on the earlier one.

A reader is looking at an EARLIER answer. Would the LATER answer change how they take
it? Show the link only if **all four** are true.

1. **Same thing.** Both are about the same object and the same claim. A shared topic is
   not enough. Another model, kind of data or measure is fine only when the same claim
   is at stake.
2. **It changes something.** The later answer explains the earlier one, limits it,
   removes a premise, or finds the opposite elsewhere. You can say in words what a
   reader should now think differently. It is not enough that the later result **fits**
   the earlier one, is **one more example** of it, or comes from a kind of system that
   the earlier answer makes no claim about.
3. **The two answers show it.** Use nothing else you know about these papers.
4. **Worth a click.** Somebody who cites the earlier result would want to know.

**Most proposals do not pass: of about 170 that were read at one time, about one in six did.
When you are not sure, do not show it.** Typical failures:

- **Too far apart.** Dictionary features help classify photos, but not stock prices:
  "transfer across domains differs".
- **Something else was tested.** Features of a network that plays a board game have causal
  effects, "so the earlier failures in language models may be specific to them".
- **Only fits it.** "… which fits the earlier proof"; "… a concrete case of the bottleneck
  that the earlier survey names".
- **A guess that suits every earlier test.** "… so the earlier recovery may depend on how
  well-conditioned the features were", said of any test on synthetic data. A "may" needs a
  reason in the earlier answer itself.
- **Says nothing concrete.** "… complicates the earlier claim"; "… bears on how it
  should be read".
- **Not written for readers.** "A predicts … whereas B finds …"; "c38 finds …".
- **Says more than the answers.** It calls the earlier test "single-layer", which the
  answer does not say.
- **Earlier and later swapped.** "The earlier paper finds attribution patching poor",
  said of the later one.

## If it passes: `text`

Write `text` for that reader: **one or two sentences, 40 to 240 characters.**

- Start with what the later work found, then what that means for the earlier answer.
- Name the limits that the answer names ("in toy models", "in one case study").
- Say "may" only when the link itself is a guess.
- Plain words, no praise, no "sheds light on", "complicates" or "bears on".
- Never call a paper "A" or "B", and never write an id or a `ref`. Say "the later
  result", "the earlier count", or name what was tested.
- Every number must stand in one of the two answers.
- Never use the words *goal*, *sub-goal*, *fan-out* or *flat list*. The words *node*,
  *child*, *parent*, *branch*, *note*, *aspect*, *band*, *depth* and *graph* are allowed
  only when these questions or answers use them as terms of the field.

Two good ones:

- "The later systematic inspection finds only about 15% of experts clearly monosemantic,
  with most polysemantic, which narrows the earlier qualitative impression that experts
  specialize in single concepts."
- "The later result shows fraction of variance explained can badly understate content
  error when a dominant principal component is reconstructed well, which changes how the
  earlier 31% versus 99.7% variance figures should be read."

## If it does not pass: `why`

Say in one plain sentence which of the four is not true, and why.

## Items

"""
{{ITEMS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code fences.
Give exactly one reading per `ref`.

```
{
  "readings": [
    { "ref": "REL1", "show": true, "text": "<one or two sentences for the reader>" },
    { "ref": "REL2", "show": false, "why": "<one sentence>" }
  ]
}
```
