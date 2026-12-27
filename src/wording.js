// SPEC.md v0.14, Phase S3: a question that only makes sense next to its paper.
//
// `pointsAtPaper(text)` returns true when a question points back at the paper it
// came from — wording a reader who has never seen the paper could not follow. It
// is used on a closed question and on a stated open question of any kind except
// `vague`. The patterns match case-insensitively and as whole words:
//
//   - `here`;
//   - `this` immediately followed by `paper`, `work`, `study`, `approach`,
//     `method`, `setting`, `experiment`, `analysis` or `model`;
//   - `the present` or `the current` immediately followed by `paper`, `work` or
//     `study`;
//   - `the authors`, `our`.
//
// It deliberately does not match `above`, `below`, `we` or `these`: real questions
// use those properly ("transformers above 10 billion parameters").

const PATTERNS = [
  /\bhere\b/i,
  /\bthis\s+(?:paper|work|study|approach|method|setting|experiment|analysis|model)\b/i,
  /\bthe\s+(?:present|current)\s+(?:paper|work|study)\b/i,
  /\bthe\s+authors\b/i,
  /\bour\b/i
];

export function pointsAtPaper(text) {
  const s = String(text || '');
  return PATTERNS.some((re) => re.test(s));
}
