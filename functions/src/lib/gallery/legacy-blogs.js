/**
 * "Does an older record still use this file?"
 *
 * The gallery's usage check reads the `content` container. The older `blogs`
 * container still holds documents that public pages read as a fallback
 * (`public-read-content.js`, `public-read-rules.js` LIST_SOURCES), and the
 * image mirror writes their cover there (`triggers/image-mirror.js`). A file
 * one of them names must never be deleted. This module only answers the
 * question; nothing here, and nothing in the gallery, changes a `blogs`
 * document.
 *
 * A `blogs` document is served through the same field lists as a `content`
 * one, so it can name an image in the same places: the five cover fields
 * (in every shape cover-field.js reads), an image slot, the secondary
 * images, and the plain address fields the public lists also carry
 * (`imageUrl`, `ImageUrl`, `thumbnail`, `coverImageUrl`). Documents in the
 * trash count too: keeping a file is the safe answer.
 */
import { mediaUrlFor } from '../blob-paths.js';
import { SHOWN_IMAGE_CLAUSE } from './cover-field.js';
import { parseStorageRef } from './storage-ref.js';

const PLAIN_ADDRESS_FIELDS = Object.freeze(['imageUrl', 'ImageUrl', 'thumbnail', 'coverImageUrl']);

/** Existence only, so one row is enough. */
export const OLDER_RECORD_QUERY =
  `SELECT TOP 1 c.id FROM c WHERE ${SHOWN_IMAGE_CLAUSE} OR ` +
  PLAIN_ADDRESS_FIELDS.map((field) => `c.${field} = @u`).join(' OR ');

/** Said after a delete that kept the file. Fixed text: no id, no address. */
export const FILE_KEPT_FOR_OLDER_RECORD = 'The file was kept because an older record still uses it.';

/** Said after an edit or replace that kept the old file. */
export const OLD_FILE_KEPT_FOR_OLDER_RECORD =
  'The old file was kept because an older record still uses it.';

/**
 * How an older record appears in a "used by" list: as one entry with no id
 * and no address of the record, so the owner is warned without the answer
 * naming a document the gallery does not manage.
 */
export const OLDER_RECORD_USE = Object.freeze({
  id: 'older-record',
  title: 'An older record',
  status: '',
  type: '',
  field: 'older record',
  olderRecord: true,
});

/**
 * The addresses one stored file can be named by: the address on the gallery
 * row, and the site's own media address for the same file (the form the
 * image mirror writes), when the two differ.
 */
function addressesOf({ imageUrl, storagePath }) {
  const url = String(imageUrl || '').trim();
  const ref = parseStorageRef(storagePath) || parseStorageRef(url);
  const mediaUrl = ref ? mediaUrlFor(ref.container, ref.blobName) : '';
  return [...new Set([url, mediaUrl].filter(Boolean))];
}

/**
 * Whether any `blogs` document names this file. Fails closed: when the read
 * cannot be made or throws, the answer is "yes", so the caller keeps the file.
 *
 * @param {{ queryDocs: Function }} store
 * @param {{ imageUrl?: string, storagePath?: string }} file
 */
export async function olderRecordUsesImage(store, file) {
  const addresses = addressesOf(file || {});
  if (addresses.length === 0) return false;
  if (typeof store?.queryDocs !== 'function') return true;
  try {
    for (const address of addresses) {
      const rows = await store.queryDocs('blogs', OLDER_RECORD_QUERY, [
        { name: '@u', value: address },
      ]);
      if (Array.isArray(rows) && rows.length > 0) return true;
    }
    return false;
  } catch {
    return true;
  }
}
