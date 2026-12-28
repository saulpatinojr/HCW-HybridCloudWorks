/**
 * zip-index.js — what a zip says it holds, from the index at its end, or null
 * when it is not a zip this site reads. It unpacks nothing (unzip.js does).
 *
 * Every place the index names is checked to be inside the file before it is
 * read, so a cut or made-up zip is null and never an error. The layouts are
 * those of PKWARE's APPNOTE.TXT, sections 4.3.7, 4.3.12 and 4.3.16. A zip over
 * 4 GB has another index (ZIP64) and is not read.
 */

const END = Object.freeze({ mark: 0x06054b50, bytes: 22 });
const ENTRY = Object.freeze({ mark: 0x02014b50, bytes: 46 });
const LOCAL = Object.freeze({ mark: 0x04034b50, bytes: 30 });
const LONGEST_COMMENT = 0xffff;
const ENCRYPTED = 1;

const startsWith = (zip, at, { mark, bytes }, limit) => at >= 0 && at + bytes <= limit && zip.readUInt32LE(at) === mark;

/** Where the end record is: the one whose comment ends the file. */
function endOf(zip) {
  for (let at = zip.length - END.bytes; at >= 0 && at >= zip.length - END.bytes - LONGEST_COMMENT; at -= 1) {
    if (startsWith(zip, at, END, zip.length) && at + END.bytes + zip.readUInt16LE(at + 20) === zip.length) return at;
  }
  return -1;
}

/** The index entry at `at`, and where the next one is, or null. Its packed bytes have to end before the index starts. */
function entryAt(zip, at, { start, end }) {
  if (!startsWith(zip, at, ENTRY, end)) return null;
  const nameEnds = at + ENTRY.bytes + zip.readUInt16LE(at + 28);
  const next = nameEnds + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  const local = zip.readUInt32LE(at + 42);
  if (next > end || !startsWith(zip, local, LOCAL, start)) return null;
  const packedBytes = zip.readUInt32LE(at + 20);
  const dataStart = local + LOCAL.bytes + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (dataStart + packedBytes > start) return null;
  return {
    next,
    name: zip.toString('utf8', at + ENTRY.bytes, nameEnds),
    // 0 is stored as it is, 8 is packed with deflate.
    method: zip.readUInt16LE(at + 10),
    encrypted: (zip.readUInt16LE(at + 8) & ENCRYPTED) !== 0,
    packedBytes,
    dataStart,
  };
}

/**
 * @param {Buffer} zip
 * @returns {{ name: string, method: number, encrypted: boolean, packedBytes: number, dataStart: number }[]|null}
 */
export function readZipIndex(zip) {
  const end = endOf(zip);
  if (end === -1) return null;
  const start = zip.readUInt32LE(end + 16);
  const entries = [];
  let at = start;
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    const entry = entryAt(zip, at, { start, end });
    if (!entry) return null;
    entries.push(entry);
    at = entry.next;
  }
  return entries;
}
