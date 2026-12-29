# Phase U: reasons and new angles in the export

SPEC v0.15 → v0.16. December 28, 2026.

## Why

Orca's "What changed" page is going to say **why** a question was moved or grouped, and which results opened **a new angle** on an existing question. The extractor already records both, but the export drops them.

Most of the recorded reasons cannot be shown as they are. In `mechinterp-decomposition`, 83 of the 88 reasons for tidy-up moves name internal ids, for example: "sits naturally beside c551 and c250 under the ViT-specific goal o478". They were written for the reviewer. So a small step rewords them for readers first.

## U1. Which questions get a reason

For each active node, find the **last** `graph.json` history entry that placed it: `add_open`, `add_gap`, `add_closed`, `insert_intermediate` or `move`. `reject`, `add_answer`, `link_relation` and the rest do not count.

- It is an `insert_intermediate` and this node is the **new** question (the first id in `node_ids`): kind `group`. The raw reason is the node's `rationale`; if that is empty, the history entry's reason.
- It is a `move`: kind `move`. The raw reason is the entry's reason.
- Anything else, including being one of the questions gathered by an `insert_intermediate`: no reason. The new question above it carries the reason.

Put this in one exported function, `reasonSources(graph)`.

## U2. `qx reasons <run>`

Rewords each raw reason into one sentence for a reader who sees only the graph.

- New prompt `prompts/reasons.md` (`prompt_version` 0.1) and schema `schema/reasons.schema.json`. Use the `place` model. Up to 20 items in a call.
- Each item gives the model: the kind; the question; the question it sits under; the raw reason; and the full text of every question whose id appears in the raw reason. For a `group`, also up to 8 of the questions beneath it.
- The rules for the model:
  - One sentence, at most 200 characters, in plain words a researcher in the field would use.
  - `group`: say what these questions have in common, or what having them side by side shows. `move`: say why the new place suits the question better.
  - Use only what the raw reason and the questions given say. Add no claim, number or result.
  - Never write an id. Never use the words goal, sub-goal, fan-out or flat list — those only describe how the questions are arranged.
  - The words node, child, parent, branch, note, aspect, band, depth and graph are also real terms of the field (an attribution graph, layer depth, a parent or child feature). Use one only when the questions given for the item already use it that way, and never to describe how the questions are arranged.
  - Do not start with "This question" or "Grouping these", so that a page of them does not read as a list of the same sentence.
- Checks in code: the ids returned match the ids asked for; one sentence; 10 to 240 characters; no id of the form `o12` or `c12`; and none of the forbidden words. "goal", "sub-goal", "fan-out" and "flat list" (and ids) are forbidden always. The others — node, child, parent, branch, note, aspect, band, depth, graph — are allowed for an item when that word, in any of its forms (graph/graphs, parent/parents, child/children and so on), appears in the item's own question, in the question above it, or in one of the other questions shown to the model for that item; the raw reason does not count. `reasonTextProblem` takes the item's question texts as a second argument. A common abbreviation ("vs.", "e.g.", "i.e.", "et al.", "cf.", "approx.", "Fig.", "Eq.") does not end a sentence unless it ends the text. What fails is asked for once more, with the reason it failed. What fails twice has **no** reason. The raw text is never exported in its place.
- Results go to `runs/<run>/reasons.json`, written atomically after each call: node id → `{ kind, source_hash, text }`, or `{ kind, source_hash, failed: "<why>" }`. `source_hash` covers the raw reason, the kind and the id of the question above it. A rerun words only what is missing or whose hash changed, so it can be interrupted, and a second run makes no call. Drop entries for nodes that no longer have a reason source. `--retry-failed` also words the entries recorded as failed under the current hash (the default leaves them); when some failed, the closing line names this option.
- Nothing in `graph.json` or `notes.json` changes.
- `--dry-run`: no model call; prints how many reasons there are, how many still need wording, and an estimated cost. Without it, show the same and ask "Continue? (y/n)" as `qx update` does. `--yes`, `--max-cost` (default 3) and `--retry-failed` work as they do there. Usage lines have the step name `reasons`.
- When done, print how many were worded and how many failed, and write `runs/<run>/reasons.md`: each question, the reason shown to readers, and the raw reason, so a person can read them through.

## U3. New angles

A new angle is a closed question whose check against a goal's note came out `new_aspect` ("Prediction and surprise").

For each exported closed question, walk up from its first parent. At the nearest question above it whose note has a surprise with this child, outcome `new_aspect`, and not `late`, take the most recent such entry. Its `aspect` is the text. Skip it if the text is empty or over 200 characters.

No model call. The surprise's `reason` is not exported; it talks about "the previous note".

## U4. The export

Two new optional fields on a question in `orca-import/1`. Orca is adding the same two; an importer that does not know them ignores them.

```json
{ "id": "o1099", "text": "…", "parent": "o5", "tags": {},
  "reason": "Shows side by side which ways of choosing active latents lower reconstruction error." }

{ "id": "c2310", "text": "…", "parent": "o412", "tags": {},
  "new_angle": { "parent": "o412", "text": "Neuron basis beyond MLP layers" } }
```

- `reason`: 1 to 300 characters, from `reasons.json`, only when its `source_hash` still matches. Otherwise leave it out.
- `new_angle.parent`: the id of a question in the same file, above this one. `new_angle.text`: 1 to 200 characters.
- `validateOrcaImport` checks both. `counts` gains `reasons` and `new_angles`, and both are printed.
- If some reasons are missing or out of date, the export says how many and names the command (`qx reasons <run>`). It still writes the file.
- The comparison with the last export reports how many reasons and new angles were added or changed. They are not text changes: they never block an export.

Change two labels in `TAG_GROUPS`, keeping the keys: "Goal from the review" becomes "From the review", and "No sub-goal yet" becomes "Not grouped yet".

## U5. Inside `qx update` and `qx consolidate`

Both run the wording step just before they export, inside their own spending limit, for what needs wording. If it fails, or the limit is reached there, the export still happens without the missing reasons, and the report says so. An error other than the spending limit (a network or provider failure) is caught in both commands, logged in one plain line and written into the report ("The wording step failed: …; run `qx reasons <run>` to finish"), and the command goes on to the export, keeping whatever was already worded. Resuming must not repeat a finished call.

## U6. SPEC.md

- Version line: 0.16.
- "Exporting to Orca": one short paragraph saying what `reason` and `new_angle` are, that reasons are reworded for readers and never exported raw, and that late papers give no new angle.
- Wherever SPEC.md lists the files of a run or the prompts, add `reasons.json` and `prompts/reasons.md`.

END OF SPEC
