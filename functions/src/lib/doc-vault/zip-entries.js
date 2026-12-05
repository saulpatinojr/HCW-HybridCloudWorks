/**
 * doc-vault/zip-entries.js — the names of the files inside a ZIP archive,
 * read from its central directory (the index at the end of every ZIP), or
 * null when the bytes are not a well-formed ZIP. Pure: no I/O, no logging.
 *
 * A .docx is a ZIP, and attachment-file.js decides whether one is a Word
 * document by the parts this lists. Reading the index, rather than searching
 * the raw bytes for a part's name, means a file that merely contains the text
 * `word/` is not taken for a Word document. Every offset is checked against
 * the buffer before it is read, and every entry's local header must start
 * with the ZIP signature, so a truncated or made-up archive answers null.
 * ZIP64 (archives over 4 GB, far above the 10 MB attachment limit) is not
 * read and answers null.
 *
 * The record layouts are those of PKWARE's APPNOTE.TXT, sections 4.3.7
 * (local file header), 4.3.12 (central directory header) and 4.3.16 (end of
 * central directory record).
 */

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_RECORD_SIGNATURE = 0x06054b50;
const END_RECORD_BYTES = 22;
const CENTRAL_HEADER_BYTES = 46;
/** The end record may be followed by a comment of at most 65,535 bytes. */
const MAX_COMMENT_BYTES = 0xffff;
const ZIP64_MARKER = 0xffffffff;
/** More entries than any Word document holds; a larger index is refused rather than walked. */
export const MAX_ZIP_ENTRIES = 5000;

/** The offset of the end of central directory record, or -1. */
function findEndRecord(bytes) {
  const last = bytes.length - END_RECORD_BYTES;
  const first = Math.max(0, last - MAX_COMMENT_BYTES);
  for (let at = last; at >= first; at -= 1) {
    if (bytes.readUInt32LE(at) === END_RECORD_SIGNATURE) return at;
  }
  return -1;
}

/** The central directory's place and size from the end record, or null when it cannot be right. */
function readDirectory(bytes, end) {
  const count = bytes.readUInt16LE(end + 10);
  const size = bytes.readUInt32LE(end + 12);
  const offset = bytes.readUInt32LE(end + 16);
  const fits = offset !== ZIP64_MARKER && count <= MAX_ZIP_ENTRIES && offset + size <= end;
  return fits ? { count, offset, limit: offset + size } : null;
}

/** True when a local file header starts at `at`, before the central directory. */
const hasLocalHeader = (bytes, at, limit) =>
  at + 4 <= limit && bytes.readUInt32LE(at) === LOCAL_HEADER_SIGNATURE;

/** True when a whole central directory header, with a valid signature, starts at `at`. */
const hasCentralHeader = (bytes, at, directory) =>
  at + CENTRAL_HEADER_BYTES <= directory.limit &&
  bytes.readUInt32LE(at) === CENTRAL_HEADER_SIGNATURE;

/** One central directory header at `at`: `{ name, next }`, or null. */
function readEntry(bytes, at, directory) {
  if (!hasCentralHeader(bytes, at, directory)) return null;
  const nameBytes = bytes.readUInt16LE(at + 28);
  const start = at + CENTRAL_HEADER_BYTES;
  const next = start + nameBytes + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  const sound =
    next <= directory.limit &&
    hasLocalHeader(bytes, bytes.readUInt32LE(at + 42), directory.offset);
  return sound ? { name: bytes.toString('utf8', start, start + nameBytes), next } : null;
}

/**
 * The entry names of a ZIP archive, in index order, or null.
 *
 * @param {Buffer} bytes
 * @returns {string[] | null}
 */
export function readZipEntryNames(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < END_RECORD_BYTES) return null;
  const end = findEndRecord(bytes);
  const directory = end < 0 ? null : readDirectory(bytes, end);
  if (!directory) return null;
  const names = [];
  let at = directory.offset;
  for (let i = 0; i < directory.count; i += 1) {
    const entry = readEntry(bytes, at, directory);
    if (!entry) return null;
    names.push(entry.name);
    at = entry.next;
  }
  return names;
}
