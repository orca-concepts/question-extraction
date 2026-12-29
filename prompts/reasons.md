---
prompt_version: 0.2
stage: reasons
framework: Closed Question Extraction Framework
---

# Reword why a question was moved or grouped, for readers

Each item below is a question in a published question map, together with the note
that was written when it was **grouped** with others or **moved** to where it now
sits. Those notes were written for a reviewer, so most of them name internal ids
(like `o478` or `c551`) and use building terms. Your job is to reword each one into
a single plain sentence that a reader who sees only the map — not the ids, not the
building process — would understand: **why these questions belong together**, or
**why the new place suits this question better**.

## Rules for every sentence

- **One sentence**, at most **200 characters**, in the plain words a researcher in
  the field would use.
- For a **`group`**: say what the grouped questions have in common, or what seeing
  them side by side shows.
- For a **`move`**: say why the place it now sits in suits the question better than
  where it was.
- Use **only** what the note and the questions given below say. Add no new claim, no
  number, and no result that is not already there.
- **Never write an id** such as `o12` or `c12`. Name the questions by what they are
  about instead.
- **Never use** the words *goal*, *sub-goal*, *fan-out* or *flat list* — those only
  describe how the questions are arranged.
- The words *node*, *child*, *parent*, *branch*, *note*, *aspect*, *band*, *depth*
  and *graph* are allowed **only** when the questions given for this item already use
  them as the field's own technical terms (an attribution graph, layer depth, a
  parent or child feature), and **never** to describe how the questions are arranged.
  If the questions do not use the word, do not use it either.
- **Do not begin** with "This question" or "Grouping these" — vary the opening, so
  a page of these sentences does not read as a list of the same sentence.

## The items

Each item has an id (used only to label it in your answer — never put it in the
sentence), its kind, the question, the question it now sits under, the reviewer's
note, and the full text of any questions the note names.

"""
{{ITEMS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code
fences. Return one entry per item, keyed by its id:

```
{
  "reasons": [
    { "id": "o1099", "text": "<one plain sentence, at most 200 characters, no id>" }
  ]
}
```
