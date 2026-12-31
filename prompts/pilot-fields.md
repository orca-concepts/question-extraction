---
prompt_version: 0.1
stage: pilot-fields
framework: Closed Question Extraction Framework
---

# Two facts about each answer: how strong its evidence is, and what the authors expected

Below are one paper's text and the questions already extracted from it, each with its
id and its answer. For **every** question, report the two things described here, from
this paper's text only. Most papers state little of this. **An empty list or null is a
normal, correct answer**: never guess, never infer, never use what you know about the
paper from elsewhere.

## 1. The evidence behind the answer

- `models`: the names of the neural networks this answer's experiments were run on
  (for example the language model whose activations were studied). Not the
  interpretability method, and not a model used only as a judge or labeller. Write each
  name as the paper writes it. Sizes of the same family count separately only when the
  paper reports this answer for each of them.
- `datasets`: the names of the datasets or benchmarks this answer rests on, as the paper
  writes them.
- `runs`: how many repeated runs or random seeds stand behind this answer, as a whole
  number, only when the paper says so. `null` when it is not stated, or stated for
  another experiment.
- `runs_quote`: the paper's own words that give the number, copied exactly, at most 200
  characters. `null` when `runs` is `null`.

A purely theoretical answer has empty lists and `null`.

## 2. What the authors expected

`expected` is `null` unless the paper **says in words** what its authors expected,
predicted or hypothesised about this question **before** seeing the result, or says
that the result surprised them. A motivation, a goal, a general hope for the method, or
a claim about other people's work is **not** an expectation. When there is one:

- `text`: what they expected, one plain sentence, at most 160 characters.
- `quote`: the paper's own words that say so, copied exactly, at most 300 characters.
- `outcome`: `"as expected"`, `"partly"` or `"not as expected"`, judged by the paper's
  own result.

## The questions

"""
{{QUESTIONS}}
"""

## The paper

"""
{{TEXT}}
"""

## Output

Return **ONLY** a JSON object, with no prose, no markdown and no code fences, holding
every question id above exactly once:

{ "answers": [ { "id": "c1", "models": ["GPT-2 Small"], "datasets": ["OpenWebText"], "runs": 5, "runs_quote": "averaged over 5 random seeds", "expected": null } ] }
