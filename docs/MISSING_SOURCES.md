# Phase V: finding what the search misses

SPEC v0.16 → v0.17. December 28, 2026.

## Why

The search reads OpenAlex, limited to works that have an arXiv version, and matches a list of phrases. So it cannot see papers published only at a conference, or posts on lab sites and forums, and it misses arXiv papers worded differently.

Measured on December 28, 2026: of 99 references from 2025 and 2026 in a survey of the field (arXiv 2610.20139), the search had seen 81. Only 14 of the 595 papers in the graph are not from arXiv, and all 14 were picked by hand.

This phase builds two things:

1. **`qx discover`**: a list of what is missing, found by four routes that fail for different reasons, with a measurement of what is still missing afterwards.
2. **`qx structure-check`**: a test of whether the graph lacks structure because papers from before 2025 were left out.

Neither one changes the graph. Adding papers is a later, separate decision.

## V1. Files

Everything sits beside the run and never touches `config.json`, `papers.json`, `sources.json`, `graph.json`, `notes.json` or the run's own `usage.jsonl`.

- `runs/<run>/discovery/` (committed): `settings.json`, `candidates.json`, `sites.json`, `by-hand.json`, `usage.jsonl`, `report.md`.
- `runs/<run>/cache/discovery/` (already git-ignored): every raw response, reference list, abstract and page opening. **Abstracts and page text go only here, never in a committed file.** The repository is public.
- `runs/<run>/structure-check/`: `report.md` and `result.json` (committed) and `work/` (add `runs/*/structure-check/work/` to `.gitignore`).

`settings.json` is written with defaults the first time and can be edited: the extra words of V5, the venue list of V3, the held-out lists of V6, the topic words of V6, and the hosts to ignore in V4.

Every route saves progress as it goes. A rerun repeats no finished request unless `--refresh` is given.

## V2. Route 1: citations

**Backwards.** For every paper in the graph, get its full reference list. The saved texts have it removed, so fetch again.

- arXiv papers: the HTML version, through the existing arXiv client and its rate limit. Read the bibliography (`ltx_bibliography`) entry by entry. Keep the whole entry as text, plus every URL, arXiv id and DOI in it, and its title and year when they can be read reliably. If there is no HTML, use the PDF's text from the last references heading to the end.
- Papers not on arXiv: the links and references on the page.
- Semantic Scholar's references for the same paper, which are already split into title, year, venue and ids. Use them to fill in titles. The raw entry stays the source for URLs, because web pages are often missing from Semantic Scholar.

Report how many of the graph's papers gave a usable list, and name those that did not.

**Forwards.** From Semantic Scholar, every work published since `window.from` that cites a paper in the graph, or cites one of the 15 works from before `window.from` that the graph's papers cite most often **and pass the topic filter**. Taking the 15 most-cited older works without the filter would pick up GPT-2, "Attention Is All You Need" and Llama, which half the field cites; the filter keeps the 15 to older work about these methods. For each citing work, count how many of these it cites; "cites three or more" (the topic filter of V6) counts only works in the graph and these 15.

Semantic Scholar needs no key, but its unauthenticated limit is shared, so expect HTTP 429. Send at most one request a second, back off and resume like the other clients. If `S2_API_KEY` is set, send it as the documented header and never log it. Check the current official documentation for endpoints, batch sizes and page limits.

## V3. Route 2: conferences and workshops

The full list of accepted papers, not a search result, for each venue in `settings.json`. Defaults:

- NeurIPS 2025 and 2026, ICLR 2025 and 2026, ICML 2025 and 2026, COLM 2025 and 2026, TMLR from 2025: from OpenReview's API, or the conference's own published list where that is not possible.
- Every workshop on mechanistic interpretability at those conferences, including NeurIPS 2025 and ICML 2026. Look for others by listing the workshops and matching "interpretab" in their names.
- ACL, EMNLP, NAACL, EACL, TACL and BlackboxNLP, from 2025: from the ACL Anthology's published data.

A venue whose list is not public yet is reported as such, not skipped silently.

Also run every search term from `config.json` against OpenAlex **without** the arXiv restriction, keeping the date window, the field filter and `required_terms`. Do this with a new option on the existing functions; the existing search must behave exactly as before.

## V4. Route 3: sites

Nobody has to know the sites in advance: the reference lists name them.

1. Count, for each web host in the reference lists of route 1, how many of the graph's papers cite it. Ignore code and model hosts, publishers, DOI and preprint servers, and general news (a list in `settings.json`).
2. A host cited by two or more of the graph's papers is a **site**. So is any host already in the graph.
3. List every page of each site published since `window.from`, not only the cited ones:
   - LessWrong: its documented public API (`https://www.lesswrong.com/api`), by tag and by search. Take the tags for sparse autoencoders, interpretability and any other tag carried by posts that the graph's papers cite, and page through each to the end. The Alignment Forum shares these posts; keep one record of each.
   - Transformer Circuits: its index page, short updates included.
   - Any other site: its feed or sitemap, else the links on its index or research page.
4. Read `robots.txt` first and obey it. At most one request every two seconds per site, with the existing User-Agent.
5. If a site forbids this, needs a login, shows a bot check, or its list appears only when a browser runs its scripts, **do not work around it**. Mark it "by hand" in `sites.json` with the reason. Entries the developer puts in `by-hand.json` (`title`, `url`, `published`, `authors`, `venue`) are then treated like any other result of this route.

`sites.json` holds, for each site: how many papers cite it, how it was listed, how many pages were found, and how many are new.

Hosts cited only once are listed in the report with the entry that cites them, so a person can look through them.

## V5. Route 4: wider words

Search OpenAlex with the arXiv restriction, as now, using the extra words in `settings.json`. Defaults: "automated interpretability", "feature descriptions", "dictionary learning", "feature circuits", "circuit tracing", "attribution graph", "polysemantic", "monosemantic", "linear representation hypothesis", "concept manifold", "natural language autoencoder", "replacement model".

After routes 1 to 3, look at the arXiv papers they found that the search had never seen, and that pass the topic filter of V6. Report the words and two-word phrases most common in their titles and abstracts that no search term covers, with counts, as suggestions. Do not add them automatically.

## V6. Putting the list together

**One record for each work.** Match on arXiv id, then DOI, then OpenReview id, then normalized title. A conference paper and its arXiv version are one record, keeping both links. Titles that are close but not equal (word overlap from 0.6 up to 0.85) are not merged: note them on both as `possible_duplicate`. Record every route that found the work, and which papers or lists led to it.

**Status**, checked against `papers.json` and the graph with the same matching: `in_graph`; `judged_out` (already screened out; not screened again); `held_out_of_date` (published before `window.from`, by the earliest date known; kept for V8); otherwise `new`.

**Topic filter, free.** A `new` work goes on to screening if its title or abstract contains a topic word from `settings.json` (default: the search terms, the V5 words, "sparse autoencoder", "SAE", "interpretab", "superposition", "steering vector"), or it cites three or more of the works in V2 (only works in the graph and the 15), or it comes from an interpretability workshop. "SAE" matches only as a whole word (not inside "usages" or "phrases"). "interpretab" counts anywhere in a title; in an abstract alone it also needs one of: mechanistic, activation, neuron, latent, circuit — so that "interpretable" in an unrelated abstract does not pass. Bare "superposition" and "dictionary learning" also need one of `required_terms`. Everything else is `set_aside`, with the reason, and stays in the cache (only its count, by reason, is committed).

**What is still missing.** Lists kept aside to test the result:

- Default held-out lists: the references of arXiv 2610.20139, 2503.05613, 2510.01048 and 2604.16042 (surveys).
- Do not use a held-out list in route 1, and do not count its own citations in route 3. Finish the four routes, then see what share of its works from the date window the routes found: overall, for each route, and for works that pass the topic filter. Only then add what it holds to the candidates, marked `held_out_list`.
- Name every work on these lists that no route found, and say why where it can be told.
- For each pair of routes, give the overlap among works that pass the topic filter.
- Report a capture-recapture estimate (Chapman) of the number missed, from route 1 against routes 2 to 4. Say in the report that the routes are not fully independent, so the true number is probably higher.

## V7. Commands

- `qx discover search <run> [--only citations|venues|sites|words] [--refresh]`: the four routes and V6. No model call. Prints progress, and at the end what `report.md` says at the top.
- `qx discover screen <run> [--max-cost <usd>] [--yes] [--dry-run]`: screens the `new` works that passed the topic filter, using the existing `screen` prompt, schema and model, with the abstract, or the opening of the page when there is none (up to 2,000 characters). Shows the count and the estimated cost (use the average recorded cost of `screen` in the run's `usage.jsonl`) and asks "Continue? (y/n)". `--max-cost` defaults to 15. Results go in `candidates.json`; usage goes in `discovery/usage.jsonl`. Works with neither abstract nor page text are listed as `not_screened`.
- `qx discover report <run>`: rewrites `report.md` from the files. Both commands above call it.

**A second round.** After screening, `qx discover search --round 2` follows route 1, backwards and forwards, for the works newly found in scope. The report gives, for each round, how many new in-scope works it found. The advice in the report is to stop when a round adds fewer than 2% of the in-scope total.

**`report.md`**, in plain words, in this order: the total missing, and by source and year; the test against the held-out lists; the sites found, with counts, and those to list by hand; venues that could not be read; after screening, every in-scope work grouped by source, newest first, with title, date, link, the routes that found it and the reason it is in scope; the estimated cost of adding them, from the first update's cost for each paper (`updates/001/update.json`), with and without the notes refresh; possible duplicates; suggested search words. End it with a line crediting Semantic Scholar, with a link, as its terms ask.

## V8. `qx structure-check <run>`

The graph starts from papers of 2025. Its upper levels came from a review, and older work reached it only through that review. The question: **would the most influential older papers have created questions that the graph lacks?**

**Choosing.** From the backwards lists of route 1 (`qx discover search` must have run, else say so and stop), take works first published before `window.from` that are not in the graph. Order them by how many of the graph's papers cite them. Work down the list with the `screen` prompt, until 25 are in scope or 80 have been screened. Count every version of a work as one, and use the arXiv id's own month when there is one, so that a paper from 2024 with a 2025 conference date is judged by the earlier date.

**Running.** Make `structure-check/work/` a run folder of its own: a copy of `graph.json` and `notes.json`; a copy of `config.json` with `notes.split_during_place` false and `notes.refresh_every_papers` 100000; a `papers.json` holding only the chosen papers; an empty `usage.jsonl`. Then use the existing `corpusFetch`, `extractRun`, `verifyRun` and `placeRun` on that folder, oldest paper first. No notes refresh, split, match, tidy-up or export. The real run's files are never opened for writing; check this with a hash of each before and after.

Show the papers and the estimated cost, and ask "Continue? (y/n)". Options `--dry-run`, `--yes`, `--max-papers` (default 25) and `--max-cost` (default 15). An interrupted check resumes without repeating a finished call. Papers whose text cannot be read are named, and the next one in order takes their place.

**`structure-check/report.md`:**

1. The result, by this rule, which is fixed in advance. A "question created in this check" means a **goal placement itself proposed** (origin generated/restructure), not a question a *paper raised* (origin `stated_in_paper`): a raised question sits under an existing goal, so an answer filed beneath it did fit. The graph **is missing structure** if either:
   - a goal placement proposed was created within two levels of a root, and it holds answers from at least two of the older papers (questions the papers raised are listed in the report but do not count here); or
   - more than 10% of the older papers' answers were held as unplaced, or placed under a goal placement proposed in this check (answers under a raised question do not count).
   Otherwise it is not. By this rule the first update gives 0 of 164: its 12 non-direct placements are all under questions the papers raised.
2. The "did not fit" share here, and, as a comparison, the first update's own share. The first update's share is not a threshold (its 35 papers were placed before later steps and all 164 of their answers fitted under questions that already existed, so none was held): it is reported only to put this check's share in context. Work out the first update's figure from the `place` entries in `graph.history` (the answers those papers held as unplaced, or placed under a question created during the update), not from `node_ids_at_start`, which leaves out nodes that were not active.
3. Every new question created: the text, how deep it is, what it sits under, and which papers' answers are beneath it.
4. Every answer that was held, and every proposed new question that the review rejected, with the reasons.
5. For each paper: the title, the year, how many of the graph's papers cite it, and each of its questions with the full path where it landed.
6. The cost.

## V9. SPEC.md

- Version line: 0.17.
- After "Updating a graph", a short section "Finding what the search misses": the four routes and why there are four; that held-out lists measure what is still missing; that sites are found from what the graph's papers cite; that nothing is added to the graph by this step; and what the structure check asks and its rule.
- Wherever SPEC.md lists the files of a run, add `discovery/` and `structure-check/`.

## V10. How it is built (one search)

The search and the live `--sample` are **one program**, not two. The parts:

- **`src/discovery/requests.js` (`createRequester`)** — the single cached way to make a
  request. It picks the rate-limited client by host (LessWrong, OpenReview, ACL,
  Semantic Scholar, OpenAlex, else site), so the per-service limits stay; saves every
  answer under `cacheDir/http/` by a hash of method+URL+body (with `api_key` removed
  from the hash and the saved URL); a refused page (401/403/404) returns `{notOk,status}`
  and is saved; any other failure returns `{error}`, is not saved, and joins a
  `failures` list the report prints; it counts requests sent and read from the cache,
  per host. arXiv does not go through it (its pages are large and each reference list is
  already saved). `adaptClients` wraps the raw clients so the existing client functions
  (`s2References`, `lessWrongPostsByTag`, the OpenReview/ACL/site readers, …) flow
  through the requester unchanged; `qx corpus search` is untouched and sends the same
  requests as before.
- **`src/discovery/open-pages.js` (`openPages`)** — the single place that opens a work's
  page. It opens only works with an openable address that are not in the graph, not
  judged out, and have no text yet; picks the reader by address (LessWrong `/api/post`
  with the header lines dropped; a conference paper page via `abstractFromPaperPage`;
  else the article, filling a missing title from `og:title`/`<h1>` and a missing date
  from `article:published_time`/`datePublished`/`<time>`); never opens arXiv, OpenReview
  forum, PDF or doi.org addresses (those abstracts come from the arXiv/Semantic Scholar
  batch or OpenAlex); reads robots.txt once per host and obeys it; treats a bot
  check / login / error page as a failure; saves the first 2,000 characters and sets
  `page_cache`/`abstract_cache`; and marks a work left out by a limit
  `text_skipped: 'limit'`, or a failure `text_skipped: '<reason>'`.
- **The four routes are one function each** —
  `src/discovery/route-citations.js`, `route-venues.js`, `route-sites.js`,
  `route-words.js` — each lists works then calls `openPages`. The measurement
  (coverage table, held-out recall, suggested words) is `src/discovery/measure.js`; the
  shared helpers and candidate builders are `src/discovery/works.js`.
- **`discoverSearch({ dir, limits, outDir })`** is the one search. `--sample` only sets
  `limits` (from `src/discovery/sample-limits.js`) and `outDir`
  (`cache/discovery-sample/`); the search itself knows nothing of a "sample". A search
  with no limits and one with limits higher than the data give the same candidates.

Step-4 additions: LessWrong is searched for each of seven phrases and gains the tags
carried by the posts the graph's papers cite; other sites try the feed, then the
sitemap (all children, narrowed to the cited path segments when over 300 pages), then
the index and the cited pages; a later Semantic Scholar page that fails keeps the pages
already read, and failed seeds are retried once at the end (keyless, each wait is
capped so one work cannot stall the search); OpenAlex is a second forward-citation
source for works Semantic Scholar did not answer; `--round 2` follows citations only,
including in-scope works that have a DOI and no arXiv id. Step-5 additions: Semantic
Scholar titles are cleaned of a leading year, arrow and full stop; a title that is the
beginning of another (≥12 letters, year and first author agreeing where known) is
merged into the longer; non-arXiv reference links are taken from the article only; and
the Transformer Circuits index gives the headline (not the description), the month from
`data-date`, and never the site's own name.

## V11. Refinements so the full search is fast and misses less

- **Semantic Scholar is asked in nested batches** (`s2BatchEdges`): one POST per ~50
  papers for `citations`/`references`, paging a single paper only when its nested array
  came back shorter than its `citationCount`/`referenceCount`. A **circuit breaker**
  pauses Semantic Scholar after five refusals in a row (or once an hour of waiting has
  been spent), lets the other routes run, and comes back to the skipped works at the
  end. **OpenAlex is a second source for every forward seed** when a key is set (the
  union of the two). Each saved reference list records `s2_ok`, so a list saved while
  Semantic Scholar was refusing is asked for again. A later citations page that fails
  keeps the pages already read and marks the work incomplete, counted in the report.
- **Transformer Circuits references** are read from the Distill `<d-bibliography
  src="…">` BibTeX (or an inline bibliography), resolved against the page; an article
  with fewer than five references is not usable and is named.
- **The graph's non-arXiv articles** (Transformer Circuits, Goodfire, LessWrong, the
  Alignment Forum) have their citers followed by resolving each one's id from its title
  (`s2SearchMatch` / an OpenAlex title search), accepting a match only when the
  normalized titles are equal.
- **Sites** are listed from the feed, the sitemap (following a sitemap index to all its
  levels, dropping pages last changed before the window) AND the index together, joined
  by address; a narrowed large site always keeps the pages the graph's papers cite, and
  cited pages a listing lacks become works. **Web-article reference links** give one
  work per address (anchor and query dropped), never the page itself, a front page or an
  author page; the link's words are a note, not a title.
- **After every route**, `openPages` runs once more for each `new` work that still has
  no text, has an openable address, and passes the topic filter by title or has none.
- **The coverage table columns add up** (a never-opened work is counted). **LessWrong**
  is searched by seven phrases and by the core tags, plus the tags carried by two or
  more cited posts whose page has fewer than 1,500 posts; every tag and search is listed
  with its read count and whether it ended early. **ACL/EMNLP/NAACL/EACL/TACL** are
  filtered by the ordinary topic filter on title and abstract (BlackboxNLP is kept
  whole). **OpenAlex answers are cached**; the probe always asks and stores nothing.

## V12. Final hardening before the full search

- **Semantic Scholar**: the circuit breaker is passed through the adapters, so the
  end-of-search retry really runs; the retry happens after **every** route, not at the
  end of route 1; a failed batch keeps the chunks already answered and splits a
  too-large one down to a single paper; the probe treats only arXiv as required and
  goes on when Semantic Scholar refuses; a refused title search is "not asked", not
  "not found"; `cites_count` is the number of DISTINCT seeds a work cites (a set), so a
  citation seen by both services or on a retry is not double-counted; `neither` counts a
  seed only when neither service answered. The run ends with one plain line naming how
  many works are still owed, and the next run asks only for those.
- **Transformer Circuits**: only the entries the article's `<d-cite>` tags name are
  kept (the shared bibliography lists hundreds); the fewer-than-five rule applies only
  when no `<d-cite>` is found or the file is unreadable.
- **Dates/titles from sites**: `lastmod` filters but is never a date; an opened page's
  own title and date replace a link's words and an address guess (entities decoded); a
  LessWrong post's date is read from its header before it is stripped; status is
  recomputed after the final open (a page from before the window becomes
  `held_out_of_date`); feeds give titles and dates; front pages and `/w/`, `/tag/`,
  `/category/` pages are left out.
- **Title-only works**: looked up on OpenAlex for an abstract when a key is set; else
  screened on the title alone (`screened_on: "title"`, listed separately), and counted
  in the coverage table under "no abstract given by any service", not "never opened".
- **LessWrong counts**: the total is read from the first page, so a list that ends
  early can be seen.

END OF SPEC
