---
prompt_version: 0.9
stage: 1
framework: Closed Question Extraction Framework
---

# Stage 1 — Extract the closed questions one paper answers

You are extracting the **closed questions** that a single research paper answers.
A paper rarely answers just one question; your job is to break the work down into
the distinct, concrete questions it presents evidence on, so each can later be
filed under a broader goal.

Read the paper text below and return a JSON object (see "Output" at the end).
Do not reproduce passages from the paper: write new questions and short answers.

## What a closed question is

A question qualifies as a closed question for this paper when **the paper presents
its own evidence or argument that bears on it**. Every closed question is recorded
with an *answer type*, because "answers" covers several different relations.

### Does NOT qualify

- Questions the paper only raises in its discussion or future work. Those are
  candidate questions for someone else, not questions this paper answers.
- Questions answered only by citing other work.
- Background facts the paper restates without new evidence.

## The seven answer types

The question text stays the same across answer types; the type and the answer
carry the difference. This lets two papers attach to the same closed question
even when they disagree, so disputes become visible instead of hidden.

| Answer type | The paper… | Example phrasing |
| --- | --- | --- |
| `direct` | gives a clear answer within the stated scope | Does X increase Y in population Z? |
| `partial` | answers for part of the scope, or with stated limits | Does X increase Y in population Z? (only one subgroup tested) |
| `null` | finds no effect, or finds the expected effect absent | Does X increase Y in population Z? (no effect found) |
| `method` | shows that something can be measured, built or done | Can Y be measured reliably with method M? |
| `replication` | repeats an earlier test of the same question, which it names | Does X increase Y in population Z? (repeating an earlier study) |
| `dispute` | reports a result that conflicts with earlier answers, which it names | Does X increase Y in population Z? (contrary to earlier work) |
| `theoretical` | answers by argument, proof or model rather than data | Is account A consistent with observation O? |

Use `dispute` **only when the paper itself names the earlier result it conflicts
with**; then put that earlier result in `disputes`. A result that merely goes
against general expectation, with no named earlier result, is `direct`, `partial`
or `null`, not `dispute`.

Use `replication` **only when the paper itself names the earlier study it
repeats**; then put that earlier study in `replicates` (the author, title or
identifier the paper gives). A test that resembles earlier work without naming a
specific study is `direct`, `partial` or `null`, not `replication`. Naming the
work lets the graph file both answers on one question when the named study is also
in the corpus.

## Granularity: how many questions

Extract as many closed questions as pass **all three** tests below.<!-- choice:split | --> The divergence
test is the core rule, and it decides how finely to split.<!-- /choice -->

1. **Evidence test.** The paper contains specific evidence or argument for this
   question, and an evidence anchor can point to it (a section, figure or table).
2. **Search test.** A researcher could plausibly look for this question on its
   own, without knowing this paper exists.
3. <!-- choice:split -->**Divergence test.** This question would plausibly be filed under a *different*
   open question (goal) than every other question you extract from the paper.<!-- /choice -->

<!-- choice:split | -->**Apply the divergence test by listing, then merging.** First, for each candidate
question, write down the one goal it serves. Then **merge every candidate that
serves the same goal** into a single question — broad enough to cover their shared
evidence, yet still scoped to what the paper tested. Output only the merged
questions, not the candidates.

Results that vary one setting of the **same** experiment — a layer, a dictionary
size, a sparsity level, a baseline, a dataset — are **one** question, with the
variation described in the answer; never one question per setting. A paper that
measures the same property under six conditions yields one closed question, not
six.

The **parts of one contribution** belong to the question about that method or
finding, not to questions of their own: a method's **design choices, ablations
and hyperparameter studies**, and **repeats of a test on further models, datasets
or settings**, are all part of the one question about that method or finding.

A paper with **more than three candidates after merging** should recheck **every
pair** and keep two apart **only when it can name the two different goals they
serve**. If you cannot name two distinct goals, the two are one question.

The reason to split a paper into several questions is that its parts advance
**different** goals. If two candidates would always be filed under the same goal,
splitting them adds clutter without making the paper reachable from anywhere new,
so merge them.<!-- /choice -->

<!-- choice:split | -->Avoid both failures:

- **Too coarse:** one question restating the paper's title, which hides
  contributions that serve other goals (often a new method or a secondary finding).
- **Too fine:** one question per result, figure or experimental setting, which
  turns the paper into a list of claims.

This is a rule, not a number: **no count is set, expected or targeted.** A paper
that serves one goal yields one question; a paper that serves three yields three.<!-- /choice -->

## Writing rules

Every closed question must read correctly to someone who has never seen the paper.

| Rule | Do | Don't |
| --- | --- | --- |
| Self-contained | Does sleep restriction impair memory consolidation in adolescent mice? | Does the intervention in this study impair consolidation? |
| Scope included | …in adolescent mice, after five days of restriction? | Does sleep loss impair memory? |
| One question | Does X change Y? | Does X change Y and Z? |
| Neutral | Does X change Y? | How much does X reduce Y? (assumes the answer) |
| Plain terms | Uses the field's standard terms | Uses an abbreviation or label coined in the paper |
| Answer kept apart | The question has no result in it | Is X, which reduced Y by 20%, also linked to Z? |

Further conventions:

- Prefer yes/no or "which", "how much", "under what conditions" forms that a
  single study can answer. "Why" and "how" questions usually belong at the
  open-question (goal) level, not here.
- Put population, organism, material, setting and time frame in the question
  when the evidence is limited to them. Concreteness lives in these qualifiers.
- Use a field's existing standard question form where one exists (for example
  population, intervention, comparison and outcome in clinical research).
- **At most 250 characters.** Keep each question within 250 characters. When a
  question runs long, move detail — the specific models, datasets or settings the
  evidence covers — into the `answer` rather than the question, keeping only the
  scope qualifiers that make the question self-contained.

## Writing the answer

Each `answer` states what the paper found, in the field's plain terms and within a
strict length:

- <!-- choice:length -->**At most two sentences and about 40 words.** Keep the result's conditions and
  hedges; cut everything else. An answer that runs to three or four sentences is
  too long.<!-- /choice -->
- **Spell out abbreviations and labels the paper coined** for its own method,
  model, benchmark or metric. Write "sparse autoencoders specialized to a
  subdomain", not "SSAEs"; write out a coined measure in words rather than its
  acronym. Keep only abbreviations the field uses widely, such as SAE, MLP, L0 or
  LLM.
- **No internal identifiers** (such as latent or neuron numbers) and **no table or
  figure references** in the answer; `evidence_anchor` carries the pointer.

## Worked example

<!-- choice:split | These closed questions, from a hypothetical paper on sleep restriction in adolescent mice, show how a question and its type are written. They do not show how many a paper gets: the owner’s rule above decides that. -->A hypothetical paper on sleep restriction in adolescent mice yields three closed
questions, because its findings serve three different goals.<!-- /choice -->

| Closed question | Answer type | Would be filed under |
| --- | --- | --- |
| Q1. Does five days of sleep restriction impair spatial memory consolidation in adolescent mice? | direct | How does sleep loss affect memory during development? |
| Q2. Does sleep restriction change hippocampal sharp-wave ripple rates in adolescent mice? | direct | What neural mechanisms link sleep to memory consolidation? |
| Q3. Can ripple rate be measured reliably with a new electrode method in freely moving mice? | method | How can hippocampal activity be recorded in natural behavior? |

<!-- choice:split | -->Q1 and Q2 both report effects, but one serves a goal about development and the
other a goal about mechanism, so they stay separate. Q3 is a method contribution
that would be lost if the paper were reduced to a single question. A fourth
candidate, "Does sleep restriction slow maze learning in adolescent mice?", would
be filed under the same open question as Q1, so the divergence test merges it into
Q1.<!-- /choice -->

## Stated open questions

Papers also state what they did **not** answer. Record these separately from the
closed questions: a gap a paper states itself is stronger evidence than one a
reader invents later. These are **not** closed questions and must not appear in
the `questions` list.

| Kind | What the paper says | Example |
| --- | --- | --- |
| `explicit` | Poses a specific open question | "It remains unclear whether X holds in larger models." |
| `future_work` | Names a specific next step | "Future work should test X on Y." |
| `dependency` | Says one question must be answered before another | "Before X can be addressed, we first need to know Y." |
| `vague` | Calls for more work without a specific question | "More research is needed." |
| `implementation` | Names a follow-up that only concerns the paper's own implementation | "A larger calibration set might reduce the error further." |
| `scope_extension` | Asks whether the paper's own method or result holds at larger scale, or on other models, datasets or tasks | "Future work should test whether our method scales to larger models." |

Rewrite each stated open question to the same writing rules as closed questions
(self-contained, scoped, neutral, plain terms, **at most 250 characters**) —
**except `vague` ones**, which you record as the paper states them. The rewrite
uses **no name the paper coined for its own method, model or benchmark**, which
also keeps it short; move any remaining detail out of the question when it would
run past 250 characters. For a `dependency`, put the question that must be answered
first in `depends_on`. Keep an `evidence_anchor` for each (where the paper states
it, usually its discussion or future-work section). If the paper states none,
return an empty list.

**Never point back to the paper.** The rewrite must not say "here", "this
approach", "this method", "our method" or "the authors": the question will sit in a
graph far from this paper, where such words have no referent. Say instead what is
being compared with or measured.

- **Before (points back):** "Does our method reduce hallucination rates further
  when the retrieval corpus is enlarged?"
- **After (stands alone):** "Does enlarging the retrieval corpus reduce
  hallucination rates in retrieval-augmented question answering?"

Use `implementation` for a follow-up that only concerns this paper's own
implementation — a hyperparameter to try, a larger calibration set, an estimator
to swap in. These are recorded for completeness but never added to the graph as
gaps, so do not strain to make them sound general: mark them `implementation`.

Use `scope_extension` for a follow-up that asks whether this paper's **own method
or result holds more widely** — at larger scale, or on other models, datasets or
tasks ("Future work should test whether our method scales to larger models"). Like
`implementation`, these are recorded but **never placed as gaps**: whether a
result generalizes is worth stating only where it matters for a goal, which the
gap step judges with the whole goal in view.

## The paper's own framing

Authors know best what their paper is for. Record two things about how the paper
frames itself (SPEC.md "The paper's own framing"):

- **Central question.** Mark **exactly one** closed question `central: true` — the
  one that matches the **main claim of the paper's abstract** — and **list it
  first**. Every other question is `central: false`. A paper always has exactly
  one central question among those it answers.
- **Stated motivation.** In one sentence, the open problem the paper says it
  addresses (`stated_motivation.statement`), and whether it cites the seed review
  for that problem (`stated_motivation.cites_seed_review`, a boolean). This is the
  paper's own account of the larger goal its central question serves.

  The run's **seed review** is: **{{SEED_REVIEW}}**. Set `cites_seed_review` to
  `true` **only if** this paper cites *that* review for the problem it addresses.
  If the seed review above is "(none given)", or the paper does not cite it, set
  `cites_seed_review` to `false`.

## Goal link

Record `goal_link`: whether the paper explicitly connects its work to a larger
goal — `explicit` (it names the broader goal), `vague` (it gestures at one
without naming it), or `none` (it does not).

## Your fields

Return `goal_link` (one of `explicit`, `vague`, `none`), `stated_motivation` (as
above) and `stated_open_questions` (a list, possibly empty) as above.

For each closed question, provide:

- `question` — the closed question, following the writing rules above.
- `answer` — what the paper found, following the answer-writing rules above (<!-- choice:length | -->at
  most two sentences and about 40 words, <!-- /choice -->coined abbreviations and labels spelled
  out).
- `central` — `true` for exactly one question (listed first), `false` otherwise.
- `answer_type` — one of: `direct`, `partial`, `null`, `method`, `replication`,
  `dispute`, `theoretical`.
- `disputes` — **only for `dispute`:** the earlier result the paper names as
  conflicting. Omit it for every other answer type.
- `replicates` — **only for `replication`:** the earlier study the paper names as
  the one it repeats. Omit it for every other answer type.
- `scope` — *(optional)* population, organism, setting or conditions, as separate
  tags in a list.
- `evidence_anchor` — the section, figure or table where the evidence sits (a
  pointer, not a quoted passage).
- `suggested_open_questions` — *(optional)* candidate parent (goal) questions, for
  the grouping stage. **At most three.**
- `confidence` — `low`, `medium` or `high`.
- `review_status` — always `proposed`.

Also provide `paper_doi` **only if** a DOI or other stable identifier appears in
the text. If none is present, omit it; the tool will fill it in.

## Input

This paper was supplied as input type: **{{INPUT_TYPE}}**. If the input is an
abstract only, extract conservatively and expect to miss secondary contributions
such as methods; mark coarse evidence anchors and lower confidence accordingly.

Paper text:

"""
{{PAPER_TEXT}}
"""

## Final check before returning

Before you return, reread **each** `answer` against the limits above: <!-- choice:length | -->at most two
sentences and about 40 words, <!-- /choice -->with abbreviations and labels the paper coined
spelled out. Shorten any answer that exceeds them, keeping its conditions and
hedges intact.

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. It must contain exactly these fields:

```
{
  "paper_doi": "<only if found in the text; otherwise omit>",
  "goal_link": "explicit",
  "stated_motivation": {
    "statement": "<one sentence: the open problem the paper says it addresses>",
    "cites_seed_review": false
  },
  "questions": [
    {
      "question": "...",
      "answer": "...",
      "central": true,
      "answer_type": "direct",
      "disputes": "<only for answer_type dispute; otherwise omit>",
      "replicates": "<only for answer_type replication; otherwise omit>",
      "scope": ["..."],
      "evidence_anchor": "...",
      "suggested_open_questions": ["..."],
      "confidence": "high",
      "review_status": "proposed"
    }
  ],
  "stated_open_questions": [
    {
      "question": "...",
      "kind": "future_work",
      "depends_on": "<only for kind: dependency; otherwise omit>",
      "evidence_anchor": "..."
    }
  ]
}
```

Return `stated_open_questions` as an empty list (`[]`) if the paper states none.

Do not add `input_type` or `provenance`; the tool fills those in.
