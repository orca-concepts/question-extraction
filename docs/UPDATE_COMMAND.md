# `qx update`: adding new papers to a finished graph

Phase R of the graph tool (Phases P and Q are late papers and gaps, in `GRAPH_MODE_BUILD.md`). December 26, 2026, revised the same day against SPEC v0.12 and the code at Phase Q2d. This file is the source of truth for Phase R; `SPEC.md` stays the source of truth for the rules the tool carries out (section R11 gives the text to add there).

## Purpose

A finished run can be brought up to date: find papers published or indexed since the last run, add only those to the graph, and write a new Orca import file that keeps every existing id. One command, one spending limit, safe to stop and rerun.

One named person per community runs updates. The run folder in git is the shared state; handing over means the next person starts from the latest committed run folder.

## Why the existing steps cannot simply be rerun

Checked against the local code and `runs/mechinterp-decomposition` on December 26, 2026:

1. `extract-run` re-extracts any paper whose stage 1 record predates the current prompt. All 561 records are at 0.7 and the prompt is at 0.8, so all 561 would be redone (about $37), oldest first.
2. `budgets.max_cost_usd` counts the run's lifetime cost. The run has spent about $427 of $450.
3. `window.to` is 2026-12-31.
4. `corpusFetch` sorts all in-scope papers oldest first and keeps `max_papers` (700). Past 700, the newest papers are dropped without a message.
5. `split` re-examines every over-full goal (74 now), changed or not, at about $0.14 each per round.
6. `match` skips every raised question listed in `match_done.json`, so a new answer to an old raised question is found only if placement notices it.
7. `conflicts` and `gaps` would write new AI questions, and `conflicts` would check every new pair (the first pass cost about $69).
8. Every placement call resends the whole outline (about 250,000 tokens now) at full price.
9. Nothing in the export says which earlier export it was built from.
10. The graph holds 81 AI-written gaps and 165 relations from `qx conflicts` that are not in the last export or on the live site. The next export would publish them and change the text of 86 existing answers.
11. `sources.json` lists nine hand-picked papers that never entered `papers.json`, and hand-listed papers have never been through the pipeline on a real run. `extract-run` would record their id as `arXiv:null`.

## R1. The command

```
qx update <run> [--max-cost <usd>] [--max-papers <n>] [--search-only] [--yes]
```

Order: preflight, search, screen, choose papers, estimate and confirm, fetch, extract, verify, notes, place (with its periodic notes refresh), notes, match, link-named, notes, split, notes, report, export.

It never runs `seed`, `source`, `restructure`, `conflicts`, `gaps` or `roots`.

- **Order of steps in `qx run`** is unchanged.
- **Preflight.** Stop with a plain message, before any network or model call, if there is no `graph.json`, if a required environment variable is missing, or if any model in use has no price in the config (the limit could not work).
- **`--search-only`** stops after the search and prints the candidate count. No model calls, and no update is opened.
- **Confirm.** After screening, print the number of papers to add, the number deferred, the estimate, and the limit, then ask `Continue? (y/n)`. Anything but `y` or `yes` stops with everything saved. `--yes` skips the question. If input is not interactive and `--yes` is absent, stop there and say so. This lets a scheduled run use `--yes` with a limit later.
- **No new papers.** Say so, close the update, and do not write a new export.

### Settings

Optional `update` object in `config.json` and its schema, with these defaults when absent:

| Field | Default | Meaning |
| --- | --- | --- |
| `max_cost_usd` | 30 | Most this one update may spend |
| `max_papers` | 60 | Most papers added in one update |
| `split_after_new_children` | 3 | See R7 |

Command-line values win over the config. Add the object to the template in `init.js`.

## R2. Update records and resuming

Each update has a folder `runs/<run>/updates/<NNN>/` (001, 002, …) with `update.json`: number, started, finished, `status` (`open` or `complete`), the search end date, chosen paper ids, deferred paper ids, failed papers with reasons, node ids that existed at the start, counts, cost by step, `export_id` and `previous_export_id`. Written atomically after every change.

If the latest update is `open`, `qx update` resumes it and says so: same number, same chosen papers, same running cost. A new update starts only when the latest is `complete`. Resuming never repeats finished work.

`--max-cost` on a resumed update raises or lowers that update's limit, so stopping at the limit is not a dead end.

## R3. Spending limit

- Every `usage.jsonl` line written during an update carries `update: <number>`.
- During an update, the limit is checked against the total of that update's lines, and the lifetime `budgets.max_cost_usd` is not applied. Outside an update, nothing changes.
- Screening counts toward the limit.
- At the limit, stop cleanly. Papers already placed stay placed. Tell the user to rerun to resume, or to raise the limit.
- A stopped update does not write an export.

## R4. Finding and choosing papers

- Search the configured terms from `window.from` to today. Do not rewrite `config.json`. Searching the whole window on purpose picks up older papers that were indexed late; known papers are skipped as now.
- Screen every pending candidate.
- Choose in-scope papers that are not yet in the graph: hand-listed papers first, then oldest first, up to `max_papers`. The rest are deferred: list them, keep them pending, and offer them first next time.
- Fetch, extract, verify and place **only the chosen ids**. In particular, `budgets.max_papers` must not cut the list during an update.
- A paper that fails at any step is recorded with its reason and tried again in the next update. After three updates it is listed as given up and not tried again.

### Late papers

Many papers added by an update are late in the sense of SPEC.md "Late papers", and placement already marks them and applies those rules. An update does not consolidate, because `qx consolidate` (Phase P2) is not built. It leaves `consolidated_through_seq` alone, so a later consolidation picks these papers up, and its report gives the number of late papers waiting for it.

### Hand-listed papers (`sources.json`)

- An entry may have `arxiv_id`. Such a paper uses the id `arxiv-<id>`, is skipped if already known, and is fetched by the arXiv route (HTML, then PDF). Title, authors, abstract and date come from arXiv when the entry leaves them out. This is how papers outside the date window are added.
- An entry may have `venue`, exported as the publisher.
- An entry without `arxiv_id` records its URL as its identifier in stage 1, never `arXiv:null`.
- A hand-listed page that yields only its title is **not** extracted: record it as failed ("the page's text could not be read").

## R5. Existing papers are never redone

- `extract-run` no longer re-extracts older records by itself, in or out of an update. It prints how many records were made with an older prompt and continues. `--re-extract` does what happens today.
- An update never extracts, verifies or places a paper that is already in the graph, and never changes the wording of an existing question.

## R6. Cheaper placement

The outline is most of every placement prompt and barely changes between papers.

- Split the place prompt into a fixed part (the start of the prompt through the outline) and a part for this paper.
- Take the outline once, then reuse it word for word until the next notes refresh or split; then take it again.
- The outline can no longer depend on the paper. Today `buildGraphOutline` hides later-raised questions using the paper's month (`asOfMonth`), which would change the fixed part from paper to paper. Placement stops passing `asOfMonth`; every raised question keeps its `[raised by <paper>, <month>]` marker, and the paper's part says: this paper was published in <month>; a raised question marked with a later month is an ordinary gap for this paper, so never use `answer_raised` with it. The existing check in `place.js` that sends such an answer to the parent goal stays. Keep the `asOfMonth` option and its unit test; update the Phase P test that reads the placement prompt.
- Between those points, the paper's part starts with "Added since the outline above": each new node (id, kind, question, parent, markers, answer types), and each existing question that gained an answer. The model may use these ids like any others. Bump the place prompt's version.
- For Anthropic, send two content blocks with `cache_control: { "type": "ephemeral" }` on the first. For OpenAI-compatible providers, join the two parts. The validation retry must keep the first part unchanged.
- Record `cache_write_tokens` and `cache_read_tokens`. Anthropic's `input_tokens` leaves these out, so the cost must add them. Prices may have `cache_write` and `cache_read`; when absent, use 1.25 times and 0.1 times the input price. Set the read price to 0.10 for `claude-sonnet-5-5` and 0.20 for `claude-opus-5-5` in the template and in the mechinterp config.
- This applies to every placement, not only updates.

## R7. Splitting only what grew

- Give `splitRun` an `onlyGoals` option (Phase P2 plans the same one, so build it to serve both).
- Keep `split_examined.json`: goal id to the number of children it had when last examined. If the file is absent at the start of an update, fill it from the current graph without any model call.
- During an update, `split` (including the one inside placement) considers an over-full goal only if it has at least `split_after_new_children` more children than when last examined. Goals that were not over-full before count from zero.
- Record the count after examining, accepted or not.
- `qx split` run by hand still examines every over-full goal.

## R8. New answers to old questions

- **Match.** For each raised question, including those in `match_done.json`, consider only closed questions added in this update that sit under its parent goal and not already beneath it. The other candidate rules and the review are unchanged. Skip the call when there are none. Raised questions new in this update are matched against all candidates, as now.
- **Link-named.** Examine replications and disputes from this update's papers. Also re-examine earlier ones, even when marked done, if the work they name resolves to a paper added in this update.
- Both must be safe to resume within an update without repeating calls.

## R9. Export

- Add to `source`: `export_id` (a new UUID), `previous_export_id` (from the last complete update; null for the first) and `update_number`. Orca ignores unknown fields today; a later Orca phase uses these to warn when an import skips a version. `source.key` never changes.
- Plain `qx export orca` leaves the three fields out unless the last update is complete, in which case it repeats that update's values.
- **Relations across branches can be held back.** Optional `export.include_relations` in the config and its schema, default true (today's behavior). When false, leave out every gap added by the `conflicts` step (known from `graph.history`) and the "Conflicts with: … (elsewhere in the graph)" and "Later work bearing on this" notes. A gap that has gained anything beneath it is exported anyway, so nothing loses its parent. Print how many were held back. Nothing is removed from the graph, so setting it to true later exports them. Set it to **false** in the mechinterp config.
- Before writing, compare with the existing `orca-import.json`. **Stop without writing** if any question id in both files has different text. Print counts of new questions, new answers, moved questions, questions and answers no longer present, and existing answers whose details changed.
- Keep `orca-import.json` as the file name.

## R10. Report and sturdiness

- `updates/<NNN>/report.md`, in plain words: papers added (title, date, number of questions, the goals they went under), goals created, raised questions that gained an answer, disputes linked, questions moved, papers deferred or failed, cost by step, and what to do next (import the file through **Import**).
- **Provider errors.** Retry HTTP 429, 500, 502, 503, 529 and dropped connections up to three times with increasing waits, honoring `retry-after`. (The first run lost a placement to a 502.)
- **Windows file locks.** `writeFileAtomic` retries the rename on `EPERM`, `EACCES` and `EBUSY` for up to about two seconds, and removes its temporary file if it still fails. Add `runs/**/*.tmp-*` to `.gitignore`.

## R11. Text for SPEC.md

Three changes, and no others:

1. Set the version to **0.13**.
2. In "Late papers > Placing a late paper", replace the first bullet with:

> - Raised questions from papers published after it are not targets (step 4.2). Placement is told the paper's month and treats questions raised later as ordinary gap questions, and an answer filed against one falls back to its parent goal.

3. Add this section after "Looking back at a run":

> ## Updating a graph
>
> A finished graph is kept current by updates. An update searches the same corpus definition up to the present day, adds the in-scope papers the graph does not yet hold, and leaves the rest of the graph as it is.
>
> - **Existing work is kept.** Papers already in the graph are not extracted again, even when the extraction rules have since changed, and existing questions keep their ids and their wording. Changing the rules for old papers is a deliberate, separate act.
> - **Late papers are added when found.** Within one update, papers are placed in publication order, and those that are late follow the rules in "Late papers". An update does not consolidate the goals they touch; that is a separate step.
> - **New answers reach old questions.** Answers from the new papers are compared with every open question a paper raised, not only the new ones, and with earlier disputes and replications that name a newly added paper.
> - **Structure changes where evidence arrived.** Goal notes are refreshed only where children changed, and a goal is split only after it has gained enough children to change the answer.
> - **No generated questions.** An update does not write new gaps, look for relations across branches or restructure the whole graph.
> - **A budget for each update.** An update has its own limits on cost and papers. Papers over the limit wait for the next one and are listed.
> - **One line of history.** Each export names the export before it, so a graph has one sequence of versions. One person at a time runs updates for a graph.

## R12. Fixes after review (December 26, 2026)

Each of these was reproduced against the first build with mocked calls. They correct or tighten R1 to R9; where they differ, this section wins.

1. **Hand-listed arXiv papers.** `corpusSearch` looks up their details with the search client. When `search.source` is `openalex`, as in the mechinterp run, that lookup always fails: the paper is saved with no title or date, stays that way, and makes the export fail validation at the end of a paid update. Use an arXiv client for the lookup whatever the search source. If the details still cannot be fetched, do not add the paper to `papers.json`; say so, and try again next time.
2. **Check before spending.** `choosePapers` never chooses a paper without a title and a valid `YYYY-MM-DD` date. List such papers with the reason.
3. **A failed placement is retried.** A paper whose placement failed is in `graph.papers` with `processed: false`, and `choosePapers` treats it as already in the graph, so it is lost. Only papers with a `processed: true` record count as in the graph.
4. **A failed fetch is retried.** `corpusFetch` skips any paper whose `text_status` is not `pending`, so a paper that failed to download is chosen again but never fetched again, and is given up after three updates without a second try. In an update, fetch chosen papers whose `text_status` is `failed` again.
5. **Questions raised by new papers.** `update.js` passes `matchRun` only new closed questions, so a raised question that is new in this update is compared only with this update's answers. R8 says it is compared with every candidate. This matters most for older papers, whose open questions the existing graph may already answer. Pass the new raised questions' ids too.
6. **AI-written gaps do not make a note out of date.** Before placing its first paper, an update of the mechinterp run refreshes 275 goal notes (about $11), 269 of them only because AI-written gaps were added beneath the goal. When deciding whether a note is out of date, ignore generated gaps that have nothing beneath them, on both sides of the comparison. This applies to every `notes` run. Notes marked `needs_refresh` are still refreshed.
7. **Changing your mind at the confirmation.** After answering `n`, a rerun keeps the first choice of papers and ignores `--max-papers`. Until the user confirms (or passes `--yes`), a rerun searches up to today and chooses again with the current settings. Record `confirmed: true` in `update.json`; from then on the choice is fixed.
8. **Goals that become over-full.** `seedSplitExamined` records every open goal, so a goal that goes from 9 to 11 children is not split. Record only goals that are already over-full, so the others count from zero as R7 says.
9. **The version chain survives an empty update.** After an update that adds nothing, a plain `qx export orca` drops `export_id` and the other two fields. Repeat the values from the latest complete update that has an `export_id`.
10. **README.** Remove `--yes` from the example command, so people see the estimate first.

**SPEC.md.** In "Updating a graph", add one sentence to the end of the "Structure changes where evidence arrived" item: "An AI-written gap with nothing beneath it is not evidence, so adding one does not make a note out of date."

**Tests.** One for each of items 1 to 9, driven through `updateRun` where the bug crosses steps (1, 3, 4, 5, 7). The test for item 1 must use `search.source: "openalex"`.

## Tests

No real API or network. At least:

1. An update on a run with old-prompt records makes no extract, verify or place call for an existing paper.
2. The limit counts only this update's cost; lifetime spending above `budgets.max_cost_usd` does not block it; stopping and resuming repeats nothing.
3. More in-scope papers than `max_papers`: the right ones chosen, the rest deferred, and chosen first next time. A graph already past `budgets.max_papers` still takes new papers.
4. Confirmation: yes, no, `--yes`, and non-interactive without `--yes`.
5. Hand-listed papers: with `arxiv_id` outside the window; without one; already known; page text unreadable.
6. Placement: first block identical across papers between refreshes; additions listed; a paper placed under a goal created earlier in the same batch; two papers from different months get the same first block, and an answer filed against a later-raised question still falls back to its parent goal; retry keeps the first block; cost includes cached tokens; OpenAI request joined.
7. Split: unchanged over-full goals cost nothing; a goal that gained enough children is examined once.
8. Match: an old raised question in `match_done.json` gains a new answer; no call when there are no candidates.
9. Link-named: an old dispute links to a paper added in this update.
10. Export: ids kept, the three source fields across two updates, refusal when an existing question's text changed, and `include_relations` false (gaps and notes held back, a gap with something beneath it kept) and true.
11. Provider retry and rename retry.

## Not in this phase

Reading owner edits or reader feedback from Orca, sending an update to Orca, scheduled runs, changes to the Orca app, consolidation and order tests (Phases P2 and P3), and gap expansion and the backtest (Phases Q3 and Q4).
