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
import {
  COMPARE,
  SHOWN_IMAGE_CLAUSE,
  SHOWN_IMAGE_ON_ANY_HOST_CLAUSE,
  SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE,
} from './cover-field.js';
import { anyDocumentNames, withQueryStringStart } from './file-addresses.js';

const PLAIN_ADDRESS_FIELDS = Object.freeze(['imageUrl', 'ImageUrl', 'thumbnail', 'coverImageUrl']);

/**
 * Existence only, so one row is enough. A whole address on ANY host whose
 * path is the file's media route counts too (cover-field.js
 * `COMPARE.onAnyHost`), as the gallery list counts it (#1977).
 */
export const OLDER_RECORD_QUERY =
  `SELECT TOP 1 c.id FROM c WHERE ${SHOWN_IMAGE_CLAUSE} OR ` +
  PLAIN_ADDRESS_FIELDS.map((field) => `c.${field} = @u`).join(' OR ') +
  ` OR ${SHOWN_IMAGE_ON_ANY_HOST_CLAUSE} OR ` +
  PLAIN_ADDRESS_FIELDS.map((field) => COMPARE.onAnyHost(`c.${field}`)).join(' OR ');

/**
 * The same question for a value that names the file with a query string or
 * a fragment after the address (`?v=2`, `#x`): `@u` is an address followed
 * by `?` or `#`, matched as the start of the stored value, or, for a site
 * path, as the start of the path of a whole address on any host, as the
 * gallery list counts it (#2094 review, #1977).
 */
export const OLDER_RECORD_QUERY_STRING_QUERY =
  `SELECT TOP 1 c.id FROM c WHERE ${SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE} OR ` +
  PLAIN_ADDRESS_FIELDS.map((field) => COMPARE.queryString(`c.${field}`)).join(' OR ');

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
 * Whether any `blogs` document names this file, by any of its addresses
 * (file-addresses.js lists them). Fails closed: when the read cannot be made
 * or throws, the answer is "yes", so the caller keeps the file.
 *
 * @param {{ queryDocs: Function }} store
 * @param {string[]} addresses from `fileAddressesOf` / `describeFile`
 */
export async function olderRecordUsesImage(store, addresses) {
  if (await anyDocumentNames(store, 'blogs', OLDER_RECORD_QUERY, addresses)) return true;
  return anyDocumentNames(store, 'blogs', OLDER_RECORD_QUERY_STRING_QUERY, withQueryStringStart(addresses));
}
