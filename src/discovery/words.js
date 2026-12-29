// Phase V (docs/MISSING_SOURCES.md) V5, route 4 "wider words" suggestions: after
// routes 1 to 3, look at the arXiv papers they found that the search had never
// seen and that pass the topic filter, and report the words and two-word phrases
// most common in their titles and abstracts that no search term already covers,
// with counts, as suggestions. Nothing is added automatically.

const STOPWORDS = new Set(
  (
    'a an the and or but of to in on for with by from at as is are was were be been being this that these those ' +
    'we our it its their they them he she his her you your i me my mine such into than then over under out up down ' +
    'can could may might will would shall should must do does did done have has had not no nor only also more most ' +
    'which who whom whose what when where why how all any both each few other some own same so very s t use using used ' +
    'show shows shown present presents paper study studies method methods result results approach approaches model models ' +
    'via based new novel propose proposed'
  ).split(/\s+/)
);

// Tokenize a string into lower-case word tokens (letters and digits), dropping
// one-character tokens and pure numbers.
function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !/^\d+$/.test(w));
}

// Whether a candidate word or phrase is already covered by an existing search term
// or extra word: the candidate is a substring of some term, or a term is a
// substring of the candidate. Compared case-insensitively.
function coveredBy(candidate, terms) {
  const c = candidate.toLowerCase();
  return terms.some((t) => {
    const lt = String(t).toLowerCase();
    return lt.includes(c) || c.includes(lt);
  });
}

// Suggest search words from a set of texts (title + abstract of each unseen,
// topic-passing arXiv paper). Returns { unigrams, bigrams }, each a list of
// { word|phrase, count } sorted by count, excluding stop words and anything an
// existing term already covers.
export function suggestWords(texts, { searchTerms = [], extraWords = [], topN = 25, minCount = 2 } = {}) {
  const covered = [...searchTerms, ...extraWords];
  const uni = new Map();
  const bi = new Map();
  for (const text of texts) {
    const tokens = tokenize(text);
    const seenUni = new Set();
    const seenBi = new Set();
    for (let i = 0; i < tokens.length; i++) {
      const w = tokens[i];
      if (!STOPWORDS.has(w) && !seenUni.has(w)) {
        seenUni.add(w);
        uni.set(w, (uni.get(w) || 0) + 1);
      }
      if (i + 1 < tokens.length) {
        const a = tokens[i];
        const b = tokens[i + 1];
        if (!STOPWORDS.has(a) && !STOPWORDS.has(b)) {
          const phrase = `${a} ${b}`;
          if (!seenBi.has(phrase)) {
            seenBi.add(phrase);
            bi.set(phrase, (bi.get(phrase) || 0) + 1);
          }
        }
      }
    }
  }
  const rank = (map, key) =>
    [...map.entries()]
      .filter(([w, c]) => c >= minCount && !coveredBy(w, covered))
      .map(([w, c]) => ({ [key]: w, count: c }))
      .sort((a, b) => b.count - a.count || String(a[key]).localeCompare(b[key]))
      .slice(0, topN);
  return { unigrams: rank(uni, 'word'), bigrams: rank(bi, 'phrase') };
}
