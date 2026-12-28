/**
 * unzip.js — the files of an uploaded style pack, or the reason it is refused.
 *
 * A ZIP can lie: about how large it is once unpacked, or about where a file
 * goes. So nothing is ever written to a disk, the names a pack may hold are a
 * closed list, the bytes are counted while they are unpacked, and every file
 * must match the fingerprint in the pack's own manifest.json.
 */
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { StylePackRefused } from './refusal.js';
import { manifestFile } from './format.js';
import { readZipIndex } from './zip-index.js';

export const MAX_ZIP_BYTES = 5 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 15 * 1024 * 1024;
const MAX_FILES = 60;
const MANIFEST = 'manifest.json';

/** The only files a pack may hold. */
const ALLOWED = [/^(?:manifest|pack|[a-z0-9-]{1,60})\.json$/, /^[a-z0-9-]{1,60}\.md$/, /^README\.md$/, /^fonts\/[a-z0-9-]{1,40}\.json$/, /^fonts\/LICENSES\.txt$/, /^previews\/[a-z0-9-]{1,60}\.png$/];
/** What a Mac adds to a ZIP by itself. It is passed over, never read. */
const MAC_EXTRA = /(?:^|\/)(?:__MACOSX\/|\.DS_Store$|\._)/;

const refuse = (why) => {
  throw new StylePackRefused(`${why} Nothing was changed.`);
};

/** The entries worth reading, with the folder they may all sit in taken off their names. */
function filesOf(entries) {
  const files = entries.filter(({ name }) => !name.endsWith('/') && !MAC_EXTRA.test(name));
  const root = files.map(({ name }) => /^([^/]+\/)pack\.json$/.exec(name)?.[1]).find(Boolean) ?? '';
  return files.map((entry) => ({ ...entry, name: entry.name.startsWith(root) ? entry.name.slice(root.length) : '' }));
}

function checkNames(files) {
  if (files.length > MAX_FILES) refuse(`The zip holds more than ${MAX_FILES} files.`);
  if (files.some(({ name }) => !ALLOWED.some((shape) => shape.test(name)))) refuse('The zip holds a file that does not belong in a style pack.');
  if (new Set(files.map(({ name }) => name)).size !== files.length) refuse('The zip holds the same file twice.');
}

/** One entry's bytes, never more than `room`. */
function bytesOf(zip, { method, encrypted, dataStart, packedBytes }, room) {
  if (encrypted || (method !== 0 && method !== 8)) refuse('The zip is packed in a way this site does not open: make it again without a password.');
  const packed = zip.subarray(dataStart, dataStart + packedBytes);
  if (method === 0 && packed.length <= room) return packed;
  try {
    return inflateRawSync(packed, { maxOutputLength: Math.max(1, room) });
  } catch {
    return refuse('The zip is damaged, or too large once it is opened.');
  }
}

const parsed = (bytes, name) => {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return refuse(`${name} is not valid JSON.`);
  }
};

const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Every file is in the manifest and is what the manifest says, and none is missing. */
function checkManifest(files) {
  if (!files.has(MANIFEST)) refuse(`The zip has no ${MANIFEST}, so it can't be checked.`);
  const manifest = manifestFile(parsed(files.get(MANIFEST), MANIFEST), MANIFEST);
  const listed = Object.entries(manifest.files);
  if (listed.some(([name]) => !files.has(name))) refuse(`A file that ${MANIFEST} lists is missing from the zip.`);
  if (files.size !== listed.length + 1) refuse(`The zip holds a file that ${MANIFEST} does not list.`);
  const changed = listed.some(([name, { bytes, sha256 }]) => files.get(name).length !== bytes || fingerprint(files.get(name)) !== sha256);
  if (changed) refuse(`A file is not the one ${MANIFEST} lists: the pack was changed after it was made.`);
  return manifest;
}

/**
 * @param {Buffer} zip
 * @returns {{ manifest: object, json: (name: string) => unknown, text: (name: string) => string, names: string[], sha256: string }}
 */
export function unzipPack(zip) {
  if (zip.length > MAX_ZIP_BYTES) refuse(`The zip is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB.`);
  const entries = readZipIndex(zip);
  if (!entries) refuse('That file is not a zip this site can read.');
  const packed = filesOf(entries);
  checkNames(packed);
  const files = new Map();
  let room = MAX_UNPACKED_BYTES;
  for (const entry of packed) {
    const bytes = bytesOf(zip, entry, room);
    room -= bytes.length;
    files.set(entry.name, bytes);
  }
  const manifest = checkManifest(files);
  const read = (name) => files.get(name) ?? refuse(`${name} is missing from the zip.`);
  return {
    manifest,
    json: (name) => parsed(read(name), name),
    text: (name) => read(name).toString('utf8'),
    names: [...files.keys()],
    sha256: fingerprint(zip),
  };
}
