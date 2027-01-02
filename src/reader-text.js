import { sentenceCount, plainWordsProblem } from './reasons.js';

// Checks on a short text that a model wrote for readers, shared by `qx later-work` and
// `qx sentences` (docs/LATER_WORK.md, Phase AB). Pure.

// The numbers in a text, as numbers: "2,000" is 2000 and "14–23%" is 14 and 23.
function numbersIn(text) {
  return (String(text).match(/\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) || []).map((n) => Number(n.replace(/,/g, '')));
}

// How many sentences a text has. One without its last full stop still counts.
function sentencesIn(text) {
  return sentenceCount(/[.!?]$/.test(text) ? text : `${text}.`);
}

// A plain-words problem with `text`, or null. `said` is what the answers say: every
// number of the text must stand there. `context` holds the words that the questions and
// answers use themselves, which allows the field's own terms (see reasons.js).
export function readerTextProblem(text, { min, max, maxSentences, said, context = said }) {
  const t = String(text == null ? '' : text).trim();
  if (t.length < min) return `the text is shorter than ${min} characters`;
  if (t.length > max) return `the text is longer than ${max} characters (it has ${t.length})`;
  if (sentencesIn(t) > maxSentences) return `the text has more than ${maxSentences} sentences`;
  const words = plainWordsProblem(t, context);
  if (words) return words;
  const known = new Set(numbersIn(said));
  const missing = numbersIn(t).find((n) => !known.has(n));
  if (missing !== undefined) return `the number ${missing} does not stand in the answers`;
  return null;
}
