# Closed Question Extraction Framework — Specification

Version 0.20. This specification is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Purpose and scope

This framework describes how to build question graphs from research papers with AI assistance: extract the closed questions papers answer, group them under the open goal questions they serve, and grow the graph so that the gaps under each goal become visible.

It has two parts:

1. **Extraction** (one paper at a time): find the closed questions a paper answers, and the open questions it states.
2. **Graph construction** (across a body of papers): place closed questions under open goal questions, source more closed questions for thinly covered goals, add intermediate goal questions where they expose new gaps, and propose new open questions where the graph shows something missing.

Both parts work toward one objective, stated in "The objective" below: a graph that exposes the gaps in a field and stays interesting to the researchers who read it.

**Who it is for**

- **Journals** that want to organize their published papers by the questions they answer, and show the gaps that invite new submissions.
- **Researchers** who want to see their field as a set of goals, with what has been answered and what is still open under each.
- **Builders** who want to reuse the spec, schemas or prompts in their own tools.

**What it is not**

- Not a claim-extraction or summarization tool. The unit is the question, not the finding.
- Not tied to one platform. Orca (https://orcaconcepts.org) is the reference consumer, but the spec, schemas and prompts are meant to be used anywhere.
- Not a substitute for a field's own judgment. Graphs can be built without human review (see "Runs without human review"), but every node records how it was made so that people can check it.

**An open empirical question.** The framework allows a paper to answer several closed questions, and its rules say when to split. Whether papers in a given field usually do answer several distinct questions is something to find out, not assume: every run reports how many closed questions each paper yielded.

## Terminology

| Term | Meaning |
| --- | --- |
| Closed question | A concrete question that a specific paper presents evidence on. Also called a leaf question. It holds the papers that answer it. |
| Open question | A goal question that cannot be answered directly by one project. Answering its children is work done in support of it. |
| Root question | An open question with no parent. Roots come from the seed review. |
| Level-one parent | An open question whose children are all closed questions. |
| Intermediate question | An open question inserted between a parent and some of its children, grouping them under a narrower shared goal. |
| Gap | Something an open question needs that its children do not yet provide. |
| Gap question | An open question with no children and no answers, placed under a parent to state a gap. It may be stated in a paper or generated. |
| Answer type | How a paper bears on a closed question: answers it, partly answers it, reports a null result, and so on (see Definition). |
| Evidence anchor | A pointer into the paper (section, figure or table) where the evidence for a closed question can be checked. |
| Origin | How a node entered the graph: from the seed review, extracted from a paper, stated in a paper, generated (written by the model and accepted in self-review), or created by restructuring. |
| Seed review | A review article (or a section of one) that defines the scope of a graph and supplies its root questions. |
| Run | One build of a graph from a defined corpus, with its settings, budgets and report. |
| Self-review | A separate model pass that judges a proposed node or change against this spec before it is accepted. |
| Relation | One sentence on what answering a node contributes to its parent: the partial answer it gives. |
| Aspect | One side of a goal; different aspects are different things the goal needs. |
| Alternative | One of several rival routes to the same aspect of a goal. |
| Goal note | A working note kept for each open question: its ideal, its current aspects and the routes tried, and the thread of work under it. |

A parent open question should be a genuine abstraction over its children, never a conjunction of them. If a parent reads as "X and Y", it is listing its children rather than naming their shared goal.

## The objective

A graph is good when it shows a field where it could go next. Two aims follow, and every decision in this framework is judged against them.

1. **Gap exposure.** The graph should make the negative space visible: under each goal, what has been answered and what is still missing, so that new questions can be seen to contribute to the whole.
2. **Interest.** The graph should read as a novel and generative account of the field to the researchers who use it. Readers' attention is the scarce resource, so information enters the graph only when there is a good reason to believe it will help the community ask new, worthwhile questions.

The two aims constrain each other. Exposing gaps argues for more structure; interest argues against structure that does not earn its place. A division is superfluous when it adds a level or a node without exposing anything that was not already visible.

### Goals as categories

An open question is a goal-derived category: it holds together whatever serves its goal. The graph is meant to support creative thinking about where a field could go, so it treats every goal's structure as a working hypothesis, never as settled.

- **Part-of, not kind-of.** A child sits under a parent because answering the child contributes to achieving the parent's goal, not because the two share a topic. "A sparse autoencoder study is a kind of decomposition study" is not a reason to place it; "its answer shows whether one route to faithful decomposition works" is.
- **A child is a partial answer.** A child's answer, once known, rules out some possibilities for the parent or narrows how the parent could be achieved. Every placement states this contribution in one sentence (the node's `relation`).
- **Aspects and alternatives.** A goal's children relate to one another in two ways, and one goal usually has both. *Aspects* address different sides of the goal (for faithful sparse dictionary learning: reconstruction error, cost at scale, feature geometry). *Alternatives* are rival routes to the same side (transcoders, Matryoshka training and tilted objectives all attacking reconstruction error). Neither list is ever complete.
- **Never complete.** The graph never claims that a goal's children cover it. Gaps are invitations, not deficits: they point at a side of the goal no one has worked on, or a route no one has tried.
- **Goal notes.** Each open question has a working note (see "Goal notes") that records the current hypothesis about its aspects and the routes tried under each. The note is revised as papers arrive.
- **Prediction and surprise.** A goal's note is its current expectation of what its children will provide. Each arriving paper is checked against it, and goals whose expectations keep failing are where the structure gets revised (see "Prediction and surprise").

### Decision tests

Every change to the graph passes these tests. The tests are applied by the model that proposes the change and again in self-review.

| Test | Applies to | Passes when |
| --- | --- | --- |
| Evidence | Closed questions | The paper presents its own evidence, and an evidence anchor points to it. |
| Fit | Any placement | Answering the child contributes to the parent's goal (part-of, not kind-of), and the node's `relation` states that contribution as a partial answer. Shared topic alone is not fit. |
| Gap gain | New open questions, intermediate questions | The node makes at least one gap visible that was not visible from its parent's existing children. |
| Meaningfulness | Every new open question | A researcher in the field would plausibly find it a worthwhile goal to pursue, not a relabeling of something already in the graph. |
| Breadth | New open questions, intermediate questions | The goal is an aim that work beyond one paper could serve. Its wording names no method, model, dataset or testbed that only one paper uses, and an intermediate question does not gather closed questions that all come from one paper. |
| Novelty | Generated gap questions | No closed question in the graph already answers it, and the seed review does not already state it in the same terms. |
| Grounding | Generated gap questions | The gap names its type and the nodes or papers it rests on (see "Generated questions and self-review"), and those nodes or papers actually show what the gap claims. |
| Actionability | Gap questions | A research project could plausibly take it on, either directly (as a future closed question) or by decomposing it further. |
| Shape | Any change | The change keeps the graph within the shape bounds, or moves it toward them (see "Graph shape"). The test compares the change with what happens without it: a new goal proposed to hold a question that would otherwise go under the same over-full parent does not fail the shape test on that parent's account. |

A change that fails any applicable test is not made. Rejections are recorded with the failed test, so that the rate and the reasons can be reported.

### Metrics

Each run reports these, so that successive runs can be compared.

| Metric | Aim | Measured as |
| --- | --- | --- |
| Gap coverage | Gap exposure | Share of open questions with at least one accepted gap question |
| Gap density | Gap exposure | Accepted gap questions per open question |
| Gap support | Gap exposure | Share of gap questions stated in a paper or review (as opposed to generated) |
| Rejection rate | Interest | Share of proposed open questions and intermediate questions rejected in self-review, by failed test |
| Superfluous divisions | Interest | Intermediate questions later merged back or removed |
| Fan-out fit | Interest | Share of open questions whose child count is within the fan-out band |
| Depth | Interest | Distribution of leaf depths; count beyond the maximum |
| Questions per paper | Empirical | Distribution of closed questions per paper |
| Shared questions | Empirical | Closed questions answered by two or more papers, with their answer types (replications, disputes) |
| Stated open questions | Empirical | Per paper: stated open questions by kind, and the share that are vague (see "Stated open questions") |
| Verification | Faithfulness | Share of extracted answers verified as faithful, corrected, or removed |
| Gap types | Gap exposure | Accepted gap questions by type |
| Surprise | Interest | Share of checked children by outcome (expected, new route, new aspect, conflict), and the goals with the most accumulated surprise (new aspects and conflicts) |
| Top-level surprise | Interest | Unplaced closed questions, grouped, with the candidate root questions proposed for them |
| Single-paper goals | Interest | Share of goals (open questions other than raised and generated questions) whose closed descendants all come from one paper |
| Raised and answered | Interest | Raised questions matched to later answers, the papers involved, and the months between raising and answering |
| Splits | Gap exposure | Intermediate questions created by splitting, rejected splits with reasons, and goals still over `fan_out_max` after splitting |

## Definition of a closed question

A question qualifies as a closed question for a paper when the paper presents its own evidence or argument that bears on it. Every closed question is recorded with an answer type, because "answers" covers several different relations.

| Answer type | The paper… | Example phrasing of the question |
| --- | --- | --- |
| `direct` | gives a clear answer within the stated scope | Does X increase Y in population Z? |
| `partial` | answers for part of the scope, or with stated limits | Does X increase Y in population Z? (only one subgroup tested) |
| `null` | finds no effect, or finds the expected effect absent | Does X increase Y in population Z? (no effect found) |
| `method` | shows that something can be measured, built or done | Can Y be measured reliably with method M? |
| `replication` | repeats an earlier test of the same question, which it names | Does X increase Y in population Z? (repeating an earlier study) |
| `dispute` | reports a result that conflicts with earlier answers | Does X increase Y in population Z? (contrary to earlier work) |
| `theoretical` | answers by argument, proof or model rather than data | Is account A consistent with observation O? |

An answer is labeled `dispute` only when the paper itself names the earlier result it conflicts with, and `replication` only when it names the earlier study it repeats; a result that goes against general expectation, or a test that resembles earlier work without naming it, is `direct`, `partial` or `null`. The named work is recorded with the answer (`disputes` or `replicates`). When that work is in the corpus (matched by arXiv id, DOI, title, or first author and year, and never the naming paper itself), placement offers the answer to the named work's own closed question first, so both answers sit on one question (see "Building a graph", step 4). For a graph built before this rule, `qx link-named` does the same afterwards: it asks each replication that names no study which one it repeats (or relabels it if none is named), resolves the named works, proposes attaching each answer to the named paper's matching question, and applies what self-review accepts. When it is not, the export shows the named work with the answer, so the label never stands alone (see "Exporting to Orca").

The question text stays the same across answer types; the type and the answer carry the difference. This lets two papers attach to the same closed question even when they disagree, which is how disputes become visible instead of hidden.

**Does not qualify as a closed question**

- Questions the paper only raises in its discussion or future work. These are recorded separately as stated open questions.
- Questions answered only by citing other work.
- Background facts the paper restates without new evidence.

## Stated open questions

Papers also state what they did not answer. These statements are recorded during extraction because they are the best evidence for gaps: a gap question stated by a paper is stronger than one the model invents.

| Kind | What the paper says | Example |
| --- | --- | --- |
| `explicit` | Poses a specific open question | "It remains unclear whether X holds in larger models." |
| `future_work` | Names a specific next step | "Future work should test X on Y." |
| `dependency` | Says one question must be answered before another | "Before X can be addressed, we first need to know Y." |
| `vague` | Calls for more work without a specific question | "More research is needed." |
| `implementation` | Names a follow-up that only concerns the paper's own implementation | "A larger calibration set might reduce the error further." |
| `scope_extension` | Asks whether the paper's own method or result holds at larger scale, or on other models, datasets or tasks | "Future work should test whether our method scales to larger models." |

Each stated open question is rewritten to the writing rules (except `vague` ones, which are recorded as stated) and kept with its evidence anchor. The rewrite uses no name the paper coined for its own method, model or benchmark, and never refers back to the paper ("here", "this approach", "our method"): the question will sit in the graph far from its paper, so it must say what is being compared with or measured. `dependency` statements are a researcher stating a parent-child relationship in their own words, and are used when placing questions. `vague` statements are recorded only for the metrics.

Not every stated open question belongs in the graph. A follow-up that only concerns the paper's own implementation (a hyperparameter to try, a larger calibration set, an estimator to swap in) is recorded as `implementation` and never placed. A follow-up that asks whether the paper's own method or result holds more widely is recorded as `scope_extension` and never placed either: whether a result generalizes is a gap worth stating only where it matters for a goal, which the gap step judges with the whole goal in view. A stated open question enters the graph as a gap question only if it passes the novelty, meaningfulness and actionability tests in self-review: a researcher outside the paper's team would plausibly take it up.

Extraction also records whether the paper explicitly connects its work to a larger goal (`goal_link`: `explicit`, `vague` or `none`).

## Granularity: how many questions per paper

Extract as many closed questions as pass all three tests below, and merge any two that would always share the same open question.

1. **Evidence test.** The paper contains specific evidence or argument for this question, and an evidence anchor can point to it.
2. **Search test.** A researcher could plausibly look for this question on its own, without knowing this paper exists.
3. **Divergence test.** This question would plausibly be filed under a different open question than every other question extracted from the paper.

The divergence test is the core rule, and it is the paper-level form of the gap-gain test. In practice: write down, for each candidate, the goal it serves; candidates that serve the same goal are merged into one question, broad enough to cover their shared evidence and still scoped to what the paper tested. Results that vary one setting of the same experiment (a layer, a dictionary size, a sparsity level, a baseline) are one question, with the variation described in the answer. The same holds for the parts of one contribution: a method's design choices, ablations and hyperparameter studies, and repeats of a test on further models, datasets or settings, belong to the question about that method or finding. A paper with more than three candidates after merging rechecks every pair, and keeps two questions apart only when it can name the two different goals they serve. The reason to split a paper into several questions is that its parts advance different goals. If two candidates would always be filed together, splitting them adds clutter without making the paper reachable from anywhere new, so they become one question.

This rule avoids both common failures:

- **Too coarse:** one question restating the paper's title, which hides contributions that serve other goals (often a new method or a secondary finding).
- **Too fine:** one question per result or figure, which turns the paper into a list of claims.

No count is set or expected. A paper that answers one question yields one.

## The paper's own framing

Authors know best what their paper is for, and the graph should not contradict that without reason. Extraction therefore records three things about the paper's own framing:

- **Central question.** Exactly one closed question is marked as the paper's central contribution: the one that matches the main claim of its abstract. It is listed first.
- **Stated motivation.** The open problem the paper says it addresses, in one sentence, and whether it cites the seed review for it. Placement treats this as strong evidence for where the central question belongs.
- **Answer verification.** After extraction, a separate pass compares each answer with the paper's text at its evidence anchor. An answer that drops the paper's conditions or hedges is corrected; an answer the text does not support is removed and recorded. A correction changes only what was wrong and keeps the answer within the writing rules: one or two sentences in the field's plain terms, with no labels, identifiers or table references taken from the paper. The pass never adds new questions.

## Writing rules

### Closed questions

Every closed question must read correctly to someone who has never seen the paper.

| Rule | Do | Don't |
| --- | --- | --- |
| Self-contained | Does sleep restriction impair memory consolidation in adolescent mice? | Does the intervention in this study impair consolidation? |
| Scope included | …in adolescent mice, after five days of restriction? | Does sleep loss impair memory? |
| One question | Does X change Y? | Does X change Y and Z? |
| Neutral | Does X change Y? | How much does X reduce Y? (assumes the answer) |
| Plain terms | Uses the field's standard terms | Uses an abbreviation or label coined in the paper |
| Answer kept apart | The question has no result in it | Is X, which reduced Y by 20%, also linked to Z? |

Further conventions:

- Prefer yes/no or "which", "how much", "under what conditions" forms that a single study can answer. "Why" and "how" questions usually belong at the open-question level.
- Population, organism, material, model family, setting and time frame go in the question when the evidence is limited to them. Concreteness lives in these qualifiers.
- Use a field's existing standard question form where one exists (for example population, intervention, comparison and outcome in clinical research).

### Open questions

- **A goal, not a topic.** "How can X be achieved?" or "What determines X?", never a noun phrase such as "X methods".
- **An abstraction, not a list.** Never a conjunction of its children.
- **Broad enough to leave room, specific enough to group.** An open question should sit at a level comparable to a section of a review article: it surveys what has been done toward one aim and suggests what is left. If every plausible child is already present, it is too narrow; if its children share nothing but a field, it is too broad.
- **Named by aim, not by method.** No method, model, dataset or testbed name that only one paper uses. "How can SAE latents be grounded in their effect on the model's output?", not "Does gradient-aware TopK selection yield steerable latents?" (the breadth test).
- **One question, one sentence.** No second question joined by "and", and no follow-up sentence.
- **Stable wording.** Reword an open question only when its meaning has changed, because its children are filed against that meaning.

## Graph shape

A graph that grows without limit stops working as a set of categories: a goal with forty closed children reads as a list, and a chain of six goals reads as bureaucracy. Each run sets shape bounds and keeps the graph inside them.

**Roots.** Root questions come from the seed review's own division of the field, one root per section or goal the review treats as distinct. New roots are not created during a run; a closed question that fits no root is held as unplaced and reported. The report groups such questions and proposes candidate roots for a person to decide on (see "Prediction and surprise").

**Fan-out band.** Each open question should have between `fan_out_min` and `fan_out_max` children. The band is set per run:

1. Count the open problems the seed review states at its lowest level, and the papers it cites under each. The median number of cited papers per lowest-level problem is a starting estimate of how many closed questions a level-one parent holds.
2. Call that estimate F. The band runs from half of F (rounded, at least 2) to one and a half times F (rounded), and the same band is carried upward to every level.
3. Without a usable estimate, the band is 3 to 12, and F is taken as 8 for the depth estimate.

**Depth.** With N expected closed questions, R roots and the typical fan-out F, the expected number of open levels under each root is about log base F of (N / R), rounded up. Before any extraction, N is estimated as the number of in-scope papers. `max_depth` (counting the root as level 1 and leaves as the last level) is that number plus two, and defaults to 5.

**Rules within the bounds**

- **Mixed children are allowed.** An open question may have both closed children and open children with their own closed children. This is a field digging deeper into one area that is still a sibling of some closed questions.
- **Partial grouping is allowed.** An intermediate question may group some of a parent's closed children while the others stay under the parent. The rest of the level does not have to be built at the same time.
- **Overflow triggers grouping along aspects.** When a parent exceeds `fan_out_max`, group its children under intermediate questions, one per aspect its goal note already records (see "Splitting over-full goals"). Each intermediate must pass the decision tests. If none passes, leave the parent over the band and report it; an over-full parent is better than a superfluous level.
- **Underfilled parents are fine** when they carry gap questions. A goal with two answered questions and three stated gaps is an accurate picture of a young area.
- **Multiple parents are rare.** A closed question may sit under a second parent only when it genuinely advances both goals and the second placement passes the fit and gap-gain tests on its own.

## Worked example

A hypothetical paper on sleep restriction in adolescent mice yields three closed questions, because its findings serve three different goals.

| Closed question | Answer type | Filed under open question |
| --- | --- | --- |
| Q1. Does five days of sleep restriction impair spatial memory consolidation in adolescent mice? | direct | How does sleep loss affect memory during development? |
| Q2. Does sleep restriction change hippocampal sharp-wave ripple rates in adolescent mice? | direct | What neural mechanisms link sleep to memory consolidation? |
| Q3. Can ripple rate be measured reliably with a new electrode method in freely moving mice? | method | How can hippocampal activity be recorded in natural behavior? |

Q1 and Q2 both report effects, but one serves a goal about development and the other a goal about mechanism, so they stay separate. Q3 is a method contribution that would be lost if the paper were reduced to a single question. A fourth candidate, "Does sleep restriction slow maze learning in adolescent mice?", would be filed under the same open question as Q1, so the divergence test merges it into Q1.

Later in the run, "How does sleep loss affect memory during development?" holds fourteen closed questions, over a band of 3 to 12. Five of them concern adolescence specifically, and two papers state that effects in early childhood are untested. An intermediate question, "Does adolescence change how sleep loss affects memory?", passes the gap-gain test: grouped, the five questions show that only spatial memory has been tested in adolescents, which the full list hid. It is inserted with those five children and a gap question, "Does sleep restriction in adolescence impair non-spatial memory?". The other nine closed questions stay under the original parent. No intermediate question is built for them yet, because none passes the gap-gain test.

## Building a graph

A run builds or extends one graph from a defined corpus. Steps 3 to 5 repeat as papers are added; the order of papers is chronological, so the graph evolves the way the field did. A paper placed after papers published later than it is late; late papers follow the rules in "Late papers".

1. **Seed.** Read the seed review (or the chosen section of it). Create the root questions and the open questions the review states beneath them, each with the review section as its source. Estimate the fan-out band and depth (see "Graph shape"). Write each seeded goal's first note: the aspects the review names are the graph's first expectation.
2. **Collect.** Gather the corpus: papers matching the run's scope and time window, screened for relevance from title and abstract, with full text where available.
3. **Extract and verify.** For each paper, extract closed questions and stated open questions, mark the central question and the stated motivation, then run the verification pass (see "The paper's own framing").
4. **Place.** For each closed question, in this order:
   1. If the graph already holds the same closed question, add the paper as another answer to it. "Same" requires the same meaning and compatible scope: if the papers tested different model families, scales or settings in a way the question's wording would hide, the questions stay separate siblings. A `replication` or `dispute` whose named work is in the corpus is checked against that work's closed questions first.
   2. Otherwise, if it answers, fully or in part, an open question a paper raised earlier within the goal it would join, place it beneath that raised question, with a `relation` stating the partial answer it gives. Placement is shown the raised questions in the candidate goal's subtree, with the raising paper and its date, for this purpose; self-review checks fit and grounding as in matching. A raised question is a target only for a paper published in the same month as the raising paper or later, as in matching.
   3. Otherwise, place it under the most specific open question it fits.
   4. If no open question fits, propose a new open question under the most specific ancestor it fits, which must pass the gap-gain, meaningfulness and breadth tests in self-review. If the proposal is rejected, place the closed question directly under that ancestor, unless that ancestor is a root with sub-goals of its own, in which case the closed question is held as unplaced.
   5. If no ancestor fits at all, hold the closed question as unplaced. Hold it as unplaced also when the only fitting ancestor is a root with at least `fan_out_min` developed sub-goals (sub-goals that themselves have children): a closed question placed directly under a goal reads as a partial answer to it, which no one has judged to be so, whereas a question the graph's goals do not cover is better shown as unplaced and reported.
   When several of a paper's questions would need the same new open question, it is proposed once and all of them go under it if it is accepted.
   Stated open questions are placed the same way, as gap questions, if they pass self-review (see "Stated open questions"). A raised question may go under a goal proposed for the same paper in this same step, reviewed together with that goal; it is not added when that goal is rejected, nor when the only goal it would fit is a root with developed sub-goals of its own.
   Every placement records its `relation` (see "Goals as categories").
   Goal notes are refreshed every `refresh_every_papers` papers during placement (step 5), so each batch of papers is placed and checked against a current expectation.
5. **Update goal notes and check predictions.** Refresh the notes of goals whose children changed, classify each new child against the previous note, and pass surprise upward (see "Prediction and surprise").
6. **Source.** For open questions below `fan_out_min` with no stated gaps, search outside the corpus for papers that answer questions under that goal, within the run's time window and sourcing budget. Found papers go through steps 2 to 5.
7. **Match raised questions to later answers.** For each open question a paper raised, find closed questions from later papers in the same goal that answer it and that placement did not already put beneath it, and move them there (see "Matching raised questions to later answers").
8. **Split over-full goals.** For each open question with more than `fan_out_max` children, propose intermediate questions along the aspects in its goal note (see "Splitting over-full goals"), deepest and fullest first, repeating until no goal is over-full or no proposal passes. During placement this also runs after each periodic notes refresh.
9. **Restructure.** For each parent outside the shape bounds, or where a group of children shares a narrower goal, propose intermediate questions, merges of near-duplicate open questions, or moves. A useful intermediate question often gathers the alternatives that attack one aspect of the parent. Goals whose accumulated surprise has reached `surprise_threshold` are examined first, because their structure is most likely out of date. Closed questions from one paper that sit together are merged into one question when they serve one goal, or left where they are; they never get an intermediate question of their own (the breadth test). Each passes the decision tests and self-review. Goal notes are refreshed afterwards.
10. **Find relations across branches.** Find pairs of closed questions under different goals whose answers conflict, where a later result changes how an earlier one should be read, or where results differ between settings that no study bridges; link them and propose a gap for each (see "Relations across branches").
11. **Generate gaps.** For each open question with at least three closed questions beneath it (at any depth) from at least two papers, propose every gap question that passes self-review in that parent's context (see below). A run may cap them with `max_generated_gaps` per parent; with no cap set, every gap that passes is kept.
12. **Expand gaps into studies.** Break each generated gap down into predicted studies with their plausible outcomes (see "Expanding gaps into studies").
13. **Report.** Write the metrics, the unplaced questions (grouped, with candidate roots; see "Prediction and surprise"), the rejected proposals and their reasons, and a readable outline of the graph.

## Generated questions and self-review

The framework allows the model to pose its own open questions, because the purpose of the graph is to show what is missing. Generated questions are held to a higher bar than extracted ones.

**Generating.** Generated gaps are a main output: they show what the field has not yet asked. Gaps are generated only under open questions with at least three closed questions beneath them, at any depth, from at least two papers, so that each gap rests on work the field has done. Every gap that passes self-review is kept unless the run sets a cap. An open question with little answered beneath it is already shown as open in its own right, and a gap generated there would mostly restate it. A gap question is generated in the context of one parent: the parent, its goal note, its children with their answers, its own parent, and any stated open questions already placed there. Each proposed gap names its type and the nodes or papers it rests on:

| Gap type | What it points at | Rests on |
| --- | --- | --- |
| `missing_aspect` | A side of the goal that no child addresses, phrased as a possibility worth pursuing | The goal note's aspects and the parent's wording |
| `untried_route` | A plausible route to an aspect that no child has tried | The alternatives already tried for that aspect |
| `missing_comparison` | Alternatives for the same aspect that have never been compared directly | The alternative children |
| `unresolved_dispute` | Answers that conflict and nothing explains the conflict | The two conflicting answers, which may sit in different branches (see "Relations across branches") |
| `unmet_dependency` | A paper says one question must be answered before another, and the first is unanswered | The stated dependency |
| `shared_assumption` | An assumption the children rely on that none of them tests | The children whose answers rely on it |
| `qualified_result` | A later result changes how an earlier one should be read, and no study re-tests the earlier claim in light of it | The earlier and later answers |
| `untested_bridge` | Results that differ between two settings, with no study testing what changes between them | The two answers |

Generalization gaps ("does this hold for larger models?") belong only where a paper's own scope limits make the question consequential for the goal, not as a default.

**Self-review.** A separate model pass, given the same context but not the generator's reasoning, judges each proposal against the novelty, grounding, actionability, meaningfulness and fit tests, and states whether it would likely yield valuable results. It also checks the open-question writing rules, rejecting a gap that is more than one question or more than one sentence. It accepts or rejects each proposal with a one-sentence reason. The same review pass judges proposed intermediate questions, new open questions and merges.

**Display.** A gap question means that no paper in this graph answers it, not that no one has. Platforms that display gap questions should say so. Predicted studies and their outcomes (see "Expanding gaps into studies") are forecasts, and platforms should label them so.

## Expanding gaps into studies

A gap says what is missing; a lab or funder deciding where to put effort also needs to see what work would fill it and what that work might find. Expansion breaks a generated gap down, the way the graph's own goals break down, until it reaches questions the size of one paper, and gives each its plausible outcomes.

**Levels.** An expansion has at most two levels beneath the gap. A gap already the size of one study gets predicted studies directly; a broader gap first gets two to four sub-goals, each an open question naming one aspect of the gap, and each sub-goal gets predicted studies.

**Predicted studies.** A predicted study is a closed question written to the closed-question rules (one testable question, scoped by method, model family or measure, as a paper would state it) that no paper in the graph answers yet. Each has two to four `predicted_outcomes`, mutually exclusive and together covering the plausible results, each with a one-sentence `implication` (what that result would mean for the gap and its goal) and a rough `likelihood`; the likelihoods sum to 1.

**Context.** The call sees the gap, its grounds, its parent goal and note, and, as patterns, how sibling goals in the same branch decompose into sub-goals and the closed questions papers asked under them, so predicted studies read like the questions papers ask.

**Checks.** Self-review judges sub-goals with the decision tests (fit, breadth, novelty, writing); predicted studies with fit, novelty (no paper in the graph answers it), actionability (one team could run it) and the closed-question writing rules; and outcomes for being mutually exclusive, covering the plausible results and stating an implication. Rejected parts are dropped, and a sub-goal left with no accepted study is dropped.

**Provenance and display.** Sub-goals are `origin: generated` with `expanded_from` naming the gap; predicted studies are `origin: predicted`. A predicted study means the tool expects such a study would serve the goal, not that anyone has run it, and outcome likelihoods are rough estimates. When a later paper answers a predicted study, matching treats the study like a raised question: the answering closed question moves beneath it, and the predicted outcome it matched is recorded.

## Goal notes

Each open question carries a working note that the tool writes, revises and rereads whenever it places, restructures or proposes gaps under that goal. Notes are working material for the tool and for anyone checking its reasoning; they are not the graph itself.

| Part | Content |
| --- | --- |
| `ideal` | One sentence on what fully achieving the goal would look like, written when the goal is created |
| `aspects` | The current working list of the goal's sides, each with the children that address it and the routes tried |
| `thread` | How the children built on one another over time, in date order |
| `disputes` | Conflicting answers among the children |
| `dependencies` | Stated dependencies involving the children |
| `surprises` | Children (and child goals) that did not match the note's expectation when they arrived, each with its outcome, aspect and a one-sentence reason, and the number accumulated since the goal was last restructured |
| `sources` | The review paragraphs or papers the goal came from |
| `updated` | When the note was last revised, and how many children it covered |

The `aspects` list is a hypothesis about the goal, marked as provisional and revised as papers arrive; it never claims to be complete.

**Provenance.** Every generated node is marked `origin: generated` and keeps its review verdict and reason. Platforms that display the graph should let readers tell generated questions from questions stated in the literature.

## Prediction and surprise

A goal's note is an expectation: its ideal and aspects say what the goal's children should provide. The graph learns by checking each arriving paper against that expectation and revising its structure where the expectation keeps failing. The design follows predictive accounts of concepts, in which higher-level concepts send predictions toward incoming detail and mainly what was not predicted travels back up (Barrett, 2017). One difference is deliberate. A brain treats prediction error as a cost to reduce; a research community treats well-supported error as its most valuable signal. The graph therefore reports surprise prominently instead of smoothing it away.

**Check.** When a goal's note is refreshed, each closed question added beneath it since the previous note, and each child goal whose note has changed, is classified against that previous note. Gap questions are not checked: they state what authors or the tool expect, not evidence.

| Outcome | The new child… |
| --- | --- |
| `expected` | addresses an aspect the note already lists, by a route consistent with it |
| `new_route` | addresses an aspect the note lists, by a route not yet tried under it |
| `new_aspect` | addresses a side of the goal the note does not list |
| `conflict` | gives an answer that conflicts with an existing child's answer on the same aspect |

`new_aspect` and `conflict` are surprises. Each is recorded in the note with the child, the aspect, the papers behind it and one sentence on what was not expected. `new_route` is recorded the same way and adds the route to the note, but it is not a surprise: almost every new paper brings a method not tried before, so counting routes flags most of the field. In the first full run, new routes were 44% of all checks; counting them gave a surprise load of 2,156 across goals, against 888 for new aspects and conflicts alone, and 64% of the new aspects flagged later drew another paper. A goal's first note checks nothing: it is the expectation that later children are checked against. Seeded goals take their first note from the review, so the review's own account of each goal is the graph's first expectation. A goal created during placement takes its first note at the next refresh, and the children that led to its creation are not checked.

**Timing.** Notes are refreshed during placement every `refresh_every_papers` papers (default 25), and after each later step that changes children. Papers arrive in publication order, so each batch is checked against what the field had shown before it. A late paper's children are checked against notes built partly from work published after them, so an `expected` there may only mean that later work got there first. Their outcomes are recorded and marked late but do not count toward surprise (see "Late papers").

**Surprise flows up.** When a goal's refresh records a surprise (a new aspect or a conflict) or changes its list of aspects, its parent's note is marked for refresh. Refreshes run deepest goals first, so a parent sees its child goals' new aspects in the same pass, and classifies a changed child goal the same way it classifies a new child.

**Surprise directs restructuring.** Each note counts its surprises (new aspects and conflicts) since the goal was last restructured. Goals at or above `surprise_threshold` (default 3) are listed first for the restructure step, which asks whether the goal's grouping still fits what its children show: a new aspect that several children share may deserve an intermediate goal, and repeated conflicts may mark a dispute worth a gap question. Every proposed change still passes the decision tests and self-review; surprise decides where to look, not what to change. A restructure that changes a goal's children resets its count.

**Surprise at the top.** A closed question that fits no root is a surprise for the seed review's division of the field. The report groups unplaced questions by the goal they appear to share and proposes a candidate root question for each group of two or more, with an ideal and its member questions. Candidates are never added to the graph automatically; a person decides.

Reference: Barrett, L. F. (2017). The theory of constructed emotion: an active inference account of interoception and categorization. *Social Cognitive and Affective Neuroscience*, 12(1), 1–23.

## Future direction: results reshaping the graph

Today the prediction check reads what a new paper asks and the one-sentence relation that says how it serves its goal. It detects new aspects and new routes, so its main effect is to keep each goal's sub-questions representative of the work done toward it and to direct restructuring where that coverage changes. It does not yet weigh what papers found: answer text is not shown to the check, so conflicts between results are rarely detected.

The longer-term aim, once graphs are in use and receive feedback from their communities, is for results to reshape the structure the way prediction error reshapes concepts. A run of null or failed results along one route could mark that route as weakening; a finding that changes what a goal requires could split, merge or reword it; accumulated conflicts could surface a dispute as a question in its own right; and the tool could take a more active part in proposing new questions where results point. Every such change would remain a proposal that passes the decision tests and, where a graph has owners, is decided by people.

## Matching raised questions to later answers

Placement now checks a goal's raised questions before filing a new closed question (step 4.2). Matching remains as a sweep for what placement missed, and as the only route for graphs built before that check. In the first full run, built before it, placement put 5 of the 212 answers that sit under raised questions there itself, and matching moved the other 207; for 205 of those, the raised question was already in the graph when the answering paper was placed. Matching makes the graph show that a question raised in one paper was taken up by another.

**Candidates.** For each active open question raised by a paper (origin `stated_in_paper`), the candidates are the active closed questions in the subtree of its parent goal, not already beneath it, whose earliest answer is from a different paper, published in the same month as the raising paper or later. When there are more than 40, the 40 sharing the most content words with the raised question are shown.

**Proposal.** One call per raised question sees the question, the paper that raised it and its date, and the candidates (id, question, answer, paper and date). It returns the candidates that answer it, fully or in part, each with a one-sentence `relation`: the partial answer it gives the raised question. A candidate that merely shares the topic does not answer it (part-of, not kind-of). Returning none is expected for most raised questions.

**Checks.** Ids must be candidates; a closed question matched to several raised questions goes to the one the model rated the closest answer, ties to the earliest raised. Self-review judges each match (fit, grounding: does the answer actually address what was raised) in one batched call per raised question with matches.

**Apply.** Each accepted match moves the closed question beneath the raised question, with its answers and tags, and records the new `relation`. The raised question keeps its origin, so it stays visible as a question a paper raised, now with the work that took it up. Notes are refreshed for every goal whose children changed.

**Metric.** "Stated open questions later answered" counts raised questions with at least one closed question beneath them, and the report lists each with the raising paper, the answering papers and the time between them.

## Relations across branches

A closed question sits under one goal, so two papers testing the same comparison from different directions can land in different branches with nothing joining them. The first full run showed this: a paper finding transcoder latents more interpretable than SAE latents sat under a goal about optimization targets, while a later paper finding that pruned MLP neurons match transcoders on monosemanticity sat under a goal about neurons versus learned units. The prediction check cannot see such relations, because it compares a goal's own children and does not read answers.

**Candidates.** Word overlap misses papers that phrase one comparison differently, so candidates come by two routes. First, each active closed question is tagged once with what it compares: the methods or objects (full names, no abbreviations) and the criteria they are judged on, chosen from a fixed list with "other" allowed. Two closed questions are candidates when they share at least one object and at least one criterion, or at least two objects. Second, pairs whose question and answer texts share many content words are added. Either way the two must sit under different parent goals and come from different papers; each question keeps at most its eight strongest candidates, and each pair is considered once.

**Proposal.** Calls over batches of pairs see each pair's questions, answers, papers and dates, and give each pair one relation:
- `conflict` — the answers disagree on the same comparison, and their scopes do not explain it;
- `qualifies` — a result from a later paper changes how an earlier result should be read (it explains it, narrows it, or undercuts its premise) without testing the same comparison;
- `scope_gap` — the answers differ between settings (for example synthetic versus real data, model families, or measures), and no study in the pair tests what changes between them;
- `agree` or `unrelated` — nothing to record.
For the first three, the call states the relation in one sentence and proposes one gap, one question in one sentence: for a conflict, what would explain the disagreement (`unresolved_dispute`); for a qualification, whether the earlier result still holds once the later finding is accounted for (`qualified_result`); for a scope gap, what changes between the settings (`untested_bridge`). It names where the gap belongs: the parent goal of either question, or their lowest common goal when that is not the root, whichever is the most specific goal the gap fits.

**Checks.** Self-review judges each relation (grounding: the answers show it; for `qualifies`, the later paper really bears on the earlier result and is later; for `conflict`, the scopes do not explain the difference) and each gap with the usual gap tests, fit to the named goal included.

**Apply.** An accepted relation is recorded on both closed questions (`relations`: the other question, the relation and the one-sentence statement), and its accepted gap is placed under the named goal, with both questions as grounds. The export appends "Conflicts with: <the other paper's title> (elsewhere in the graph)." to both answers for a conflict, and "Later work bearing on this: <later paper's title>." to the earlier answer for a qualification, unless that paper's answer is already on the same question. Once the links have been read one by one (below), the export carries those that hold as a field of the later answer in place of that second sentence.

**Reading before showing.** Passing self-review does not make a relation worth showing to readers: of 164 recorded `qualifies` and `scope_gap` relations, 81 held up when two readers had read each by itself. So each is read once more, with both questions, both full answers, the titles and the dates, already put in order as the earlier and the later answer. It is shown only if all four are true: both answers are about the same object and the same claim; the later one changes how a reader takes the earlier one; the two answers themselves show it; and somebody who cites the earlier result would want to know. A link that is shown gets one or two sentences for the reader: what the later work found, then what that means for the earlier answer. Code checks the length, that no internal identifier or building word is used, and that every number stands in one of the two questions or answers. A reading covers the sentence and both answers as they were; when one of them changes, the link is not shown until it is read again. Two papers of one day have no later one.

**For new papers.** An update looks for `qualifies` relations among the pairs in which one question has an answer from its own papers. (Not for `scope_gap`: nine in ten of those do not hold up when read.) It uses the same candidates and the same proposal call, ignores the gap the call proposes, and reads what is found as above in place of self-review. Every relation found is recorded, also those not shown.

## Splitting over-full goals

A goal that keeps receiving papers grows a long, flat list of sub-questions. Placement cannot fix this on its own: a single paper may not start a goal of its own (the breadth test), so new levels have to come from grouping work that has accumulated. The goal note already does most of that work: its aspects list which children address which side of the goal. Splitting turns those aspects into intermediate questions.

**When.** A goal is over-full when it has more than `fan_out_max` direct children. Split runs as its own step after placement, and during placement after each periodic notes refresh, so goals never grow far past the band. Goals are handled deepest first, then by how far over the band they are. A new intermediate that is itself over-full is split in a later round; rounds repeat until no goal is over-full or a round accepts nothing.

**Proposal.** One call per over-full goal sees the goal, its ideal, its parent, its note's aspects with their children, and each child (id, kind, question, the papers behind it). It proposes intermediate questions, each with:
- an open question naming that aspect as an aim (the open-question writing rules, at most 250 characters, the breadth test);
- an `ideal` and a `relation` (the partial answer the intermediate gives the goal);
- its members: at least three of the goal's children, from at least two papers; each child in at most one intermediate.

Children that fit no proposed intermediate stay directly under the goal. Stated and generated gap questions move with the aspect they belong to.

**Checks.** Membership rules (size, papers, overlap, ids that are real children) are checked in code before review. Self-review judges each intermediate with the decision tests (fit, breadth, gap gain, meaningfulness, writing) in one batched call per goal, and each accepted intermediate is applied as a group-under-new-question move: closed questions keep their answers, and nothing is deleted.

**Afterwards.** The split goal and its new intermediates get fresh notes (the intermediates' first notes come from the aspect they were built from), and the split goal's surprise count resets.

## Late papers

The graph is built in publication order so that each paper is checked against what the field had shown before it. Some papers arrive after others published later: papers the source step finds, papers added when a run's window or sources are widened, and papers whose dates are corrected. Such a paper is *late*. Late papers are placed by the same steps with the adjustments below, and the structure they touch is then consolidated, so the graph does not depend on the order in which papers happened to arrive.

**Recording order.** Every placed paper records its position in placement order (`placed_seq`) and whether it was late: placed when the graph already held a paper published in a later calendar month. Papers published in the same month are never late with respect to one another. A graph built before this rule has no positions; its papers are treated as placed in publication order, which is how they were placed.

**Placing a late paper.**
- Raised questions from papers published after it are not targets (step 4.2). Placement is told the paper's month and treats questions raised later as ordinary gap questions, and an answer filed against one falls back to its parent goal.
- Its children are classified by the prediction check and recorded with `late: true`, but they do not count toward a goal's surprise load or flag its parent. A goal's thread stays in publication order.
- Replication and dispute labels need no change: they come from the paper's own citations, which point backward in time.

**Consolidation.** After late papers have been placed, the goals they touched are consolidated: the parent goals of every closed question and raised question a late paper added, and those goals' parents. Deepest first, each touched goal's note is rewritten from all of its children in publication order, as a first note is (nothing is checked), and over-full touched goals are split. Then each touched goal is examined by itself, asking whether its children would be arranged this way had every paper arrived in order. A child may move to a goal that fits it clearly better, and children from at least two papers may be grouped under a new goal; every change passes self-review. Consolidation never merges, rewords or removes a question, so a published graph keeps its questions. Goals that look like duplicates are reported for a person to decide. Questions a late paper raised are then matched again. The run records how far it has consolidated (`consolidated_through_seq`), so each batch of late papers is consolidated once.

**Looking back.** `qx retro` uses the recorded placement order to tell which papers were placed before a node was created, uses publication dates for how long a raised question waited to be taken up, reports the number of late papers, and leaves late children out of surprise calibration.

*Status (v0.15):* implemented (`qx consolidate`).

## Exporting to Orca

`qx export orca <run>` writes the graph in Orca's `orca-import/1` format: every active node as a question under its first parent, every paper's answer as an answer on its closed question (link, title, date, the answer as its comment, and the venue), and tags that let readers filter. A question raised in a paper carries `raised_by`, the link of that paper. A goal drawn from the seed review — the root and the review's goals — carries the review itself as `raised_by`: an item giving the review's URL and a title that names the section it was drawn from (the section's leading number, or the review's title alone when the section has no number). A question that a person added on Orca is exported with its number there, so that the import connects the two.

Tags are for readers, so they follow three rules:

- **Tag exceptions, not defaults.** A value that most items would carry says nothing. Answered questions carry no kind tag (their papers show it), and `direct` answers carry no answer-type tag. Kind is tagged only for the review's goals and AI-written (generated) questions; a tool-built goal and a paper-raised question carry no kind tag, since nearly every goal is tool-built and a paper-raised question already shows its "Raised by" paper. Answer types are tagged for every type but `direct`. The central-question tag is kept for filtering but not shown on cards.
- **No process bookkeeping.** Whether verification corrected an answer stays in the run's records; the answer shown is already the verified one.
- **Only values in use.** A tag group declares only the values that at least one item carries, so filters offer no empty choices.

A `replication` or `dispute` answer whose named work is not on the same question has that work appended to its comment ("Repeats: …" or "Conflicts with: …"), so the label always points at something.

A question may also carry a `reason` and a closed question a `new_angle`, for a reader looking at why the graph is arranged as it is. The `reason` says, in one plain sentence, why a question was grouped with others or moved to where it now sits; the recorded reasons are written for a reviewer and often name internal identifiers, so they are reworded for readers first and the raw text is never exported. The `new_angle` names an existing question above a closed question and the side of it the closed question's result opened up — a child whose check against a goal's note came out as a new aspect ("Prediction and surprise"). A late paper's children give no new angle, since their checks run against notes built partly from later work.

A later answer may carry `bears_on`: the earlier answers that it changes, each with one or two sentences on how. Only links that were read and hold are exported ("Relations across branches").

The file may also carry `sentences`: one to three sentences above a section of Orca's page "What changed", written for the results of one update. They say **what the new results say together, then where it stops** — not a list of topics, not a count, and nothing about what people believed before, which the graph does not hold.

- **Sections.** New answers that dispute earlier work; new angles; first answers to questions that had none; and all new answered questions. A section with fewer than three entries gets no sentence, and "nothing in common worth saying" is a good answer. What a person added on Orca is not an entry.
- **Evidence.** Each text names the one to three questions it rests on, and a reader must be able to see each of its claims in their answers, with the same limits. "Several papers" needs at least two cited answers from different papers. Code checks the form and the numbers; a second call, which sees only the text and the cited answers, goes through it claim by claim. An objection gives one new try, then there is no sentence.
- **Lifetime.** Every export carries the sentences of all updates, newest first. One is left out as soon as a question it cites has no answer in the file, or an answer it was written from says something else.

## Looking back at a run

Papers are placed in publication order, except late papers (see "Late papers"), and every decision is logged, so a finished run can be checked against what the field went on to do. `qx retro <run>` reports, with no model calls: how the prediction check's outcomes split and whether flagged new aspects later drew other papers; how many answers under raised questions placement put there itself; which raised questions were taken up, by kind, depth and age; whether goals the tool created gained papers after creation; whether replications and disputes sit with the work they name; how each tag is used; and how placement cost grew with the graph. Changes to the rules are made from these numbers and checked by the next run's retro.

## Updating a graph

A finished graph is kept current by updates. An update searches the same corpus definition up to the present day, adds the in-scope papers the graph does not yet hold, and leaves the rest of the graph as it is.

- **Existing work is kept.** Papers already in the graph are not extracted again, even when the extraction rules have since changed, and existing questions keep their ids and their wording. Changing the rules for old papers is a deliberate, separate act.
- **What people changed is followed.** Before it adds anything, an update takes over what people changed on Orca since the last import: new wordings and places, removed questions, edited and removed answers, and the questions and answers they added. A question that a person worded or placed stays that way in every later step. Answers that people added are shown to the model but never exported, because they belong to Orca.
- **Late papers are added when found.** Within one update, papers are placed in publication order, and those that are late follow the rules in "Late papers". An update does not consolidate the goals they touch; that is a separate step. `qx go` runs both, one after the other, under one spending limit.
- **New answers reach old questions.** Answers from the new papers are compared with every open question a paper raised, not only the new ones, and with earlier disputes and replications that name a newly added paper.
- **Structure changes where evidence arrived.** Goal notes are refreshed only where children changed, and a goal is split only after it has gained enough children to change the answer. An AI-written gap with nothing beneath it is not evidence, so adding one does not make a note out of date.
- **No generated questions.** An update does not write new gaps or restructure the whole graph.
- **Later work is linked to what it changes.** When a graph's links across branches have been read, an update looks for such links for its own papers ("Relations across branches", "For new papers"), and it writes the sentences for "What changed" ("Exporting to Orca"). Both stay inside its limit. If one fails or is stopped, the update still finishes, and the next one goes on from there.
- **What did not fit is listed.** The update report lists what this update could not place: answers held because no goal covers them (and so absent from the export), raised questions it did not add, and answers whose wording still points back at their paper.
- **A budget for each update.** An update has its own limits on cost and papers. Papers over the limit wait for the next one and are listed.
- **One line of history.** Each export names the export before it, so a graph has one sequence of versions. One person at a time runs updates for a graph.
- **Shared by its owners.** A graph's working files (not the papers' texts) are a project of their own, which every owner can read and write. `qx publish` makes it, `qx get` fetches it, and `qx go` brings it up to date. A mark in the project keeps a second owner from starting while a run is going on. A run that was interrupted goes on with the same command.
- **Stopped when no call can succeed.** At the spending limit, without credit, with a refused key or without internet, a run stops with everything saved, and no paper is recorded as failed for it.

## Finding what the search misses

The search reads one index and matches a list of phrases, so it misses papers published only at a conference or on a lab site or forum, and papers worded differently. Two steps look for what it missed; neither changes the graph. Adding papers is a later, separate decision, taken once a person has seen the list.

The first step (`qx discover`) looks along four routes, because the search fails in four different ways. **Citations**: the works the graph's papers cite (read from each paper's own reference list), and the works that cite them or cite the pre-window work they most often cite. **Conferences and workshops**: the full accepted-paper lists of the field's venues, and the configured terms run against the index without the preprint-only restriction. **Sites**: lab pages and forums, found not from a fixed list but from the hosts the graph's papers themselves cite most — a host two or more papers cite is treated as a site, and its pages are listed where that is allowed. **Wider words**: extra phrases the configured search does not use. Each route saves its progress, obeys each service's access terms and rate limits, and reports plainly whatever it could not read rather than passing over it. A site that forbids listing, needs a login or renders only in a browser is marked for a person to list by hand.

The result is measured against held-out lists kept aside from the routes — the reference lists of a few surveys — by seeing what share of each list's in-window works the routes found, and a capture–recapture estimate of how many are still missed (an undercount, since the routes are not independent). Works then pass a free topic filter before the one paid step, screening, which reuses the relevance screen.

The second step (`qx structure-check`) asks a different question: the graph's upper levels came from a review, and older work reached it only through that review, so **would the most influential older papers have created questions the graph lacks?** It takes the pre-window works the graph's papers cite most, screens them, and places the in-scope ones into a copy of the graph (the real graph is never touched). The rule, fixed in advance: the graph **is missing structure** if a new question is created within two levels of a root holding answers from at least two of those older papers, or if more than 10% of those papers' answers were held unplaced or placed under a question created in this check. Otherwise it is not. (The first update's own share, where every answer fitted, is reported only as a comparison, not as a threshold.)

## Inputs and corpus

### Paper inputs

Full text is the recommended input; abstract-only extraction is a supported fallback with known limits.

| Input type | Best for | Limits |
| --- | --- | --- |
| `full_text` | Journals running it on their own papers; open-access papers and preprints | Licensing must allow processing; longer and costlier per paper |
| `abstract` | Public use on any paper; relevance screening; quick first passes | Misses secondary contributions such as methods; evidence anchors are coarse |
| `abstract_captions` | A middle ground when full text is unavailable | Depends on captions being available separately |

Outputs are newly written questions, not reproductions of the paper. Evidence anchors point to a location (section, figure, table) rather than copying passages, so the output can be published freely alongside the paper's citation. Downloaded paper text is a working cache for the run and is not redistributed.

### Corpus definition

Each run states its corpus in a configuration file:

- **Scope:** the seed review, the section of it the graph covers, and the search terms and categories that find candidate papers.
- **Time window:** the publication dates included.
- **Sources:** where papers are found and fetched, respecting each source's access terms and rate limits.
- **Relevance screen:** each candidate's title and abstract are judged against the scope; out-of-scope papers are recorded and skipped.
- **Budgets:** the maximum papers, sourcing searches, model calls and cost for the run.
- **Notes:** how often goal notes are refreshed during placement (`refresh_every_papers`) and how much surprise flags a goal for restructuring (`surprise_threshold`).

## Pipeline modes

| Mode | Steps | Review | Use |
| --- | --- | --- | --- |
| Batch | Extract (stage 1) and group (stage 2) | Human review between and after stages | A journal organizing a lookback period of its own papers |
| Graph | The full "Building a graph" sequence | Self-review; human review optional | Building and growing a graph for a field |

Both modes use the same extraction rules and the same stage 1 record.

## Output schemas

### Stage 1 record (one per paper)

Each paper produces one record holding the paper's identifier, its closed questions and its stated open questions. The JSON schema is in `schema/stage1.schema.json`.

| Field | Level | Required | Content |
| --- | --- | --- | --- |
| `paper_doi` | Paper | Yes | DOI, arXiv identifier or other stable identifier |
| `input_type` | Paper | Yes | `full_text`, `abstract`, or `abstract_captions` |
| `provenance` | Paper | Yes | Model name, prompt version, framework version, run date |
| `goal_link` | Paper | Yes | `explicit`, `vague` or `none`: whether the paper connects its work to a larger goal |
| `stated_motivation` | Paper | Yes | One sentence: the open problem the paper says it addresses, and whether it cites the seed review for it |
| `verification` | Paper | Yes (after verification) | Per question: `faithful`, `corrected` (with the original answer kept) or `removed` (with the reason) |
| `questions[].question` | Question | Yes | The closed question, following the writing rules |
| `questions[].answer` | Question | Yes | One or two sentences in plain words stating what the paper found |
| `questions[].central` | Question | Yes | `true` for exactly one question: the paper's central contribution, listed first |
| `questions[].answer_type` | Question | Yes | `direct`, `partial`, `null`, `method`, `replication`, `dispute`, `theoretical` |
| `questions[].disputes` | Question | Only for `dispute` | The earlier result the paper names as conflicting |
| `questions[].replicates` | Question | Only for `replication` | The earlier study the paper names as the one it repeats |
| `questions[].scope` | Question | No | Population, organism, model family, setting or conditions, as separate tags |
| `questions[].evidence_anchor` | Question | Yes | Section, figure or table where the evidence sits |
| `questions[].suggested_open_questions` | Question | No | Up to three candidate parent questions |
| `questions[].confidence` | Question | Yes | `low`, `medium` or `high` |
| `questions[].review_status` | Question | Yes | `proposed`, `author_confirmed`, `editor_confirmed`, `edited`, `rejected` |
| `stated_open_questions[].question` | Stated | Yes | The rewritten question, or the statement as written for `vague` |
| `stated_open_questions[].kind` | Stated | Yes | `explicit`, `future_work`, `dependency`, `vague`, `implementation`, `scope_extension` |
| `stated_open_questions[].depends_on` | Stated | No | For `dependency`: the question that must be answered first |
| `stated_open_questions[].evidence_anchor` | Stated | Yes | Where the paper states it |

### Stage 2 record (one per corpus, batch mode)

Stage 2 takes a set of stage 1 records and produces one corpus record. It merges closed questions that are the same across papers, keeping each paper's own answer, and proposes open questions above them. The JSON schema is in `schema/stage2.schema.json`.

| Field | Level | Required | Content |
| --- | --- | --- | --- |
| `input_papers` | Corpus | Yes | Identifiers of the stage 1 records used |
| `provenance` | Corpus | Yes | Model name, prompt version, framework version, run date |
| `closed_questions[].id` | Closed question | Yes | Short identifier, unique within the record |
| `closed_questions[].question` | Closed question | Yes | The merged wording, following the writing rules |
| `closed_questions[].answers` | Closed question | Yes | One entry per paper: `paper_doi`, `answer`, `answer_type`, `evidence_anchor` |
| `closed_questions[].confidence` | Closed question | Yes | `low`, `medium` or `high`: how sure the merge is right |
| `closed_questions[].review_status` | Closed question | Yes | `proposed`, `editor_confirmed`, `edited`, `rejected` |
| `open_questions[].id` | Open question | Yes | Short identifier, unique within the record |
| `open_questions[].question` | Open question | Yes | The proposed goal question; never a conjunction of its children |
| `open_questions[].closed_question_ids` | Open question | Yes | The closed questions filed under it; a closed question may sit under more than one |
| `open_questions[].rationale` | Open question | Yes | One sentence on the shared goal |
| `open_questions[].confidence` | Open question | Yes | `low`, `medium` or `high` |
| `open_questions[].review_status` | Open question | Yes | `proposed`, `editor_confirmed`, `edited`, `rejected` |

Stage 2 skips any closed question whose `review_status` is `rejected`.

### Graph record (graph mode)

One file holds the whole graph for a run and is updated in place as the run proceeds. The JSON schema is in `schema/graph.schema.json`.

| Field | Content |
| --- | --- |
| `run` | Run name, field, seed review (identifier, title, link, section), time window, shape bounds, framework version |
| `nodes[].id` | Short identifier, stable for the life of the graph |
| `nodes[].kind` | `open` or `closed` |
| `nodes[].question` | The question text |
| `nodes[].parent_ids` | Parent node identifiers; empty for roots and unplaced questions |
| `nodes[].origin` | `seed_review`, `extracted`, `stated_in_paper`, `generated` (any question written by the model and accepted in self-review: gap questions, and goal questions proposed during placement), `restructure` (intermediate questions and merge results), `person` (added by a person on Orca) |
| `nodes[].sources` | For open questions: where they were stated (paper or review identifier and anchor), if anywhere |
| `nodes[].answers` | For closed questions: one entry per paper with `paper_id`, `answer`, `answer_type`, `evidence_anchor` |
| `nodes[].answers[].orca` | The answer as a person edited it on Orca |
| `nodes[].rationale` | One sentence on why the node is here (its goal, or the gap it exposes) |
| `nodes[].relation` | For placed nodes: one sentence on what answering this node contributes to its parent (a partial answer) |
| `nodes[].ideal` | For open questions: one sentence on what fully achieving the goal would look like |
| `nodes[].gap_type`, `nodes[].grounds` | For generated gap questions: the gap type and the node or paper identifiers it rests on |
| `nodes[].review` | Verdict (`machine_accepted`, `machine_rejected`, or a human status), the tests applied, and a one-sentence reason |
| `nodes[].orca` | What a person decided on Orca: the number, the wording, that it was placed or removed, and the answers added there |
| `nodes[].status` | `active`, `unplaced`, `merged_into:<id>`, `removed` |
| `papers[]` | Identifier, title, link, publication date, `screen` result, `processed` flag, and the closed questions it answers |
| `history[]` | Every change: step, action (`add_closed`, `add_answer`, `add_open`, `add_gap`, `insert_intermediate`, `merge`, `move`, `remove`, `link_relation`, `reject`, `reword`, `edit_answer`, `remove_answer`, `restore`, `hold`), node identifiers, reason; the step is `orca` for what people changed there; for rejections also the proposed question, the tests applied and the failed test. An unplaced question is recorded as `add_closed` with the node's status `unplaced`. |

Rejected proposals stay in `history` but not in `nodes`, so the graph stays clean and the reasons stay inspectable. Goal notes are kept in a separate file (`notes.json`), keyed by node identifier.

## Review

### Human review

No AI-extracted question is published as confirmed until a person has reviewed it; authors and editors review at different points.

| Reviewer | When | What they do | Why it matters |
| --- | --- | --- | --- |
| Author | At acceptance, or by invitation after publication | Confirms, edits, rejects or adds closed questions for their own paper | Author-confirmed questions are the most trustworthy record of what a paper answers, at little cost to the journal |
| Editor | When building a journal's question graph | Reviews closed questions across papers, merges duplicates, names and edits open questions | Keeps the graph coherent and owned by the journal |
| Community | After publication on an open platform | Suggests edits and new groupings through feedback threads | Catches errors and links across journals |

The author step can work like the "highlights" field some journals already collect: a short form at acceptance showing the proposed questions, each with confirm, edit and reject options.

Review should be fast. The evidence anchor lets a reviewer check a question in seconds by jumping to the cited section or figure.

### Runs without human review

A graph-mode run may proceed with self-review only. In that case:

- Every accepted node carries `machine_accepted` and the reason, so it is never mistaken for a human-confirmed node.
- The person running the graph may leave notes in the run's feedback file at any time (for example, "this branch is too fine" or "this question is out of scope"). Notes are read as guidance by the restructure and gap steps of the next run. They are optional; the run does not wait for them.
- Human review can be added later without rebuilding: a person changes a node's review verdict, and later runs respect it.

## Evaluation

Quality is measured two ways: against the objective's metrics on every run, and against reference answers that grow from feedback on published outputs. The framework ships before any reference set exists.

**How the reference set grows**

1. Publish the graph or extraction outputs together with the run report.
2. Invite authors, editors and other readers to confirm, correct or add questions for papers they know, through GitHub issues or a feedback form.
3. Record each corrected list as a reference answer for that paper, noting who supplied it (author, editor or other reader).
4. Re-score each new prompt version against the reference set.

Lists supplied by a paper's own authors carry the most weight, since authors know best what their work answers.

**Extraction metrics**

| Metric | Question it answers | How it is scored |
| --- | --- | --- |
| Precision | Is each extracted question really answered by the paper? | Share of extracted questions reviewers confirm |
| Recall | Did extraction find the questions reviewers would list? | Share of reference questions matched by an extracted one |
| Answer faithfulness | Does the stated answer match the paper? | Reviewer rating per question |
| Rule compliance | Does each question follow the writing rules? | Checklist pass rate (self-contained, scoped, single, neutral) |
| Redundancy | Are any two extracted questions really one? | Count of pairs that fail the divergence test |
| Agreement | Do two reviewers correct the same paper the same way? | Overlap between their corrected lists; sets a ceiling for the AI |

Graph-level quality is measured by the metrics in "The objective".

**Order sensitivity.** `qx order-test` builds the same sample of papers three times from one seeded graph: twice in publication order and once shuffled, and then consolidates a copy of the shuffled build. With no model calls it compares each build with the first: whether closed questions share a parent goal (adjusted Rand index), whether answers share a closed question, how well each goal finds a counterpart by shared closed questions, and the graph's shape. The two publication-order builds give the noise floor; a shuffled build well below it shows that order matters, and the consolidated build shows how much consolidation recovers. (Not yet implemented; build plan Phase P3.)

**Backtest.** `qx backtest <run> --cutoff <date>` rebuilds the graph from the run's papers published by the cutoff, runs conflicts, gaps and expansion on it, and checks the generated gaps, predicted studies and the papers' own raised questions against the papers published after the cutoff, judged as in matching: which were taken up, how soon, and, for predicted studies, which predicted outcome the later answer matched (accuracy of the most likely outcome and the Brier score of the likelihoods). Raised questions give the baseline: how often the field takes up the questions its own papers pose. The cutoff must fall after the training-data cutoff of the models used, so that no model already knows the later papers.

## Field and paper-type variation

The framework runs on any paper; its guidance is tuned first for empirical papers, and other paper types get adjusted guidance as feedback comes in.

| Paper type | What its closed questions look like | Adjustment needed |
| --- | --- | --- |
| Empirical | Effects, associations, measurements within a stated scope | None; this is the baseline |
| Methods | Whether something can be measured, built or done, and how well | Method answer type; compare against existing methods |
| Theoretical | Whether an account is consistent, sufficient or derivable | Theoretical answer type; evidence anchor points to the argument |
| Review | Often states the open question itself, and summarizes what is answered under it | Used as a seed review or a source of stated open questions, not only closed questions |
| Replication | The same question as an earlier paper | Must match the earlier paper's question exactly so both attach to one node |

In machine learning and computer science, many papers are method papers whose closed questions concern whether a technique works, on which models, and how it compares. Scope tags should name the model families, sizes and datasets the evidence covers.

## Release, licensing and confidentiality

The framework ships as its own public repository, separate from the Orca app, with layers that each work on their own.

| Layer | Location | Usable without the others? |
| --- | --- | --- |
| Spec | `SPEC.md` | Yes; a journal can adopt it with no code |
| Schemas | `schema/` | Yes |
| Prompts | `prompts/` | Yes, pasted into any AI model |
| Command-line tool | `src/` | Needs the prompts and schemas |
| Skill | `skill/` | Yes, in AI assistants that support Agent Skills |
| Evaluation | `evaluation/` | Yes |
| A graph's working files | `runs/<name>/`, a project of its own for each graph (not the paper cache) | Yes |
| Orca export | Built | `qx export orca` writes the `orca-import/1` format (see "Exporting to Orca") |

**Licensing**

- MIT for code and prompts; CC BY 4.0 for the spec, the evaluation set and published run outputs.
- Publishers and journal platforms may avoid copyleft code. The Orca app itself stays AGPL v3; the framework's goal is wide adoption, not a central platform.

**Confidentiality**

- The framework places no restriction on what it is run on.
- Running it sends a paper's text to whichever AI provider the user chooses. Anyone running it on unpublished manuscripts should check their own confidentiality obligations and that provider's data terms; a locally run model avoids the question.

## Related work

Existing models structure papers around claims, evidence or contributions; this framework differs by making the question the unit and grouping questions into goals.

| Model | What it structures | How this framework differs |
| --- | --- | --- |
| [Open Research Knowledge Graph](https://arxiv.org/pdf/2206.01439) | Each paper contribution links the research problem it addresses to a method and at least one result | Problems there are labels for comparing papers; here questions are concrete, scoped, and filed under goal questions |
| [Discourse graphs](https://arxiv.org/html/2407.20666v2) (Joel Chan and colleagues) | Notes typed as question, claim or evidence, linked by support and opposition | Discourse graphs model the argument within a body of work; this framework models which questions papers answer and which goals those questions serve |
| Octopus | Research published as linked units, including a research problem that later work can attach to | Units there are authored by researchers as they publish; here the graph is built over existing literature and curated as a whole |
| Ignorance-base (Boguslav and colleagues, 2023) | Statements of ignorance extracted from biomedical literature with natural language processing | Close in spirit to stated open questions here; this framework also places them under goals alongside what has been answered |
| Nanopublications and micropublications | Single assertions with provenance, published as small machine-readable units | The unit here is a question with an answer type, not an assertion |

The output schemas could later map onto ORKG and discourse-graph formats, so the same extraction serves several ecosystems.
