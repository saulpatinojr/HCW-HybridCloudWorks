/**
 * doc-vault/scan-text.js — what the scan route (scan.js) reads out of one
 * Doc Vault document or one of its files, so a model can be asked about it.
 * Nothing here logs, stores or sends anything, and nothing here calls a
 * model: it turns a document's text or a file's bytes into either plain text
 * or one picture, or refuses with a sentence that says why.
 *
 * WHAT CAN BE READ
 *   - a text document: its own text;
 *   - a text file (.txt, .md, .csv): its text;
 *   - a Word file (.docx): the text of its main part, `word/document.xml`;
 *   - a PDF: its text layer, the first MAX_PDF_PAGES pages;
 *   - a .png or .jpg picture: the picture itself, for a model that can look
 *     at one.
 * Everything else (a spreadsheet, a slide deck, a .gif, .webp or .heic
 * picture) is refused, and so is a PDF with no text in it: a scanned PDF is a
 * set of page pictures, and the model call takes a picture only as an image
 * file, not as a PDF (ai/router-parts.js).
 *
 * A .DOCX IS A ZIP, AND A ZIP CAN LIE ABOUT ITS SIZE. A small archive can
 * unpack to gigabytes (a "zip bomb"). So only the one part named above is
 * ever unpacked, never any other entry; it is refused when it is encrypted,
 * packed in a way other than the two a Word file uses, or listed twice; and
 * it is unpacked with a hard cap (MAX_DOCX_XML_BYTES) that stops the
 * unpacking itself, whatever size the archive claims. Archives in the ZIP64
 * format are not read at all (zip-entries.js).
 *
 * THE XML IS READ AS TEXT, WITH NO PARSER. Word keeps what was typed inside
 * `<w:t>` elements; a paragraph ends at `</w:p>`. One pass over the part
 * keeps those, turns a tab and a line break into the characters they stand
 * for, and decodes the five XML entities and numbered ones. Field codes and
 * deleted text (tracked changes) sit in other elements and are left out.
 *
 * THE PDF READER IS LOADED ONLY WHEN A PDF IS READ (a dynamic `import()`), so
 * starting the Functions app does not load it. It is `unpdf`, which carries
 * a build of PDF.js that needs no native module and no canvas.
 */
import { isTextKind } from './file-kinds.js';
import {
  Refusal,
  SCAN_DAMAGED,
  SCAN_EMPTY,
  SCAN_FILE_TOO_LARGE,
  SCAN_PDF_NO_TEXT,
  SCAN_UNSUPPORTED_KIND,
} from './refusals.js';

import { MAX_SCAN_CHARS } from './scan-limits.js';
import { docxXmlToText, readDocxMainPart } from './scan-docx.js';
import { readPdfText } from './scan-pdf-read.js';

export { MAX_SCAN_CHARS } from './scan-limits.js';
export { MAX_DOCX_XML_BYTES, decodeXmlEntities, docxXmlToText, readDocxMainPart } from './scan-docx.js';
export { MAX_PDF_PAGES } from './scan-pdf.js';
export { PDF_GROWTH_LIMIT_MB, PDF_READ_BUDGET_MS, PDF_WORKER_MEMORY_MB, readPdfText } from './scan-pdf-read.js';

/** The largest PDF that is opened, and how many of its pages are read. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
/**
 * The largest picture sent to a model. The vault keeps files of up to 20 MB;
 * a picture travels to the model as base64 text inside one request (a third
 * larger), so the cap here is lower.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;


const IMAGE_TYPES = Object.freeze({ png: 'image/png', jpg: 'image/jpeg' });

/** Cut text to the cap, and say whether anything was cut. */
function capped(text) {
  const clean = String(text ?? '').trim();
  if (!clean) throw new Refusal(SCAN_EMPTY);
  if (clean.length <= MAX_SCAN_CHARS) return { text: clean, truncated: false };
  return { text: clean.slice(0, MAX_SCAN_CHARS), truncated: true };
}

// ── Word and PDF ───────────────────────────────────────────────────────────

function readDocx(bytes) {
  const part = readDocxMainPart(bytes);
  if (!part) throw new Refusal(SCAN_DAMAGED);
  return capped(docxXmlToText(part.toString('utf8')));
}

async function readPdf(bytes, { pdfText }) {
  if (bytes.length > MAX_PDF_BYTES) throw new Refusal(SCAN_FILE_TOO_LARGE);
  let read;
  try {
    read = await pdfText(bytes);
  } catch {
    throw new Refusal(SCAN_DAMAGED);
  }
  if (!String(read.text ?? '').trim()) throw new Refusal(SCAN_PDF_NO_TEXT);
  const { text, truncated } = capped(read.text);
  return { text, truncated: truncated || read.more === true };
}

// ── text files and pictures ────────────────────────────────────────────────

function readTextFile(bytes) {
  try {
    return capped(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal(SCAN_DAMAGED);
  }
}

function readImage(bytes, kind) {
  if (bytes.length > MAX_IMAGE_BYTES) throw new Refusal(SCAN_FILE_TOO_LARGE);
  return {
    image: { mimeType: IMAGE_TYPES[kind], data: bytes.toString('base64') },
    truncated: false,
  };
}

/** What the answer calls the source: the four kinds a browser is told about. */
export const scanKindOf = (fileKind) => {
  if (isTextKind(fileKind)) return 'text';
  if (fileKind === 'docx' || fileKind === 'pdf') return fileKind;
  return Object.hasOwn(IMAGE_TYPES, fileKind) ? 'image' : null;
};

/** The text of a text document: `{ kind: 'text', text, truncated }`. */
export const readDocumentText = (body) => ({ kind: 'text', ...capped(body) });

/**
 * What one stored file gives a model: `{ kind, text, truncated }`, or for a
 * picture `{ kind: 'image', image: { mimeType, data }, truncated: false }`.
 * Throws a Refusal for a file that cannot be read.
 *
 * @param {string} fileKind the stored kind (file-kinds.js)
 * @param {Buffer} bytes
 * @param {{ pdfText?: Function }} [options] `pdfText` is replaced in tests
 */
export async function readFileForScan(fileKind, bytes, { pdfText = readPdfText } = {}) {
  const kind = scanKindOf(fileKind);
  if (!kind) throw new Refusal(SCAN_UNSUPPORTED_KIND);
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Refusal(SCAN_EMPTY);
  if (kind === 'text') return { kind, ...readTextFile(bytes) };
  if (kind === 'docx') return { kind, ...readDocx(bytes) };
  if (kind === 'pdf') return { kind, ...(await readPdf(bytes, { pdfText })) };
  return { kind, ...readImage(bytes, fileKind) };
}
