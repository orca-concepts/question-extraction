// Remove a surrounding Markdown code fence, if the model wrapped its JSON in one.
export function stripCodeFences(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```[a-zA-Z0-9]*\s*\n?([\s\S]*?)\n?```$/);
  return fenced ? fenced[1].trim() : trimmed;
}

// Strip fences and parse. Throws on invalid JSON.
export function parseModelJson(text) {
  return JSON.parse(stripCodeFences(text));
}
