/**
 * A small, well-formed ZIP archive for tests: each entry with its local
 * header, the central directory and the end record, as PKWARE's APPNOTE.TXT
 * lays them out. Enough for the Doc Vault's Word-file check
 * (src/lib/doc-vault/zip-entries.js) to read the entry names, and for its
 * scan (src/lib/doc-vault/scan-text.js) to unpack one entry.
 *
 * An entry given as a name is one stored byte. An entry given as an object
 * carries its own bytes, packed with deflate when `deflate` is true; no CRC
 * is computed, because nothing in the vault checks one. `encrypted` sets the
 * flag that says the bytes are encrypted, and `statedBytes` writes a false
 * unpacked size into both headers, for the tests of an archive that lies.
 */
import { deflateRawSync } from 'node:zlib';

const STORED = 0;
const DEFLATED = 8;

function packed(entry) {
  if (typeof entry === 'string') return { name: entry, data: Buffer.from('x', 'latin1'), method: STORED, size: 1, flags: 0 };
  const raw = Buffer.from(entry.data ?? 'x');
  return {
    name: entry.name,
    data: entry.deflate ? deflateRawSync(raw) : raw,
    method: entry.method ?? (entry.deflate ? DEFLATED : STORED),
    size: entry.statedBytes ?? raw.length,
    flags: entry.encrypted ? 1 : 0,
  };
}

/**
 * @param {Array<string | { name: string, data?: Buffer | string, deflate?: boolean, method?: number,
 *   encrypted?: boolean, statedBytes?: number }>} entries the entries, in order
 * @returns {Buffer}
 */
export function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, method, size, flags } of entries.map(packed)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    const entry = Buffer.concat([local, nameBytes, data]);
    locals.push(entry);
    centrals.push(central, nameBytes);
    offset += entry.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
