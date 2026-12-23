/**
 * doc-vault/file-kinds.js — the kinds of file the Doc Vault keeps, and how
 * each is told from its bytes. Pure: no I/O, no logging. The rest of what a
 * stored file is (its limits, name and place) is attachment-file.js.
 *
 * The page mirrors this list (docVault/attachmentsModel.js); a test on that
 * side reads this file and fails when the two differ.
 */
import { hasControlCharacter } from './limits.js';
import { readZipEntryNames } from './zip-entries.js';

const OPEN_XML = 'application/vnd.openxmlformats-officedocument';

const kind = (extensions, contentType) =>
  Object.freeze({ extension: extensions[0], extensions: Object.freeze(extensions), contentType });

export const ATTACHMENT_KINDS = Object.freeze({
  pdf: kind(['pdf'], 'application/pdf'),
  docx: kind(['docx'], `${OPEN_XML}.wordprocessingml.document`),
  xlsx: kind(['xlsx'], `${OPEN_XML}.spreadsheetml.sheet`),
  pptx: kind(['pptx'], `${OPEN_XML}.presentationml.presentation`),
  png: kind(['png'], 'image/png'),
  jpg: kind(['jpg', 'jpeg'], 'image/jpeg'),
  gif: kind(['gif'], 'image/gif'),
  webp: kind(['webp'], 'image/webp'),
  heic: kind(['heic', 'heif'], 'image/heic'),
  txt: kind(['txt'], 'text/plain; charset=utf-8'),
  md: kind(['md', 'markdown'], 'text/markdown; charset=utf-8'),
  csv: kind(['csv'], 'text/csv; charset=utf-8'),
});

/** The kinds in words, for a refusal. */
export const KIND_LIST =
  'PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), pictures (.png, .jpg, .gif, .webp, .heic) and text (.txt, .md, .csv)';

/** The kind an extension (lower case, no dot) names, or null. */
export const kindOfExtension = (extension) =>
  Object.keys(ATTACHMENT_KINDS).find((key) =>
    ATTACHMENT_KINDS[key].extensions.includes(extension)
  ) ?? null;

const startsWith = (bytes, magic, at = 0) =>
  bytes.subarray(at, at + magic.length).equals(magic);
const latin = (text) => Buffer.from(text, 'latin1');

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
/** The main part each Office format always has, beside the content types. */
const OFFICE_PARTS = Object.freeze({
  docx: 'word/document.xml',
  xlsx: 'xl/workbook.xml',
  pptx: 'ppt/presentation.xml',
});
/** The part a macro-enabled Office file carries; such a file renamed .docx is refused. */
const isMacroPart = (name) => name.toLowerCase().endsWith('vbaproject.bin');

/**
 * The Office kind of a ZIP archive, or null. Told by the part names in the
 * ZIP's central directory (zip-entries.js), not by a search of the raw bytes,
 * so a buffer that only contains those names is refused.
 */
function officeKind(bytes) {
  if (!startsWith(bytes, ZIP_MAGIC)) return null;
  const names = readZipEntryNames(bytes);
  if (!names || !names.includes('[Content_Types].xml') || names.some(isMacroPart)) return null;
  const found = Object.keys(OFFICE_PARTS).filter((key) => names.includes(OFFICE_PARTS[key]));
  return found.length === 1 ? found[0] : null;
}

/** The brands of an ISO media file that holds a HEIC or HEIF picture (a phone's own format). */
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'mif1'];

/** Each kind with a mark at its start, tried in turn. */
const MARKS = [
  ['pdf', (bytes) => startsWith(bytes, latin('%PDF-'))],
  ['png', (bytes) => startsWith(bytes, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['jpg', (bytes) => startsWith(bytes, Buffer.from([0xff, 0xd8, 0xff]))],
  ['gif', (bytes) => startsWith(bytes, latin('GIF87a')) || startsWith(bytes, latin('GIF89a'))],
  ['webp', (bytes) => startsWith(bytes, latin('RIFF')) && startsWith(bytes, latin('WEBP'), 8)],
  [
    'heic',
    (bytes) =>
      startsWith(bytes, latin('ftyp'), 4) &&
      HEIC_BRANDS.includes(bytes.toString('latin1', 8, 12)),
  ],
];

const TEXT_KINDS = ['txt', 'md', 'csv'];
export const isTextKind = (key) => TEXT_KINDS.includes(key);

/** True for UTF-8 text with no control characters but tabs and line breaks. */
function isPlainText(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return !hasControlCharacter(text, { allowLayout: true });
  } catch {
    return false;
  }
}

/**
 * The kind a file's bytes are, or null. Text has no mark of its own, so it is
 * answered only when the name asked for a text kind and the bytes are text
 * and nothing else.
 *
 * @param {Buffer} bytes
 * @param {string} [named] the kind the file name says
 * @returns {string|null}
 */
export function sniffKind(bytes, named = '') {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) return null;
  const marked = bytes.length >= 8 && MARKS.find(([, matches]) => matches(bytes));
  if (marked) return marked[0];
  const office = officeKind(bytes);
  if (office) return office;
  return TEXT_KINDS.includes(named) && isPlainText(bytes) ? named : null;
}
