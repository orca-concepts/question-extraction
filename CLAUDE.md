# Notes for Claude Code in this repo

- **`SPEC.md` is the source of truth.** It is licensed CC BY 4.0. Edit it **only
  on the developer's explicit instruction**, never as part of ordinary work; if
  you find a gap or contradiction, report it rather than changing it. The same
  goes for `docs/GRAPH_MODE_BUILD.md`, the implementation plan.
- **Prompts must stay faithful to `SPEC.md`.** `prompts/stage1.md` and
  `prompts/stage2.md` restate the spec's rules. If a rule changes, update the
  prompts and **bump `prompt_version`** in their front matter (and keep the
  schemas and skill in step).
- **No AI-provider SDKs.** Runtime dependencies are `ajv` (+ `ajv-formats`) and
  `unpdf`, which is used only for the PDF fallback in `qx corpus fetch` and is
  loaded by a lazy dynamic import (tests never load it). Model calls use the
  built-in `fetch` (Node 18+).
- **Tests must never call a real API.** They inject a mock `fetch`; `--dry-run`
  makes no network call at all. Keep it that way.
- **Never commit** unless explicitly asked, and do not create a GitHub remote.

## Layout

- `schema/` — JSON Schemas (draft 2020-12): `stage1`, `stage2`, `config` (a run's
  `config.json`), `screen` (relevance-screen response), `graph` (the graph
  record), and the graph-mode step responses `seed`, `place`, `review`, `verify`,
  `notes`, `match`, `split`, `restructure`, `gaps`, `source`, `tidy` and `reasons`.
- `prompts/` — standalone, paste-ready prompts with `{{PLACEHOLDER}}` fields and a
  `prompt_version` (`stage1`, `stage2`, `screen`, `seed`, `place`, `review`,
  `verify`, `notes`, `match`, `split`, `restructure`, `gaps`, `source-queries`,
  `tidy`, `reasons`).
- `src/` — the `qx` CLI and modules. Batch mode: `extract`, `group`, `validate`.
  Run mode: `init`, `corpus search|screen|fetch|status`, `extract-run`, `verify`,
  `seed`, `place`, `notes`, `match`, `split`, `source`, `restructure`, `gaps`, `report`,
  `paper-summary`, `cost`, `run` (every step in order, resuming and stopping at
  budgets), and `update` (add newly found papers to a finished graph under a
  per-update spending limit, then write a new export; see `docs/UPDATE_COMMAND.md`,
  Phase R) and `consolidate` (tidy the goals late papers touched — move and group
  only — then write a new export; see `docs/CONSOLIDATION.md`, Phase T) and
  `reasons` (reword, for readers, why each question was moved or grouped, into
  `reasons.json`; also run automatically just before the export in `update` and
  `consolidate`; see `docs/REASONS.md`, Phase U).
  Supporting modules: provider selection and token usage (`provider.js`),
  prompt filling, response parsing, validation, the retry runner (`run.js`),
  run-folder helpers (`runs.js`, incl. `readFeedback`/`readNotes`), atomic writes
  (`atomic.js`), the rate-limited arXiv and OpenAlex search clients (`arxiv.js`,
  `openalex.js`; `search.source` picks one, shared via
  `buildSearchClient`/`searchOneTerm` in `corpus.js`), HTML/PDF text conversion
  (`text.js`, `pdf.js`), cost tracking (`usage.js`, `cost.js`), the graph record
  and its operations (`graph.js`), shape computation (`shape.js`), the
  points-at-paper wording check (`wording.js`), the per-update "did not fit" record
  (`not-fit.js`), the step
  runners (`seed.js`, `verify.js`, `place.js`, `notes.js`, `match.js`, `split.js`,
  `source.js`, `restructure.js`, `gaps.js`, `review.js`, `report.js`,
  `paper-summary.js`, `run-all.js`), the update command with its update records
  and paper-choosing (`update.js`, `update-runs.js`, `update-choose.js`), and the
  consolidate command and its one-goal-at-a-time tidy step (`consolidate.js`,
  `tidy.js`), and the reader-facing reasons step (`reasons.js`, which also exports
  `reasonSources`, `hashSource` and `newAngleFor` for the exporter).
- `runs/<name>/` — one corpus run: `config.json`, `papers.json`,
  `stage1/<id>.stage1.json`, `graph.json`, `report.md`/`report.json`,
  `usage.jsonl`, `reasons.json`/`reasons.md` (reader-facing reasons; Phase U),
  `orca-import.json` (the export), and a git-ignored `cache/` of
  downloaded paper text. Updates add `split_examined.json` (Phase R7) and a folder
  per update, `updates/<NNN>/` with `update.json`, its `report.md`, `not_fit.json`
  (what did not fit the graph this update; Phase S4) and its own
  resume files. A consolidation uses the same `updates/<NNN>/` folder with
  `type: "consolidation"` in `update.json` and its own resume files
  (`consolidate_notes1_done.json`, `consolidate_split_done.json`,
  `consolidate_tidy.json`, `consolidate_match_done.json`; Phase T). Paper ids are
  filesystem-safe (`arxiv-2501.16496`, version suffix dropped).
- `skill/closed-question-extraction/` — the Agent Skill.
- `examples/` — a fictional paper plus hand-written stage 1 / stage 2 records.
- `evaluation/` — how reference answers are recorded (scoring scripts come later).
- `tests/` — `node:test` suites; `tests/fixtures/` holds arXiv feeds and HTML so
  tests never hit the network.

The tool fills `provenance`, `input_type`, `paper_doi`/`input_papers`; the model
fills the question content (`goal_link`, `questions`, `stated_open_questions`).
See `src/extract.js`, `src/extract-run.js` and `src/group.js`.
