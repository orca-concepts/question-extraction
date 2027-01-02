---
prompt_version: 0.1
stage: sentences-check
framework: Closed Question Extraction Framework
---

# Check a short text against the answers it cites

The text below will stand above the answers it cites, on a page that researchers read.
Go through it **claim by claim**. For each claim: does a cited answer say this, **with the
same limits**?

- Use only the cited answers. What you know about the papers, or what is likely, does not
  count.
- A claim fails when it goes further than the answer: a broader kind of model, "most"
  where the answer says "some", a cause where the answer shows only that two things go
  together, or a limit that the answer names and the text leaves out so that a reader
  would be misled.
- **"Several papers", "two papers" and the like need that many cited answers from
  different papers, and each of them must say it.**
- Plainer words than the answer's are fine as long as they say the same.
- A sentence that only leads into the next ("Two common tests come into question") passes
  when what follows bears it out.

## The text

"""
{{TEXT}}
"""

## The answers it cites

"""
{{ANSWERS}}
"""

## Output

Return **ONLY** a single JSON object, with no prose, no markdown and no code fences. Name
every claim of the text. `reason` says which answer shows it, or what is wrong.

```
{
  "claims": [
    { "claim": "<the claim>", "supported": true, "reason": "<which answer says it>" },
    { "claim": "<the claim>", "supported": false, "reason": "<what the answers say instead>" }
  ]
}
```
