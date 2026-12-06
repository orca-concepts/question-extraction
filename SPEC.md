# Closed Question Extraction Framework — Specification

Version 0.1 (prototype). This specification is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Purpose and scope

This framework defines how to extract, with AI assistance and human review, the closed questions a research paper answers, so they can be grouped under the open questions they serve.

A paper rarely answers just one question. Once the full work is broken down, a single project can usually be said to answer several distinct, concrete questions. Together these represent it adequately: each one can be filed under a broader goal question, and the paper becomes reachable from every goal it advances.

**Who it is for**

- **Journals** that want to organize their published papers by the questions they answer, and show the gaps that invite new submissions.
- **Researchers** who want to state what their own work answers, or to find work by the question it addresses.
- **Builders** who want to reuse the spec, schema or prompts in their own tools.

**What it is not**

- Not a claim-extraction or summarization tool. The unit is the question, not the finding.
- Not tied to one platform. Orca (https://orcaconcepts.org) is the reference consumer, but the spec, schema and prompts are meant to be used anywhere.
- Not a replacement for human judgment. AI proposes; editors and authors confirm.

## Terminology

The framework uses a two-level vocabulary: closed questions sit under open questions.

| Term | Meaning |
| --- | --- |
| Closed question | A concrete question that a specific paper presents evidence on. Also called a leaf question. |
| Open question | A broader goal question that cannot be answered directly. Answering its closed questions is work done in support of it. |
| Answer type | How the paper bears on a closed question: answers it, partly answers it, reports a null result, and so on (see Definition). |
| Evidence anchor | A pointer into the paper (section, figure or table) where the evidence for a closed question can be checked. |
| Grouping | The act of filing closed questions under an open question they all serve. |

A parent open question should be a genuine abstraction over its children, never a conjunction of them. If a parent reads as "X and Y", it is listing its children rather than naming their shared goal.

## Definition of a closed question

A question qualifies as a closed question for a paper when the paper presents its own evidence or argument that bears on it. Every closed question is recorded with an answer type, because "answers" covers several different relations.

| Answer type | The paper… | Example phrasing of the question |
| --- | --- | --- |
| `direct` | gives a clear answer within the stated scope | Does X increase Y in population Z? |
| `partial` | answers for part of the scope, or with stated limits | Does X increase Y in population Z? (only one subgroup tested) |
| `null` | finds no effect, or finds the expected effect absent | Does X increase Y in population Z? (no effect found) |
| `method` | shows that something can be measured, built or done | Can Y be measured reliably with method M? |
| `replication` | repeats an earlier test of the same question | Does X increase Y in population Z? (repeating an earlier study) |
| `dispute` | reports a result that conflicts with earlier answers | Does X increase Y in population Z? (contrary to earlier work) |
| `theoretical` | answers by argument, proof or model rather than data | Is account A consistent with observation O? |

The question text stays the same across answer types; the type and the answer carry the difference. This lets two papers attach to the same closed question even when they disagree, which is how disputes become visible instead of hidden.

**Does not qualify**

- Questions the paper only raises in its discussion or future work. These are candidate open or closed questions for someone else, not answered ones.
- Questions answered only by citing other work.
- Background facts the paper restates without new evidence.

## Granularity: how many questions per paper

Extract as many closed questions as pass all three tests below, and merge any two that would always share the same open question.

1. **Evidence test.** The paper contains specific evidence or argument for this question, and an evidence anchor can point to it.
2. **Search test.** A researcher could plausibly look for this question on its own, without knowing this paper exists.
3. **Divergence test.** This question would plausibly be filed under a different open question than every other question extracted from the paper.

The divergence test is the core rule. The reason to split a paper into several questions is that its parts advance different goals. If two candidates would always be filed together, splitting them adds clutter without making the paper reachable from anywhere new, so they become one question.

This rule avoids both common failures:

- **Too coarse:** one question restating the paper's title, which hides contributions that serve other goals (often a new method or a secondary finding).
- **Too fine:** one question per result or figure, which turns the paper into a list of claims.

No fixed count is set. Most empirical papers are expected to yield one to five closed questions; this range is a working guess to be checked as feedback arrives.

## Writing rules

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
- Population, organism, material, setting and time frame go in the question when the evidence is limited to them. Concreteness lives in these qualifiers.
- Use a field's existing standard question form where one exists (for example population, intervention, comparison and outcome in clinical research).

## Worked example

A hypothetical paper on sleep restriction in adolescent mice yields three closed questions, because its findings serve three different goals.

| Closed question | Answer type | Filed under open question |
| --- | --- | --- |
| Q1. Does five days of sleep restriction impair spatial memory consolidation in adolescent mice? | direct | How does sleep loss affect memory during development? |
| Q2. Does sleep restriction change hippocampal sharp-wave ripple rates in adolescent mice? | direct | What neural mechanisms link sleep to memory consolidation? |
| Q3. Can ripple rate be measured reliably with a new electrode method in freely moving mice? | method | How can hippocampal activity be recorded in natural behavior? |

Q1 and Q2 both report effects, but one serves a goal about development and the other a goal about mechanism, so they stay separate. Q3 is a method contribution that would be lost if the paper were reduced to a single question. A fourth candidate, "Does sleep restriction slow maze learning in adolescent mice?", would be filed under the same open question as Q1, so the divergence test merges it into Q1.

## Inputs

Full text is the recommended input; abstract-only extraction is a supported fallback with known limits.

| Input type | Best for | Limits |
| --- | --- | --- |
| `full_text` | Journals running it on their own papers; open-access papers | Licensing must allow processing; longer and costlier per paper |
| `abstract` | Public use on any paper; quick first passes | Misses secondary contributions such as methods; evidence anchors are coarse |
| `abstract_captions` | A middle ground when full text is unavailable | Depends on captions being available separately |

Outputs are newly written questions, not reproductions of the paper. Evidence anchors point to a location (section, figure, table) rather than copying passages, so the output can be published freely alongside the paper's citation.

## Pipeline

Extraction runs in two stages: closed questions are pulled from each paper on its own, then matched and grouped across many papers. AI proposes at each stage; people confirm before anything is published as confirmed.

1. **Stage 1 (each paper):** AI applies the definition, granularity rule and writing rules to one paper and outputs closed questions with answers, answer types and evidence anchors.
2. **Human review:** an author or editor confirms, edits or rejects each closed question.
3. **Stage 2 (across many papers):** AI matches closed questions that are the same across papers, then proposes open questions that the confirmed closed questions serve.
4. **Editor review:** an editor groups, names and publishes the open questions.
5. **Question graph:** the result is loaded into Orca or any other platform.

Stage 1 needs only one paper and can run at any time. Stage 2 needs a corpus, such as a journal's papers from a lookback period, because matching and grouping only make sense across papers.

Matching is the hardest step. Two papers that answer the same question must attach to one closed question, so replications and disputes become visible instead of appearing as near-duplicates. Abstraction above the open-question level is left to people.

## Output schema

### Stage 1 record (one per paper)

Each paper produces one record holding the paper's identifier and a list of closed questions. The JSON schema is in `schema/stage1.schema.json`.

| Field | Level | Required | Content |
| --- | --- | --- | --- |
| `paper_doi` | Paper | Yes | DOI or other stable identifier |
| `input_type` | Paper | Yes | `full_text`, `abstract`, or `abstract_captions` |
| `provenance` | Paper | Yes | Model name, prompt version, framework version, run date |
| `questions[].question` | Question | Yes | The closed question, following the writing rules |
| `questions[].answer` | Question | Yes | One or two sentences in plain words stating what the paper found |
| `questions[].answer_type` | Question | Yes | `direct`, `partial`, `null`, `method`, `replication`, `dispute`, `theoretical` |
| `questions[].scope` | Question | No | Population, organism, setting or conditions, as separate tags |
| `questions[].evidence_anchor` | Question | Yes | Section, figure or table where the evidence sits |
| `questions[].suggested_open_questions` | Question | No | One to three candidate parent questions (stage 2 input) |
| `questions[].confidence` | Question | Yes | `low`, `medium` or `high` |
| `questions[].review_status` | Question | Yes | `proposed`, `author_confirmed`, `editor_confirmed`, `edited`, `rejected` |

Example:

```json
{
  "paper_doi": "10.0000/example.2026.001",
  "input_type": "full_text",
  "provenance": {"model": "<model>", "prompt_version": "0.1", "framework_version": "0.1.0", "run_date": "2026-12-05"},
  "questions": [
    {
      "question": "Does five days of sleep restriction impair spatial memory consolidation in adolescent mice?",
      "answer": "Yes; restricted mice performed worse on a maze recall task than controls.",
      "answer_type": "direct",
      "scope": ["adolescent mice", "5-day restriction"],
      "evidence_anchor": "Results 3.1, Figure 2",
      "suggested_open_questions": ["How does sleep loss affect memory during development?"],
      "confidence": "high",
      "review_status": "proposed"
    }
  ]
}
```

### Stage 2 record (one per corpus)

Stage 2 takes a set of stage 1 records and produces one corpus record. It merges closed questions that are the same across papers, keeping each paper's own answer, and proposes open questions above them. The JSON schema is in `schema/stage2.schema.json`.

| Field | Level | Required | Content |
| --- | --- | --- | --- |
| `input_papers` | Corpus | Yes | DOIs of the stage 1 records used |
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

An import format that maps these records onto Orca's curated communities is a separate, later deliverable.

## Human review

No AI-extracted question is published as confirmed until a person has reviewed it; authors and editors review at different points.

| Reviewer | When | What they do | Why it matters |
| --- | --- | --- | --- |
| Author | At acceptance, or by invitation after publication | Confirms, edits, rejects or adds closed questions for their own paper | Author-confirmed questions are the most trustworthy record of what a paper answers, at little cost to the journal |
| Editor | When building a journal's question graph | Reviews closed questions across papers, merges duplicates, names and edits open questions | Keeps the graph coherent and owned by the journal |
| Community | After publication on an open platform | Suggests edits and new groupings through feedback threads | Catches errors and links across journals |

The author step can work like the "highlights" field some journals already collect: a short form at acceptance showing the proposed questions, each with confirm, edit and reject options.

Review should be fast. The evidence anchor lets a reviewer check a question in seconds by jumping to the cited section or figure.

## Evaluation

Quality is measured against an evaluation set that grows from feedback on published outputs, so the framework ships before any evaluation set exists.

**How the evaluation set grows**

1. Publish the prototype together with its outputs on a set of example papers.
2. Invite authors, editors and other users to confirm, correct or add questions for papers they know, through GitHub issues or a feedback form.
3. Record each corrected list as a reference answer for that paper, noting who supplied it (author, editor or other reader).
4. Publish the set with the framework and re-score each new prompt version against it.

Lists supplied by a paper's own authors carry the most weight, since authors know best what their work answers.

**Metrics**

| Metric | Question it answers | How it is scored |
| --- | --- | --- |
| Precision | Is each extracted question really answered by the paper? | Share of extracted questions reviewers confirm |
| Recall | Did extraction find the questions reviewers would list? | Share of reference questions matched by an extracted one |
| Answer faithfulness | Does the stated answer match the paper? | Reviewer rating per question |
| Rule compliance | Does each question follow the writing rules? | Checklist pass rate (self-contained, scoped, single, neutral) |
| Redundancy | Are any two extracted questions really one? | Count of pairs that fail the divergence test |
| Agreement | Do two reviewers correct the same paper the same way? | Overlap between their corrected lists; sets a ceiling for the AI |

## Field and paper-type variation

The prototype runs on any paper; its guidance is tuned first for empirical papers, and other paper types get adjusted guidance as feedback comes in.

| Paper type | What its closed questions look like | Adjustment needed |
| --- | --- | --- |
| Empirical | Effects, associations, measurements within a stated scope | None; this is the baseline |
| Methods | Whether something can be measured, built or done, and how well | Method answer type; compare against existing methods |
| Theoretical | Whether an account is consistent, sufficient or derivable | Theoretical answer type; evidence anchor points to the argument |
| Review | Often states the open question itself, and summarizes what is answered under it | Treat as a source of open questions for stage 2, not only closed questions |
| Replication | The same question as an earlier paper | Must match the earlier paper's question exactly so both attach to one node |

Review articles deserve special handling: a good review already does the grouping this framework aims for, so it can seed a journal's open questions directly.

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
| Orca import | Not yet built | Needs the schemas |

**Licensing**

- MIT for code and prompts; CC BY 4.0 for the spec and evaluation set.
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
| Nanopublications and micropublications | Single assertions with provenance, published as small machine-readable units | The unit here is a question with an answer type, not an assertion |

The output schemas could later map onto both ORKG and discourse-graph formats, so the same extraction serves several ecosystems.
