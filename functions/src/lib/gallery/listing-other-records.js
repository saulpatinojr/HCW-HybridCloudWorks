/**
 * The gallery list's "Used in" for the records outside the pages that show a
 * gallery picture by its address: a talk and a certification (#1977).
 *
 * The details dialog and the delete check already ask every store a Pick
 * button writes to (picked-image-stores.js), one row at a time. The list
 * cannot ask that for every tile, so it reads the image fields of these two
 * containers once, like it reads the pages once (admin-integrations.js
 * `listImages`), and counts a use per kind of record, the same entries the
 * details dialog lists (`otherRecordUses`), so the two counts agree.
 *
 * This only counts. The question "may the file be deleted?" is still the
 * fresh, fail-closed one in gallery-images.js; a failed read here shows a
 * lower count, never deletes anything.
 */
import { PICKED_IMAGE_STORES, otherRecordUses } from './picked-image-stores.js';
import { parseStorageRef } from './storage-ref.js';

/** How many records of each container the list reads. */
export const OTHER_RECORD_READ_LIMIT = 2000;

/** Every address in a field that holds one, one object or a list of either, under `keys`. */
function addressesIn(value, keys) {
  const entries = Array.isArray(value) ? value : [value];
  return entries.flatMap((entry) => {
    if (typeof entry === 'string') return [entry];
    if (!entry || typeof entry !== 'object') return [];
    return keys.map((key) => entry[key]);
  });
}

/**
 * The containers the list reads, the fields it asks for, and every address a
 * record shows a picture by: the same fields and shapes the file check reads
 * (picked-image-stores.js), including the image mirror's own field.
 */
export const LISTED_OTHER_RECORDS = Object.freeze([
  Object.freeze({
    key: 'speaking-event',
    container: 'speakerevents',
    query: `SELECT TOP ${OTHER_RECORD_READ_LIMIT} c.eventImageUrl, c.images FROM c WHERE IS_DEFINED(c.eventImageUrl) OR IS_DEFINED(c.images)`,
    addressesOf: (doc) => [doc?.eventImageUrl, ...addressesIn(doc?.images, ['downloadURL', 'url', 'src'])],
  }),
  Object.freeze({
    key: 'certification',
    container: 'certifications',
    query: `SELECT TOP ${OTHER_RECORD_READ_LIMIT} c.imageUrl, c.image FROM c WHERE IS_DEFINED(c.imageUrl) OR IS_DEFINED(c.image)`,
    addressesOf: (doc) => [doc?.imageUrl, ...addressesIn(doc?.image, ['downloadURL', 'downloadUrl'])],
  }),
]);

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

/** The stored file (`container/blobName`) a value names, or '' when it names none. */
function storedFileOf(value) {
  const ref = parseStorageRef(value);
  return ref ? `${ref.container}/${ref.blobName}` : '';
}

/** Note that `kind` names `key` in the index. */
function addKind(index, key, kind) {
  const kinds = index.get(key) || new Set();
  kinds.add(kind);
  index.set(key, kinds);
}

/** The index keys one stored value goes under: its exact address and its stored file. */
function indexKeysOf(value) {
  const text = trimmed(value);
  if (!text) return [];
  const file = storedFileOf(text);
  return file ? [`address:${text}`, `file:${file}`] : [`address:${text}`];
}

/** Every value the records of one reading show a picture by. */
function valuesOfReading({ key, docs }) {
  const listed = LISTED_OTHER_RECORDS.find((entry) => entry.key === key);
  if (!listed || !Array.isArray(docs)) return [];
  return docs.flatMap((doc) => listed.addressesOf(doc));
}

/**
 * The records read, as one index: each exact address and each stored file
 * named, with the kinds of record that name it.
 *
 * @param {{ key: string, docs: object[] }[]} readings one per LISTED_OTHER_RECORDS entry
 */
export function buildOtherRecordIndex(readings = []) {
  const index = new Map();
  for (const reading of readings || []) {
    for (const value of valuesOfReading(reading)) {
      for (const key of indexKeysOf(value)) addKind(index, key, reading.key);
    }
  }
  return index;
}

/**
 * The other-record uses of one gallery row: one entry per kind of record
 * that names its exact address or the stored file it points at, in the
 * shape the details dialog lists (`otherRecordUses`).
 */
export function otherUsesOfRow(index, item) {
  if (!index || index.size === 0) return [];
  const keys = [
    `address:${trimmed(item?.imageUrl)}`,
    ...[item?.storagePath, item?.imageUrl].map(storedFileOf).filter(Boolean).map((f) => `file:${f}`),
  ];
  const kinds = new Set(keys.flatMap((key) => [...(index.get(key) || [])]));
  return otherRecordUses(PICKED_IMAGE_STORES.filter((entry) => kinds.has(entry.key)));
}

/**
 * Read the records the list counts. A container that cannot be read is
 * left out and reported through `onError`; the list still answers.
 *
 * @param {{ queryDocs: Function }} store
 * @param {(error: unknown) => void} [onError]
 * @returns {Promise<{ key: string, docs: object[] }[]>}
 */
export async function readOtherRecords(store, onError) {
  return Promise.all(
    LISTED_OTHER_RECORDS.map(async ({ key, container, query }) => {
      try {
        const docs = await store.queryDocs(container, query, []);
        return { key, docs: Array.isArray(docs) ? docs : [] };
      } catch (error) {
        onError?.(error);
        return { key, docs: [] };
      }
    })
  );
}
