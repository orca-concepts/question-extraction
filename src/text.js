// Convert fetched paper HTML (arXiv's HTML rendering) or PDF text into plain
// text for extraction. Section headings are kept, and the references section and
// everything after it is dropped, since it is noise for question extraction and
// not redistributed.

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

// Convert HTML to plain text, keeping section headings as "# Heading" lines.
export function htmlToText(html) {
  let s = html;
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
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

// Drop the references/bibliography heading and everything after it.
export function stripReferences(text) {
  const lines = text.split('\n');
  const re = /^(#{1,6}\s*)?(\d+\.?\s*)?(references|bibliography)\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i].trim())) {
      return lines.slice(0, i).join('\n').trimEnd() + '\n';
    }
  }
  return text;
}
