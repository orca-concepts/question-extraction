# Evaluation set

This folder holds the reference answers the framework is scored against. The set
grows from feedback on published outputs, so the framework ships before any
evaluation set exists. Scoring scripts will come later; for now this folder only
defines how reference answers are recorded.

## Licence

The evaluation set is licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), the same licence as
`SPEC.md`. (The code and prompts elsewhere in the repository are MIT.)

## How reference answers are recorded

A reference answer is one reviewer's corrected list of the closed questions a
single paper answers. Reviewers are invited (through the GitHub issue template or
a feedback form) to confirm, correct or add questions for papers they know.

### Folder layout

One folder per paper, named by a filesystem-safe form of its DOI, under
`evaluation/references/`:

```
evaluation/
  README.md
  references/
    10.0000_fictional.qx.2026.001/
      author__jdoe.json
      editor__journal-x.json
```

- One file per reviewer, so a paper can hold several independent reference lists.
- The file name encodes the reviewer's relationship and a short handle:
  `<relationship>__<handle>.json`, where `<relationship>` is one of `author`,
  `editor` or `other`.

### File format

Each reference file is a JSON object:

```json
{
  "paper_doi": "10.0000/fictional.qx.2026.001",
  "reviewer": {
    "relationship": "author",
    "handle": "jdoe",
    "note": "optional free text, e.g. ORCID or role"
  },
  "supplied_date": "2026-12-05",
  "questions": [
    {
      "question": "Do moss mats lower midday rooftop surface temperature compared with bare membrane on flat commercial roofs in a temperate city?",
      "answer": "Yes; about 6.8 °C lower at midday over moss.",
      "answer_type": "direct",
      "evidence_anchor": "Results 3.1, Figure 2"
    }
  ]
}
```

- `reviewer.relationship` must be `author`, `editor` or `other`. Lists supplied by
  a paper's own authors carry the most weight, since authors know best what their
  work answers.
- `questions[]` uses the same question-level fields as a stage 1 record. It is the
  reviewer's corrected list: the questions they would say the paper answers.

## Metrics (scored later)

Reference lists will be compared with extractor output on precision, recall,
answer faithfulness, rule compliance, redundancy, and inter-reviewer agreement, as
described in `../SPEC.md` ("Evaluation"). The scoring scripts are a later
deliverable.
