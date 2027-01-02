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

### Run mode (build a corpus from arXiv or OpenAlex)

**Keep a graph up to date.** Once a graph has been built, an owner keeps it current
from their own computer with one command. The graph's working files live in a GitHub
project every owner can read and write. The first owner publishes it once
(`node src/cli.js publish <run> <https-github-url>`); each new owner clones it once
(`node src/cli.js get <https-github-url>`); and anyone runs `node src/cli.js go`
whenever they want to add the papers that have appeared since the last run. `go`
checks the setup, syncs with GitHub, makes sure no other owner is spending on the
same graph, asks once with a cost estimate, runs the update (and a tidy-up when older
papers are waiting) under one limit, and ends by naming an `orca-import.json` to
import. Keys are never written to a file, a log or a commit. The full, non-technical
guide is [`docs/RUN_A_GRAPH.md`](docs/RUN_A_GRAPH.md).

A *run* collects a corpus of papers and extracts from all of them, keeping its
state in `runs/<name>/`. All arXiv requests go through one rate-limited client
(at most one request every three seconds), and every model call is logged with
its cost.

Set `search.source` in `config.json` to `"arxiv"` (the default) or `"openalex"`.
OpenAlex is a second search source for when arXiv's API rate-limits this machine;
it searches arXiv-hosted works through OpenAlex and needs a free API key:

```sh
# get a free key at https://openalex.org (API keys section), then:
export OPENALEX_API_KEY=<key>          # PowerShell: $env:OPENALEX_API_KEY = "<key>"
                                       # cmd.exe:    set OPENALEX_API_KEY=<key>
```

`search.categories` applies to arXiv only; OpenAlex ignores it and lets the
relevance screen do the filtering. Full-text fetching always uses arxiv.org,
whichever search source found the paper.

```sh
# create runs/myrun/ with a config template, then edit runs/myrun/config.json
# (field, seed review, search terms, date window, budgets, per-step models)
node src/cli.js init myrun

node src/cli.js corpus search myrun    # find candidate papers (arXiv or OpenAlex)
node src/cli.js corpus screen myrun    # judge each candidate in/out of scope
node src/cli.js corpus status myrun    # counts by screen result and text status
node src/cli.js corpus fetch myrun     # fetch full text (HTML, then PDF, then abstract)
node src/cli.js extract-run myrun      # extract every fetched, unprocessed paper

node src/cli.js link-named myrun       # link replications/disputes to the papers they name
node src/cli.js cost myrun             # recorded cost totals by step and model
node src/cli.js corpus redate myrun    # fix year-only and conference dates from arXiv (free)
node src/cli.js code myrun             # find each paper's own code repository (free; asks GitHub)
node src/cli.js measured myrun         # tag answered questions with what they measured
node src/cli.js later-work myrun       # later answers that change how an earlier one reads
node src/cli.js sentences myrun        # the sentences for "What changed", for the latest update
node src/cli.js export orca myrun      # write runs/myrun/orca-import.json for Orca
node src/cli.js retro myrun            # look back over a finished run (retro.md, retro.json)

# later, bring a finished graph up to date with newly published or late-indexed papers:
node src/cli.js update myrun           # add new papers under a per-update limit, then write a new export
```

`qx link-named <run>` links this graph's replications and disputes to the papers
they name. For each replication that named no study, a Sonnet call recovers the
study or relabels the answer; then, for each replication or dispute whose named
work is a placed paper (resolved by arXiv id, DOI, title, or first author and
year), a Sonnet call proposes the earlier paper's matching closed question and
Opus self-review decides. An accepted link moves the answer onto that earlier
question (removing the later question if it is left empty). It is resumable via
`link_named_done.json` and respects `max_cost_usd`.

`qx retro <run>` is a read-only look back over a finished run: it measures how
well the extractor's decisions held up as later papers arrived (surprise
calibration, which raised questions were taken up, how goals grew, shared
questions, a tag audit and how placement cost grew with the graph), so the
extractor can be tuned. It makes no model or network calls, reads `graph.json`,
`notes.json`, `papers.json`, the stage 1 records, `usage.jsonl` and
`orca-import.json` if present, and writes only `runs/<run>/retro.md` and
`runs/<run>/retro.json`.

The run stops cleanly before any model call once its recorded cost reaches the
**`max_cost_usd`** budget in `config.json`, leaving every state file consistent;
re-running a command resumes where it left off. The PDF fallback needs the
`unpdf` package (installed by `npm install`); without it, runs use the HTML and
abstract fallbacks.

`qx update <run>` keeps a finished graph current (`docs/UPDATE_COMMAND.md`, Phase
R). It first takes over what people changed in Orca since the last import
(`docs/FOLLOW_ORCA.md`, Phase AA). It searches the same corpus definition up to today, adds only the in-scope
papers the graph does not yet hold, and writes a new `orca-import.json` that keeps
every existing question id and wording. It never re-extracts old papers, never
writes new gaps, and has its own cost and
paper limits (`--max-cost`, `--max-papers`, config `update`), separate from the
run's lifetime budget. `--search-only` previews the candidate count without opening
an update; `--yes` skips the confirmation (for scheduled runs). An update is
resumable: stop at its limit and re-run to continue, repeating no finished work.
Each update folder (`runs/<run>/updates/<NNN>/`) holds its record and a plain-words
report of what was added.

`qx consolidate <run>` tidies the goals that late papers touched, once they have
been placed, so the graph does not depend on the order papers happened to arrive
(`docs/CONSOLIDATION.md`, Phase T). Working one goal at a time, it rewrites each
touched goal's note, splits the over-full ones, then asks whether a few children
would sit better under another goal or grouped under a new one — **moving and
grouping only**, never merging, rewording or removing a question, so every existing
question keeps its id and wording. Every change passes self-review; goals that look
like duplicates are only reported for a person to decide. It takes the next
`updates/<NNN>/` folder with `type: "consolidation"`, has its own cost limit
(`--max-cost`, config `update.max_cost_usd`), is resumable, and writes a new
`orca-import.json` that keeps every existing id. `--dry-run` previews the late
papers waiting, the goals it would examine and an estimated cost without opening a
record; `--yes` skips the confirmation.

`qx reasons <run>` rewords, for readers, why each question was moved or grouped
(`docs/REASONS.md`, Phase U). The notes recorded when a question is grouped with
others or moved are written for a reviewer and often name internal identifiers, so
a Sonnet call turns each into one plain sentence a reader who sees only the graph
would understand, checked in code (one sentence, no identifier, none of the
building words) with a single retry; what fails twice is left with no reason. The
results go to `reasons.json` (and a readable `reasons.md`), keyed by node id with a
source hash so a rerun words only what is missing or has changed, and the export
carries each reason only while its source is unchanged. It has its own cost limit
(`--max-cost`, default 3) and `--dry-run`/`--yes` like `qx update`; `--retry-failed`
also re-words entries recorded as failed. Both `qx update` and `qx consolidate` run
it automatically, inside their own limit, just before they export (a failure there
is reported but does not stop the export). The export also carries a `new_angle` on a closed question
whose check against a goal's note came out as a new aspect, read straight from the
notes with no model call.

`qx approaches <run>` groups each goal's sub-questions into rival approaches
(`docs/APPROACHES.md`, Phase W). A goal's children relate in two ways — some are
complementary parts, others are rival routes to the same end — and Orca will show
the rivals as named, coloured, filterable dots. For each goal with at least four
children, one call (the `place` model, or the `judge` model with `--model judge`)
decides whether there is a real choice and, if so, names it and sorts the children
into approaches, `shared` (needed whichever wins) or `other`; a choice may concern
only some of the children, and "no rivals here" is a normal answer. An approach may
stand on a single question when it is a clearly different route. The model never sees
a question's `gap_type`, `grounds` or `rationale`. Code checks every answer (ids
placed, the limits, plain names and descriptions reusing the `qx reasons` wording
check) with a single retry; each approach keeps a stable id across reruns so its
colour holds. Results go to `approaches.json`, keyed by goal id with a source hash so
a rerun examines only what changed; it has its own cost limit (`--max-cost`, default
10) and `--dry-run`, `--yes` and `--retry-failed` like `qx reasons`. This is a trial:
it does **not** change `graph.json`, `notes.json` or the export. `qx approaches <run>
--trial` runs a fixed 20-question sample twice with each of the two models (about $2)
and writes `approaches-trial-<prompt-version>.md` with measures. When a run has an
`approaches-expected.json` (each page labelled `rivals`, `none` or `unclear`, set by
hand and never shown to a model), the trial uses exactly those pages, in that order,
and scores against the labels as well as against an answer key drawn from the
`missing_comparison` gaps — the one gap that supplies a page's key is left out of that
page in the trial. Miles reads the 20 pages before anything is built on it.

`qx later-work <run>` finds later answers that change how an earlier one reads
(`docs/LATER_WORK.md`, Phase AB2). For the papers that updates added, it examines the
pairs of related questions that were not examined yet, with the finding question of `qx
conflicts`; it takes only `qualifies` and adds no question. The `judge`
model then reads each link once more, with both full answers in the order of their dates,
and decides whether a reader of the earlier answer would want to know. Every link goes
into `graph.json`, every reading into `later_work.json`, and the export shows those that
hold as `bears_on`. `--dry-run` prints the number of pairs and the cost; `--max-cost`
(default 3) limits the call; `--yes` skips the question. `--trial` reads the links that
Claude read in chat once more, without looking at that reading, and compares the two in
`later-work-trial.json` and `later-work-trial.md`; it changes nothing else. `qx update`
runs the step for its own papers, but only when the graph has a `later_work.json`.

`qx sentences <run>` writes one to three sentences above a section of Orca's "What
changed" (Phase AB3): what an update's new results say together, and where that stops.
One call writes, and a second checks each claim against the cited answers. A section with
fewer than three entries gets none, and "nothing worth saying" is a good answer. The
result is `sentences.json`; the export carries the sentences of all updates and leaves out
any whose cited answers have changed. `--dry-run`, `--max-cost` (default 2) and `--yes`
work as above. `qx update` runs it last, right before the export. Both steps stay inside
the update's own limit, and neither ever stops an update: the next one goes on from there.

`qx discover <run>` finds what the configured search misses (`docs/MISSING_SOURCES.md`,
Phase V). `qx discover probe` runs first (and on its own, free): it sends one small
request to every service — arXiv, Semantic Scholar, OpenAlex, the conference sites,
OpenReview, the ACL Anthology, LessWrong, Transformer Circuits — reads each with the
real parsing code, and prints "ok" (with an example and a count) or "failed" (with
the reason); `qx discover search` stops if arXiv or Semantic Scholar fails and warns
about the rest. A Semantic Scholar key (`S2_API_KEY`) avoids its shared-rate 429s; without one the
search asks in nested batches, pauses Semantic Scholar after repeated refusals and
returns to the skipped works at the end (waiting at most an hour for it in one run), and
uses OpenAlex as a second citation source when `OPENALEX_API_KEY` is set.
The search reads one index and matches a list of phrases, so it cannot
see papers published only at a conference or on a lab site or forum, and it misses
papers worded differently. `qx discover search` looks along four routes, each failing
for a different reason: **citations** (the works the graph's papers cite, read from
each paper's reference list, and the works that cite them — via Semantic Scholar),
**venues** (the full accepted-paper lists of the field's conferences and workshops
from OpenReview and the ACL Anthology, plus the configured terms run against OpenAlex
without the preprint-only restriction), **sites** (lab pages and forums found from the
hosts the graph's papers cite — a host two or more papers cite is a site; LessWrong
and Transformer Circuits have their own readers, and a site that forbids listing,
needs a login or renders only in a browser is marked for a person to list by hand),
and **wider words** (extra phrases the search does not use). It measures what it still
missed against held-out survey reference lists and a capture–recapture estimate,
filters works by topic for free, and writes `discovery/candidates.json`,
`discovery/sites.json` and a plain-words `discovery/report.md` (with a coverage table
per route and the requests sent and read from the cache, by host). `qx discover screen`
then screens the new, in-scope works with the ordinary relevance screen (its own
`--max-cost`, default 15, with `--dry-run`/`--yes`). Nothing is added to the graph;
the list is for a person to decide on. Every request except arXiv flows through one
cached client, so a rerun repeats no finished request (unless `--refresh`); raw
responses, abstracts and page text go only into the git-ignored `cache/discovery/`,
never a committed file. `qx discover search --sample` runs the same search over a small
slice (a few graph papers, two conferences, LessWrong, Transformer Circuits, one
held-out list) and writes everything under the git-ignored `cache/discovery-sample/`,
to check the real services live without touching the full search's folder.

`qx structure-check <run>` asks whether leaving the field's influential older papers
out cost the graph structure (Phase V). It takes the pre-window works the graph's
papers cite most (from `qx discover search`'s reference lists), screens them, and
places the in-scope ones into a **copy** of the graph — the real graph is never
written, and a hash check proves it. By a rule fixed in advance it reports whether the
graph is missing structure, into `structure-check/report.md`. Options `--dry-run`,
`--yes`, `--max-papers` (default 25) and `--max-cost` (default 15).

On Windows PowerShell, set variables with `$env:QX_PROVIDER = "anthropic"` and so
on. In the Windows Command Prompt (`cmd.exe`), use `set QX_PROVIDER=anthropic`
(no quotes, and no spaces around `=`), `set QX_MODEL=<model-name>`, and so on.
`QX_MAX_TOKENS` is optional on either shell. If a required variable is missing when
a real run is attempted, the tool stops with a message naming it. API keys are
never logged.

Stage 2 (`group`) skips any stage 1 question whose `review_status` is `rejected`.

## Adapt this tool

To **update an existing community's** graph, continue its shared run folder — run
`qx update` in the same `runs/<name>/` that built the graph. Question ids are
assigned within that graph, and the export and Orca rely on them being stable, so
a new run folder would renumber everything and break the match. Start a **new run**
only for a **new community** (a different field or seed review). The run folder in
git is the shared state, and **one person at a time** runs updates for a graph;
handing over means the next person continues from the latest committed run folder.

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

`qx export orca <run>` writes `runs/<run>/orca-import.json` in the
[`orca-import/1`](https://github.com/orca-concepts/tempest/blob/main/docs/IMPORT_FORMAT.md) format, built from
`graph.json`, `papers.json` and the stage 1 records: every active node becomes a
question and every answer on an active closed node becomes an answer. Tags are
**exceptions, not defaults** (SPEC.md "Exporting to Orca"): answered questions
carry no kind tag and `direct` answers no answer-type tag; there is no answer-check
group (verification is run bookkeeping); and each tag group declares only the
values at least one item carries, so filters offer no empty choices. A replication
or dispute whose named earlier work is not already answered on the same question
has that work appended to its comment (`Repeats: …` / `Conflicts with: …`). A
question may also carry a `reason` (why it was moved or grouped, reworded for
readers by `qx reasons`) and a closed question a `new_angle` (the side of an
existing question above it that its result opened up); when some reasons are
missing or out of date the export says so and names `qx reasons <run>`, but still
writes the file. An owner imports the file through a curated Orca community's
**Import** button. The
whole file is validated against the format before anything is written; an
over-long question is shortened with a warning, and any other violation stops the
export with a clear list.

Every export also carries, built from the run's own files without any model call
(`docs/NEW_FIELDS.md`, Phase Y): `where` on each answer (its evidence anchor),
`names` (the earlier work a dispute or replication points at, with a link only when
it resolves to exactly one other corpus paper), `drawn_from` on an AI-written
question (the questions it was drawn from), `cause` on every question (`new_work` or
`tidy_up`, read from the history), a **What was measured** tag group (from
`compare_tags.json`), `approaches` on a goal (from `approaches.json` — a page a
person has held back is left out, an approach's removed children drop away, and the
colours are the stored ids), `code_url` on an answer (from `code_links.json`),
`bears_on` on a later answer (from `later_work.json`), `sentences` at the top level (from
`sentences.json`), and a top-level `provides` array naming which of these the file carries in full (so Orca
treats it as the whole truth for those kinds). `qx code <run>` finds each paper's own
code repository in its saved text, free (it only asks GitHub whether each link still
exists); a 404/410 link is kept in `code_links.json` but not exported. `qx measured
<run>` tags answered questions with what they measured, behind its own `--max-cost`.
`qx corpus redate <run>` now also corrects conference dates later than the arXiv id's
month, from arXiv (free), writing the fix into `papers.json` and `graph.json` and
keeping the old date in `published_source`. `qx update` and `qx consolidate` re-date
in-scope papers before choosing and, once the graph has its final form and inside the
update's own budget, run the code, measured and approaches steps for what they touched;
a failure or the spending limit in any of these never stops the update — the export is
written with what there is and the report says what is missing.

## Choices

An owner changes *how the graph is made* on Orca's "How this graph is made" page
(`docs/CHOICES.md`, Phase X). `tool-choices.json` in the repository root lists the
twelve changeable choices — search phrases, date window, answer length, how finely
a paper is split, when two papers answer the same question, how far the topic
reaches, group size, the verify and judge models, when AI writes a gap question,
and when two answers are linked — in the order the page shows them. A run's own
state lives in `runs/<run>/choices.json` (its Orca address and any changes the
owner has made); a run without that file behaves exactly as before.

At the start of `qx update`, `qx run` and `qx consolidate` the tool reads the
owner's changes from Orca, shows the old and new wording of each, asks once, and
stores them: a worded change is woven into the prompts (each passage that states
the tool's own way carries a `<!-- choice:… -->` mark, replaced by the owner's
rule), a setting change is written to `config.json` (group size to `graph.json`
too). Papers, answers and placements already in the graph are never rewritten; a
changed answer-length or split rule is recorded on the papers read since, so the
numbers can count only those. The export carries a `choices_sheet` that keeps
Orca's page — its wording, its GitHub links, and its counted numbers — up to date.
`qx choices <run>` does the same on its own and writes `runs/<run>/orca-choices.json`
(`--link <url>` stores the address first, `--no-fetch` only rewrites the file).
