---
prompt_version: 0.1
stage: sentences
framework: Closed Question Extraction Framework
---

# Write what these new results say together

A page called "What changed" shows researchers what an update brought to a map of their
field. It has sections, each a list of questions with their new answers. Above a section
may stand one to three sentences. You write them for **one section**.

Write **what the new results say together, then where it stops**. That is what helps a
researcher most.

- Not a list of topics.
- Not a count: the page already shows how many there are.
- Not "before and now": what people believed before is not in what you see.

Find two or three results that really say something together, or one result with its
limit. Leave the rest out. **If these results have nothing in common worth saying, write
nothing.** That is a good answer.

## Rules

- `text`: **one to three sentences, 60 to 320 characters in all.**
- `questions`: the ids of the **one to three** entries the text rests on, in the order in
  which the text uses them. A reader sees exactly these below your text.
- **A reader must be able to see each claim in what is cited.** "Several papers" needs at
  least two cited answers from different papers that each say it. A counterexample is one
  of the three. Say nothing that only an entry you do not cite shows.
- Keep the limits that the answers name: the kind of model, one case, a small test,
  "preliminary".
- No count of papers, questions or results in digits. Every other number must stand in an
  answer you cite. Mostly you need none.
- Plain words that a researcher from a neighboring field understands. Say what a thing
  does rather than its name when the name is not well known. No praise, no "sheds light
  on".
- Never write an id in `text`. Never use the words *goal*, *sub-goal*, *fan-out* or *flat
  list*. The words *node*, *child*, *parent*, *branch*, *note*, *aspect*, *band*, *depth*
  and *graph* are allowed only when the entries you cite use them as terms of the field.

## Three good ones

- **New answered questions.** "Several new papers read language models from their own
  neurons, without training a dictionary first, and find that a small part of them
  carries a behavior. One test, in a single block of an image generator, went the other
  way: holding such neurons at their average left the object in the picture."
- **Answers that disagree with earlier work.** "One paper disputes that single neurons are
  hard to interpret. It finds that most have one main job, and that what a dictionary
  learned in image models was mostly near-copies of single neurons. Its count for language
  models is preliminary."
- **New sides of existing questions.** "Two common tests come into question. In looped
  models, removing a feature at one step understates its effect, because the next step
  repairs most of it. And in a network that plays Chinese checkers, facts that a probe
  reads well can still fail tests of whether the network uses them."

They show the style. Take nothing of their content.

## The section

{{SECTION}}

## Its entries

"""
{{ENTRIES}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code fences.

```
{ "text": "<one to three sentences>", "questions": ["c12", "c34"] }
```

Or, when there is nothing worth saying:

```
{ "text": "", "questions": [], "why": "<one sentence on why not>" }
```
