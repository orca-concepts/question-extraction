# Phase AB: later work that changes an earlier answer, and sentences for "What changed"

Specified January 1, 2027, by the Extractor chat. Numbers 4 and 6 of "The list since December 31, 2026" in `orca-public/ORCA_STATUS.md` (formerly 4f and 3c).

| Part | What | State |
|---|---|---|
| AB1 | The links that held up are exported (`bears_on`) | written and tested by the Extractor chat |
| AB2 | New papers get such links too, with a stricter reading | built, reviewed and run on January 1 |
| AB3 | One to three sentences above a section of "What changed" | built and reviewed January 1; not yet run with a real model. Orca's half (`orca-public/PHASE_91_SENTENCES.md`) is live |

**Good enough when** an update finds and reads these links for its own papers without anyone's help, at least 9 in 10 of what it shows are right, and it writes its sentences; all inside the update's own spending limit, about $1.50 for 30 papers.

## What the reading found

`qx conflicts` had recorded 165 relations (102 `qualifies`, 63 `scope_gap`). The rule was: Claude reads 30, and they are shown only if 27 hold up. **20 of 30 held up, so they are not shown as they are.** Then Claude read all 165 with fixed criteria: **104 hold up**, 84 of 102 `qualifies` and 20 of 63 `scope_gap`. The criteria:

1. Both halves of the sentence say what the answers say, and the later paper is really the later one.
2. The two studies are about the same thing, so the later one bears on the earlier one. A different model, kind of data or measure is fine only when the same claim is at stake.
3. The sentence says what changes for the earlier answer.
4. Somebody who cites the earlier result would want to know.

| Why it fails | How many | Example |
|---|---|---|
| Too far apart | 35 | Dictionary features help classify photos, but not stock prices: "transfer across domains differs" |
| Says nothing concrete | 13 | "… complicates the earlier claim"; "… bears on how it should be read" |
| Not written for readers | 8 | "A predicts … whereas B finds …"; "c38 finds …" |
| Says more than the answers | 3 | calls the earlier test "single-layer", which the answer does not say |
| Earlier and later swapped | 2 | "The earlier paper finds attribution patching poor", said of the later one |

Good ones: *"The later systematic inspection finds only about 15% of experts clearly monosemantic, with most polysemantic, which narrows the earlier qualitative impression that experts specialize in single concepts."* And: *"The later result shows fraction of variance explained can badly understate content error when a dominant principal component is reconstructed well, which changes how the earlier 31% versus 99.7% variance figures should be read."*

One reader, one reading: nobody has checked Claude's 104 a second time.

## AB1. What is exported (built)

- **`later_work.json`** in the graph's folder: `"<earlier id>|<later id>|<relation>"` → `{ hash, show, text?, why?, by, day }`. `hash` covers the sentence and both answers. When one of them changes, the reading no longer counts and the link stays out until it is read again. `text` replaces the recorded sentence; `why` says why one is held back.
- **The export** puts `bears_on` on the later answer (`docs/IMPORT_FORMAT.md` in `orca-public`, live since Phase 85a) for every relation with `show: true`, and lists `bears_on` in `provides` only when the file exists. Earlier and later come from the papers' dates; two papers of one day have none. At most 20 per answer, 400 characters each.
- **It does not depend on `export.include_relations`.** That switch also lets out the 81 questions an AI drew from the same relations, and those stay paused.
- `src/export-fields.js` (`laterWorkPairs`, `laterWorkHash`, `bearsOnFor`), `src/export-orca.js`, `src/runs.js`, `src/graph-project.js`, `tests/phase-ab.test.js`.
- **A new file must be able to get into the graph's own project.** Its `.gitignore` lists the files that belong to it, as of the day it was published, and Git refuses to save anything when one of them is not on that list: `go` would have stopped at its very end. `keepIgnoreList` (`src/graph-project.js`) now adds missing names right before `go` saves. So a new entry in `PROJECT_FILES` is enough.
- **Tried on the real graph and a local Orca:** the file is the live one plus 104 links from 72 later answers to 86 earlier ones. The import changed nothing else. The cards were looked at, at 1280 and 375 wide.

## AB2. New papers get them too

Today an update never looks for these links. The 37 papers of this week have 821 pairs that nobody has examined.

`qx later-work <run> [--dry-run] [--trial] [--max-cost N]`, in `src/later-work.js`. An update runs it after the notes and before the sentences and the export, inside its own limit, **only when `later_work.json` exists**; otherwise one line says so.

1. **Pairs.** `ensureTags`, then `computeConflictPairs`, as `qx conflicts` does. In an update, only pairs in which one question has an answer from this update's papers. Skip those in `conflicts_done.json` under the current version of `prompts/conflicts.md`.
2. **Finding.** The same instruction page and the same `place` model, 8 pairs a call. Only `qualifies` and `scope_gap` are taken. **The proposed gap question is ignored:** no code check on it, no question added, no note marked. Mark the pairs as done only after step 3 is saved.
3. **Reading, in place of `reviewProposals`.** `prompts/later-work.md` (below), `judge` model, 8 relations a call: both questions, both full answers, titles and dates, **already put in order by the code as EARLIER and LATER**, and the sentence from step 2. It answers `show`, and `text` or `why`. Code checks on `text`: 40 to 240 characters, one or two sentences, no internal number, no "A" or "B" as a name for a paper, no word from the list in `reasons.js` (`reasonTextProblem`), and every number in it stands in one of the two answers. One new try with the problem named; then `show: false`, `why: "The sentence could not be written."`
4. **Saving.** `linkRelation` for every one that was found, also those not shown, so that the record is complete; the reading goes to `later_work.json` with `by` = the model. After each batch, atomically.
5. **The report** of an update prints up to five that are shown, in full, and how many were found and held back.

Relations whose reading no longer fits (`hash`) are read again in the same step.

**`prompts/later-work.md`, the core of it:**

> A reader is looking at an EARLIER answer. Would the LATER answer change how they take it? Show the link only if all four are true.
> 1. **Same thing.** Both are about the same object and the same claim. A shared topic is not enough. Another model, kind of data or measure is fine only when the same claim is at stake.
> 2. **It changes something.** The later answer explains the earlier one, limits it, removes a premise, or finds the opposite elsewhere. You can say in words what a reader should now think differently.
> 3. **The two answers show it.** Use nothing else you know about these papers.
> 4. **Worth a click.** Somebody who cites the earlier result would want to know.
>
> Most proposals pass; about one in three does not. Typical failures: [the five rows of the table above, with their examples].
>
> If it passes, write `text` for that reader: one or two sentences, at most 240 characters. Start with what the later work found, then what that means for the earlier answer. Name the limits that the answer names ("in toy models", "in one case study"). Say "may" only when the link itself is a guess. Plain words, no praise, no "sheds light on", "complicates" or "bears on".

**The trial, before anything of it is shown.** `--trial` reads the 165 again without looking at `later_work.json`, writes `later-work-trial.json` and `.md`, and compares with Claude's reading. About $0.75, with Miles.
- **Passed** when at least 9 in 10 of those it shows are among Claude's 104, and it shows at least 70.
- The `.md` prints every one where the two differ, in full, with both reasons. A difference may be Claude's mistake.
- Not passed: one change of the instruction page, one more trial. Still not: the step saves its findings with `show: false` and `why: "waiting to be read"`, and Claude reads them.
- **Claude's 104 stay as they are**, whatever the trial says; the trial replaces nothing.

**Known and left:** the pair that Gonçalo Paulo named (`c45` with `c1908` and `c1906`) is not among them. It was examined and found unrelated twice, so the finding question misses some. The trial puts these two pairs through step 2 three times and prints the answers; nothing depends on it. A better finding question would mean examining all 6,491 pairs again, about $10.

## AB3. Sentences for "What changed"

**The style, chosen January 1** (Miles: the one most helpful and informative to researchers): **what the new results say together, then where it stops.** Not a list of topics, not a count (the page has the counts), not "before and now" (what people believed before is nowhere in the graph). The three for this week, written by Claude from the answers; they are the examples in the instruction page:

| Section | Sentence | Drawn from |
|---|---|---|
| `new_questions` | Several new papers read language models from their own neurons, without training a dictionary first, and find that a small part of them carries a behavior. One test, in a single block of an image generator, went the other way: holding such neurons at their average left the object in the picture. | `c2184`, `c2183`, `c2226` |
| `disagreements` | One paper disputes that single neurons are hard to interpret. It finds that most have one main job, and that what a dictionary learned in image models was mostly near-copies of single neurons. Its count for language models is preliminary. | `c2168`, `c2169` |
| `new_angles` | Two common tests come into question. In looped models, removing a feature at one step understates its effect, because the next step repairs most of it. And in a network that plays Chinese checkers, facts that a probe reads well can still fail tests of whether the network uses them. | `c2205`, `c2234` |

`qx sentences <run> [--dry-run]`, in `src/sentences.js`. An update runs it last, right before the export, inside its own limit. A tidy-up writes none.

1. **The sections,** from what this update added (`node_ids_at_start`): `disagreements` (new answers of type `dispute`), `new_angles` (`newAngleFor`), `first_answers` (answers on questions that had none), `new_questions` (every new answered question). **A section with fewer than three entries gets no sentence:** the page shows them all anyway. Questions and answers that a person added in Orca are not entries.
2. **Writing.** `prompts/sentences.md`, `judge` model, one call for each section: every entry with its question, answer, paper and date. It returns `text` and `questions`, the one to three entries the text rests on. It may return nothing when the results have nothing in common worth saying, and that is a good answer.
3. **Code checks.** 60 to 320 characters, one to three sentences, `questions` among the entries, no internal number, no count of papers, questions or results in digits, every other number stands in one of the cited answers, and the word list of `reasons.js`.
4. **A second call** (`judge`) gets only the sentence and the cited answers, and goes through it claim by claim: does an answer say this, with the same limits? **A reader must be able to see each claim in what is cited:** "several papers" needs at least two cited answers from different papers that say it, and a counterexample is one of the three. If it objects, one new try with the objection; then no sentence.
5. **`sentences.json`:** a list, newest first: `{ update, section, text, questions, hash, by, day }` or `{ update, section, none: "<why>" }`. Added to `PROJECT_FILES`.
6. **Export:** `sentences` at the top level, `[{ section, text, questions }]`, newest first, of **all** updates, so that earlier weeks keep theirs; `sentences` in `provides` when the file exists. One whose cited question is not in the file, or has no answer there any more, is left out. So is one where a cited answer says something else than when the sentence was written (`hash` covers the cited answers, as in AB1). Orca checks the same on its side (`basis` in `PHASE_91_SENTENCES.md`), so a correction by an owner takes the sentence away at once and not only after the next run. An Orca that does not know the field yet warns and ignores it.
7. The three above go into `sentences.json` as they are, `by: "Claude, written in chat"`, with `update: 3`. They cost nothing and are shown for this week.

About $0.30 for an update.

## For the whole phase

- Nothing is asked of the owner. A failed or stopped step never stops an update: one line, and the next update tries again.
- No run with a real model without Miles. Tests use made-up answers. `tests/fixtures` gets ten of the 165 (six that hold, four that fail).
- **On the real graph, without a model:** `qx later-work --dry-run` says 821 pairs for this week's papers and about $1.30; the export with `later_work.json` and `sentences.json` differs from the live file only in the two new fields.
- `SPEC.md` ("Relations across branches", "Exporting to Orca", a new version), `README.md` and `docs/RUN_A_GRAPH.md` (what an update costs) say what is new.

## What the runs of January 1 showed

**Where this differs from what stands above, this counts.**

- **The trial passed:** 81 of 164 shown, 73 of them among Claude's 104 (90%). Reading the differences: its 31 objections to Claude's links were mostly right (several of Claude's sentences said more than the two answers show), and its 8 additional ones are fine with the clearer wording. **So the 81 that both stand behind are shown, with its sentences, not Claude's 104.** It cost $1.54, not $0.75: most of the output is thinking.
- **Fresh candidates are harder than those of the trial,** which had passed a self-review in December. Of 584 pairs, the finding question proposed 172 links (one in three or four, not one in 40), and the reading showed 40. Claude would show 27 of them: ten do not hold up, three repeat a paper that is already named there. About 3 in 4, where 9 in 10 were asked for. $3.03.
- **Changed because of it (prompt 0.2):** it says that most proposals do not pass and names three more failures with examples (something else was tested; only fits it; a guess that suits every earlier test). `scope_gap` is no longer taken: 75 of 84 were held back, and they were half of the reading cost.
- **Version 0.2 on the last 237 pairs:** 12 found, none shown, all 12 rightly. $0.58. **Not shown yet: that it still lets the good ones through.** The January update will tell. If it shows none there either, read ten of those it holds back.
- **All 821 pairs of the 37 papers of updates 1 and 3 are done.** 108 links are shown, all read by Claude.
- **What it costs:** about $0.10 for each new paper, so about $3 for a month, sentences included.
- **The pair of Gonçalo Paulo:** asked about directly, the finding question now names it (`c45` with `c1906` 3 of 3 times, with `c1908` 2 of 3). Both were recorded; the reading shows the first and holds the second back. In a group of eight pairs it had been missed, so smaller groups would find more, for more money.
- **The review of the build found four mistakes, fixed:** "ViT-B/32" and "A test on ..." counted as papers called "B" and "A"; a model name that stands only in the question counted as an unknown number; the writer of a sentence for `new_angles` was not told what is new.

## Not now

An entry "Earlier answers that read differently now" on "What changed" and in the emails: when the first new links have been seen. A better finding question. The 81 paused questions. Sentences in the emails.
