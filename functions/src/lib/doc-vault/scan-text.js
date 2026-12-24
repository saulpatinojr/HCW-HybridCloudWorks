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
import { inflateRawSync } from 'node:zlib';
import { hasControlCharacter } from './limits.js';
import { isTextKind } from './file-kinds.js';
import {
  Refusal,
  SCAN_DAMAGED,
  SCAN_EMPTY,
  SCAN_FILE_TOO_LARGE,
  SCAN_PDF_NO_TEXT,
  SCAN_UNSUPPORTED_KIND,
} from './refusals.js';
import { readZipEntries } from './zip-entries.js';

/** The most characters of a document a model is sent; a longer one is cut and the answer says so. */
export const MAX_SCAN_CHARS = 60_000;
/** The most a Word file's main part may unpack to. 60,000 characters of plain text is far below it. */
export const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024;
/** The largest PDF that is opened, and how many of its pages are read. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 40;
/** How long reading a PDF's pages may take before it stops with what it has. */
export const PDF_READ_BUDGET_MS = 12_000;
/**
 * The largest picture sent to a model. The vault keeps files of up to 20 MB;
 * a picture travels to the model as base64 text inside one request (a third
 * larger), so the cap here is lower.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const DOCX_MAIN_PART = 'word/document.xml';
const STORED = 0;
const DEFLATED = 8;
/** A size field of all ones marks the ZIP64 format, which is not read. */
const ZIP64_SIZE = 0xffffffff;

const IMAGE_TYPES = Object.freeze({ png: 'image/png', jpg: 'image/jpeg' });

/** Cut text to the cap, and say whether anything was cut. */
function capped(text) {
  const clean = String(text ?? '').trim();
  if (!clean) throw new Refusal(SCAN_EMPTY);
  if (clean.length <= MAX_SCAN_CHARS) return { text: clean, truncated: false };
  return { text: clean.slice(0, MAX_SCAN_CHARS), truncated: true };
}

// ── Word ───────────────────────────────────────────────────────────────────

/** The unpacked bytes of the main part of a Word file, or null when it cannot be read safely. */
export function readDocxMainPart(bytes) {
  const entries = readZipEntries(bytes);
  const found = entries?.filter((entry) => entry.name === DOCX_MAIN_PART) ?? [];
  if (found.length !== 1) return null;
  const [entry] = found;
  const tooBig = entry.statedBytes === ZIP64_SIZE || entry.packedBytes === ZIP64_SIZE;
  if (entry.encrypted || tooBig) return null;
  const packed = bytes.subarray(entry.dataStart, entry.dataStart + entry.packedBytes);
  if (entry.method === STORED) return packed.length <= MAX_DOCX_XML_BYTES ? packed : null;
  if (entry.method !== DEFLATED) return null;
  try {
    // maxOutputLength stops the unpacking at the cap, whatever the archive says its size is.
    return inflateRawSync(packed, { maxOutputLength: MAX_DOCX_XML_BYTES });
  } catch {
    return null;
  }
}

const NAMED_ENTITIES = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" });

/** A numbered entity's character, or nothing for a number that is no character or is a control character. */
function numbered(code) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return '';
  if (code >= 0xd800 && code <= 0xdfff) return '';
  const char = String.fromCodePoint(code);
  return hasControlCharacter(char, { allowLayout: true }) ? '' : char;
}

/** The five XML entities and numbered ones, decoded; anything else is left as written. */
export const decodeXmlEntities = (text) =>
  text.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|(amp|lt|gt|quot|apos));/g, (_all, hex, dec, name) => {
    if (name) return NAMED_ENTITIES[name];
    return numbered(hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10));
  });

/**
 * Typed text, a tab, a line break or the end of a paragraph. `<w:t` must be
 * followed by a space or `>`, so `<w:tab/>` and `<w:tbl>` are not taken for
 * text. Every piece is a run with no `<` or `>` inside it, so the pattern
 * cannot backtrack over a long part.
 */
const DOCX_PIECE = /<w:t(?:\s[^<>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?:\s[^<>]*)?\/>|<\/w:(p)>/g;

/** The plain text of a Word main part. */
export function docxXmlToText(xml) {
  let out = '';
  for (const [, typed, mark, paragraph] of xml.matchAll(DOCX_PIECE)) {
    if (typed !== undefined) out += decodeXmlEntities(typed);
    else if (mark === 'tab') out += '\t';
    else if (mark || paragraph) out += '\n';
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

function readDocx(bytes) {
  const part = readDocxMainPart(bytes);
  if (!part) throw new Refusal(SCAN_DAMAGED);
  return capped(docxXmlToText(part.toString('utf8')));
}

// ── PDF ────────────────────────────────────────────────────────────────────

/** One page's text: its pieces in order, a new line where the PDF ends one. */
const pageText = (content) =>
  content.items.map((item) => `${item.str ?? ''}${item.hasEOL ? '\n' : ''}`).join('');

/**
 * The text layer of a PDF: `{ text, more }`, where `more` says pages were
 * left unread (the page cap, the character cap or the time). Throws when the
 * bytes are not a PDF that can be opened.
 *
 * @param {Buffer} bytes
 * @param {{ now?: () => number }} [options]
 */
export async function readPdfText(bytes, { now = Date.now } = {}) {
  const { getDocumentProxy } = await import('unpdf');
  const stopAt = now() + PDF_READ_BUDGET_MS;
  // verbosity 0: the PDF reader writes nothing to the console, so nothing of a document reaches a log.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0, isEvalSupported: false });
  try {
    const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
    let text = '';
    let read = 0;
    while (read < pages && text.length <= MAX_SCAN_CHARS && now() < stopAt) {
      read += 1;
      const page = await pdf.getPage(read);
      text += `${pageText(await page.getTextContent())}\n\n`;
    }
    return { text, more: read < pdf.numPages };
  } finally {
    // Let go of the file's memory; a failure to do so changes nothing that was read.
    await Promise.resolve(pdf.loadingTask?.destroy?.()).catch(() => {});
  }
}

async function readPdf(bytes, { pdfText, now }) {
  if (bytes.length > MAX_PDF_BYTES) throw new Refusal(SCAN_FILE_TOO_LARGE);
  let read;
  try {
    read = await pdfText(bytes, { now });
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
 * @param {{ pdfText?: Function, now?: () => number }} [options] `pdfText` is replaced in tests
 */
export async function readFileForScan(fileKind, bytes, { pdfText = readPdfText, now = Date.now } = {}) {
  const kind = scanKindOf(fileKind);
  if (!kind) throw new Refusal(SCAN_UNSUPPORTED_KIND);
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Refusal(SCAN_EMPTY);
  if (kind === 'text') return { kind, ...readTextFile(bytes) };
  if (kind === 'docx') return { kind, ...readDocx(bytes) };
  if (kind === 'pdf') return { kind, ...(await readPdf(bytes, { pdfText, now })) };
  return { kind, ...readImage(bytes, fileKind) };
}
