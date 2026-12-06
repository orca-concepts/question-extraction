# Notes for Claude Code in this repo

- **`SPEC.md` is the source of truth.** It is licensed CC BY 4.0. Do not edit it
  as part of ordinary work; if you find a gap or contradiction, report it rather
  than changing it.
- **Prompts must stay faithful to `SPEC.md`.** `prompts/stage1.md` and
  `prompts/stage2.md` restate the spec's rules. If a rule changes, update the
  prompts and **bump `prompt_version`** in their front matter (and keep the
  schemas and skill in step).
- **No AI-provider SDKs.** The only runtime dependencies are `ajv` (+ `ajv-formats`).
  Model calls use the built-in `fetch` (Node 18+).
- **Tests must never call a real API.** They inject a mock `fetch`; `--dry-run`
  makes no network call at all. Keep it that way.
- **Never commit** unless explicitly asked, and do not create a GitHub remote.

## Layout

- `schema/` — stage 1 and stage 2 JSON Schemas (draft 2020-12).
- `prompts/` — standalone, paste-ready prompts with `{{PLACEHOLDER}}` fields.
- `src/` — the `qx` CLI (`extract`, `group`, `validate`) and small modules:
  provider selection, prompt filling, response parsing, validation, retry runner.
- `skill/closed-question-extraction/` — the Agent Skill.
- `examples/` — a fictional paper plus hand-written stage 1 / stage 2 records.
- `evaluation/` — how reference answers are recorded (scoring scripts come later).
- `tests/` — `node:test` suites.

The tool fills `provenance`, `input_type`, `paper_doi`/`input_papers`; the model
fills the question content. See `src/extract.js` and `src/group.js`.
