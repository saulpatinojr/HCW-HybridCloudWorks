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
import { Worker } from 'node:worker_threads';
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

export { MAX_PDF_PAGES } from './scan-pdf.js';

/** The most characters of a document a model is sent; a longer one is cut and the answer says so. */
export const MAX_SCAN_CHARS = 60_000;
/** The most a Word file's main part may unpack to. 60,000 characters of plain text is far below it. */
export const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024;
/** The largest PDF that is opened, and how many of its pages are read. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
/** How long reading a PDF may take in all. At this point the worker that reads it is ended, and the file is refused. */
export const PDF_READ_BUDGET_MS = 12_000;
/** The memory the worker that reads a PDF may use (megabytes of JavaScript heap); past it the worker ends and the file is refused. */
export const PDF_WORKER_MEMORY_MB = 384;
/**
 * How much the whole process may grow while a PDF is read (megabytes), looked
 * at every PDF_MEMORY_LOOK_MS. The heap limit above does not count the
 * memory a PDF's packed page unpacks into, and a 1 MB file can unpack to
 * gigabytes; this does.
 */
export const PDF_GROWTH_LIMIT_MB = 400;
const PDF_MEMORY_LOOK_MS = 25;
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

/** How much text is taken out of a Word file before the reading stops: well past what is kept, so cutting is still noticed. */
const DOCX_TEXT_STOP = MAX_SCAN_CHARS * 4;

/**
 * A line without the spaces and tabs at its end. A loop on purpose: the
 * pattern this replaces (`/[ \t]+\n/`) took time that grew with the square
 * of a long run of spaces, so a Word file of a few hundred bytes could hold
 * the server for minutes.
 */
function withoutTrailingBlanks(line) {
  let end = line.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1;
  return end === line.length ? line : line.slice(0, end);
}

/** The plain text of a Word main part. */
export function docxXmlToText(xml) {
  let out = '';
  for (const [, typed, mark, paragraph] of xml.matchAll(DOCX_PIECE)) {
    if (typed !== undefined) out += decodeXmlEntities(typed);
    else if (mark === 'tab') out += '\t';
    else if (mark || paragraph) out += '\n';
    // Enough to know the text is longer than what is kept; the rest is never used.
    if (out.length > DOCX_TEXT_STOP) break;
  }
  return out.split('\n').map(withoutTrailingBlanks).join('\n').replace(/\n{3,}/g, '\n\n');
}

function readDocx(bytes) {
  const part = readDocxMainPart(bytes);
  if (!part) throw new Refusal(SCAN_DAMAGED);
  return capped(docxXmlToText(part.toString('utf8')));
}

// ── PDF ────────────────────────────────────────────────────────────────────

/**
 * The text layer of a PDF: `{ text, more }`, where `more` says pages were
 * left unread. The read runs in a worker (scan-pdf.js says why): it is ended
 * at `budgetMs` whatever it is doing, and it has a memory limit of its own,
 * and the read is also ended when the process has grown by `growthMb`, so a
 * PDF built to take minutes or gigabytes costs this much and no more.
 * Throws a fixed error when the file cannot be opened, takes too long or
 * needs too much memory; the error never carries the PDF library's words.
 *
 * @param {Buffer} bytes
 * @param {{ budgetMs?: number, memoryMb?: number, growthMb?: number }} [options]
 */
export function readPdfText(
  bytes,
  { budgetMs = PDF_READ_BUDGET_MS, memoryMb = PDF_WORKER_MEMORY_MB, growthMb = PDF_GROWTH_LIMIT_MB } = {}
) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scan-pdf-worker.js', import.meta.url), {
      workerData: { bytes: new Uint8Array(bytes), maxChars: MAX_SCAN_CHARS },
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
      // Nothing the worker prints reaches this process's log.
      stdout: true,
      stderr: true,
    });
    let settled = false;
    const settle = (act, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      // Ending the thread is what stops a read that will not stop itself.
      worker.terminate().catch(() => {});
      act(value);
    };
    const failed = () => settle(reject, new Error('pdf not read'));
    const timer = setTimeout(failed, budgetMs);
    const startedAt = process.memoryUsage.rss();
    const watch = setInterval(() => {
      if (process.memoryUsage.rss() - startedAt > growthMb * 1024 * 1024) failed();
    }, PDF_MEMORY_LOOK_MS);
    worker.once('message', (answer) =>
      answer?.ok === true ? settle(resolve, { text: String(answer.text ?? ''), more: answer.more === true }) : failed()
    );
    // A crash, or the memory limit: the error's own text is not kept.
    worker.once('error', failed);
    worker.once('exit', failed);
  });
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
