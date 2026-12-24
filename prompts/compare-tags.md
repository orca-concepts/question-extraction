---
prompt_version: 0.1
stage: compare-tags
framework: Closed Question Extraction Framework
---

# Tag what each closed question compares

Each item below is a **closed question** a paper answers. Tag each one with **what
it compares**, so that two questions testing the same comparison can be found even
when they are worded differently (SPEC.md "Conflicts across branches"). You are not
judging the answers — only labelling what is being weighed.

For each question return:

- **`objects`** (1–4): the methods or objects the question compares or studies,
  each a **lowercase singular full name** with every abbreviation **expanded** —
  write "sparse autoencoder", not "SAE"; "mlp neuron", not "neuron in the MLP";
  "transcoder", not "TC". Use the field's standard name for the thing, not a label
  one paper coined. If the question studies one object rather than comparing two,
  list that one object.
- **`criteria`** (1–3): what the objects are judged on, chosen **only** from this
  fixed list (use `other` when none fits):

  - `interpretability or monosemanticity`
  - `reconstruction or fidelity`
  - `faithfulness to model computation`
  - `sparsity`
  - `downstream use (probing, steering, detection)`
  - `causal effect`
  - `feature splitting, absorption or composition`
  - `stability across seeds, layers or models`
  - `scaling and compute cost`
  - `generalization across settings or modalities`
  - `theory or optimization behavior`
  - `other`

## Closed questions

Each is shown as its `ref` and its question text.

"""
{{QUESTIONS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Give exactly one entry per `ref`.

```
{
  "tags": [
    {
      "ref": "Q0",
      "objects": ["transcoder", "sparse autoencoder"],
      "criteria": ["interpretability or monosemanticity"]
    }
  ]
}
```
