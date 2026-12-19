# Retrospective: mechinterp-decomposition

**Field:** Mechanistic interpretability

This read-only report looks back over the finished run and measures how well the extractor’s decisions held up as later papers arrived. It makes no model or network calls. Papers were placed in publication order and node ids rise in creation order, so, for any node, the papers placed before it was created can be read from the history.

It draws on 3024 nodes, 4153 history entries, 561 placed papers and 376 goal notes.

## 1. Surprise calibration

Across 2879 checked children, the outcomes were: expected 25% (723), new route 44% (1268), new aspect 29% (832), conflict 2% (56), unchecked 0% (0).

| Outcome | Share | Count |
| --- | --- | --- |
| expected | 25% | 723 |
| new_route | 44% | 1268 |
| new_aspect | 29% | 832 |
| conflict | 2% | 56 |
| unchecked | 0% | 0 |

Recorded surprises by half-year of the paper behind them (expected checks are not stored individually, so only surprises can be dated):

| Half-year | new_route | new_aspect | conflict |
| --- | --- | --- | --- |
| 2024-H2 | 61 | 58 | 9 |
| 2025-H1 | 286 | 303 | 20 |
| 2025-H2 | 198 | 119 | 4 |
| 2026-H1 | 385 | 195 | 11 |
| 2026-H2 | 338 | 157 | 12 |

The 15 goals with the most checks:

| Goal | Checks | expected | new_route | new_aspect | conflict |
| --- | --- | --- | --- | --- | --- |
| How can sparse dictionary learning be made into a faithful,… (o4) | 326 | 57 | 116 | 139 | 14 |
| How can the interpretability and monosemanticity of sparse … (o27) | 255 | 86 | 112 | 56 | 1 |
| How well do sparse dictionary latents support downstream us… (o33) | 205 | 48 | 112 | 40 | 5 |
| To what extent do sparse dictionary learning methods develo… (o23) | 170 | 35 | 74 | 60 | 1 |
| How can a neural network be decomposed into parts that carv… (o1) | 164 | 21 | 38 | 97 | 8 |
| Is the superposition hypothesis fundamentally valid, and ho… (o15) | 148 | 38 | 62 | 45 | 3 |
| What optimization target, if not sparsity, best yields inte… (o8) | 140 | 49 | 76 | 12 | 3 |
| How can the concepts learned by sparse dictionary methods b… (o45) | 130 | 42 | 53 | 32 | 3 |
| How can sparse dictionary learning be extended to represent… (o10) | 111 | 35 | 58 | 15 | 3 |
| How can the reconstruction error of sparse dictionaries be … (o5) | 108 | 34 | 61 | 12 | 1 |
| How can decomposition identify the network's mechanisms the… (o11) | 96 | 26 | 54 | 14 | 2 |
| How can sparse dictionary learning be made to recover a sta… (o32) | 96 | 24 | 52 | 16 | 4 |
| How can decomposition methods capture the geometric relatio… (o9) | 95 | 26 | 41 | 28 | 0 |
| To what extent can a network's architectural components, su… (o2) | 89 | 23 | 54 | 10 | 2 |
| To what extent does the linear representation hypothesis th… (o7) | 86 | 25 | 47 | 13 | 1 |

Of the recorded **new_aspect** surprises, 532 later gained children from at least one other paper (a "real" new aspect) and 297 stayed with one paper (3 could not be matched to a current note aspect).

Of the recorded **new_route** surprises, 1235 later gained children from at least one other paper and 33 stayed with one paper.

Counting all three surprise outcomes, the surprise load is 2156. If only new_aspect and conflict counted, it would be 888 — new routes make up the bulk of the load.

## 2. Placement and raised questions

212 closed questions now sit under a raised (stated-in-paper) question. Of these, placement filed 5 there directly and the match step moved 207 there.

Of the 207 moved, the raised question was already in the graph when the answering closed question was created in 205 case(s), and not yet in 2.

All 207 moved answers came from within the raised question’s parent-goal subtree.

_For match-moved answers the exact pre-match placement (same goal as the raised question, a sibling goal, or elsewhere) cannot be reconstructed: a `move` history entry does not store the previous parent. By the match candidate rule every moved answer came from within the raised question’s parent-goal subtree._

## 3. Which raised questions get taken up

110 of 395 raised questions have a closed question beneath them (28% overall take-up).

**By kind:**

| Kind | Raised | Taken up | Rate |
| --- | --- | --- | --- |
| dependency | 4 | 1 | 25% |
| explicit | 150 | 40 | 27% |
| future_work | 241 | 69 | 29% |

**By depth:**

| Depth | Raised | Taken up | Rate |
| --- | --- | --- | --- |
| depth 2 | 1 | 0 | 0% |
| depth 3 | 32 | 7 | 22% |
| depth 4 | 184 | 43 | 23% |
| depth 5 | 174 | 60 | 34% |
| depth 6 | 4 | 0 | 0% |

**By papers under parent goal:**

| Papers under parent goal | Raised | Taken up | Rate |
| --- | --- | --- | --- |
| 11+ | 192 | 51 | 27% |
| 1–2 | 41 | 9 | 22% |
| 3–5 | 86 | 22 | 26% |
| 6–10 | 76 | 28 | 37% |

**By raising paper half-year:**

| Raising paper half-year | Raised | Taken up | Rate |
| --- | --- | --- | --- |
| 2024-H2 | 5 | 2 | 40% |
| 2025-H1 | 117 | 47 | 40% |
| 2025-H2 | 69 | 27 | 39% |
| 2026-H1 | 121 | 28 | 23% |
| 2026-H2 | 83 | 6 | 7% |

Among the 312 raised questions old enough to have had six months before the run’s latest paper (2026-12), 54 were taken up within six months (17%).

Every raised question joined to its stage 1 stated open question (no join failures).

## 4. Goal growth

| Creation path | Goals | Median papers at creation | Median papers at end | Grew after creation | Single-paper at end |
| --- | --- | --- | --- | --- | --- |
| placement | 30 | 1 | 4.5 | 25 | 4 |
| split | 216 | 4 | 4 | 0 | 0 |
| seed review | 20 | 0 (created first) | 36 | 20 | 0 |

Single-paper goals at the end by creation path: seed review 0, placement 4, split 0.

Seed-review goals were all created before any paper was placed, so every paper under them arrived over time; 20 of 20 gained at least one paper, and the median seed goal holds 36 papers at the end.

_Placement-created goals start from their one proposing paper; split intermediates are built after all placement, so every member paper was present when they were created._

## 5. Shared questions

6 closed questions are answered by two or more papers.

| Answer type | Answers on shared questions | Shared questions carrying it |
| --- | --- | --- |
| direct | 8 | 5 |
| method | 1 | 1 |
| partial | 1 | 1 |
| theoretical | 2 | 1 |

**Replications (10):** 0 have an earlier paper’s answer on the same question, 10 do not. 0 name the earlier work they repeat. _The stage 1 schema has no field for the earlier work a replication repeats; only disputes record one._

**Disputes (34):** 0 have an earlier paper’s answer on the same question, 34 do not. 34 name the earlier work they conflict with (the stage 1 `disputes` field).

## 6. Tag audit

From orca-import.json (3014 questions, 2099 answers).

**kind** (applies to question; 3014/3014 items carry a value):

| Value | Count | Share of applicable | Flag |
| --- | --- | --- | --- |
| answered | 2093 | 69% | default (>40%) |
| goal | 246 | 8% |  |
| review_goal | 20 | 1% |  |
| paper_open | 395 | 13% |  |
| ai_open | 260 | 9% |  |

**answer_type** (applies to answer; 2099/2099 items carry a value):

| Value | Count | Share of applicable | Flag |
| --- | --- | --- | --- |
| direct | 1052 | 50% | default (>40%) |
| partial | 392 | 19% |  |
| null | 39 | 2% |  |
| method | 400 | 19% |  |
| replication | 10 | 0% |  |
| dispute | 34 | 2% |  |
| theoretical | 172 | 8% |  |

**central** (applies to answer; 560/2099 items carry a value):

| Value | Count | Share of applicable | Flag |
| --- | --- | --- | --- |
| yes | 560 | 27% |  |

**answer_check** (applies to answer; 2099/2099 items carry a value):

| Value | Count | Share of applicable | Flag |
| --- | --- | --- | --- |
| faithful | 1235 | 59% | default (>40%) |
| corrected | 864 | 41% | default (>40%) |

**gap_type** (applies to question; 260/3014 items carry a value):

| Value | Count | Share of applicable | Flag |
| --- | --- | --- | --- |
| missing_aspect | 97 | 3% |  |
| untried_route | 9 | 0% |  |
| missing_comparison | 92 | 3% |  |
| unresolved_dispute | 17 | 1% |  |
| unmet_dependency | 0 | 0% | never used |
| shared_assumption | 45 | 1% |  |

## 7. Cost by step and over placement order

Total recorded cost: $357.1967.

| Step | Calls | Cost |
| --- | --- | --- |
| place | 638 | $126.7650 |
| review | 1507 | $84.0802 |
| notes | 1104 | $69.6797 |
| extract | 634 | $41.3848 |
| screen | 4101 | $10.8166 |
| gaps | 358 | $8.3395 |
| match | 388 | $6.1551 |
| split | 176 | $6.0322 |
| verify | 590 | $1.8128 |
| seed | 8 | $1.6445 |
| restructure | 3 | $0.4574 |
| roots | 1 | $0.0173 |
| source | 7 | $0.0117 |

Placement cost per paper over placement order (561 papers): the first paper cost $0.1493 and the last $0.4125, as the graph grew.

| Window | Papers | Months | Avg place cost |
| --- | --- | --- | --- |
| 1/10 | 1–56 | 2024-09–2025-04 | $0.0742 |
| 2/10 | 57–112 | 2025-04–2025-06 | $0.0870 |
| 3/10 | 113–168 | 2025-06–2025-09 | $0.1305 |
| 4/10 | 169–224 | 2025-09–2025-12 | $0.1671 |
| 5/10 | 225–280 | 2025-12–2026-03 | $0.1965 |
| 6/10 | 281–336 | 2026-03–2026-05 | $0.2508 |
| 7/10 | 337–392 | 2026-05–2026-06 | $0.2793 |
| 8/10 | 393–448 | 2026-06–2026-08 | $0.3262 |
| 9/10 | 449–504 | 2026-09–2026-10 | $0.3519 |
| 10/10 | 505–561 | 2026-10–2026-12 | $0.3925 |

