# Graph mode: implementation plan

This plan implements SPEC.md v0.3 in the `qx` tool. `SPEC.md` is the source of truth for every rule; this file says how the tool carries the rules out. Work is split into three phases, each implemented and reviewed separately:

- **Phase A:** run folders, corpus collection from arXiv, extraction v0.3, cost tracking.
- **Phase B:** the graph record, seeding, placement, self-review, and the run report.
- **Phase C:** restructuring, gap generation, sourcing, the owner feedback file, and `qx run`.

The Orca import (graph record into a curated community) is a later phase in the Orca repository and is out of scope here.

## Conventions for all phases

- Plain JavaScript (ES modules), Node 18+, built-in `fetch`. No AI-provider SDKs.
- One new runtime dependency is allowed, in Phase A only, for PDF text extraction (`unpdf` or `pdfjs-dist`; choose one and say why).
- Every model prompt lives in `prompts/` as a standalone, paste-ready file with front matter containing `prompt_version`, and restates the SPEC.md rules it applies. Bump `prompt_version` whenever a prompt changes.
- Every model response is parsed as JSON and validated against a schema in `schema/`, with the existing retry-once behavior (`src/run.js`).
- Tests use `node:test` and never call a real API or a real network service: model calls and arXiv calls go through an injectable `fetch`, with fixtures in `tests/fixtures/`.
- State files are written atomically (write a temporary file, then rename), so an interrupted run never leaves a half-written file.
- `framework_version` becomes `0.3.0` in `package.json`.

## Run folders

Each run lives in `runs/<name>/`:

| Path | Contents | Committed to git? |
| --- | --- | --- |
| `config.json` | The run's settings (below) | Yes |
| `papers.json` | Every candidate paper: metadata, screen result, text status, processed flag | Yes |
| `stage1/<paper-id>.stage1.json` | Extraction records | Yes |
| `graph.json` | The graph record (Phase B) | Yes |
| `report.md`, `report.json` | The run report (Phase B) | Yes |
| `feedback.md` | Optional owner notes (Phase C) | Yes |
| `usage.jsonl` | One line per model call: step, model, input and output tokens, cost | Yes |
| `cache/` | Downloaded paper text and raw API responses | **No** (add `runs/*/cache/` to `.gitignore`) |

Paper identifiers are filesystem-safe (for arXiv, `arxiv-2501.16496` style, version suffix dropped).

### `config.json`

```json
{
  "name": "mechinterp-decomposition",
  "field": "Mechanistic interpretability",
  "scope": "Methods that decompose a neural network's activations or parameters into more interpretable parts: sparse dictionary learning (sparse autoencoders, transcoders, crosscoders), dimensionality reduction, parameter decomposition, the theory of superposition and of decomposition methods, and models built to be easier to decompose (intrinsic interpretability). Includes evaluations, comparisons and analyses of these methods. Excludes interpretability work that does not decompose the model, such as probing for a predefined concept or input attribution maps.",
  "seed_review": {
    "id": "arXiv:2501.16496",
    "title": "Open Problems in Mechanistic Interpretability",
    "url": "https://arxiv.org/abs/2501.16496",
    "section": "2.1.2 Reverse engineering step 1: Neural network decomposition"
  },
  "window": { "from": "2025-01-01", "to": "2026-12-31" },
  "search": {
    "source": "arxiv",
    "categories": ["cs.LG", "cs.CL", "cs.AI"],
    "terms": [
      "sparse autoencoder",
      "sparse dictionary learning",
      "transcoder",
      "crosscoder",
      "superposition",
      "parameter decomposition",
      "intrinsic interpretability",
      "monosemanticity"
    ]
  },
  "shape": { "fan_out_min": null, "fan_out_max": null, "max_depth": null },
  "budgets": {
    "max_papers": 120,
    "max_sourcing_searches": 20,
    "max_generated_gaps": 3,
    "max_cost_usd": 60
  },
  "models": {
    "screen": "claude-haiku-5-5",
    "extract": "claude-sonnet-5-5",
    "place": "claude-sonnet-5-5",
    "judge": "claude-opus-5-5"
  },
  "prices_usd_per_mtok": {
    "claude-haiku-5-5": { "input": 0.10, "output": 0.50 },
    "claude-sonnet-5-5": { "input": 2, "output": 10 },
    "claude-opus-5-5": { "input": 4, "output": 20 }
  }
}
```

`scope` is a plain-language statement of what the run covers and excludes; the relevance screen judges each candidate against it, together with the seed review section. Every model named in `models` must have an entry in `prices_usd_per_mtok`, so the cost limit always applies; config validation rejects a config that breaks this. The model ids above are the current Claude API ids (`claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`).

`shape` values of `null` are filled in by the seed step (SPEC.md "Graph shape"). The `judge` model is used for every decision that SPEC.md subjects to self-review: proposing open and intermediate questions, restructuring, generating gaps, and the review pass itself. A JSON Schema for the config lives in `schema/config.schema.json`, and every command validates the config before doing anything.

The provider and API key still come from the environment (`QX_PROVIDER`, `ANTHROPIC_API_KEY`, and so on). When a config names a model for a step, that model is used; otherwise `QX_MODEL`.

## Phase A: corpus, extraction v0.3, cost tracking

### A1. Extraction v0.3 (SPEC.md "Stated open questions", "Output schemas > Stage 1 record")

- `schema/stage1.schema.json`: add required `goal_link` (`explicit` | `vague` | `none`) and required `stated_open_questions` (array, may be empty) with `question`, `kind` (`explicit` | `future_work` | `dependency` | `vague`), optional `depends_on`, and `evidence_anchor`. Remove the "one to three" wording from the `suggested_open_questions` description (keep `maxItems: 3`).
- `prompts/stage1.md`: bump to `prompt_version: 0.2`. Add the stated-open-questions section and `goal_link`, faithfully restating SPEC.md. Replace "Most empirical papers yield about one to five closed questions" with SPEC.md's position: no count is set or expected; a paper that answers one question yields one.
- Update the examples, the skill and the stage 1 tests to match.
- The model fills `goal_link` and `stated_open_questions`; the tool fills the rest as now.

### A2. Cost tracking

- `src/provider.js` returns token usage alongside text (Anthropic: `usage.input_tokens` / `usage.output_tokens`; OpenAI: `usage.prompt_tokens` / `usage.completion_tokens`).
- Every call in a run appends a line to `runs/<name>/usage.jsonl`: timestamp, step, paper or node id, model, input tokens, output tokens, cost (from `prices_usd_per_mtok`; `null` if the model has no price).
- Before each model call, if the run's total recorded cost is at or above `budgets.max_cost_usd`, stop cleanly with a message stating the total, leaving all state files consistent.
- `qx cost <run>` prints totals by step and model.

### A3. Corpus commands

All arXiv requests go through one rate-limited client: at most one request every 3 seconds, one connection at a time, per arXiv's API terms. Use `https://export.arxiv.org/api/query` for search and metadata. Send a descriptive `User-Agent` naming the tool and the repository URL.

- `qx init <run>`: create `runs/<run>/` with a `config.json` template (the example above) and an empty `papers.json`. Refuse if the folder exists.
- `qx corpus search <run>`: query arXiv for each term within the categories and window (paginate; arXiv returns results in pages). Merge and de-duplicate by arXiv id. Record each candidate in `papers.json` with title, abstract, authors, published date, primary category, arXiv URL, and `screen: "pending"`. Print the count. Re-running adds new candidates and leaves existing ones untouched.
- `qx corpus screen <run>`: for each `pending` candidate, call the `screen` model with `prompts/screen.md` (new): the seed review section's scope and the paper's title and abstract; it returns `in_scope` (boolean) and a one-sentence reason. Record both. Print in-scope and out-of-scope counts.
- `qx corpus fetch <run>`: for in-scope papers, up to `max_papers` (earliest published first), fetch full text into `cache/`:
  1. The arXiv HTML version (`https://arxiv.org/html/<id>`), converted to plain text with section headings kept.
  2. If there is no HTML version, the PDF from `https://export.arxiv.org/pdf/<id>`, converted to text.
  3. If both fail, fall back to the abstract and record `input_type: "abstract"`.
  Strip the references section and anything after it before saving. Record the text path, input type and character count in `papers.json`.
- `qx corpus status <run>`: counts by screen result and text status, and the date range.
- `qx extract-run <run>`: run extraction (A1) on every fetched, unprocessed paper in chronological order, writing `stage1/<paper-id>.stage1.json` and marking the paper processed. The existing `qx extract` command keeps working on loose files.

### A4. Tests for Phase A

Schema accepts/rejects for the new stage 1 fields; config schema validation; arXiv client spacing (fake clock) and single-connection behavior; Atom feed parsing and pagination from fixtures; de-duplication; HTML-to-text and reference stripping from a fixture page; PDF fallback path (mocked); abstract fallback; screen recording; usage logging and the cost stop; resumability (a second `extract-run` processes nothing new).

### A5. OpenAlex search source

arXiv's search API (`export.arxiv.org/api/query`) now answers HTTP 429 persistently from some machines because of arXiv's system-level rate limiting, so `corpus search` has a second source. `config.json`'s `search.source` is `"arxiv"` (default) or `"openalex"`; `schema/config.schema.json` enforces the enum. `search.categories` applies to arXiv only — OpenAlex ignores it, and the relevance screen does the filtering. Full-text fetching is unchanged and always uses arxiv.org.

`src/openalex.js` holds a rate-limited OpenAlex client (`createOpenAlexClient`), mirroring the arXiv client: one connection at a time, at least 200 ms between requests, and the same back-off-and-retry as the arXiv client: HTTP 429, 500, 502, 503 and 504, network errors and timeouts are retried (Retry-After, else 30/60/120/240/480 s, up to five retries). Every request has a 60-second timeout. Both clients behave the same way. The API key comes from `OPENALEX_API_KEY` (`getOpenAlexApiKey`, a clear error naming it if missing; sent as the `api_key` query parameter and never logged).

For each search term it queries the works endpoint with one filter:
`locations.source.id:S4306400194` (the arXiv repository), `from_publication_date`/`to_publication_date` (the run's window), and `title_and_abstract.search:"<term>"` (the term matched as a phrase). It pages through every result with cursor paging (`cursor=*`, following `meta.next_cursor` until it is null; `per_page=50`), and sends a `select` parameter listing only the fields the candidate mapping needs (including `topics`/`primary_topic` for the C0 subject filter), which keeps each request light and avoids server timeouts (HTTP 504).

Each work is mapped to a candidate with the same fields arXiv candidates have: the arXiv id (recovered from `ids.arxiv`, the `10.48550/arXiv.*` DOI, or an arxiv.org location URL — handling version suffixes and old-style ids), title, abstract (rebuilt from `abstract_inverted_index`), authors, publication date, the arXiv URL, `screen: "pending"`, and `found_via: "openalex"`. Works with no recoverable arXiv id are skipped and counted. `corpus search` merges by arXiv id, leaving existing candidates (and their screen results) untouched, saves progress after each term, and prints per term how many works were found and how many were new.

OpenAlex API documentation relied on (help.openalex.org, December 2026): `api-entities/works/search-works` (the `title_and_abstract.search` phrase filter), `api-entities/works/filter-works` (`from_publication_date`/`to_publication_date`, `locations.source.id`), `api-entities/works/work-object` (`abstract_inverted_index`, `ids`, `locations`), `how-to-use-the-api/get-lists-of-entities/paging` (cursor paging, `per_page`), and `how-to-use-the-api/rate-limits-and-authentication` (the `api_key` parameter and 429 responses). The arXiv source id is from `https://openalex.org/sources/S4306400194`.

Tests use fixtures and an injected fetch: inverted-index abstract rebuilding; arXiv id extraction (version suffixes, old-style ids, DOIs, URLs); cursor paging; the filter and date window in the request URL; the API key present but never logged; 429 back-off and ≥200 ms spacing (fake clock); the missing-key error; and `corpus search` over OpenAlex merging without overwriting screen results and counting skipped works.

## Phase B: graph record, seed, placement, self-review, report

### B0. Fixes from the Phase A review

- `src/arxiv.js`: the User-Agent repository URL must be `https://github.com/orca-concepts/question-extraction` (the hyphen is missing).
- `schema/config.schema.json`: add a required `scope` string (non-empty). Config validation also rejects any model in `models` that has no entry in `prices_usd_per_mtok`, naming the model.
- `prompts/screen.md`: add the run's `scope` as the main criterion, alongside the field and seed section. Bump its `prompt_version` to 0.2.
- `src/init.js`: the config template includes the `scope` example from this file.
- Tests for each of the above.

### B1. Graph record (SPEC.md "Output schemas > Graph record")

`schema/graph.schema.json` implements the table in SPEC.md. Node ids are short and stable (`o12` for open, `c34` for closed). `src/graph.js` holds the graph operations, each of which validates the result and appends to `history`: `addOpen`, `addClosed`, `addAnswer`, `addGap`, `insertIntermediate`, `merge`, `move`, `markUnplaced`, `recordRejection`. Write tests for each operation, including the rule that rejected proposals go to `history` only.

### B2. Seed (`qx seed <run>`, `prompts/seed.md`)

Fetch the seed review's text the same way as corpus papers (cached). Give the `judge` model the configured section and SPEC.md's rules for root and open questions. It returns:

- the root questions (one per distinct goal the section treats), each with its source anchor;
- the open questions the section states beneath each root, with anchors;
- for each lowest-level open question, the number of papers the review cites under it.

The tool computes the fan-out band and `max_depth` from those counts and the formulas in SPEC.md "Graph shape" (taking N as the number of in-scope papers in `papers.json`, so seeding runs after screening; default band 3 to 12, default depth 5), writes any `null` shape values into `config.json`, and creates `graph.json` with `origin: seed_review` nodes. Seeded nodes are `machine_accepted` without self-review, since they come from the review. Refuse to seed a run that already has a graph unless `--force`.

### B3. Placement (`qx place <run>`, `prompts/place.md`)

For each processed paper not yet placed, in chronological order, one `place` call handles all of that paper's closed and stated open questions. Context: a compact outline of the graph (ids, kinds, questions, child counts; closed questions with their answer types), the paper's stage 1 record, and SPEC.md's placement order (SPEC.md "Building a graph", step 4). The model returns one decision per question:

- `same_as: <closed id>`: add the paper as an answer to that node;
- `place_under: <open id>`: add as a new closed question (or, for stated open questions, a gap question);
- `propose_open: { question, parent_id, rationale }` with the question placed beneath it;
- `unplaced` with a reason;
- for stated open questions only, `skip` (failed novelty, or `vague`), with a reason.

`propose_open` decisions go to self-review (B4) before being applied; if rejected, the question is placed under the proposed parent if it fits there, otherwise marked unplaced. `dependency` statements whose `depends_on` matches a node are used as placement hints and recorded in the decision reason.

### B4. Self-review (`prompts/review.md`, used by B3 and Phase C)

A separate `judge` call. Input: the proposal, the parent's context (parent, its children with answers, its own parent, stated gaps there), the run's feedback file if present (Phase C), and SPEC.md's decision tests. It does not see the proposing model's reasoning. Output per proposal: `verdict` (`accept` | `reject`), the tests applied with pass/fail each, `failed_test` if rejected, and a one-sentence reason. Accepted nodes get `review: { verdict: "machine_accepted", tests, reason }`. Rejections are recorded with `recordRejection`. Batch several proposals for the same parent into one review call.

### B5. Report (`qx report <run>`)

Write `report.json` with every metric in SPEC.md "The objective > Metrics", plus run totals (papers screened, in scope, fetched, processed; cost by step). Write `report.md` with:

1. A summary table of the metrics.
2. The graph as an indented outline: open questions in bold with child counts; closed questions with their papers (title, link, year, answer type); gap questions marked `[gap, stated]` or `[gap, generated]`; parents outside the fan-out band flagged.
3. Unplaced questions with reasons.
4. Rejected proposals grouped by failed test, with reasons.
5. A list of papers with the number of closed and stated open questions each yielded.

### B6. Fixes from the Phase B review (do these before the pilot run)

- **The graph outline must show the hierarchy.** `buildGraphOutline` in `src/place.js` currently lists nodes flat, so the place model cannot see which open question sits under which, or pick "the most specific" one. Make it an indented tree from the roots down: each line `id · kind · child count · question`, children indented under their parent, a node with several parents shown under each, gap questions marked `[gap]`, closed questions with their answer types. Unplaced nodes are listed separately at the end. Move the function to `src/graph.js` so Phase C reuses it, and test it on a three-level fixture.
- **One failed paper must not stop the run.** If the place call for a paper fails after its retry, record the paper in `graph.papers` with `processed: false` and a `place_error` message, log it, and continue with the next paper. `qx place` retries papers with a `place_error` on its next invocation. The report lists them.
- **The reviewer needs the shape.** `prompts/review.md` adds the **Shape** test (SPEC.md "Decision tests"), and each proposal's context includes the parent's depth, the run's fan-out band and `max_depth`. Bump it to `prompt_version: 0.2`.
- **SPEC.md is now v0.3.1:** `generated` covers goal questions proposed during placement (the current behavior), history rejections carry the proposed question and tests (the current behavior), and a rejected proposal places the closed question under the ancestor (the current behavior). Check that the graph schema's descriptions match.

### B7. Fixes from the pilot run (SPEC.md v0.3.2)

The first real pilot (10 papers) showed four problems. Fix them before Phase C.

- **Identical proposals within a paper.** When several closed questions from one paper get the same `propose_open` (same question text and parent), the tool sends each as a separate proposal; the reviewer accepts the first and rejects the rest as duplicates, and the rejected ones fall back to the parent. In the pilot this put 12 questions directly under the root and inflated the rejection rate to 78%. Group identical proposals (same normalized question text and same parent) into one proposal before review; if accepted, place every closed question that proposed it under the new node. Also, before review, if a proposal's text matches an existing active open node under the same parent, place the questions under that node instead of proposing.
- **Extraction is too fine.** Papers yielded 4 to 8 closed questions, mostly serving one goal (one paper's 6 seed-stability questions; another's 7 questions about explanation faithfulness). Update `prompts/stage1.md` (to `prompt_version: 0.3`) to apply the divergence test as SPEC.md v0.3.2 now describes: the model first lists candidates with the goal each serves, then merges candidates serving the same goal, and outputs only the merged questions. Results that vary one setting of the same experiment become one question, with the variation in the answer. Keep this a rule, not a number: do not state a target count.
- **Stated open questions need review.** The pilot placed 37 stated gaps against 61 closed questions, many of them paper-internal follow-ups ("would calibrating on 100 thousand prompts help?"). Two changes: `prompts/stage1.md` records such implementation follow-ups with a new `kind` value, `implementation`, which is never placed; and every other stated open question that the place model wants to place goes through self-review (novelty, meaningfulness, actionability, fit) in the same review call as the paper's goal proposals. Rejected stated gaps are recorded with `recordRejection` and the report counts them. Add `implementation` to the stage 1 schema's `kind` enum (SPEC.md v0.3.2 already lists it).
- **Shape test misapplied.** The reviewer rejected a new goal because its parent was already over the fan-out band, but the question then went under that same parent anyway. Update `prompts/review.md` (to `prompt_version: 0.3`) with SPEC.md's clarified shape test: judge a proposal against what happens without it.

Tests: grouping of identical proposals (one review call entry, all questions placed under the accepted node); proposal text matching an existing node; stated gaps reviewed and rejected ones recorded; `implementation` stated questions never placed.

## Phase C: restructure, gaps, sourcing, feedback, `qx run`

### C0. Fixes from the second pilot (do these first)

The second pilot (10 papers, all fixes through B7) works end to end: questions land under the seeded goals, stated gaps are filtered (22 placed, 19 rejected as paper-specific or duplicates), and three model-proposed goals were accepted. It showed five things to fix before the full run.

- **Seed must keep the review's nesting.** The seed step put all 13 goals from section 2.1.2 directly under the root, including the eight named problems of sparse dictionary learning (2.1.2c) as siblings of the general sparse-dictionary-learning goal rather than its children. Placement then filed sparse autoencoder work under the dimensionality-reduction goal. Update `prompts/seed.md` (to `prompt_version: 0.2`): each subsection becomes an open question under the root, and the problems a subsection names become children of that subsection's question, so the seeded tree mirrors the review's own hierarchy. The seed output schema already allows parent ids; check that `src/seed.js` creates nodes in parent-first order.
- **Report rejection rates separately.** `report.json` and `report.md` show three rates instead of one: proposed goal questions (placement and restructure), stated gap questions, and generated gap questions, each as rejected over proposed. The pilot's single "86%" mixed them.
- **OpenAlex subject filter and pre-filter.** OpenAlex has its own subject classification (topics, subfields, fields, domains) but not arXiv's categories, so the search let in thousands of physics papers matching "superposition". (1) Add `search.openalex_fields` to the config (a list of OpenAlex field ids; check the current docs for the Computer Science field id and the exact filter name, likely `topics.field.id`) and apply it to each OpenAlex query, while also keeping works that have no topic, since about 10% of works get none. (2) After any search, automatically mark as `out_of_scope`, with the reason "Automatic pre-filter: no machine-learning terms in title or abstract", every new candidate whose title and abstract match none of the terms in a new config list `search.required_terms` (empty list = no pre-filter). Record which search term found each new candidate (`found_by_term`).
- **Manual sources.** Important work in this field is published outside arXiv (for example Anthropic's Transformer Circuits thread and Alignment Forum posts). Support an optional `runs/<name>/sources.json`: a list of `{ id, title, url, published, authors }` entered by hand. `qx corpus search` adds them to `papers.json` as `found_via: "manual"` with `screen: "in_scope"` (they are hand-picked). `qx corpus fetch` fetches their pages with a generic HTML-to-text path (keep `<main>` or `<article>` if present, drop navigation, header and footer), with the same 8,000-character minimum; they have no PDF fallback, so a short page falls back to the title only and is reported.
- **Projected cost.** `qx cost <run> --project` estimates the cost of processing the remaining in-scope papers from the run's per-paper averages for extract, place and review (using the most recent 10 processed papers), and says that placement and review grow as the graph grows.

**Implemented (C0).**

- *Seed nesting.* `schema/seed.schema.json` makes `children` recursive (a node is `question`, `anchor`, optional `cited_papers` on leaves, optional `children`). `prompts/seed.md` (now `prompt_version: 0.2`) tells the model to mirror the review: subsections under the root, named problems under their subsection's question. `src/seed.js` creates nodes depth-first, parent-first, and takes `cited_papers` from leaf nodes for the fan-out band.
- *Three rejection rates.* `recordRejection` carries a `category` (`goal` | `stated_gap` | `generated_gap`; added to the graph schema). `report.json`/`report.md` show `rejection_rates` with `{ proposed, rejected, rate }` per kind instead of one mixed figure (`rejections_by_test` is kept).
- *OpenAlex subject filter.* `config.search.openalex_fields` is a list of OpenAlex field ids. The filter name is `topics.field.id` and the Computer Science field id is `fields/17` (confirmed from help.openalex.org `api-entities/works/filter-works`, December 2026; `https://openalex.org/fields/17`). Because `topics.field.id` does not accept `null` in an OR list, "in a configured field **or** no topic at all" cannot be one query filter, so the field filter is applied to the mapped works (`select` now also requests `topics`/`primary_topic`): a work is kept if any of its topics is in a configured field, or it has no topic. Off-field works are dropped and counted.
- *Pre-filter and provenance.* `config.search.required_terms` (empty = off): after any search, a new candidate whose title and abstract contain none of these terms is auto-marked `out_of_scope` with the reason "Automatic pre-filter: no machine-learning terms in title or abstract". Every new candidate records `found_by_term`.
- *Manual sources.* An optional `runs/<name>/sources.json` (a list of `{ id, title, url, published, authors }`) is added by `qx corpus search` as `found_via: "manual"`, `screen: "in_scope"`. `qx corpus fetch` fetches their pages with a generic HTML-to-text path (`htmlToMainText`: keep `<main>`/`<article>`, drop nav/header/footer) at the same 8,000-character minimum, with no PDF fallback; a short page falls back to the title only and is reported.
- *Projected cost.* `qx cost <run> --project` (`projectCost` in `src/cost.js`) averages per-paper extract and place costs over the most recent 10 processed papers and review cost over all placed papers, and prints the estimate for the remaining in-scope papers with the growth caveat.

### C1. Restructure (`qx restructure <run>`, `prompts/restructure.md`)

For each open question with more than `fan_out_max` children, and for each open question whose children include an evident narrower shared goal, the `judge` model proposes intermediate questions (each naming which existing children it takes, partial grouping allowed), merges of near-duplicate open questions, or moves. Two more kinds of proposal come from the pilot: (1) **same-paper siblings**: when several closed questions from one paper sit under the same parent, either group them under an intermediate question that passes the gap-gain test, or merge them into one closed question (SPEC.md divergence test, applied against the actual graph); add a `mergeClosed` operation that rewrites the merged question, keeps each paper's answers (one entry per paper, answers combined) and records the merge in history; (2) **misplacements**: move a closed question to a sibling or cousin goal it fits better (for example a sparse autoencoder study filed under the dimensionality-reduction goal). Every proposal goes through self-review with the gap-gain and shape tests foremost. Accepted proposals are applied with `insertIntermediate`, `merge` or `move`. A parent that stays over the band with no accepted proposal is left as is and flagged in the report (SPEC.md: "an over-full parent is better than a superfluous level"). An intermediate question that leaves its parent with zero remaining children is allowed only if the parent has other open children.

### C2. Gaps (`qx gaps <run>`, `prompts/gaps.md`)

For each active open question, generate gap questions in that parent's context (SPEC.md "Generated questions and self-review"), then self-review them. Keep at most `max_generated_gaps` accepted generated gaps per parent, preferring those the reviewer rates most likely to yield valuable results. Skip parents that already hold `max_generated_gaps` generated gaps. Generated nodes get `origin: generated`.

### C3. Sourcing (`qx source <run>`, `prompts/source-queries.md`)

For each open question below `fan_out_min` with no stated gaps, ask the `place` model for up to three search queries aimed at papers that would answer questions under that goal. Run them through the configured search source's client (OpenAlex or arXiv, with the same subject filter and pre-filter as corpus search), within the window, up to `max_sourcing_searches` per run. New candidates are added to `papers.json` with `found_by: <open id>` and go through screen, fetch, extract and place as usual.

### C4. Feedback file

If `runs/<name>/feedback.md` exists, its text is included, labeled as owner guidance, in the restructure, gaps and review prompts. It is optional; nothing waits for it.

### C5. `qx run <run>`

Runs every step in order (search, screen, fetch, extract, seed if needed, place, source, restructure, gaps, report), skipping work already done, stopping cleanly at any budget, and always writing the report at the end (including after a budget stop). `--until <step>` stops after a named step; `--steps a,b,c` runs only the named steps.

### C6. Tests for Phase C

Restructure with a fixture graph: overflow leads to a partial intermediate grouping; a rejected proposal leaves the parent flagged; merge and move keep answers attached. Gaps: cap enforced; rejected gaps recorded. Sourcing: search budget enforced; `found_by` recorded. Feedback text reaches the prompts. `qx run` resumes correctly after a simulated budget stop.

**Implemented (C1–C6).**

- *Restructure (C1).* `qx restructure` (`src/restructure.js`) makes one `judge` call against `prompts/restructure.md` (`prompt_version: 0.1`, validated by `schema/restructure.schema.json`) and gets back `{ proposals }` of four kinds: `intermediate` (names the existing children it takes, partial grouping allowed), `merge` (near-duplicate open questions), `merge_closed` (same-paper closed siblings into one closed question), and `move` (a misplaced node to a better goal). Each proposal is mapped to a self-review proposal (`reviewProposals`, the same separate pass placement uses) with an extra `context` line describing the change; proposals naming missing nodes are skipped before review. Accepted ones are applied with `insertIntermediate`, `merge`, `mergeClosed` or `move`; an intermediate that would take *all* of a parent's children is refused at apply time (superfluous level). Rejections are recorded with `category: goal`, so they join the report's goal rejection rate. A `mergeClosed` graph operation was added (`src/graph.js`): it rewrites the merged question, combines answers one entry per paper (same-paper answers joined), parents the new closed node under the union of the merged children's parents with `origin: restructure`, marks the children `merged_into:<id>`, and commits a `merge` history action. An over-band parent with no accepted proposal is left as-is; the report flags it.
- *Gaps (C2).* `qx gaps` (`src/gaps.js`) walks every active, non-gap open goal, skips those already holding `max_generated_gaps` generated gaps, asks the `judge` model (`prompts/gaps.md` `0.1`, `schema/gaps.schema.json`) for candidates in that goal's context (`buildGoalContext`, shared with sourcing), self-reviews them, and adds accepted ones up to the cap with `origin: generated`. Accepted candidates over the cap are dropped silently (not recorded); rejected ones are recorded with `category: generated_gap`.
- *Sourcing (C3).* `qx source` (`src/source.js`) finds goals below `fan_out_min` with no stated-gap child, asks the `place` model for up to three queries (`prompts/source-queries.md` `0.1`, `schema/source.schema.json`), and runs each through the configured source's client via `buildSearchClient`/`searchOneTerm` (exported from `src/corpus.js`) with the same window, subject filter and `required_terms` pre-filter as corpus search. New candidates are added with `found_by_term` and `found_by: <open id>`, capped at `max_sourcing_searches` per run.
- *Feedback (C4).* `readFeedback(dir)` (`src/runs.js`, path `runs/<name>/feedback.md`) returns the file's text or `''`. When present it is injected, under an "Owner guidance" heading, into the restructure, gaps and review prompts (`feedbackText` threads into `reviewProposals`).
- *`qx run` (C5).* `runAll` (`src/run-all.js`) runs `search, screen, fetch, extract, seed, place, source, restructure, gaps, report` in order; `seed` is skipped when a graph already exists, each step skips work already done, and a `BudgetReachedError` or a step's `{ stopped: true }` breaks the loop cleanly. The report is always written at the end when it is among the selected steps and a graph exists, including after a budget stop. `--until <step>` and `--steps a,b,c` select a subset. Injectables (`callModelImpl`, `client`, `fetchImpl`, …) thread through so tests drive it with a mocked model and no network.
- *Tests (C6).* `tests/restructure.test.js`, `tests/gaps.test.js`, `tests/source.test.js` and `tests/run.test.js` (fixtures and a mocked model in `tests/fixtures/run-fixtures.js`) cover partial grouping, a flagged over-band parent on rejection, `merge_closed`/`move` keeping answers, the gaps cap and generated-gap rejection recording, the sourcing budget and `found_by`, feedback reaching the prompts, and the end-to-end `qx run` including a budget stop and clean resume. Full suite: 182 tests pass.

## Phase D: SPEC v0.4 (goals as categories, the paper's own framing, typed gaps)

SPEC.md v0.4 adds the sections "Goals as categories", "The paper's own framing" and "Goal notes", typed gaps with grounding, and tighter dispute and merge rules. These come from reading the pilot as the papers' authors would. Implement them in two parts, D1 to D4 and then D5 to D9.

### D1. Extraction v0.4 (`prompts/stage1.md` to `prompt_version: 0.4`, `schema/stage1.schema.json`)

- `questions[].central`: exactly one question is `true`, the one matching the abstract's main claim, and it is listed first. Validation rejects zero or several.
- `stated_motivation` (paper level): one sentence, plus `cites_seed_review` (boolean).
- `answer_type: "dispute"` only when the paper names the conflicting earlier result; then `questions[].disputes` (required for disputes) holds it. Otherwise use `direct`, `partial` or `null`.
- Update the skill, the examples and the tests.

### D2. Verification pass (`qx verify <run>`, `prompts/verify.md`, new `verify` model in config)

For each extracted paper not yet verified, one call with the paper's text and its stage 1 record. For each closed question the model returns `faithful`, `corrected` (with a corrected answer that restores the paper's conditions and hedges, and a one-sentence reason) or `removed` (the text does not support it; reason). The tool rewrites the stage 1 record: corrected answers replace the originals (originals kept in `verification`), removed questions are dropped (kept in `verification`). If the central question is removed, the remaining question that best matches the abstract becomes central (the model names it). The pass never adds questions. Papers are placed only after verification. Config: add `models.verify` (default `claude-haiku-5-5`; must be priced). The report counts outcomes.

### D3. Placement v0.3 (`prompts/place.md` to `prompt_version: 0.3`)

- Each placement decision includes `relation`: one sentence on the partial answer the question gives to its parent (SPEC.md "Goals as categories"). Stored on the node. The prompt states the part-of, not kind-of, rule with an example of each.
- The paper's `stated_motivation` is shown and treated as strong evidence for where the central question belongs.
- `same_as` decisions must include a one-sentence scope comparison; if the scopes differ in a way the wording hides, the model places a separate sibling instead (SPEC.md "Building a graph", step 4.1).
- New open questions (seeded, proposed, intermediate) get an `ideal` sentence when created; the seed prompt (to `prompt_version: 0.3`) writes one for every seeded goal. The graph outline shows each open question's `ideal` beneath it, shortened to one line.

### D4. Review v0.5 (`prompts/review.md`)

Fit is now part-of with a stated relation (reject topical placement); add the Grounding test for generated gaps; judge `same_as` scope comparisons when shown. Separate `merge` and `merge_closed` proposal kinds.

**Implemented (D1–D4).**

- *Extraction v0.4 (D1).* `schema/stage1.schema.json` adds a required paper-level
  `stated_motivation` (`{ statement, cites_seed_review }`), a required per-question
  `central` boolean, an optional per-question `disputes` (required by an `if/then`
  when `answer_type` is `dispute`), and an optional `verification` array the verify
  pass writes. `validateRecord(record, 1)` now runs `stage1SemanticErrors`
  (`src/validate.js`): exactly one question is `central` and it is listed first
  (zero or several are rejected; an empty question list is allowed). `buildStage1Record`
  passes `stated_motivation` through. `prompts/stage1.md` → `prompt_version: 0.4`
  (central question, stated motivation, the "dispute only when the paper names the
  conflicting result" rule). Example, skill and tests updated.
- *Verification (D2).* `qx verify` (`src/verify.js`, `prompts/verify.md` `0.1`,
  `schema/verify.schema.json`) makes one `verify`-model call per extracted,
  not-yet-verified paper with the paper text and its questions, and returns per
  question `faithful` / `corrected` / `removed`. `applyVerification` rewrites the
  stage 1 record: corrected answers replace the originals (originals kept in
  `verification`), removed questions are dropped (kept in `verification`), and if
  the central question is removed the model-named survivor (`new_central_ref`, else
  the first survivor) becomes central and is moved first; the pass never adds
  questions and re-validates the record. `models.verify` (default
  `claude-haiku-5-5`, priced) was added to the config template and schema.
  **Placement now gates on verification:** `placeRun` skips any paper whose stage 1
  record has no `verification` array. The report counts faithful/corrected/removed.
  (Wiring `verify` into `qx run`'s step order is D9 and is deliberately left out;
  until then, run `qx verify` between `qx extract-run` and `qx place`.)
- *Placement v0.3 (D3).* `prompts/place.md` → `prompt_version: 0.3` states the
  part-of-not-kind-of rule with an example of each, requires a one-sentence
  `relation` on every `place_under`/`propose_open`, shows the paper's
  `stated_motivation` (a new `{{STATED_MOTIVATION}}` field) as strong evidence for
  the central question's placement, and requires a `scope_comparison` on `same_as`
  (filing a sibling via `place_under` when scopes differ). New open questions carry
  an `ideal`: `prompts/seed.md` → `0.3` and `schema/seed.schema.json` require one
  per seeded goal; `propose_open` supplies one; `addOpen`/`addClosed`/`insertIntermediate`
  store `relation`/`ideal` (added to `schema/graph.schema.json`); `buildGraphOutline`
  prints each goal's `ideal` on its own line.
- *Review v0.5 (D4).* `prompts/review.md` → `prompt_version: 0.5`: Fit is now
  part-of with a stated `relation` (a shared topic is rejected), a **Grounding**
  test is added for generated gaps, a **Scope** test judges `same_as` scope
  comparisons when shown, and `merge` and `merge_closed` are separate kinds
  (`src/restructure.js` now tags same-paper closed-sibling merges `merge_closed`).
- *Tests.* `tests/extraction-v04.test.js` (exactly-one-central incl. zero/several
  and not-first; dispute without `disputes` rejected), `tests/verify.test.js`
  (`applyVerification` correcting + removing + central reassignment; `verifyRun`
  end to end and its report counts; placement skipping an unverified paper),
  `tests/place-d3.test.js` (relation stored; stated motivation and goal ideal in
  the prompt; a differing-scope `same_as` placed as a sibling), and review/place
  prompt-content checks in `tests/prompts.test.js`. Full suite: 203 pass.

### D5. Goal notes (`qx notes <run>`, `prompts/notes.md`, `notes.json`)

`notes.json` holds one note per open question with the parts in SPEC.md "Goal notes". `qx notes` refreshes the note of every active open question whose children changed since its note was written (compare child ids), using the `place` model. Input: the goal, its ideal, its parent, its children with answers, relations and dates, stated gaps and dependencies, and the previous note. The `aspects` list is labeled provisional and never claimed complete. Notes are included in the restructure, gaps and review prompts for that goal. Report: how many notes were refreshed.

### D6. Typed gaps (`prompts/gaps.md` to `prompt_version: 0.2`)

Each proposed gap carries `gap_type` (the six types in SPEC.md) and `grounds` (node or paper ids). Generalization gaps only where SPEC.md allows. The tool rejects, before review, any gap whose `grounds` reference ids that do not exist. Stored on the node; the report groups accepted gaps by type and prints their grounds.

### D7. Restructure v0.2 (`prompts/restructure.md`)

Use the goal note: prefer intermediate questions that gather the alternatives attacking one aspect. Moves must state the corrected relation.

### D8. Paper summary for author emails (`qx paper-summary <run> <paper-id>`)

Prints plain text an email can include: the paper's title; its closed questions (central first) with answers; for each, the goal it sits under and the path above it; the gap questions under those goals, each marked stated or generated; and a link placeholder for the graph position. Also `--all` writes one text file per placed paper into `runs/<name>/summaries/`.

### D9. `qx run` order, report, tests

Order: search, screen, fetch, extract, verify, seed if needed, place, notes, source, restructure, notes, gaps, report. Report additions: verification outcomes, gap types, the list of `same_as` merges with their scope comparisons. Tests for every item above with mocked models, including: exactly one central question enforced; a dispute without `disputes` rejected; verification correcting and removing answers; a relation stored on placement; a `same_as` with differing scope placed as a sibling; notes refreshed only for changed goals; a gap with nonexistent grounds rejected before review; the paper summary text.

**Implemented (fixes F1–F3, then D5–D9).**

- *F1 — relations reach the reviewer.* `propose_open` decisions now carry a
  `parent_relation` (the new goal's partial answer to its own parent), stored as
  the new open node's `relation`; `place.js` passes each goal proposal's
  `parent_relation` and its member closed questions with their own `relation`s, and
  stated-gap proposals their `relation`, to `reviewProposals`. `review.js`
  `buildProposalBlock` prints the proposal's `relation` and the member questions.
  `review.md` judges Fit from the shown relation, falls back to parent+children
  when none is shown, and never rejects only because the field is missing.
- *F2 — seed review in extraction.* `prompts/stage1.md` gains a `{{SEED_REVIEW}}`
  field; `extract-run` fills it with the config's `seed_review` title and id,
  standalone `qx extract` fills `(none given)`, and the prompt says to set
  `cites_seed_review` true only when the paper cites that review.
- *F3 — stale records re-extracted.* `extract-run` re-extracts any fetched paper
  whose stage 1 record predates `prompts/stage1.md`'s current version
  (`isOlderVersion`), logging how many it redid; `verify` logs a clear message
  naming re-extraction as the fix for any record that fails current validation.
- *Goal notes (D5).* `notes.json` keyed by node id; `qx notes` (`src/notes.js`,
  `prompts/notes.md` `0.1`, `schema/notes.schema.json`) refreshes the note of every
  active open goal whose child ids changed since its note was written (`noteIsStale`
  compares stored `updated.child_ids`), using the `place` model, and records
  `sources` and `updated`. `aspects` are labeled provisional. `noteSummary` is
  reread into the gaps context, the restructure prompt (`{{NOTES}}`) and the review
  block (parent's note).
- *Typed gaps (D6).* `prompts/gaps.md` → `0.2` and `schema/gaps.schema.json`
  require `gap_type` (the six SPEC types) and `grounds`; `gaps.js` rejects, before
  review (category `generated_gap`, failed test `grounding`), any candidate whose
  grounds reference ids absent from the graph; `gap_type`/`grounds` are stored on
  the node (`schema/graph.schema.json`) and the report groups accepted gaps by type.
- *Restructure v0.2 (D7).* `prompts/restructure.md` → `0.2` uses the goal notes
  (`{{NOTES}}`) and prefers intermediates that gather the alternatives attacking one
  aspect; a `move` states a corrected `relation`, which `move()` stores.
- *Paper summary (D8).* `qx paper-summary <run> <paper-id>` (`src/paper-summary.js`)
  prints the paper's title, its closed questions (central first) with answers, the
  goal and path above each, the gaps under those goals tagged stated/generated, and
  a graph-position link placeholder; `--all` writes one file per placed paper into
  `runs/<name>/summaries/`.
- *Run order and report (D9).* `run-all.js` order is search, screen, fetch,
  extract, verify, seed (skipped if a graph exists), place, notes, source,
  restructure, notes, gaps, report (`notes` runs twice, idempotently). The report
  adds generated-gaps-by-type (with grounds) and a `same_as` merge list with the
  scope comparison each carried (recorded as the `add_answer` reason).
- *Tests.* `tests/fixes.test.js` (F1 review prompt, F2 seed title, F3
  re-extraction + `isOlderVersion`), `tests/notes.test.js`, the grounding case in
  `tests/gaps.test.js`, `tests/paper-summary.test.js` and `tests/run-order.test.js`.
  Full suite: 213 pass.

## Phase E: SPEC v0.5 (prediction and surprise)

Source of truth: SPEC.md v0.5, "Prediction and surprise", plus the edits to "Goals as categories", "Metrics", "Graph shape > Roots", "Building a graph" steps 1, 4, 5, 7 and 9, "Goal notes" and "Corpus definition". Implement E1 to E6 only.

### E1. Prediction check in goal notes (`prompts/notes.md` to `prompt_version: 0.2`)

- The note context marks which children are **new since the previous note** (ids not in the previous note's `updated.child_ids`) and which child goals have **changed** since the parent's last refresh (see E3). The prompt asks for one `check` per marked child: `{ "child": "<id>", "outcome": "expected" | "new_route" | "new_aspect" | "conflict", "aspect": "<aspect name>", "reason": "<one sentence on what was or was not expected>" }`, judged against the **previous** note's aspects and routes, before the model revises the note. The four outcomes and their meanings are the SPEC table, copied into the prompt.
- A goal's **first note** checks nothing (no marked children, `checks` empty). For a goal with no children yet, the first note is written from its question, its ideal and its source: for seeded goals, the seed review's title and section, so that the aspects the review names become the first expectation.
- `schema/notes.schema.json`: add an optional `checks` array with the shape above.
- Stored note (in `notes.json`) adds: `revision` (integer, +1 per refresh); `surprises` (cumulative list of `{ child, outcome, aspect, reason, paper_ids, date }` for the three surprise outcomes; `paper_ids` are the papers behind the child); `check_counts` (cumulative `{ expected, new_route, new_aspect, conflict, unchecked }`); `surprise_load` (surprises since the goal was last restructured); `needs_refresh` (boolean, see E3).
- A check whose `child` was not marked is ignored and logged. A marked child with no check is counted as `unchecked` and logged; it is never treated as expected.

### E2. Refresh timing

- `config.json` gains an optional `notes` object: `refresh_every_papers` (integer at least 1, default 25) and `surprise_threshold` (integer at least 1, default 3). Update `schema/config.schema.json`, `qx init`'s template, and a defaults helper so runs without the object still work.
- `placeRun` calls `notesRun` (with the same injectables) after every `refresh_every_papers` successfully placed papers, and handles a budget stop from it like its own. A failed paper does not count toward the batch.
- Run order in `run-all.js` becomes: search, screen, fetch, extract, verify, seed, notes, place, notes, source, restructure, notes, gaps, roots, report. The first `notes` writes the seeded goals' first notes (cheap and idempotent when a graph already has notes).

### E3. Surprise flows up

- `noteIsStale` also returns true when the note's `needs_refresh` is set.
- After a refresh that records at least one surprise, or whose set of aspect names differs from the previous note's, set `needs_refresh` on every parent goal's note (creating no note; a goal without a note is stale anyway).
- `notesRun` processes stale goals **deepest first** (by depth, ties by id), and re-collects stale goals as it goes, so a parent marked in this pass is refreshed in the same pass after its children.
- The parent's context lists each child goal with its note's aspects and its surprises since the parent's last refresh. The parent stores `child_goal_revisions` (child goal id to the child note's `revision` it last saw); a child goal whose current `revision` differs is marked as changed and gets a check. `needs_refresh` is cleared after a successful refresh.

### E4. Surprise directs restructuring (`prompts/restructure.md` to `prompt_version: 0.3`)

- `restructure.js` lists the goals whose `surprise_load` is at least `surprise_threshold`, highest first, in a new `{{SURPRISE}}` block: each goal's id and question, its load, and its surprises since the last restructure (outcome, aspect, reason, child ids). An empty block says "No goal has reached the surprise threshold."
- The prompt adds an "Accumulated surprise" item to "When to propose a change", examined first: ask whether the goal's grouping still fits what its children show; a `new_aspect` shared by several children may deserve an intermediate goal for that aspect; misfiled children may deserve a move. State plainly that surprise decides where to look, not what to change, and that every change still passes the decision tests and self-review. Repeated conflicts are left to the gap step (restructure creates no gap questions).
- After restructure applies its accepted changes, reset `surprise_load` to 0 for every goal whose child ids changed through those changes (the parent of a new intermediate, the intermediate itself, both sides of a merge, both parents of a move). Keep the `surprises` list as history.

### E5. Surprise at the top (`qx roots <run>`, `prompts/roots.md`, `schema/roots.schema.json`)

- New step and command. Input: the unplaced closed questions (id, question, first answer) and the current roots with their ideals. If fewer than two questions are unplaced, write the file with no groups and make no model call. Uses the `place` model.
- Output `root_candidates.json`: `{ "groups": [ { "question": "<a candidate root, written to the open-question rules>", "ideal": "<one sentence>", "member_ids": ["c41", "c57"], "rationale": "<one sentence on the shared goal>" } ], "ungrouped": ["c63"], "generated_on": "<date>" }`. Validate: each group has at least two members, every member id is an unplaced node, no id appears in two groups; drop invalid groups with a log line and put their members in `ungrouped`.
- The step never changes `graph.json`. Candidates are for a person to decide on.

### E6. Report and tests

- Report: a "Surprise" section (outcome shares from `check_counts`, summed over goals, including `unchecked`; the ten goals with the highest `surprise_load` with their surprises) and a "Surprise at the top" section (each candidate root with its ideal and member questions, then the ungrouped unplaced questions). The existing unplaced list stays.
- Tests with mocked models: a first note has no checks; a refresh classifies only the new children against the previous note and stores surprises, counts and load; an unchecked marked child is counted as unchecked; `placeRun` with 5 papers and `refresh_every_papers` 2 calls notes after the 2nd and 4th placed papers; a surprise sets the parent's `needs_refresh` and the parent refreshes after the child in the same pass; a parent marks a child goal changed by revision; the restructure prompt contains the surprise block and loads reset only for goals whose children changed; `qx roots` writes valid groups, drops a group naming a placed node, makes no call with fewer than two unplaced, and leaves `graph.json` byte-identical; config defaults apply when `notes` is absent; the new run order.

**Implemented (E1–E6).**

- *Prediction check (E1).* `prompts/notes.md` → `0.2` adds the four-outcome check
  table (`expected`/`new_route`/`new_aspect`/`conflict`) and asks for one `check`
  per marked child, judged against the **previous** note; a first note checks
  nothing. `schema/notes.schema.json` gains an optional `checks` array. `notes.js`
  marks children **[NEW]** (ids not in the previous note's `updated.child_ids`) and
  child goals **[CHANGED]** (revision moved since `child_goal_revisions` last saw
  them), folds the model's checks into the stored note — `revision` (+1 per
  refresh), cumulative `surprises` (`{ child, outcome, aspect, reason, paper_ids,
  date }` for the three surprise outcomes; `paper_ids` from `papersBehind`),
  cumulative `check_counts` (incl. `unchecked`), `surprise_load` (since the last
  restructure), `needs_refresh`, `child_goal_revisions` — ignores a check for an
  unmarked child (logged) and counts a marked child with no check as `unchecked`
  (logged). A childless goal's first note shows its source (the seed review title
  and section for seeded goals).
- *Refresh timing (E2).* `config.notes` (`refresh_every_papers` default 25,
  `surprise_threshold` default 3) is optional in `schema/config.schema.json`, in
  the `qx init` template, and resolved by `notesConfig(config)` so runs without it
  still work. `placeRun` calls `notesRun` (same injectables) after every
  `refresh_every_papers` successfully placed papers (a failed paper does not count)
  and treats a budget stop from it as its own. `run-all.js` order is now search,
  screen, fetch, extract, verify, seed, **notes**, place, notes, source,
  restructure, notes, gaps, **roots**, report (`ORDER` is exported for the test).
- *Surprise flows up (E3).* `noteIsStale` is also true when `needs_refresh` is set.
  A refresh that records a surprise or changes its set of aspect names sets
  `needs_refresh` on every parent goal's existing note (it creates none). `notesRun`
  processes stale goals **deepest first** (by depth, ties by id), re-collecting as
  it goes, so a parent flagged by a child is refreshed in the same pass after the
  child; the parent's context lists each child goal with its aspects and recent
  surprises, marks a changed child goal **[CHANGED]**, and clears `needs_refresh`.
- *Surprise directs restructuring (E4).* `prompts/restructure.md` → `0.3` adds the
  "Accumulated surprise" item (examined first; surprise decides where to look, not
  what to change; conflicts left to the gap step) and a `{{SURPRISE}}` block.
  `restructure.js` builds the block from goals with `surprise_load` ≥
  `surprise_threshold` (highest first, with their surprises since the last
  restructure) and, after applying accepted changes, resets `surprise_load` to 0
  for every goal whose child ids changed (keeping the `surprises` list as history).
- *Surprise at the top (E5).* `qx roots` (`src/roots.js`, `prompts/roots.md` `0.1`,
  `schema/roots.schema.json`) groups the unplaced closed questions and proposes a
  candidate root per group of two or more, using the `place` model; it makes no
  model call with fewer than two unplaced, validates groups (≥2 members, every
  member an unplaced node, no id in two groups — dropping invalid groups to
  `ungrouped`), writes `root_candidates.json`, and never changes `graph.json`.
- *Report (E6).* `report.json`/`report.md` add a "Surprise" section (outcome shares
  summed over every goal's `check_counts`, incl. `unchecked`, and the ten goals
  with the most `surprise_load` with their surprises) and a "Surprise at the top"
  section (the candidate roots with their ideals and member questions, then the
  ungrouped unplaced questions); the existing unplaced list stays.
- *Tests.* `tests/notes-check.test.js`, `tests/refresh-timing.test.js`,
  `tests/restructure-surprise.test.js`, `tests/roots.test.js`,
  `tests/report-surprise.test.js`, prompt-version checks in `tests/prompts.test.js`,
  and the new run order in `tests/run-order.test.js`. Full suite: 233 pass.

## Phase F: SPEC v0.6 (fixes from the fourth pilot)

Source of truth: SPEC.md v0.6 ("Decision tests" Breadth row, "Metrics" Single-paper goals, "Stated open questions", "Granularity", "The paper's own framing", "Writing rules > Open questions", "Building a graph" steps 4, 7 and 8, "Generated questions and self-review", "Prediction and surprise > Check"). The fourth pilot (13 papers) produced goals that were really one paper (named after its method or testbed, five of them made by restructure from same-paper siblings), AI-written gaps that broke the writing rules and were accepted 95% of the time, placed "does our method scale" follow-ups, and long, jargon-filled corrected answers. Implement F1 to F7 only.

### F1. Breadth test (placement, restructure, review)

- `prompts/place.md` to `prompt_version: 0.4`: a `propose_open` question must be an aim that work beyond this paper could serve; it names no method, model, dataset or testbed that only this paper uses. Give the SPEC's good/bad example. If the only goal you can state is the paper's own method, place the question under the most specific existing goal instead.
- `prompts/restructure.md` to `prompt_version: 0.4`: replace the "same-paper siblings" item. Closed questions from one paper that sit together are merged into one closed question (`merge_closed`) when they serve one goal, or left where they are. Never propose an intermediate for them. Intermediates must gather questions from at least two papers.
- `restructure.js`: before review, reject (failed test `breadth`, recorded like other rejections) any intermediate whose selected closed children all come from one paper (the union of their answers' paper ids has one element). An intermediate selecting no closed children is not affected by this check.
- `prompts/review.md` to `prompt_version: 0.6`: add the **Breadth** test for goals and intermediates, worded as in the SPEC table, and add `breadth` to the tests a review may mark. Also check the open-question writing rules for goals and gaps: one question, one sentence (fail as `writing`). Update `schema/review.schema.json` if it enumerates test names.

### F2. Extraction granularity (`prompts/stage1.md` to `prompt_version: 0.5`)

- Add the SPEC's new Granularity sentences: the parts of one contribution (design choices, ablations, hyperparameter studies, repeats on further models, datasets or settings) belong to the question about that method or finding; a paper with more than three candidates after merging rechecks every pair and keeps two apart only when it can name the two different goals they serve. Keep "No count is set or expected."
- The version bump makes `extract-run` re-extract the pilot papers automatically (F3 from Phase D).

### F3. `scope_extension` stated-gap kind

- Add `scope_extension` to the stated-open-question kind enum (`schema/stage1.schema.json`), to `prompts/stage1.md` (definition and example from the SPEC table), and to the rule that stated questions are rewritten without names the paper coined for its own method, model or benchmark.
- `place.js`: never propose `scope_extension` statements as gaps, exactly as for `implementation` and `vague`. The report counts them by kind like the others.

### F4. Surprise checks only closed questions and changed child goals

- `notes.js` `markedChildren`: mark only new **closed** children and changed child **goals** (non-gap open children). New gap children are listed in the context as before but never marked or checked. `prompts/notes.md` to `prompt_version: 0.3`: say that gap questions are not checked because they are expectations, not evidence.

### F5. Generated gaps (`prompts/gaps.md` to `prompt_version: 0.4`)

- `gaps.js`: skip goals with no closed question beneath them at any depth (log the count as "skipped, nothing answered beneath"). Such goals get no generated gaps.
- Prompt: each gap is one question in one sentence, with no second question joined by "and" and no follow-up sentence; return `{ "gaps": [] }` when no gap earns its place.
- Before review, reject (failed test `writing`) any generated gap containing more than one question mark, or more than one sentence (a full stop, exclamation or question mark followed by a space and a capital letter before the end).

### F6. Verification corrections keep the writing rules (`prompts/verify.md` to `prompt_version: 0.2`)

- A `corrected_answer` changes only what was wrong and keeps the answer writing rules: one or two sentences in the field's plain terms, with no abbreviations or labels the paper coined, no internal identifiers (such as latent or neuron numbers), and no table or figure references. Restore the condition or hedge in as few words as possible.

### F7. Report and tests

- Report summary adds **Single-paper goals**: the share of active open questions (not gaps) with at least one closed descendant whose closed descendants all come from one paper, and lists them in a short section. Count of `scope_extension` statements appears with the other stated kinds.
- Tests with mocked models: an intermediate over closed children from one paper is rejected before review with `breadth`, and one over two papers reaches review; a stated `scope_extension` is never proposed as a gap; new gap children are not marked for checks while new closed children and changed child goals are; goals with nothing answered beneath them are skipped by gaps; a two-question or two-sentence generated gap is rejected before review with `writing`; the single-paper-goals metric; prompt versions (stage1 0.5, place 0.4, restructure 0.4, review 0.6, notes 0.3, gaps 0.4, verify 0.2).

**Implemented (F1–F7).**

- *Breadth (F1).* `prompts/place.md` → `0.4` adds the Breadth rule to `propose_open`
  (an aim work beyond this paper could serve; names no method/model/dataset/testbed
  only this paper uses; the SPEC good/bad example; otherwise `place_under` the most
  specific existing goal). `prompts/restructure.md` → `0.4` replaces the same-paper
  siblings item (merge into one closed question or leave; never an intermediate;
  intermediates gather ≥2 papers). `restructure.js` rejects before review, with
  failed test `breadth` (category `goal`), any intermediate whose selected closed
  children all come from one paper (`intermediatePaperIds`); an intermediate
  selecting no closed children is unaffected. `prompts/review.md` → `0.6` adds the
  **Breadth** test (goals, intermediates) and a **Writing** test (one question, one
  sentence; fail as `writing`). `schema/review.schema.json` already leaves `test`
  a free string, so it needed no change.
- *Granularity (F2).* `prompts/stage1.md` → `0.5` adds the SPEC Granularity
  sentences (the parts of one contribution — design choices, ablations,
  hyperparameter studies, repeats on further models/datasets/settings — belong to
  the one question about that method or finding; >3 candidates after merging
  recheck every pair and keep two apart only when two different goals can be named)
  and keeps "no count is set, expected or targeted." The bump re-extracts pilot
  papers automatically (F3 from Phase D).
- *`scope_extension` (F3).* Added to `schema/stage1.schema.json`'s stated-kind
  enum, to `prompts/stage1.md` (definition, example, and the "rewrite without names
  the paper coined" rule) and the skill. `place.js` never proposes
  `scope_extension` statements as gaps (alongside `implementation` and `vague`); the
  report's `stated_open_questions.by_kind` now lists `implementation` and
  `scope_extension` so they appear even at zero.
- *Surprise scope (F4).* `notes.js` `markedChildren` marks only **new closed**
  children (NEW) and **changed child goals** (CHANGED, by revision); new **gap**
  children are listed in the context but never marked or checked.
  `prompts/notes.md` → `0.3` says gap questions are not checked (they are
  expectations, not evidence).
- *Generated gaps (F5).* `prompts/gaps.md` → `0.4` requires one question in one
  sentence and `{ "gaps": [] }` when none earns its place. `gaps.js` skips goals
  with no closed descendant at any depth (`hasClosedDescendant`, counted as
  `skipped_nothing_beneath` and logged "skipped, nothing answered beneath") and
  rejects before review, with failed test `writing`, any gap with more than one
  question mark or more than one sentence (`violatesWriting`).
- *Verification writing (F6).* `prompts/verify.md` → `0.2` constrains a
  `corrected_answer` to change only what was wrong and keep the answer writing
  rules (one or two plain sentences; no coined labels, internal identifiers or
  table/figure references; restore the condition or hedge in as few words as
  possible).
- *Report and tests (F7).* `report.js` computes `single_paper_goals`
  (`closedDescendantPaperIds`): among active goals with ≥1 closed descendant, those
  whose closed descendants all come from one paper — a summary row and a short
  section. `tests/phase-f.test.js` covers F1 (both directions), F3, F4
  (`markedChildren`, now exported), F5 (both), the single-paper-goals metric and
  the seven prompt versions; the `qx run` fixture gained a second paper so its
  intermediate spans two papers. Full suite: 249 pass.

## Phase G: answer length (fifth-pilot fix)

In the fifth pilot, extracted answers broke the answer-writing rules: they averaged
47 words, often ran to three or four sentences, and used abbreviations the paper
coined (GSAEs, SSAEs, AMAD, FVU). This is a prompt-level concretization of SPEC.md's
existing rule ("Writing the answer" / "Answer verification": one or two sentences in
the field's plain terms, no coined labels), not a SPEC change.

- *Extraction (`prompts/stage1.md` → `prompt_version: 0.6`).* A "Writing the answer"
  section states the rule concretely: at most two sentences and about 40 words;
  spell out abbreviations and labels the paper coined (write "sparse autoencoders
  specialized to a subdomain", not "SSAEs"), keeping only field-wide abbreviations
  (SAE, MLP, L0, LLM); no internal identifiers or table/figure references. A final
  self-check before returning rereads each answer against these limits and shortens
  it, keeping its conditions and hedges. The version bump re-extracts pilot papers
  automatically (F3 from Phase D).
- *Verification (`prompts/verify.md` → `prompt_version: 0.3`).* A `corrected_answer`
  also stays within at most two sentences and about 40 words.
- *Report.* The summary adds "Answers longer than two sentences or 50 words" (count
  and share of placed closed questions' answers) and a short section listing up to
  ten of them. `metrics.long_answers` in `report.json` carries the figures.
- *Tests.* The prompt-version checks (stage1 0.6, verify 0.3) are updated;
  `tests/report-long-answers.test.js` checks that the measure counts a three-sentence
  answer and a 60-word answer but not a 30-word two-sentence one.

## Phase H: question length (sixth-pilot fix)

The Orca app stores a question in at most 255 characters, and 7 of the 124
questions in the latest pilot ran longer (up to 314). This is a storage constraint
of the reference consumer, **not** a SPEC change (SPEC.md is unchanged); it is a
prompt- and tool-level cap of 250 characters (a small margin under 255).

- *Writing rules (every prompt that writes a question).* `prompts/stage1.md` →
  `prompt_version: 0.7` (closed questions and rewritten stated open questions),
  `prompts/seed.md` → `0.4`, `prompts/place.md` → `0.5` (`propose_open`),
  `prompts/restructure.md` → `0.5` (intermediate questions), `prompts/gaps.md` →
  `0.5` and `prompts/roots.md` → `0.2` each add "at most 250 characters" to the
  question-writing rules, and say to move detail (specific models, datasets or
  settings) into the answer or the closed questions beneath the goal rather than
  into the question. The `prompts/review.md` version is unchanged (it writes no
  questions). The stage1 bump re-extracts pilot papers automatically (F3 from
  Phase D).
- *Reject over-long proposed open questions before review.* Like the existing
  one-question/one-sentence check, a proposed open question longer than 250
  characters is rejected before self-review with the failed test `writing`:
  `place.js` (`propose_open` groups — the question is kept out of review and its
  closed questions fall back to the proposed parent), `restructure.js`
  (intermediate questions, checked before the breadth pre-check) and `gaps.js`
  (generated gaps, alongside `violatesWriting`).
- *Report, not a failure, for extracted questions.* An extracted closed question
  or a stated open question over 250 characters does **not** fail the paper.
  `report.js` counts them (`metrics.questions_over_250`: `count`, `closed`,
  `stated`, and the list) with a summary row "Questions over 250 characters" and a
  section listing each (kind, character count, paper id, text).
- *Tests.* `tests/phase-h.test.js` covers the place, restructure and gaps
  pre-review `writing` rejections, the report count/list (and that the paper is not
  failed), the bumped prompt versions, and that each question-writing prompt states
  the 250-character limit. The version assertions in `tests/prompts.test.js` and
  `tests/phase-f.test.js` are updated.

## Phase I: SPEC v0.7 (generated-gap threshold, answered stated gaps)

Source of truth: SPEC.md v0.7 ("Building a graph" step 8, "Generated questions
and self-review > Generating"). Two changes; SPEC.md is unchanged by this phase
(it already carries v0.7), only the tool and prompt are brought into step.

- *Generated-gap threshold (I1).* `gaps.js` generates gaps only under an open
  question with **at least three closed questions beneath it** (at any depth)
  whose answers come from **at least two distinct papers**, so each gap rounds out
  a goal the field has already worked on; a goal with little answered beneath it
  is already shown as open in its own right, and a gap there would mostly restate
  it. The old rule (any single closed descendant) is replaced: `answeredBeneath`
  returns the set of closed descendants and the set of papers behind them, and a
  goal below either threshold is counted and logged as "skipped, too little
  answered beneath" (the return field is `skipped_too_little`, formerly
  `skipped_nothing_beneath`). `max_generated_gaps` **defaults to 1** — the config
  schema (now a documented `default`, with the key made optional in `budgets`),
  the `qx init` template, and a `maxGeneratedGaps(config)` defaults helper in
  `gaps.js` (returns 1 when the key is absent, mirroring `notesConfig`).
  `prompts/gaps.md` → `prompt_version: 0.6`: a generated gap is a finishing touch
  that rounds out a goal the field has already worked on, and no gap is returned
  unless one clearly earns its place.
- *Stated open questions later answered (I2).* The report adds **Stated open
  questions later answered**: the number (and list) of placed `stated_in_paper`
  open questions that have since gained at least one closed question beneath them
  (`metrics.stated_open_answered` in `report.json`; a summary row and a short
  section in `report.md`). Once answered such a node has children and is no longer
  a gap, so this surfaces gaps a paper named that the graph has since moved on.
- *Tests.* `tests/gaps.test.js` gains the threshold cases (under three closed, or
  three closed from one paper, skipped as too little; three closed from two papers
  earns a gap) and its existing cases give o2 a qualifying set of children;
  `tests/report-stated-answered.test.js` covers I2. The gaps prompt-version
  assertions (0.6) in `tests/phase-f.test.js` and `tests/phase-h.test.js`, the
  renamed `skipped_too_little` field, and the qualifying builds in
  `tests/phase-f.test.js`, `tests/phase-h.test.js` and `tests/g-fixes.test.js`
  are updated.

## Phase J: SPEC v0.8 (splitting over-full goals)

Source of truth: SPEC.md v0.8, "Splitting over-full goals", "Graph shape" (overflow rule) and "Building a graph" step 7. The first full run (mechinterp-decomposition) placed about 400 papers under only 45 goals: median 21 children, largest 187, against a band of 3 to 10. The breadth test stops a single paper from starting a goal, and the whole-graph restructure step runs only once, at the end, over a graph too large for one call. Splitting uses the aspects the goal notes already record. Implement J1 to J5 only.

### J1. `qx split <run>` (`src/split.js`, `prompts/split.md` 0.1, `schema/split.schema.json`)
- Over-full goal: an active open question (not a gap) with more than `fan_out_max` direct active children. Order: deepest first, then by children minus `fan_out_max`, descending.
- One call per over-full goal (the `place` model). Context: the goal (id, question, ideal), its parent, its goal note's aspects with their child ids and routes, and every direct child as `(id) [kind, papers: ...] question`, where a child goal's papers are those of its closed descendants. Output: `{ "intermediates": [ { "question", "ideal", "relation", "member_ids": [...], "aspect": "<the note aspect it comes from>", "rationale" } ] }`.
- Prompt rules (SPEC wording): one intermediate per aspect that gathers enough work; the question names the aspect as an aim (open-question writing rules, at most 250 characters, no method or testbed of one paper); members are the goal's own children; stated and generated gap questions go with their aspect; children that fit no aspect stay; return no intermediates when no grouping earns its place.
- Checks in code before review, each rejection recorded with its failed test: member ids must be direct active children (`shape`); at least 3 members whose closed questions (including closed descendants of member goals) come from at least 2 papers (`breadth`); no child in two intermediates (`shape`; drop the later proposal); question over 250 characters or more than one sentence (`writing`, reusing the existing checks).
- Self-review: one batched `reviewProposals` call per goal for its surviving proposals, proposal kind `intermediate`, with the goal, the proposed question, ideal, relation and members shown with their text. Tests: fit, breadth, gap gain, meaningfulness, writing.
- Apply each accepted intermediate with the same graph operation restructure uses for intermediates (new open node under the goal with `ideal` and `relation`, members moved under it; answers, relations and tags of moved nodes unchanged; nothing deleted). Record history entries with `step: "split"` and the `aspect`.
- Rounds: repeat (re-collecting over-full goals, including new intermediates) until none is over-full or a round accepts nothing; at most 4 rounds. Log per round: goals examined, intermediates proposed, accepted, rejected by test.
- Afterwards: set `needs_refresh` on the notes of every split goal (new intermediates have no note, so they are stale anyway) and reset the split goal's `surprise_load` to 0.
- Budget: respects `max_cost_usd` like other steps; resumable (re-running examines whatever is still over-full).

### J2. During placement
- `placeRun` calls `splitRun` after each periodic notes refresh when `config.notes.split_during_place` is true (default true; add to the config schema, `qx init` template and defaults helper), then refreshes notes again only for goals the split changed.

### J3. Run order
- `qx run` order becomes: search, screen, fetch, extract, verify, seed, notes, place, notes, split, notes, source, restructure, notes, gaps, roots, report.

### J4. Restructure size guard
- Before calling the model, `restructure` estimates its prompt size (characters / 4). Above `restructure.max_prompt_tokens` (config, default 150,000) it skips with the log line "Restructure skipped: the graph is too large for one call (about N tokens); splitting handles over-full goals", records the skip in the report, and exits successfully so a chain continues.

### J5. Report and tests
- Report: the "Splits" metric (intermediates created, rejected by test, goals still over `fan_out_max`) and a short section listing each split goal with its new intermediates.
- Tests with mocked models: over-full detection and ordering; a proposal with members from one paper rejected before review (`breadth`); one with a non-child id or overlapping member rejected (`shape`); an accepted split moves the members and keeps their answers and tags; a second round splits an over-full intermediate; rounds stop when nothing is accepted; notes flagged and surprise load reset; placeRun calls split after a periodic refresh when enabled and not when disabled; the restructure size guard skips and exits successfully; prompt versions.

**Implemented (J1–J5).**

- *Split step (J1).* `qx split` (`src/split.js`, `prompts/split.md` `0.1`, validated
  by `schema/split.schema.json`) finds over-full goals (active, non-gap open
  questions with more than `fan_out_max` direct active children), orders them
  deepest first then by overage, and makes one `place`-model call per goal with the
  goal, its parent, its goal note's aspects (with child ids and routes) and every
  direct child as `(id) [kind, papers: ...] question` (a child goal's papers are
  those of its closed descendants). Before review it rejects, each recorded with its
  failed test (`category: goal`): a proposal naming a non-child or no member
  (`shape`), a member already taken by an earlier intermediate (`shape`; the later
  proposal is dropped), a question over 250 characters or more than one sentence
  (`writing`, reusing `violatesWriting` exported from `gaps.js`), and an
  intermediate with fewer than three members or whose members' papers number fewer
  than two (`breadth`). Survivors go through one batched `reviewProposals` call per
  goal (kind `intermediate`), and accepted ones are applied with `insertIntermediate`
  (now also storing the intermediate's `relation`) under `step: "split"` with the
  aspect in the reason. Rounds re-collect over-full goals (including new
  intermediates) until none is over-full or a round accepts nothing, at most four;
  afterwards every changed goal's note is flagged `needs_refresh` and its
  `surprise_load` reset. Budgets and resumability match the other steps.
- *During placement (J2).* `placeRun` calls `splitRun` after each periodic notes
  refresh when `config.notes.split_during_place` is true (default true;
  `splitDuringPlace` helper, config schema and `qx init` template updated), reloads
  the graph split wrote, then refreshes notes again (touching only the goals split
  flagged). A budget stop from split stops placement like its own.
- *Run order (J3).* `run-all.js` `ORDER` is now search, screen, fetch, extract,
  verify, seed, notes, place, notes, **split**, notes, source, restructure, notes,
  gaps, roots, report (`notes` four times). A `split` step and `qx split` command
  were added.
- *Restructure size guard (J4).* `restructure` estimates its built prompt size
  (characters / 4); above `config.restructure.max_prompt_tokens` (default 150,000)
  it logs "Restructure skipped: the graph is too large for one call (about N
  tokens); splitting handles over-full goals", writes `restructure_skip.json`, and
  returns `{ skipped: true }` successfully. A normal run clears the marker.
- *Report (J5).* `report.json`/`report.md` add `metrics.splits` (intermediates
  created, rejected by test, goals still over `fan_out_max`) and a "## Splits"
  section listing each split goal with its new intermediates and surfacing the
  restructure skip. `tests/split.test.js` covers every J5 item; `tests/run-order.test.js`
  is updated for the new order. Full suite: 274 pass.

## Phase K: SPEC v0.9 (matching raised questions to later answers)

Source of truth: SPEC.md v0.9, "Matching raised questions to later answers" and "Building a graph" step 7. In the first full run only 3 of 395 placed stated-in-paper open questions had a closed question beneath them. Implement K1 to K4 only.

### K1. `qx match <run>` (`src/match.js`, `prompts/match.md` 0.1, `schema/match.schema.json`)
- Raised questions: active open nodes with origin `stated_in_paper`. The raising paper and its date come from the node's `sources[0].source_id` and papers.json.
- Candidates (code): active closed nodes in the subtree of the raised question's parent goal, excluding the raised question's own subtree, whose earliest answer is from a paper other than the raising paper and is published in the raising paper's month or later. Over 40: keep the 40 with the most shared content words (lowercased, stop words and words under 4 letters removed). No candidates: skip without a model call.
- One call per raised question (the `place` model): the raised question, raising paper title and date, and candidates as `(id) question — answer [paper id, YYYY-MM]`. Output `{ "matches": [ { "id", "relation", "closeness": "full" | "partial" } ] }`. Prompt (SPEC wording): part-of, not kind-of; a candidate answers only if its finding addresses what was raised; most raised questions have no match; return `{ "matches": [] }` then.
- Checks in code: ids must be candidates (`shape`). A closed question matched to several raised questions keeps the match with closeness `full` over `partial`, ties to the earliest raised question; others are dropped and logged.
- Self-review: one batched `reviewProposals` call per raised question with surviving matches, proposal kind `match`, showing the raised question, raising paper and date, and each match with its answer, paper, date and relation. Tests: fit, grounding. Add the `match` kind to `prompts/review.md` (bump its version).
- Apply each accepted match with the existing move operation (closed node moved beneath the raised question; answers and tags unchanged; `relation` set to the match's relation). History entries with `step: "match"`. Set `needs_refresh` on the notes of every goal whose children changed (old parents and the raised question's ancestors).
- Resumable: record processed raised question ids in `runs/<run>/match_done.json`; a rerun skips them. Respects `max_cost_usd`.
- Log: raised questions examined, skipped without candidates, matched, matches proposed, accepted, rejected by test.

### K2. Run order
- `qx run` order becomes: search, screen, fetch, extract, verify, seed, notes, place, notes, match, notes, split, notes, source, restructure, notes, gaps, roots, report.

### K3. Report
- Extend "Stated open questions later answered" with, per raised question: the raising paper and date, the answering papers and dates, and the months between; plus the median lag. Add the "Raised and answered" metric.

### K4. Tests
- Candidate selection (subtree scope, own subtree excluded, raising paper excluded, earlier papers excluded, 40-candidate cap by word overlap); no call without candidates; invalid id rejected; a closed question matched twice keeps the full match / earliest raised; an accepted match moves the node and sets its relation, keeping answers; notes flagged; resumability via match_done.json; the review prompt shows a match block; prompt versions.

**Implemented (K1–K4).**

- *Match step (K1).* `qx match` (`src/match.js`, `prompts/match.md` `0.1`, validated
  by `schema/match.schema.json`) takes each active `stated_in_paper` open node as a
  raised question (its raising paper and date from `sources[0].source_id` and
  papers.json). `computeCandidates` gathers the active closed nodes in the raised
  question's parent-goal subtree, excluding the raised question's own subtree, whose
  earliest answer is from another paper published in the raising month or later; over
  40 it keeps the 40 sharing the most content words (lowercased, stop words and
  words under four letters removed). A raised question with no candidates is skipped
  with no model call. One `place`-model call per raised question returns
  `{ matches: [ { id, relation, closeness } ] }`. In code, a match naming a non-candidate
  id is dropped (`shape`), and a closed question matched to several raised questions
  keeps the closest match (full over partial, ties to the earliest raising paper
  then id). Survivors go through one batched `reviewProposals` call per raised
  question (new kind `match`, judged by fit and grounding; `prompts/review.md` →
  `0.7`, with a `match` branch in `buildProposalBlock`). Each accepted match is
  applied with `move` (the closed node beneath the raised question, answers and tags
  unchanged, `relation` set), under `step: "match"`; the raised question keeps its
  origin. Notes are flagged `needs_refresh` for every old parent and the raised
  question's ancestors. Resumable via `runs/<run>/match_done.json`; respects
  `max_cost_usd`.
- *Run order (K2).* `run-all.js` `ORDER` is now search, screen, fetch, extract,
  verify, seed, notes, place, notes, **match**, notes, split, notes, source,
  restructure, notes, gaps, roots, report (`notes` five times). A `match` step and
  `qx match` command were added.
- *Report (K3).* "Stated open questions later answered" now lists, per raised
  question, the raising paper and date, the answering papers and dates, and the lag
  in months, with the median lag; `metrics.raised_and_answered`
  (`{ count, total, share, median_lag_months }`) and a summary row were added.
- *Tests (K4).* `tests/match.test.js` covers candidate selection (scope, own
  subtree, raising/earlier exclusions, the 40-cap by word overlap), no call without
  candidates, an invalid id dropped as `shape`, full-over-partial dedup, an accepted
  move with its relation and answers, notes flagged, `match_done.json` resumability,
  the match review block, and prompt versions; `tests/run-order.test.js`,
  `tests/prompts.test.js` and `tests/phase-f.test.js` are updated for the new order
  and review version. Full suite: 283 pass.

## Phase L: Orca export (`qx export orca <run>`)

Source of truth for the output: `orca-public/docs/IMPORT_FORMAT.md` (the
`orca-import/1` format, owned by the Orca repository; read-only here). SPEC.md is
unchanged by this phase.

- *Command.* `qx export orca <run>` (`src/export-orca.js`) writes
  `runs/<run>/orca-import.json`, built from `graph.json`, `papers.json` and the
  stage 1 records. The source block is key `question-extraction:<run>`, name
  `question-extraction`, version from SPEC.md's `Version X.Y` line, and
  `generated_on` today (local date).
- *Questions.* Every active node, `id` = node id, `parent` = its first parent
  (`null` for roots; a node with more than one parent uses the first and lists the
  rest in `warnings`). Nodes with origin `stated_in_paper` carry `raised_by` (the
  raising paper's link, from `sources[0].source_id` and `papers.json`), a field the
  importer currently ignores and Orca will use later.
- *Answers.* One per answer on each active closed node, `id` =
  `<node id>:<paper id>`, with the paper's link, title, published date and venue
  (`publisher` = the venue if `papers.json` records one, else `arXiv` for an arXiv
  paper, else omitted) and the checked answer as `comment`.
- *Tag groups.* `kind` (answered / goal / review_goal / paper_open / ai_open, by
  origin — a node with a `gap_type` is `ai_open`), `answer_type`, `central`,
  `answer_check` (from the verification pass; not shown on cards) and `gap_type`.
  The `central` and `answer_check` tags are read by matching each graph answer back
  to its stage 1 question (by evidence anchor and answer text).
- *Validation.* The whole file is validated against every rule in
  IMPORT_FORMAT.md before writing (unique ids, parents exist, no cycles, text ≤255,
  answer url/title/date, tag references). A question over 255 characters is
  shortened at a word boundary ending in `…` and noted in `warnings`; any other
  violation stops the export with a clear list and writes nothing. The command
  prints counts (questions by kind, answers, warnings) and the output path.
- *Tests.* `tests/export-orca.test.js` covers the tag mapping for each origin
  (including split intermediates and generated gaps) and answer type, `raised_by`,
  first-parent choice with a warning, central and answer-check tags, the publisher
  rule, shortening of an over-long question, the format rules (both the passing
  build and each failing case), and that a validation failure stops the export
  without writing a file. Full suite: 294 pass.

## Phase M: retrospective (`qx retro <run>`)

A read-only look back over a finished run that measures how well the extractor's
placement and prediction decisions held up as later papers arrived, so the
extractor can be tuned. SPEC.md is unchanged by this phase; the step adds no
graph operation and makes no model or network call.

- *Command.* `qx retro <run>` (`src/retro.js`) writes `runs/<run>/retro.md` (plain
  sentences plus tables) and `runs/<run>/retro.json` (the same numbers), reading
  `graph.json`, `notes.json`, `papers.json`, the stage 1 records, `usage.jsonl`
  and `orca-import.json` if present. It writes nothing else.
- *Placement order.* Papers were placed in publication order, node ids (`c#`,
  `o#`) rise in creation order, and `graph.history` is in order; those facts let
  it tell, for any node, which papers were placed before it was created. One limit
  is stated in the report: a `move` history entry (the match step) does not record
  a node's previous parent, so a matched closed question's pre-match placement
  cannot be recovered exactly — only that it lay within the raised question's
  parent-goal subtree (the match candidate rule).
- *Sections.* (1) Surprise calibration: outcome shares from the notes'
  `check_counts`, by half-year of the paper behind each recorded surprise, and for
  the 15 goals with the most checks; whether each `new_aspect`/`new_route` surprise
  later gained children from another paper; the surprise load if only `new_aspect`
  and `conflict` counted. (2) Placement and raised questions: closed questions
  under raised (`stated_in_paper`) questions placed there by placement versus moved
  by match, and whether the raised question predated the answering question's
  creation. (3) Take-up of raised questions, joined to their stage 1 kind, by kind,
  depth, papers under the parent goal and raising half-year, plus a six-month
  take-up rate and the join failures. (4) Goal growth for placement goals and split
  intermediates (papers at creation versus end, growth after creation, single-paper
  goals by creation path) and the seed-review goals. (5) Shared questions by answer
  type, and every replication and dispute answer with whether an earlier answer and
  a named earlier work exist. (6) Tag audit from `orca-import.json` (counts, shares,
  unused values, >40% defaults). (7) Cost by step and placement cost per paper over
  placement order.
- *Tests.* `tests/retro.test.js` builds one small run by hand (a match-moved
  answer, a split intermediate created after placement, a replication with and
  without an earlier answer, a dispute that names earlier work, an unused tag value
  and a default) and checks each section's counts, plus that the two files are
  written. Full suite: 302 pass.

## Phase N: SPEC v0.10 (fixes from the first full run's retro)

Source of truth: SPEC.md v0.10. The changes come from `qx retro` on
mechinterp-decomposition: new routes were 44% of all checks and dominated the
surprise load; placement filed only 5 of 212 answers beneath the raised questions
they answered (matching moved the other 207); replications and disputes sat alone
rather than with the work they name; and the export's tags were mostly defaults.
Implement N1 to N5 only.

### N1. Surprise counts only new aspects and conflicts
- `notes.js`: `new_route` is still classified and recorded in the note's
  `surprises` list (and its route added to the aspect), but only `new_aspect` and
  `conflict` count — toward `surprise_load`, toward flagging a parent for refresh
  (`recordedSurprise`), and nowhere else. A new exported helper
  `surprisesSinceRestructure(note)` returns the counted surprises (new aspects and
  conflicts) since the last restructure, used by the restructure surprise block
  and the report's "most accumulated surprise" list (both already select goals by
  `surprise_load`, so they ignore new routes automatically).
- `prompts/notes.md` → `0.4`: the check table marks `new_route` as "not a
  surprise" and says to add its route to the aspect anyway.

### N2. Raised questions are placement targets (`prompts/place.md` → 0.6)
- Investigation: before this change, `buildGraphOutline` marked a raised
  (`stated_in_paper`) question only as `[gap]` — identical to a generated gap —
  and the place prompt's order never mentioned filing an answer beneath one, so a
  raised question read as a dead-end gap, not a target. That is why placement put
  only 5 of 212 answers there.
- `buildGraphOutline` now marks each raised question `[raised by <paper>,
  <month>]` (one short marker). `prompts/place.md` gains step 4.2 and a new
  `answer_raised` decision (`schema/place.schema.json`); `place.js` turns each
  `answer_raised` into a `match`-kind self-review proposal (fit and grounding,
  exactly as the match step), files the closed question beneath the raised
  question with its `relation` on accept, and falls back to the raised question's
  parent goal on reject. `prompts/review.md` → `0.8` notes that `match` proposals
  now also come from placement. The match step is unchanged and already skips a
  closed question already beneath the raised question (its candidate rule excludes
  the raised question's own subtree).

### N3. Replications and disputes name their earlier work
- `schema/stage1.schema.json`: a new `questions[].replicates`, required for
  `replication` answers exactly as `disputes` is for `dispute`. `prompts/stage1.md`
  → `0.8` and the skill describe it.
- `place.js`: for a replication or dispute whose named work resolves to a corpus
  paper (`src/named-work.js` — by arXiv id, DOI, or a close title match against
  `papers.json`), that paper's own closed questions are offered first in the place
  prompt as `same_as` candidates, so both answers collect on one question.

### N4. Export tags are exceptions, not defaults (`src/export-orca.js`)
- No `kind` tag on answered (closed) questions; no `answer_type` tag on `direct`
  answers; the `answer_check` group is removed (verification is run bookkeeping).
  Each tag group now declares only the values at least one item carries, and a
  group no item uses is dropped. A `replication` or `dispute` answer whose named
  work is not answered on the same question has `" Repeats: <work>."` or
  `" Conflicts with: <work>."` appended to its comment (the name from the stage 1
  record).

### N5. Single-paper goals counts only goals
- `report.js`: the single-paper-goals metric counts only goals — open questions
  other than raised (`stated_in_paper`) and generated questions.

**Tests.** `tests/phase-n.test.js` covers: the surprise load and parent-refresh
ignoring `new_route` (and a lone new route changing neither); a closed question
placed beneath a raised question passing self-review, gaining its relation, and
then being skipped by match; `resolveNamedWork` by id and title; a replication
naming a corpus paper offered that paper's question first; `replicates` required
in stage 1 validation; the export omitting default and bookkeeping tags and unused
values and appending the named work (and not appending when it is already on the
same question); and the single-paper metric excluding raised and generated
questions. Prompt-version assertions across the suite are updated (stage1 0.8,
place 0.6, review 0.8, notes 0.4). Full suite: 312 pass.

## Phase O: `qx link-named` (better named-work resolution and a linking step)

Source of truth: SPEC.md v0.10 "Definition of a closed question" (which now
describes `qx link-named`). The first full run was built before placement offered
named works as `same_as` candidates, so its replications and disputes sit on their
own questions rather than beside the work they name. `qx link-named` does that
linking afterwards, and the resolver is strengthened. Implement O1 to O4 only; no
other step, prompt or SPEC changes.

### O1. Resolver (`src/named-work.js`)
- `resolveNamedWork(name, papers, namingPaperId)` now returns an **array** of
  candidate paper ids (was a single id). It adds a **first author and year** match:
  `parseAuthorYear` parses "Wu et al. (2025)", "Gorton and Lewis (2025)",
  "Chanin et al., 2026", "Smith & Jones 2024" and accented names, and the surname
  (case- and accent-insensitive, via `surnameOf`) and year are matched against
  `papers.json`. Id, DOI and title matching are kept, and the first strategy that
  matches returns **every** paper it matches — author–year often matches several,
  which the linking step disambiguates. A paper never resolves to itself. Placement
  (`buildPaperQuestions`) and the exporter use the same resolver and handle the
  array (offering every candidate's questions; appending only when no candidate is
  already on the same question).

### O2. Replications without a named study
- For each `replication` answer whose stage 1 record has no `replicates`, one
  Sonnet call (`prompts/relabel-replication.md`, `schema/relabel.schema.json`) with
  the answer, its question and the paper's cached text (abstract if no text)
  returns the earlier study it repeats, or the correct type (`direct`/`partial`/
  `null`) when none is named. The result is written to the stage 1 record
  (`replicates`, or the corrected `answer_type` with the original kept in
  `verification`, as a verification correction does) and to the graph node's
  answer. The step never runs extraction — the stage 1 prompt version is unchanged,
  so re-extraction is avoided.

### O3. Linking (`src/link-named.js`, `qx link-named <run>`)
- For each replication or dispute answer whose named work resolves to one or more
  **placed** papers (never its own), the candidates are those papers' closed
  questions. One Sonnet call (`prompts/link-named.md`, `schema/link.schema.json`)
  decides whether one candidate is the **same** closed question (same meaning,
  compatible scope); Opus self-review (`prompts/link-review.md`, reusing
  `schema/review.schema.json`, batched per answer) judges fit, scope and grounding.
  An accepted link moves the answer (with its type, anchor and `disputes`/
  `replicates`) onto the earlier question via `addAnswer`; the later question's
  answer is removed (`removeAnswer`), and if it is then empty it is marked
  `removed` (`removeNode`, a new `remove` history action). Notes are flagged for
  every goal whose children changed. All changes are recorded in `graph.history`
  under `step: "link_named"`. Resumable via `link_named_done.json`; respects
  `max_cost_usd`; usage is logged under step `link_named`. New graph-schema
  additions: the `remove` history action and optional `replicates`/`disputes` on an
  answer.

### O4. Report and export
- The report's shared-questions section already counts active closed nodes with two
  or more answers, so it reflects the new links with no change. The exporter is
  unchanged: a linked dispute or replication now shares a question with the earlier
  answer, so `onSameQuestion` is true and no "Conflicts with:"/"Repeats:" is
  appended.

**Tests.** `tests/phase-o.test.js`: author-year parsing (et al., two authors,
comma and ampersand forms, accents); ambiguous author-year returned as several
candidates; self-exclusion; an accepted link moving the answer and removing the
emptied question (with the history entries); a rejected link changing nothing; a
replication with no named study relabeled (record and node, original kept);
resumability via `link_named_done.json`; and the export of a linked dispute
carrying no appended text. The Phase N resolver tests move to the array API. Full
suite: 322 pass.

## Phase P: SPEC v0.11 (late papers, consolidation, order sensitivity)

Source of truth: SPEC.md v0.11 "Late papers", step 4.2, "Prediction and surprise > Timing", "Looking back at a run" and "Evaluation > Order sensitivity". Motivation: the first full run's window began at 2025, so adding older papers or non-arXiv sources means placing papers after later ones. An audit found that placement's raised-question targets (N2) are not date-filtered (matching's are), and that `qx retro` reconstructs placement order by sorting on publication date rather than reading it.

### P1. Recording order, date-safe placement, late-aware notes and retro
- *Graph record* (`schema/graph.schema.json`, `graph.js`): `papers[].placed_seq` (integer >= 1) and `papers[].late` (boolean) on placed papers; top-level optional `consolidated_through_seq` (integer >= 0, used by P2). A helper `placementOrder(graph)` returns placed paper ids in placement order: by `placed_seq` when every placed paper has one; otherwise (a pre-v0.11 graph) by publication date, then id. When `qx place` first runs on a graph lacking positions, it assigns `placed_seq` to the existing papers in that fallback order (all `late: false`) before placing anything.
- *Late* (`place.js`): a paper is late when its publication month (YYYY-MM) is earlier than the latest publication month among papers already placed. Each successfully placed paper gets `placed_seq = max + 1`; a retried paper gets its seq when it finally succeeds.
- *Raised-question targets* (`graph.js` `buildGraphOutline`, `place.js`): the outline takes the placing paper's month; a raised question whose raising paper's month is later is rendered as `[gap]`, not `[raised by …]`. In code, an `answer_raised` whose target was raised later than the placing paper is invalid and falls back to the raised question's parent goal, with the reason recorded. For chronological runs this changes nothing. No prompt-version bump (prompt text is unchanged).
- *Notes* (`notes.js`): a child closed question is late when every paper behind its answers is marked late in `graph.papers`. Its check outcome is recorded with `late: true` (surprise entries carry the flag); it adds nothing to `surprise_load`, does not flag the parent, and is counted in a separate `check_counts_late` instead of `check_counts`.
- *Retro* (`retro.js`): placement order from `placementOrder` (not a date sort); raised-question waiting times still use publication dates; a new line in the intro gives the number of late papers (0 for pre-v0.11 graphs); section 1 excludes late outcomes; the intro sentence about publication order is reworded when late papers exist. *Report* (`report.js`): the metrics list gains "Late papers placed".
- *Tests:* `tests/phase-p.test.js` (P1 part).

### P2. Consolidation (`qx consolidate <run>`, `src/consolidate.js`)
Replaced by Phase T, `docs/CONSOLIDATION.md`.
- Finds late papers with `placed_seq > consolidated_through_seq` (default 0). None -> no model call, exit cleanly.
- Touched goals: active, non-gap open questions that are the parent of an active node carrying an answer from one of those papers, or the parent of a raised question sourced from one, plus each such goal's parent.
- Deepest first: rewrite each touched goal's note as a first note (no previous note in the context, nothing classified; the existing `surprises` list and `surprise_load` are kept). Then split over-full touched goals only (`splitRun` gains an `onlyGoals` option). Then one restructure pass with a focus list (`restructureRun` gains `focusGoals`; `prompts/restructure.md` gains a `{{FOCUS}}` block, "Goals that late papers were added beneath — examine these first", and its `prompt_version` is bumped). Then set `consolidated_through_seq` to the highest `placed_seq` handled.
- History entries under `step: "consolidate"`; usage logged under step `consolidate`; respects `max_cost_usd`; on a budget stop `consolidated_through_seq` is not advanced, so a rerun repeats it.
- Run order (`run-all.js` ORDER): `consolidate` then `notes` immediately after the `notes` that follows `place`.
- *Tests:* `tests/phase-p.test.js` (P2 part), mocked model only.

### P3. Order sensitivity (`qx order-test`, `qx compare-graphs`)
- `config.placement_order`: optional `{ "mode": "publication" | "shuffled", "seed": <int> }` (schema updated); default publication. Shuffled mode orders pending papers by a seeded deterministic shuffle.
- `qx order-test <run> --sample 80 --seed 7 --budget 25`: picks a sample of the run's verified papers, stratified by publication quarter (seeded), and creates `runs/<run>-order-a`, `-order-b` (publication order, a repeat of A) and `-order-c` (shuffled). Each gets a copy of the config (renamed, `max_cost_usd` = budget), a `papers.json` holding only the sample, and the sample's stage 1 records (no re-extraction or re-verification). Seeding runs once in A (seed, then notes); A's `graph.json` and `notes.json` are copied to B and C before placement. Each build runs place, notes, match, notes, split, notes. Then C is copied to `-order-c2`, which runs consolidate, notes, match, notes.
- `qx compare-graphs <runA> <runX>` (no model calls): closed questions are keyed by (paper id, normalized answer text) and unmatched keys are counted. Measures: adjusted Rand index of closed questions partitioned by direct parent goal, and by top goal (the root's direct children); Jaccard of the answer pairs that share a closed question; for each goal in A with >= 3 closed descendants, the best Jaccard over X's goals by descendant keys (mean, and share >= 0.5); goal count, mean and max depth, single-paper goals, raised questions with answers.
- `order-test` writes `runs/<run>-order-a/order-test.md` and `.json`: one table with columns A vs B (noise floor), A vs C (shuffled), A vs C2 (shuffled + consolidated), the total recorded cost of each build, and one plain paragraph on how to read it. Order-test run folders are added to `.gitignore`.
- *Tests:* `tests/phase-p.test.js` (P3 part): shuffle determinism, sample stratification, every compare metric on small hand-built graphs (identical graphs give ARI 1).

## Phase Q: SPEC v0.12 (gaps as the main output)

Source of truth: SPEC.md v0.12 "Building a graph" steps 10–12, "Generated questions and self-review", "Expanding gaps into studies", "Conflicts across branches" and "Evaluation > Backtest". Motivation: AI-written gaps are the part of the graph to put in front of labs and funders. The first run capped them at one per goal, did not save accepted gaps dropped by the cap, and could not see conflicts between answers in different branches (Gonçalo Paulo's transcoders-vs-SAEs result and Stepan Shabalin's pruned-neurons result, arXiv 2501.18823 vs 2610.24521).

### Q1. Gaps without a cap
- `budgets.max_generated_gaps` becomes optional with no default (schema: integer >= 1 when present); `maxGeneratedGaps(config)` returns Infinity when unset; the `qx init` template omits it.
- `prompts/gaps.md` -> 0.7: remove the "finishing touch" framing; with no cap, "Propose every gap that passes the tests below; most goals have between none and a few"; with a cap, keep "Propose at most N".
- `gaps.js`: with no cap, goals that already hold generated gaps are revisited, and existing gaps are in the context so novelty can reject repeats. A `gaps_done.json` maps goal id -> sorted child ids at the time of its gaps pass, so a rerun revisits only goals whose children changed (absent file -> every eligible goal). A proposal that passes review but is over a set cap is recorded as a `reject` with `failed_test: "cap"` (category `generated_gap`), never silently dropped.

### Q2. Conflicts across branches (`qx conflicts <run>`)
- `src/conflicts.js`, `prompts/conflicts.md` 0.1, `schema/conflicts.schema.json`. Candidates come by two routes, then are deduped: (a) a **tag route** — each active closed question is tagged once (objects and criteria) and two questions are candidates when they share >= 1 object and >= 1 criterion, or >= 2 objects; and (b) a **word route** — Jaccard >= 0.25 on the content words of question + answer text (content words as in `match.js`). Either route requires a different parent goal and a different paper; pairs are scored (2 x shared objects + shared criteria + word Jaccard) and each question keeps its top 8. Batches of 8 pairs per checking call on `models.place`. Each verdict: `same_comparison` (bool), `relation` ("agree" | "conflict" | "scope_explains"), `statement`, and for conflicts a proposed `gap` {question, ideal, relation}.
- Q2b (fix): candidate tagging, after the first build missed the c45/c1908 pair. Tagging is one `models.verify` (Haiku) call per batch of 20 closed questions against `prompts/compare-tags.md` 0.1 (`schema/compare-tags.schema.json`): objects (1–4, lowercase singular full names, abbreviations expanded) and criteria (1–3) from a fixed list with "other". Objects are normalized in code (lowercase, trim, strip a trailing plural "s", collapse whitespace). Results are cached in `runs/<run>/compare_tags.json` keyed by node id + a hash of the question text, so reruns reuse them; usage under `conflicts`; respects `max_cost_usd`.
- Self-review via `reviewProposals` with two new proposal kinds: `conflict` (grounding, scope) and the gap (the usual gap tests); `prompts/review.md` version bumped with the conflict criteria.
- Apply: `conflicts_with` [{id, statement}] on both nodes (graph schema); accepted gap added with `gap_type: "unresolved_dispute"`, grounds [idA, idB], placed by the SPEC rule (lowest common goal, or the earlier question's parent when that is the root). History under `step: "conflicts"`; usage under `conflicts`; `conflicts_done.json` keyed by pair for resumability; respects `max_cost_usd`. `qx conflicts <run> --dry-run` prints the number of closed questions still needing tags and an estimated tagging cost; once `compare_tags.json` covers every question, it prints the pair count and an estimated checking cost. It makes no call.
- Export (`export-orca.js`): append "Conflicts with: <title> (elsewhere in the graph)." per SPEC. Report: a conflicts count and list. Run order: `conflicts` after restructure's notes and before `gaps`.
- Q2c (relations): the first real run of `qx conflicts` (5,872 pairs) proposed 13 conflicts, all 13 rejected in review (6 scope-explained, 7 not real disagreements), and all 12 proposed gaps rejected (14 grounding, 6 scope, 4 writing — two questions in one sentence — 1 fit: the lowest-common-goal rule placed gaps under very broad goals). The motivating pair (c45 Paulo / c1908 Shabalin) was examined and correctly not a conflict — they test different comparisons, but the later result changes how the earlier one should be read. So the step is widened from conflicts to **relations across branches** (command name unchanged). Each pair gets one relation: `conflict`, `qualifies` (a later paper changes how an earlier result should be read without testing the same comparison → a `qualified_result` gap), `scope_gap` (results differ between settings no study bridges → an `untested_bridge` gap), or `agree`/`unrelated` (nothing recorded). The call names where each gap belongs (the parent goal of either question, or their lowest common goal when not the root — the most specific goal the gap fits), instead of the old lowest-common-goal rule. `prompts/conflicts.md` → 0.2 (five relations, three gap kinds, `goal_id`); `schema/conflicts.schema.json` updated (relation enum; `gap.goal_id` required for non-agree relations). Code checks before review: the gap is one question in one sentence and ≤ 250 characters (reusing `gaps.js`'s check); `goal_id` is one of the allowed goals; for `qualifies`, the "later" paper really is published later (same month allowed). `prompts/review.md` bumped with criteria for `qualifies` and `scope_gap`. Graph schema: `conflicts_with` becomes `relations` [{id, relation, statement}] (no existing entries to migrate); the `gap_type` enum (graph and `gaps.schema`) adds `qualified_result` and `untested_bridge`. Export: a conflict appends the "Conflicts with:" note to both answers; a qualification appends "Later work bearing on this: <later paper's title>." to the earlier answer. Report: counts by relation and a list. A `--recheck` flag ignores `conflicts_done.json` (but still reuses `compare_tags.json`) so pairs examined under prompt 0.1 can be re-examined; `--recheck --dry-run` prints the pair count and estimated cost.

### Q3. Expanding gaps into studies (`qx expand <run>`)
- `src/expand.js`, `prompts/expand.md` 0.1, `schema/expand.schema.json`. One call per generated gap (from gaps or conflicts) not yet in `expand_done.json`, shallowest gaps first, on `models.judge`. Context per SPEC (gap, grounds with answers, parent and note, two levels of sibling goals with their closed questions as patterns). Output: either `studies` directly or `subgoals` [{question, ideal, relation, studies}], each study {question, outcomes: [{outcome, implication, likelihood}]}.
- Code checks before review: 2–4 subgoals, 1–3 studies per parent, 2–4 outcomes, likelihoods sum to 1 ± 0.02, writing limits (250 characters, one question). Self-review kinds `subgoal` and `study` (the study verdict also covers outcomes); `prompts/review.md` version bumped.
- Graph: node `origin` enum adds `predicted`; optional `expanded_from` and `predicted_outcomes`. Sub-goals: kind open, origin generated, `expanded_from`. Studies: kind open, origin predicted, with `predicted_outcomes`. `isGap` treats predicted studies as gap-like (no children); goal metrics, gaps, split, restructure and notes ignore predicted studies and expansion sub-goals; gaps are never generated under expansion nodes.
- Export: sub-goals as AI-written questions; studies as questions with a new kind tag value "AI-predicted study"; outcomes are NOT exported to Orca yet. `qx expand` also writes `runs/<run>/studies.md` and `studies.json` (gap -> sub-goals -> studies -> outcomes, with the grounds' papers). History `step: "expand"`; usage `expand`; respects `max_cost_usd`; `--dry-run` prints the gap count and an estimated cost. Run order: `expand` after `gaps`.

### Q4. Backtest (`qx backtest`, `qx backtest-score`) and matching predicted studies
- `match.js`: predicted studies become match targets like raised questions; an accepted match also records `matched_outcome` (an outcome index or null) on the moved closed question. `prompts/match.md` version bumped.
- `qx backtest <run> --cutoff YYYY-MM-DD --budget N [--dry-run]`: creates `runs/<run>-bt-<cutoff>` with a copy of the config (`window.to` = cutoff, `max_cost_usd` = budget), a papers.json of the run's processed papers published on or before the cutoff, and their stage 1 records (no re-extraction or re-verification). Runs seed, notes, place, notes, match, notes, split, notes, restructure, notes, conflicts, gaps, expand (no source, link-named or roots). Refuses a cutoff earlier than `config.backtest_min_cutoff` when set.
- `qx backtest-score <bt-run> --against <run> [--dry-run]`: later answers = active closed questions in <run> whose earliest answer is published after the cutoff. Targets = the bt-run's generated gaps, predicted studies and raised questions. For each, the top 40 later answers by content-word overlap; one call per target (`prompts/backtest-match.md`, adapted from match.md) returns the answering ones and, for studies, the matched outcome; Opus self-review batched per target. Writes `backtest.md` and `.json` in the bt-run: take-up rates by target type (gaps by gap type and depth, studies, raised questions as baseline), months to take-up, and for studies the share whose matched outcome was the most likely one, plus the Brier score.
- *Tests* for each part in `tests/phase-q.test.js`, mocked model only.

## First run plan (after Phases A and B)

1. `qx init mechinterp-decomposition`, then edit `config.json` if needed.
2. `qx corpus search`, `qx corpus screen`, `qx corpus status`: check the in-scope count before fetching anything. If it is far above `max_papers`, narrow the terms or the section before continuing.
3. Pilot: set `max_papers` to 10, run fetch, extract-run, seed, place and report; read `report.md`.
4. Adjust prompts or config from the pilot, then raise `max_papers` and continue. After Phase C, finish with `qx run`.
