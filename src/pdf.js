import { QxError } from './errors.js';

// Extract text from a PDF buffer. The actual extraction uses `unpdf` (a pure-ESM,
// dependency-light build of pdf.js — chosen over pdfjs-dist because it needs no
// worker file or native canvas on Node). It is imported lazily and injectable, so
// tests never load it and the dependency is only needed for a real `corpus fetch`.
export async function pdfToText(data, { extractImpl } = {}) {
  const extract = extractImpl || defaultExtract;
  const text = await extract(data);
  return String(text || '');
}

async function defaultExtract(data) {
  let unpdf;
  try {
    unpdf = await import('unpdf');
  } catch {
    throw new QxError(
      'PDF extraction needs the "unpdf" package. Run "npm install" to add it, or ' +
        'rely on the HTML and abstract fallbacks.'
    );
  }
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(data));
  const { text } = await unpdf.extractText(pdf, { mergePages: true });
  return text;
}
