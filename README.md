# Question Extraction

This is a prototype for extracting, with AI assistance and human review, the
closed questions a research paper answers, so they can be grouped under the open
(goal) questions they serve. It ships as a specification, JSON schemas, paste-ready
prompts, a small command-line tool, an Agent Skill, and an evaluation folder, each
usable on its own. The source of truth is [SPEC.md](SPEC.md).

## What is here

- [`SPEC.md`](SPEC.md) — the framework specification (source of truth).
- [`schema/`](schema/) — JSON Schema for the stage 1 (per paper) and stage 2
  (per corpus) records.
- [`prompts/`](prompts/) — standalone prompts you can paste into any chat AI.
- [`src/`](src/) — the `qx` command-line tool.
- [`skill/`](skill/) — an Agent Skill for assistants that support them.
- [`evaluation/`](evaluation/) — how reference answers are recorded (scoring later).
- [`examples/`](examples/) — a fictional paper and hand-written example records.

## Quick start

Requires Node 18+ (uses the built-in `fetch`; no AI-provider SDKs).

```sh
# install
npm install

# set your provider (nothing is sent until you run extract/group without --dry-run)
export QX_PROVIDER=anthropic           # or: openai
export QX_MODEL=<model-name>
export ANTHROPIC_API_KEY=<key>         # or: OPENAI_API_KEY=<key>
# optional, for OpenAI-compatible or local servers:
# export OPENAI_BASE_URL=https://api.openai.com/v1
# optional, max output tokens (default 16000 for Anthropic):
# export QX_MAX_TOKENS=16000

# see the assembled prompt without any network call
node src/cli.js extract examples/fictional-paper.md --out out --dry-run

# extract one paper or a folder of .txt/.md papers
node src/cli.js extract examples/fictional-paper.md --out out

# group a folder of *.stage1.json records into one corpus record
node src/cli.js group out --out out/corpus.json

# validate a record against its schema
node src/cli.js validate examples/fictional-paper.stage1.json --stage 1
node src/cli.js validate examples/fictional-corpus.stage2.json --stage 2
```

On Windows PowerShell, set variables with `$env:QX_PROVIDER = "anthropic"` and so
on. In the Windows Command Prompt (`cmd.exe`), use `set QX_PROVIDER=anthropic`
(no quotes, and no spaces around `=`), `set QX_MODEL=<model-name>`, and so on.
`QX_MAX_TOKENS` is optional on either shell. If a required variable is missing when
a real run is attempted, the tool stops with a message naming it. API keys are
never logged.

Stage 2 (`group`) skips any stage 1 question whose `review_status` is `rejected`.

## Confidentiality

The framework places no restriction on what it is run on. Running it sends a
paper's text to whichever AI provider you choose. Anyone running it on unpublished
manuscripts should check their own confidentiality obligations and that provider's
data terms; a locally run model avoids the question.

## Licensing

- Code and prompts: **MIT** (see [LICENSE](LICENSE)).
- `SPEC.md` and the evaluation set: **CC BY 4.0**
  (<https://creativecommons.org/licenses/by/4.0/>).

## Orca

Orca is the reference consumer of this framework, but the spec, schema and prompts
are meant to be used anywhere. See <https://orcaconcepts.org>.
