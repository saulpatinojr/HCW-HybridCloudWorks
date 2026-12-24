/**
 * doc-vault/zip-entries.js — the names of the files inside a ZIP archive,
 * read from its central directory (the index at the end of every ZIP), or
 * null when the bytes are not a well-formed ZIP. Pure: no I/O, no logging.
 *
 * A .docx is a ZIP, and attachment-file.js decides whether one is a Word
 * document by the parts this lists. Reading the index, rather than searching
 * the raw bytes for a part's name, means a file that merely contains the text
 * `word/` is not taken for a Word document. Every offset is checked against
 * the buffer before it is read, and every entry's whole local header, its
 * name and its stored bytes must sit before the index, so a truncated or
 * made-up archive answers null. The end record is the one whose comment
 * reaches the end of the file, so the signature inside a comment is passed over.
 * ZIP64 (archives over 4 GB, far above the 20 MB attachment limit) is not
 * read and answers null.
 *
 * `readZipEntries` gives, beside each name, what is needed to read one
 * entry's bytes without trusting it: how it is packed, whether it is
 * encrypted, its packed and unpacked sizes as the index states them, and
 * where its packed bytes start. Nothing here unpacks anything; scan-text.js
 * does, for one named entry, under a size cap of its own.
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
/** More entries than any Office document holds; a larger index is refused rather than walked. */
export const MAX_ZIP_ENTRIES = 5000;

/** The offset of the end of central directory record, or -1. */
function findEndRecord(bytes) {
  const last = bytes.length - END_RECORD_BYTES;
  const first = Math.max(0, last - MAX_COMMENT_BYTES);
  for (let at = last; at >= first; at -= 1) {
    // A comment may itself hold the signature: the real record's comment ends the file.
    const endsFile = at + END_RECORD_BYTES + bytes.readUInt16LE(at + 20) === bytes.length;
    if (endsFile && bytes.readUInt32LE(at) === END_RECORD_SIGNATURE) return at;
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

const LOCAL_HEADER_BYTES = 30;

/**
 * True when a whole local file header for `name` starts at `at`: its
 * signature, its own copy of the name, and the header, name, extra field and
 * the entry's stored bytes (`size`, from the central header, since a local
 * header may leave its sizes at zero) all before the central directory.
 */
function hasLocalEntry(bytes, { at, name, size }, limit) {
  if (at + LOCAL_HEADER_BYTES > limit || bytes.readUInt32LE(at) !== LOCAL_HEADER_SIGNATURE) {
    return false;
  }
  const nameBytes = bytes.readUInt16LE(at + 26);
  const start = at + LOCAL_HEADER_BYTES;
  const end = start + nameBytes + bytes.readUInt16LE(at + 28) + size;
  return end <= limit && bytes.toString('utf8', start, start + nameBytes) === name;
}

/** Where an entry's packed bytes start: after its local header, its name and its extra field. */
const dataStartOf = (bytes, at) =>
  at + LOCAL_HEADER_BYTES + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28);

/** Bit 0 of an entry's flags: its bytes are encrypted. */
const ENCRYPTED_FLAG = 0x1;

/** True when a whole central directory header, with a valid signature, starts at `at`. */
const hasCentralHeader = (bytes, at, directory) =>
  at + CENTRAL_HEADER_BYTES <= directory.limit &&
  bytes.readUInt32LE(at) === CENTRAL_HEADER_SIGNATURE;

/** One central directory header at `at`: the entry and where the next header starts, or null. */
function readEntry(bytes, at, directory) {
  if (!hasCentralHeader(bytes, at, directory)) return null;
  const nameBytes = bytes.readUInt16LE(at + 28);
  const start = at + CENTRAL_HEADER_BYTES;
  const next = start + nameBytes + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  const name = bytes.toString('utf8', start, Math.min(start + nameBytes, directory.limit));
  const local = { at: bytes.readUInt32LE(at + 42), name, size: bytes.readUInt32LE(at + 20) };
  const sound = next <= directory.limit && hasLocalEntry(bytes, local, directory.offset);
  if (!sound) return null;
  return {
    name,
    next,
    // 0 is stored as it is, 8 is deflate; anything else is not read.
    method: bytes.readUInt16LE(at + 10),
    encrypted: (bytes.readUInt16LE(at + 8) & ENCRYPTED_FLAG) !== 0,
    packedBytes: local.size,
    // The size the index claims once unpacked. A claim, not a promise: whoever unpacks holds its own cap.
    statedBytes: bytes.readUInt32LE(at + 24),
    dataStart: dataStartOf(bytes, local.at),
  };
}

/**
 * The entries of a ZIP archive, in index order, or null: each
 * `{ name, method, encrypted, packedBytes, statedBytes, dataStart }`.
 *
 * @param {Buffer} bytes
 * @returns {Array<{ name: string, method: number, encrypted: boolean, packedBytes: number,
 *   statedBytes: number, dataStart: number }> | null}
 */
export function readZipEntries(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < END_RECORD_BYTES) return null;
  const end = findEndRecord(bytes);
  const directory = end < 0 ? null : readDirectory(bytes, end);
  if (!directory) return null;
  const entries = [];
  let at = directory.offset;
  for (let i = 0; i < directory.count; i += 1) {
    const entry = readEntry(bytes, at, directory);
    if (!entry) return null;
    const { next, ...kept } = entry;
    entries.push(kept);
    at = next;
  }
  return entries;
}

/**
 * The entry names of a ZIP archive, in index order, or null.
 *
 * @param {Buffer} bytes
 * @returns {string[] | null}
 */
export function readZipEntryNames(bytes) {
  return readZipEntries(bytes)?.map((entry) => entry.name) ?? null;
}
