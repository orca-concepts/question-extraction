// Convert fetched paper HTML (arXiv's HTML rendering) or PDF text into plain
// text for extraction. Section headings are kept, and the references section and
// everything after it is dropped, since it is noise for question extraction and
// not redistributed.

// A converted paper shorter than this is treated as a failed fetch (usually just
// arXiv's page header and table of contents, with no body), so the next fallback
// is tried. Used by `corpus fetch`, `corpus refetch` and the seed text fetch.
export const MIN_FULL_TEXT_CHARS = 8000;

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripTags(s) {
  return decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

// The value of a class attribute from an opening tag's attribute string.
function classOf(attrs) {
  const m = attrs.match(/class\s*=\s*"([^"]*)"/i) || attrs.match(/class\s*=\s*'([^']*)'/i);
  return m ? m[1] : '';
}

// Remove every element whose opening tag satisfies `shouldRemove(name, class)`,
// along with its contents, matching nested same-name tags so the close is the
// right one. A small balanced remover is enough for arXiv's stable HTML and
// avoids an HTML-parser dependency.
function removeMatchingElements(html, shouldRemove) {
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)(\/?)>/g;
  let result = '';
  let lastIndex = 0;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const [, slash, name, attrs, selfClose] = m;
    if (slash || selfClose) continue;
    if (!shouldRemove(name, classOf(attrs))) continue;

    result += html.slice(lastIndex, m.index);
    // Find the matching close tag, counting nested elements of the same name.
    const nestRe = new RegExp(`<(/?)${name}\\b[^>]*?(/?)>`, 'gi');
    nestRe.lastIndex = tagRe.lastIndex;
    let depth = 1;
    let end = html.length;
    let n;
    while ((n = nestRe.exec(html)) !== null) {
      if (n[2] === '/') continue; // self-closing
      if (n[1] === '/') {
        depth -= 1;
        if (depth === 0) {
          end = nestRe.lastIndex;
          break;
        }
      } else {
        depth += 1;
      }
    }
    lastIndex = end;
    tagRe.lastIndex = end;
  }
  return result + html.slice(lastIndex);
}

// Cut the HTML at the start of the first element whose class contains `token`.
function cutAtClass(html, token) {
  const tagRe = /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)\/?>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    if (classOf(m[2]).includes(token)) return html.slice(0, m.index);
  }
  return html;
}

// Convert HTML to plain text, keeping section headings as "# Heading" lines.
export function htmlToText(html) {
  let s = html;
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');

  // arXiv's LaTeXML rendering wraps the paper in <article>; keep only its body,
  // so the page chrome (site header, footer, navigation) is dropped.
  const article = s.match(/<article\b[^>]*>([\s\S]*)<\/article>/i);
  if (article) s = article[1];

  // Drop navigation, header and footer elements, and arXiv's in-page table of
  // contents and page navbar (whose "References" link otherwise fools the
  // reference stripper into cutting the whole body).
  s = removeMatchingElements(s, (name) => name === 'nav' || name === 'header' || name === 'footer');
  s = removeMatchingElements(s, (_name, cls) => cls.includes('ltx_TOC') || cls.includes('ltx_page_navbar'));

  // Drop the bibliography and everything after it (references and any trailing
  // appendices), at the first element marked as the bibliography.
  s = cutAtClass(s, 'ltx_bibliography');

  // Keep headings, marking their level so structure survives.
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
    const text = stripTags(inner);
    return text ? `\n\n${'#'.repeat(Number(lvl))} ${text}\n\n` : '\n\n';
  });
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|section|article|li|ul|ol|tr|table|figure|figcaption)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  // Normalize whitespace: collapse runs of spaces, trim trailing spaces, and
  // squeeze three or more blank lines down to one.
  s = s
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s + '\n';
}

// Generic HTML-to-text for non-arXiv (manual) sources: keep the <main> element
// if present (else fall through to htmlToText, which keeps <article> and drops
// navigation, header and footer).
export function htmlToMainText(html) {
  const main = html.match(/<main\b[^>]*>([\s\S]*)<\/main>/i);
  return htmlToText(main ? main[1] : html);
}

// Convert inline LaTeX math in a paper title to plain Unicode text, for display
// in the Orca export and in paper-summary emails. Only the content of each $...$
// span is touched; a title with no "$" is returned byte for byte. Known commands
// become their Unicode character, super/subscripts become Unicode characters when
// every character has one (else "^"/"_" plus the content), and the $ delimiters,
// any remaining braces and any leftover backslash commands (keeping the command
// name) are dropped.
const MATH_COMMANDS = {
  neq: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥', times: '×', cdot: '·',
  approx: '≈', sim: '~', to: '→', rightarrow: '→', infty: '∞', ell: 'ℓ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν',
  xi: 'ξ', omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
  phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω'
};
const SUPERSCRIPTS = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹',
  '+': '⁺', '-': '⁻', n: 'ⁿ', i: 'ⁱ'
};
const SUBSCRIPTS = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉',
  '+': '₊', '-': '₋'
};

// Convert `content` using `map` if every character has a mapping, else null.
function convertScript(content, map) {
  let out = '';
  for (const ch of content) {
    if (!(ch in map)) return null;
    out += map[ch];
  }
  return out;
}

// Replace `^{...}`/`^x` (or `_{...}`/`_x`) spans: Unicode when convertible, else
// the marker followed by the content.
function applyScripts(s, marker, map) {
  const esc = `\\${marker}`;
  s = s.replace(new RegExp(`${esc}\\{([^}]*)\\}`, 'g'), (_, c) => {
    const conv = convertScript(c, map);
    return conv !== null ? conv : marker + c;
  });
  s = s.replace(new RegExp(`${esc}(.)`, 'g'), (_, c) => {
    const conv = convertScript(c, map);
    return conv !== null ? conv : marker + c;
  });
  return s;
}

function convertMathSpan(inner) {
  let s = inner;
  s = applyScripts(s, '^', SUPERSCRIPTS);
  s = applyScripts(s, '_', SUBSCRIPTS);
  // Known commands to their Unicode character; any other `\command` keeps its
  // name as plain text.
  s = s.replace(/\\([a-zA-Z]+)/g, (_, name) => (name in MATH_COMMANDS ? MATH_COMMANDS[name] : name));
  // Drop any remaining braces.
  s = s.replace(/[{}]/g, '');
  return s;
}

export function plainTitle(title) {
  if (typeof title !== 'string' || !title.includes('$')) return title;
  let out = title.replace(/\$([^$]*)\$/g, (_, inner) => convertMathSpan(inner));
  out = out.replace(/\$/g, ''); // drop any unmatched (odd) delimiter
  out = out.replace(/ {2,}/g, ' '); // collapse doubled spaces created by the conversion
  return out;
}

// Drop the references/bibliography heading and everything after it. A paper's
// table of contents lists "References" too, near the top, so cut only at the
// LAST such heading that falls beyond the first 30% of the text — never at an
// earlier one, which would throw the body away.
export function stripReferences(text) {
  const re = /^(#{1,6}\s*)?(\d+\.?\s*)?(references|bibliography)\s*$/i;
  const lines = text.split('\n');
  const threshold = text.length * 0.3;
  let offset = 0;
  let cutLine = -1;
  for (let i = 0; i < lines.length; i++) {
    if (offset >= threshold && re.test(lines[i].trim())) {
      cutLine = i; // keep the last qualifying match
    }
    offset += lines[i].length + 1; // + 1 for the newline
  }
  if (cutLine === -1) return text;
  return lines.slice(0, cutLine).join('\n').trimEnd() + '\n';
}
