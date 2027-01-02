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
  `notes`, `match`, `split`, `restructure`, `gaps`, `source`, `tidy`, `reasons`,
  `approaches`, `later-work`, `sentences` and `sentences-check`.
- `prompts/` — standalone, paste-ready prompts with `{{PLACEHOLDER}}` fields and a
  `prompt_version` (`stage1`, `stage2`, `screen`, `seed`, `place`, `review`,
  `verify`, `notes`, `match`, `split`, `restructure`, `gaps`, `source-queries`,
  `tidy`, `reasons`, `approaches`, `later-work`, `sentences`, `sentences-check`). Each
  has its hash in `tests/fixtures/prompt-hashes.json`.
- `src/` — the `qx` CLI and modules. Batch mode: `extract`, `group`, `validate`.
  Run mode: `init`, `corpus search|screen|fetch|redate|status`, `extract-run`, `verify`,
  `seed`, `place`, `notes`, `match`, `split`, `source`, `restructure`, `gaps`, `report`,
  `paper-summary`, `cost`, `code`, `measured`, `run` (every step in order, resuming and stopping at
  budgets), and `update` (add newly found papers to a finished graph under a
  per-update spending limit, then write a new export; see `docs/UPDATE_COMMAND.md`,
  Phase R) and `consolidate` (tidy the goals late papers touched — move and group
  only — then write a new export; see `docs/CONSOLIDATION.md`, Phase T) and
  `reasons` (reword, for readers, why each question was moved or grouped, into
  `reasons.json`; also run automatically just before the export in `update` and
  `consolidate`; see `docs/REASONS.md`, Phase U) and `approaches` (for each goal
  with at least four children, group its children into rival approaches — an approach
  may stand on a single question, and a choice may cover only some of the children —
  into `approaches.json`; `--trial` runs a fixed 20-question sample twice with each of
  the place and judge models and scores it against an answer key from the
  `missing_comparison` gaps, writing `approaches-trial-<version>.md`; when a run has an
  `approaches-expected.json` (pages labelled `rivals`/`none`/`unclear`, never shown to a
  model) the trial uses exactly those pages, in that order, and scores against the
  labels too; a trial — the graph, notes and export are unchanged; see
  `docs/APPROACHES.md`, Phase W) and
  `discover probe|search|screen|report`
  (find what the configured search misses, by four routes — citations, venues,
  sites, wider words — then screen the in-scope works; `probe` health-checks every
  service first, free; no change to the graph; see `docs/MISSING_SOURCES.md`,
  Phase V) and `structure-check` (place the most-cited pre-window papers, including
  web-only ones, into a copy of the graph to test whether leaving older work out
  cost the graph structure; the real graph is never written; Phase V) and `choices`
  (take up the owner's changes from the Orca "How this graph is made" page and write
  `runs/<run>/orca-choices.json`; this also runs at the very start of `update`, `run`
  and `consolidate`, before the search; see `docs/CHOICES.md`, Phase X) and, Phase Y
  (docs/NEW_FIELDS.md), `code` (find each paper's own code repository in its saved
  text without AI — host/owner/repo, `.git` trimmed, not huggingface.co or
  anonymous.4open.science; the first link a code word precedes within 110 chars, or
  in the first 5% of the text; one no-login existence request, a 404/410 kept but not
  exported — into `code_links.json`, free) and `measured` (`ensureTags` only, behind
  its own `--max-cost`: tag every answered question with what it measured, for the
  "What was measured" group). `qx export orca` now also writes, from the run's own
  files without AI, `where` (an answer's evidence anchor), `names` (the earlier work a
  dispute/replication names), `drawn_from` (a generated question's grounds), `cause`
  (`new_work`/`tidy_up`, from history), the `measured` tag group (from
  `compare_tags.json`), `approaches` (from `approaches.json`; a `held` page is not
  exported, an approach's gone children drop out, ids are the stored colours), `code_url`
  (from `code_links.json`) and a `provides` array naming which of these kinds the file
  carries in full; `qx corpus redate` also re-dates conference dates later than the
  arXiv id's month from arXiv (into `papers.json` and `graph.json`), and `update`/
  `consolidate` re-date in-scope papers and, after the graph is final and inside the
  update's budget, run `code`, `measured` (`ensureTags`) and `approaches` for what they
  touched (a failure or the limit never stops the update). See `docs/NEW_FIELDS.md`.
  Phase AB (docs/LATER_WORK.md): `later-work` (`later-work.js`, `laterWorkRun`) finds
  later answers that change an earlier one with the finding prompt of `conflicts` (its
  proposed question is ignored), reads each with `prompts/later-work.md`, and saves the
  links into `graph.json`, the readings into `later_work.json` and only then the pairs into
  `conflicts_done.json`; `--trial` compares with the readings by "Claude, read in chat",
  which no step overwrites while they fit. `sentences` (`sentences.js`, `sentencesRun`)
  writes `sentences.json` with two prompts, `sentences` and `sentences-check`. Checks both
  share are in `reader-text.js` (the word list is `plainWordsProblem` in `reasons.js`).
  `update` runs them after the reasons and right before the report and the export, with
  **its own budget** (the run has passed its lifetime limit), `later-work` only when
  `later_work.json` exists; `consolidate` runs neither. They never stop an update:
  `later_work` and `sentences` in `update.json` say whether they finished, and the next
  update makes up for what did not (`unfinishedBefore` in `update-runs.js`). An answer that
  a person corrected must be read through `answerText` (`export-fields.js`), never
  `answer.answer`. The export writes `bears_on` and the top-level `sentences`.
  Phase AA (docs/FOLLOW_ORCA.md):
  at the very start of `update`, `run` and `consolidate`, before the choices and the
  search, `follow-orca.js` (`followOrca`) reads what people changed in Orca since the
  last import (`GET /api/communities/<slug>/edits?source=…`, through the `fetchOrca`
  that `choices.js` uses too) and takes it over into `graph.json` in one checked write:
  questions added, removed, moved, reworded and brought back, answers removed, edited
  and added. What a person decided is kept in `nodes[].orca` (`edge`, `text`, `placed`,
  `removed`, `removed_answers`, `answers`) and `nodes[].answers[].orca` (`was`, `text`, …),
  with history entries of step `orca`; a question a person added has `origin: "person"`.
  **No step may move, group or merge a question with `orca.placed`, or reword one with
  `orca.text`**, and that is checked in code, not in a prompt (`placedByPerson`,
  `wordedByPerson` in `graph.js`): a new step that moves or rewords must check it too.
  Answers in `orca.answers` are shown to the model (`answeredInOrca`) but never exported.
  The export's two locks and every count leave out what came from Orca (`orcaMarks`, the
  third argument of `diffExport`). Each discovery route
  caches its own results and screening verdicts live in a committed `screened.json`,
  so a `--only` rerun loses nothing and nothing is paid for twice.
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
  `tidy.js`), and the choices module (`choices.js`, Phase X: `readRunChoices`,
  `applyChoiceMarks` — used by the prompt loader to resolve `<!-- choice:… -->`
  marks — the eight counted measures, `takeUpChoices`, `buildChoicesSheet` and the
  `qx choices` command; `readConfig` adds a changed `reach` choice to `scope` in
  memory only), and the reader-facing reasons step (`reasons.js`, which also exports
  `reasonSources`, `hashSource`, `newAngleFor` and the `reasonTextProblem` wording
  check for the exporter and `approaches.js`), and the rival-approaches trial step
  (`approaches.js`, which reuses that wording check; it never writes the graph,
  notes or export), and the Phase Y steps: the export-field functions
  (`export-fields.js`, pure: `whereFor`, `namesFor`, `drawnFromFor`, `causeByNode`,
  `approachesFor`, `codeUrlFor`, `measuredFor`, `buildProvides`, `MEASURED_GROUP`,
  `hashQuestion`), the code-link finder and `qx code` (`code-links.js`, pure
  `normalizeCodeUrl`/`findCodeLinks`/`chooseCodeLink` plus `checkExists`/`codeRun`),
  the `qx measured` command (`measured.js`, `ensureTags` behind its own limit), the
  shared keep-current step run by `update`/`consolidate` (`keep-fields.js`,
  `keepFieldsCurrent`/`keepFieldsReportLines`), the arXiv conference-date re-dater in
  `corpus.js` (`needsArxivRedate`/`arxivRedate`, and `corpusRedate` now async), and
  `ensureTags` in `conflicts.js` taking a `budget` (the update's, the trap being that
  the lifetime limit is already passed), and the
  discovery step (Phase V): the Semantic Scholar, OpenReview, ACL Anthology,
  LessWrong and generic-site clients (`semantic-scholar.js`, `openreview.js`,
  `acl-anthology.js`, `lesswrong.js`, `sites.js`, all on the shared rate-limited
  `discovery/http.js`), the pure discovery logic under `discovery/`
  (`settings.js` for the discovery files and defaults, `bibliography.js` for reading
  a paper's reference list from arXiv HTML or PDF text, `hosts.js` for the site
  rule, `merge.js` for merging works — including title cleaning, the prefix-title
  merge and the status and topic filter, `estimate.js`
  for the route overlaps and the Chapman estimate, `words.js` for the suggested
  search words, `works.js` for the shared work helpers and the backward/forward
  candidate builders, and `measure.js` for the coverage table, the held-out recall
  and the suggested words). There is **one** search: `discovery/requests.js`
  (`createRequester`) is the single cached way every route — except arXiv — makes a
  request (it picks the client by host, so the rate limits stay, saves each answer
  under `cache/.../http/` by a hash of method+URL+body with `api_key` stripped,
  counts sent/cached per host, and collects failures; `adaptClients` wraps the raw
  clients so the existing client functions flow through it); `discovery/open-pages.js`
  (`openPages`) is the single place that opens a work's page, picking the reader by
  address (LessWrong `/api/post`, a conference paper page, else the article), obeying
  robots.txt, never opening arXiv/OpenReview/PDF/doi.org, and caching the first 2,000
  characters. The four routes are one function each —
  `discovery/route-citations.js`, `route-venues.js`, `route-sites.js`,
  `route-words.js` — each lists works then calls `openPages`. Semantic Scholar is asked
  in nested batches first (`s2BatchEdges`), with single-paper paging only for the few
  that come back short, a circuit breaker that pauses it after repeated refusals and
  comes back at the end, and OpenAlex as a second forward-citation source; each saved
  reference list records whether Semantic Scholar answered (`s2_ok`). Transformer
  Circuits articles' references are read from their Distill `<d-bibliography>` BibTeX by
  `discovery/transformer-circuits.js`. The graph's non-arXiv articles have their citers
  followed by resolving each one's id from its title. `qx discover search
  --sample` runs that same search under the limits set by `discovery/sample-limits.js`
  (the only place, besides `cli.js`, that names a "sample"), writing everything to
  `cache/discovery-sample/`. The orchestration and report are `discover.js` and
  `discover-report.js`; the structure check is `structure-check.js`. OpenAlex gains a
  no-arXiv-restriction search option and a forward-citation lookup (`openAlexForwardCites`,
  a second source for works Semantic Scholar did not answer) on its existing
  functions; the configured search is unchanged.
  Phase Z (docs/OWN_GRAPH.md) — a graph's run folder becomes its own GitHub project so
  any owner can keep it current from their own computer with one command. All Git goes
  through `git.js` (`execFile('git', …)`, never a shell). `graph-project.js` holds the
  one `PROJECT_FILES` list (used by `publish` and `go`), `publish` (make the run folder
  a GitHub project and push it, once) and `get` (clone a graph's project into
  `runs/<run>/` for a new owner; stops for a non-graph, an existing folder or a newer
  tool). `run-mark.js` holds the two concurrency marks (committed `running.json`;
  git-ignored `cache/own-run.json`, status `looking`/`running`/`finished`) and the pure
  `decideRunAction` table. `keys.js` reads keys from the environment or a hidden prompt
  (never into `process.env`, a file, an argument or a log), checks them for free
  (`GET /v1/models/<model>`; one OpenAlex request), redacts them in the logger and
  scans files before every commit. `go.js` (`goRun`) is the one command: setup checks,
  sync + the mark table, the single cost question, `updateRun`, a commit of its results
  with the mark still there when a tidy-up follows, `consolidateRun` under what is left
  of the one limit, then a commit that drops `running.json`, then the import
  instructions. `cache/own-run.json` also holds the commit the run started from and
  the numbers of the finished records, so a resumed run repeats neither. A failed call
  that no later call can survive (no credit, a refused key, no internet; `providerGone`)
  becomes a `ProviderGoneError`, caught wherever `BudgetReachedError` is. `update-estimate.js` (`estimateUpdate`,
  `estimateConsolidate`, `groupsDueForSplit`) is the better estimate from the graph's
  own finished `updates/` records (per paper, and the groups due to split), shared by
  `go`, `qx update` and `qx consolidate`. Do not run `publish`/`get`/`go` on the real
  run or against GitHub; tests use `git init --bare` folders and a copy of the run.
- `tool-choices.json` (repository root) — the twelve changeable choices this tool
  makes, in the Orca page's order, with what can be changed of each (Phase X, the
  same for every run).
- `runs/<name>/` — one corpus run: `config.json`, `papers.json`,
  `stage1/<id>.stage1.json` (a stage 1 record's `provenance.owner_choices` names the
  changed `length`/`split` choice it was read by; Phase X5), `graph.json`,
  `report.md`/`report.json`,
  `choices.json` (the run's Orca address and the owner's changes; Phase X) and,
  from `qx choices`, `orca-choices.json` (the choices sheet on its own),
  `usage.jsonl`, `reasons.json`/`reasons.md` (reader-facing reasons; Phase U),
  `approaches.json` (rival approaches per goal), an optional hand-set
  `approaches-expected.json` (the `--trial` pages and their `rivals`/`none`/`unclear`
  labels) and, from `--trial`,
  `approaches-trial-<version>.json`/`approaches-trial-<version>.md` (the sample and its measures;
  Phase W), `code_links.json` (each paper's own code repository and its existence
  check; Phase Y3), `later_work.json` (the readings of links to earlier answers; Phase AB),
  `sentences.json` (the sentences for "What changed", newest update first; Phase AB3),
  `later-work-trial.json`/`later-work-trial.md` from `qx later-work --trial`,
  `orca-import.json` (the export), and a git-ignored `cache/` of
  downloaded paper text (including `cache/own-run.json`, this computer's run mark; Phase Z).
  Once published (Phase Z), the folder also holds its own `.git`, `qx-graph.json`
  (`format`/`run`/`name`/`orca`/`tool_version`), `.gitattributes` (`* -text`),
  `.gitignore`, a `README.md`, and, while a `go` run is in flight, a committed
  `running.json`. The tool's repository ignores `runs/`. Updates add `split_examined.json` (Phase R7) and a folder
  per update, `updates/<NNN>/` with `update.json`, its `report.md`, `not_fit.json`
  (what did not fit the graph this update; Phase S4) and its own
  resume files. A consolidation uses the same `updates/<NNN>/` folder with
  `type: "consolidation"` in `update.json` and its own resume files
  (`consolidate_notes1_done.json`, `consolidate_split_done.json`,
  `consolidate_tidy.json`, `consolidate_match_done.json`; Phase T). Discovery adds a
  committed `discovery/` folder (`settings.json`, `candidates.json`, `sites.json`,
  `by-hand.json`, `screened.json`, `usage.jsonl`, `report.md`) and writes every raw
  response (under `cache/discovery/http/`), reference list, abstract and page opening
  only into the git-ignored `cache/discovery/` — abstracts and page text never go into
  a committed file, since the repository is public. `qx discover search --sample`
  writes everything (its own `candidates.json`, `report.md`, caches and `http/`) under
  the git-ignored `cache/discovery-sample/`, so a small live run never touches the full
  search's folder. The structure check writes `structure-check/`
  (`report.md` and `result.json`, committed) with a git-ignored `work/` scratch run
  folder (Phase V). Paper ids are
  filesystem-safe (`arxiv-2501.16496`, version suffix dropped).
- `skill/closed-question-extraction/` — the Agent Skill.
- `examples/` — a fictional paper plus hand-written stage 1 / stage 2 records.
- `evaluation/` — how reference answers are recorded (scoring scripts come later).
- `tests/` — `node:test` suites; `tests/fixtures/` holds arXiv feeds and HTML so
  tests never hit the network.

The tool fills `provenance`, `input_type`, `paper_doi`/`input_papers`; the model
fills the question content (`goal_link`, `questions`, `stated_open_questions`).
See `src/extract.js`, `src/extract-run.js` and `src/group.js`.
