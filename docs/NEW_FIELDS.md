# New fields in every export (Phase Y)

Specified December 31, 2026. Number 4 of "The list since December 31, 2026" in `orca-public/ORCA_STATUS.md`. What the fields mean to Orca: `orca-public/docs/IMPORT_FORMAT.md`.

**Goal.** Orca can show where in a paper an answer comes from, rival approaches in color, what an AI-written question was drawn from, the work a dispute names, links to code, what was measured, and why a question moved. On December 31 these were put into an import file by hand, from this run's own files. From now on every export writes them, and an update keeps them current for the papers and pages it touches.

**Good enough when**
- `qx export orca mechinterp-decomposition` writes `where`, `names` and `drawn_from` exactly as in `tmp-out/orca-import-existing-data.json` (the file that is live), for every answer and question in both;
- the numbers under "Check" come out;
- an update that adds papers leaves no new question, answer or changed page without its fields, inside its own spending limit;
- a run without the new files exports as before.

**Not part of this phase:** later work that changes how an answer reads (`bears_on`), sentences written by AI for "What changed", "Tested on", adding the missing papers, and any change to `src/discover*.js`, `src/discovery/`, `src/venues.js`.

## Y1. Dates

40 of the 596 papers in scope carry a date later than the month in their arXiv number, by two months to two and a half years, because the index gave the date of the conference. "Scaling and evaluating sparse autoencoders" (2406.04093) says May 2025. 149 answers show such a date.

- **Which:** an arXiv number of the form `YYMM.NNNNN`, and `published` in a later month than `YYMM`. A date in the month before is right (submitted on the last day, announced on the first) and stays.
- **The right date** is the day of the first version, from arXiv's own API (`published`), asked for with `id_list`, at most 100 in one request, through the existing arXiv client with its pauses. Free.
- The old date goes to `published_source`, which exists already. A paper that has one is not asked again. When arXiv does not answer for a paper, nothing changes, and it is named.
- `qx corpus redate <run>` does this for an existing run, after what it does today. **The date has to change everywhere the run keeps it:** `papers.json`, `papers` in `graph.json`, and any other copy. Find them all and list them in the report.
- **Nothing is placed again.** `placed_seq`, `late`, and every placement stay. No paper is dropped because its corrected date lies before `window.from`.
- `qx update` does the same for papers that are in scope and not yet in the graph, before it chooses.

## Y2. Fields taken from the run's files, without AI

| Field | From | Rule |
|---|---|---|
| `where` (answer) | the answer's `evidence_anchor` | trimmed, line breaks as spaces, at most 200 characters, left out when empty |
| `names` (answer) | `disputes` and `replicates` of the stage 1 question | `{ kind, text }` with the words of the paper, at most 400 characters. `url` and `title` only when `resolveNamedWork` finds **exactly one** paper and it is not the paper itself. The sentence at the end of the comment stays as it is: Orca hides the repetition |
| `drawn_from` (question) | `grounds` of a question of origin `generated` | only ids that are in the export, each once, at most 20 |
| `cause` (question) | the last entry in `history` that added or moved the question (`add_closed`, `add_gap`, `add_open`, `insert_intermediate` for its new question only, `move`) | `split`, `consolidate`, `seed`: `tidy_up`. All others: `new_work`. Orca fills it in for changes it has already recorded, so the 443 groupings and 70 moves of December 28 get their cause |
| `approaches` (question) | `approaches.json` | below |
| `code_url` (answer) | `code_links.json` | Y3 |
| tag group `measured` (question) | `compare_tags.json` | Y4 |

**`approaches`.** For a page with `rivals`: `kind`, `choice` (at most 160 characters), and `items` with the stored `id`, `name` (50), `description` (160) and `questions`. Only children that are in the export with this page as their `parent`. An approach without questions is left out, and a page with fewer than two approaches gets none. A text that is too long is cut at a word and named in the warnings. **An entry with `held` (a text that says why) is not exported:** that is how a page is kept back after somebody has read it. `qx approaches` keeps `held` as long as the page has not changed. An entry whose page has changed since is still exported, with the children that are left, because leaving it out would take the colors off the page.

**`provides`** lists `where`, `names` and `drawn_from` always, `approaches` when `approaches.json` exists, `code_url` when `code_links.json` exists. For a kind that is listed the file is the whole truth, so a run without such a file must not list it.

## Y3. Links to code

About half of the papers say where their code is. `qx code <run>` finds it in the saved text (`cache/<id>.txt`), without AI, and writes `runs/<run>/code_links.json`: paper id, `url`, the words around it, the day, and the result of the check.

- **Hosts:** `github.com`, `gitlab.com`, `bitbucket.org`, each with owner and repository; anything after that, `.git` and a final dot are cut. Not `huggingface.co` (models and data). Not `anonymous.4open.science`: such copies are made for reviewers and disappear.
- **Whose code:** the link counts when one of the words code, source code, codebase, repository, repo or implementation stands within 110 characters before it, or when it stands in the first 5% of the text. Otherwise it is usually a library that the authors used: "provided in the dictionary_learning † † https://github.com/saprmarks/dictionary_learning code base" does not count. The first link that counts is taken. **Somebody else's code never counts,** even beside one of these words: "based on", "adapted from", "built on", "modified from", "the official implementation", "implementation by" and the like ("based on the implementation of OpenAI"). The same holds for a citation right before the link ("Marks et al. [2024b]"), "we follow", "provided in the code repository", "from the … repository" and "the dataset is available at". These words are looked for in the 80 characters before the link. Each record keeps the number of the rule it was made with (`rule`); after a change of the rule every paper is looked at again.
- **Does it exist:** one request without login for each link. 404 or 410: kept in the file, not exported. Any other trouble: exported, and asked again next time.
- A paper that was looked at is not looked at again unless its text changed.

On 62 papers whose text Claude read, this takes 24 links, all of them the authors' own, and leaves one of the authors' own out (MechIR). That is the right side to be wrong on.

## Y4. What was measured

`compare_tags.json` already says for each answered question what was judged. It becomes a tag group: key `measured`, name "What was measured", `applies_to` `question`, `multi` true, `show_on_cards` false.

| In the file | Key | Label |
|---|---|---|
| interpretability or monosemanticity | `interpretability` | Interpretability |
| downstream use (probing, steering, detection) | `downstream` | Downstream use |
| causal effect | `causal` | Causal effect |
| reconstruction or fidelity | `reconstruction` | Reconstruction |
| faithfulness to model computation | `faithfulness` | Faithfulness to the model |
| stability across seeds, layers or models | `stability` | Stability |
| theory or optimization behavior | `theory` | Theory and optimization |
| generalization across settings or modalities | `generalization` | Generalization |
| sparsity | `sparsity` | Sparsity |
| scaling and compute cost | `scaling` | Scaling and cost |
| feature splitting, absorption or composition | `splitting` | Splitting and absorption |

`other` is not exported. Only closed questions get it. The entry counts only while its `hash` fits the wording of today.

## Y5. Keeping them current

`qx update` and `qx consolidate` do this after the graph has its final form and before the reasons and the export, each inside the limit of the update:

1. **Code** of the papers that were added. Free.
2. **What was measured** for every answered question without an entry (`ensureTags`), about a cent for 20 questions. The 164 questions of the first update have none yet. **`ensureTags` checks the limit of the whole run (`budgets.max_cost_usd`, 450), which this run has passed: it would stop at once.** Give it the update's budget like the other steps.
3. **Approaches** for pages that are new or changed (`qx approaches` asks only for those), about 1.5 cents a page, **only when the run has an `approaches.json`**; otherwise one line says how to make one. Its own `--max-cost` is then what is left of the update.

A failure or the limit in 2 or 3 does not stop the update: the export is written with what there is, and the report says what is missing. A resumed update repeats nothing that is done. The report gets a line for each of the three.

`qx code`, `qx approaches` and a new `qx measured <run>` (only `ensureTags`, with an estimate, a question and `--max-cost`) do the same by themselves.

## Check

For `mechinterp-decomposition` as it is today, before `qx corpus redate`, `qx code` and `qx measured` have run:

| | |
|---|---|
| `where` | 2,263 of 2,263 answers |
| `names` | 45 answers |
| `drawn_from` | 260 questions |
| `cause` | 2,896 `new_work`, 415 `tidy_up` |
| `measured` | 1,760 questions; most of them Interpretability (521), then Downstream use (311) |
| dates to correct | 40 papers, 149 answers |

## In Orca

149 answers with a new date are 149 "edited answers" on "What changed". A small change there (after Phase 89) folds edits of nothing but the date into one line. **Import the corrected dates only when that is live.**

## Later parts

- **`bears_on`:** done as Phase AB1 (`docs/LATER_WORK.md`): 20 of the 30 held up, so only the 104 of 165 that were read one by one and hold up are exported, from `later_work.json`. `export.include_relations` stays as it is.
- **Sentences for "What changed":** specified as Phase AB3 in the same document.
