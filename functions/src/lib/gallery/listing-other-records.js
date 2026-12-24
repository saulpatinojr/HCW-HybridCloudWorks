/**
 * The gallery list's "Used in" for the records outside the pages that show a
 * gallery picture by its address (#1977): every kind the details dialog
 * lists besides the pages, so a picture never reads "Unused" in the list and
 * "Used by (1)" in the dialog. That is an older record (the `blogs` store,
 * legacy-blogs.js) and each store a Pick button or a typed image field writes
 * to (picked-image-stores.js).
 *
 * The details dialog and the delete check ask those stores one row at a
 * time. The list cannot ask that for every tile, so it reads their image
 * fields once, like it reads the pages once (admin-integrations.js
 * `listImages`), and counts a use per kind of record, the same entries the
 * details dialog lists, in the same order.
 *
 * Each read asks for one row more than it keeps (`TOP limit + 1`), so a read
 * that was full is known, never guessed; a read that failed is known too.
 * Either way the count is then a minimum, and the list says "at least"
 * (`incomplete`).
 *
 * This only counts. The question "may the file be deleted?" is still the
 * fresh, fail-closed one in gallery-images.js; nothing here deletes anything.
 */
import { COVER_FIELDS, coverUrlsOf } from './cover-field.js';
import { OLDER_RECORD_USE } from './legacy-blogs.js';
import { PICKED_IMAGE_STORES, otherRecordUses } from './picked-image-stores.js';
import { parseStorageRef } from './storage-ref.js';

/** How many pages, and how many records (or values) of each other kind, the list reads. */
export const USAGE_READ_LIMIT = 10000;

/**
 * How the reads ask the database for their rows: a thousand a trip. Without
 * it the database hands over a hundred at a time, and ten thousand rows
 * would take a hundred trips.
 */
export const USAGE_READ_OPTIONS = Object.freeze({ maxItemCount: 1000 });

/** What each kind is called when it could not all be read (`shortReadsOf`). */
const KIND_WORDS = Object.freeze({
  page: 'pages',
  'older-record': 'older records',
  newsletter: 'newsletters',
  'book-cover': 'book covers',
  certification: 'certifications',
  'speaking-event': 'talks',
  'ambassador-badge': 'badges',
  'speaker-headshot': 'the speaker photo',
  'blog-source': 'blog sources',
  'default-hero': 'default covers',
});

/**
 * The reads that fell short, for the words beside the count: which kind, and
 * whether there were too many (`full`) or the read did not work (`failed`).
 *
 * @param {{ key: string, incomplete: boolean, failed?: boolean }[]} readings
 * @returns {{ kind: string, reason: 'full' | 'failed' }[]}
 */
export const shortReadsOf = (readings) =>
  readings
    .filter((reading) => reading.incomplete)
    .map(({ key, failed }) => ({ kind: KIND_WORDS[key] || 'other records', reason: failed ? 'failed' : 'full' }));

const TOP = `TOP ${USAGE_READ_LIMIT + 1}`;

/** Every address in a field that holds one, one object or a list of either, under `keys`. */
function addressesIn(value, keys) {
  const entries = Array.isArray(value) ? value : [value];
  return entries.flatMap((entry) => {
    if (typeof entry === 'string') return [entry];
    if (!entry || typeof entry !== 'object') return [];
    return keys.map((key) => entry[key]);
  });
}

/** The value itself, for a query that answers plain values (`SELECT VALUE`). */
const itself = (value) => [value];

/** Every address an older `blogs` record shows a picture by (legacy-blogs.js reads the same fields). */
function olderRecordAddresses(doc) {
  if (!doc || typeof doc !== 'object') return [];
  return [
    ...COVER_FIELDS.flatMap((field) => coverUrlsOf(doc[field])),
    ...Object.values(doc.aiImageUrls || {}),
    ...(Array.isArray(doc.secondaryImageUrls) ? doc.secondaryImageUrls : []),
    doc.imageUrl,
    doc.ImageUrl,
    doc.thumbnail,
    doc.coverImageUrl,
  ];
}

/** An older record with any of the fields `olderRecordAddresses` reads; one without them shows no picture. */
const OLDER_RECORD_HAS_IMAGE = [
  'c.heroImageUrl',
  'c.altCoverImage',
  'c.contentImageUrl',
  'c.coverImage',
  'c["Cover Image"]',
  'c.aiImageUrls',
  'c.secondaryImageUrls',
  'c.imageUrl',
  'c.ImageUrl',
  'c.thumbnail',
  'c.coverImageUrl',
]
  .map((field) => `IS_DEFINED(${field})`)
  .join(' OR ');

/**
 * Each kind the list counts: the container, the read, and every address one
 * answer row shows a picture by. The same fields and shapes the file check
 * reads (picked-image-stores.js, legacy-blogs.js). `key` is a
 * PICKED_IMAGE_STORES key, or `older-record`.
 */
export const LISTED_OTHER_RECORDS = Object.freeze([
  Object.freeze({
    key: 'older-record',
    container: 'blogs',
    query: `SELECT ${TOP} c.heroImageUrl, c.altCoverImage, c.contentImageUrl, c.coverImage, c["Cover Image"], c.aiImageUrls, c.secondaryImageUrls, c.imageUrl, c.ImageUrl, c.thumbnail, c.coverImageUrl FROM c WHERE ${OLDER_RECORD_HAS_IMAGE}`,
    addressesOf: olderRecordAddresses,
  }),
  Object.freeze({
    key: 'newsletter',
    container: 'newsletters',
    query: `SELECT ${TOP} VALUE i.imageUrl FROM c JOIN s IN c.sections JOIN i IN s.items WHERE IS_DEFINED(i.imageUrl)`,
    addressesOf: itself,
  }),
  Object.freeze({
    key: 'book-cover',
    container: 'listen_and_learn',
    query: `SELECT ${TOP} VALUE c.coverImageUrl FROM c WHERE IS_DEFINED(c.coverImageUrl)`,
    addressesOf: itself,
  }),
  Object.freeze({
    key: 'certification',
    container: 'certifications',
    query: `SELECT ${TOP} c.imageUrl, c.image FROM c WHERE IS_DEFINED(c.imageUrl) OR IS_DEFINED(c.image)`,
    addressesOf: (doc) => [doc?.imageUrl, ...addressesIn(doc?.image, ['downloadURL', 'downloadUrl'])],
  }),
  Object.freeze({
    key: 'speaking-event',
    container: 'speakerevents',
    query: `SELECT ${TOP} c.eventImageUrl, c.images FROM c WHERE IS_DEFINED(c.eventImageUrl) OR IS_DEFINED(c.images)`,
    addressesOf: (doc) => [doc?.eventImageUrl, ...addressesIn(doc?.images, ['downloadURL', 'url', 'src'])],
  }),
  Object.freeze({
    key: 'ambassador-badge',
    container: 'ambassador',
    query: `SELECT ${TOP} VALUE c.badgeImageUrl FROM c WHERE IS_DEFINED(c.badgeImageUrl)`,
    addressesOf: itself,
  }),
  Object.freeze({
    key: 'speaker-headshot',
    container: 'admin_settings',
    query: `SELECT ${TOP} VALUE c.speakerProfile.headshotUrl FROM c WHERE c.id = 'integrations' AND IS_DEFINED(c.speakerProfile.headshotUrl)`,
    addressesOf: itself,
  }),
  Object.freeze({
    key: 'blog-source',
    container: 'admin_settings',
    query: `SELECT ${TOP} VALUE c.fallbackImageUrl FROM c WHERE c.settingKind = 'blog_source' AND IS_DEFINED(c.fallbackImageUrl)`,
    addressesOf: itself,
  }),
  Object.freeze({
    key: 'default-hero',
    container: 'admin_config',
    query: `SELECT ${TOP} VALUE c.heroes FROM c WHERE c.id = 'default_heroes'`,
    addressesOf: (heroes) => (heroes && typeof heroes === 'object' ? Object.values(heroes) : []),
  }),
]);

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

/** The stored file (`container/blobName`) a value names, or '' when it names none. */
function storedFileOf(value) {
  const ref = parseStorageRef(value);
  return ref ? `${ref.container}/${ref.blobName}` : '';
}

/** The index key for a stored file (`container/blobName`). */
function fileKeyOf(file) {
  return `file:${file}`;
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
  return file ? [`address:${text}`, fileKeyOf(file)] : [`address:${text}`];
}

/** Every value the rows of one reading show a picture by. */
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
 * The other-record uses of one gallery row: the older record first, then one
 * entry per kind of record in the file check's order, each naming its exact
 * address or the stored file it points at, in the shape the details dialog
 * lists.
 */
export function otherUsesOfRow(index, item) {
  if (!index || index.size === 0) return [];
  const keys = [
    `address:${trimmed(item?.imageUrl)}`,
    ...[item?.storagePath, item?.imageUrl].map(storedFileOf).filter(Boolean).map(fileKeyOf),
  ];
  const kinds = new Set(keys.flatMap((key) => [...(index.get(key) || [])]));
  return [
    ...(kinds.has('older-record') ? [OLDER_RECORD_USE] : []),
    ...otherRecordUses(PICKED_IMAGE_STORES.filter((entry) => kinds.has(entry.key))),
  ];
}

/**
 * Read the records the list counts. A read that failed, or that was full,
 * is marked `incomplete`; the list still answers, and says "at least".
 *
 * @param {{ queryDocs: Function }} store
 * @param {(error: unknown) => void} [onError]
 * @returns {Promise<{ key: string, docs: unknown[], incomplete: boolean, failed: boolean }[]>}
 */
export async function readOtherRecords(store, onError) {
  return Promise.all(
    LISTED_OTHER_RECORDS.map(async ({ key, container, query }) => {
      try {
        const rows = await store.queryDocs(container, query, [], USAGE_READ_OPTIONS);
        const docs = Array.isArray(rows) ? rows : [];
        return {
          key,
          docs: docs.slice(0, USAGE_READ_LIMIT),
          incomplete: docs.length > USAGE_READ_LIMIT,
          failed: false,
        };
      } catch (error) {
        onError?.(error);
        return { key, docs: [], incomplete: true, failed: true };
      }
    })
  );
}
