/**
 * "Does a record outside the pages still show this file?" (#2077)
 *
 * The shared Pick image button (`PickImageButton`) and the gallery picker
 * (`ImageGalleryPicker`) let several screens store a gallery picture's
 * address in records the gallery does not manage. Before a gallery file is
 * deleted, every one of them is asked, from THIS list, so a newsletter that
 * was already sent, a book cover, a certification or a talk never loses its
 * picture. A screen that stores a pick somewhere new is added here; the
 * guard test beside this file fails until it is.
 *
 * Each entry names a `key`, a container, the plain words a person reads for
 * a use of it, and `where`, which builds the WHERE clause from
 * `test(valueExpr)`: the condition that one stored value names the file. Nothing here changes a
 * record: a record found keeps the file, and a confirmed delete or a replace
 * leaves the record holding the address it had.
 *
 * HOW A VALUE IS MATCHED. Exactly, against every address the file goes by
 * (`@urls`, file-addresses.js), or, for an address that starts with `/`
 * (the site's media route), as the END of the stored value (`@s0`, `@s1`
 * …). Some screens store the whole web address (`https://<site or API
 * host>/api/public/media/…`): the newsletter makes every image an https
 * address on the site's name, and the talk form hands over the address the
 * admin portal resolves, whose host depends on where the API is served. A
 * suffix match finds those on any host without listing hosts here. A match
 * that is too wide only ever keeps a file, never deletes one.
 *
 * A stored value may also carry a query string or a fragment after the
 * address (`?v=2`, `#x`), which the gallery list counts as the same file
 * (#2094 review, #1977). So each address followed by `?` or `#` (`@q0`,
 * `@q1` …) is matched too: as the START of the stored value, or, for a
 * media-route address, as the start of the PATH of a whole address on any
 * host (`pathOnAnyHost`), never merely somewhere inside it.
 *
 * Imports nothing, so a test (or the browser) can read the list on its own.
 */

/**
 * Whether the parameter, a site path, is the PATH of a whole address `value`
 * on any host: the first `/` after `://` is where it first appears, so a
 * value whose own query string merely holds the path is not matched (#1977).
 * The same test as cover-field.js `pathOnAnyHost`, written here because this
 * module imports nothing; a test holds the two together.
 */
export const pathOnAnyHost = (value, param) =>
  `(INDEX_OF(${value}, '://') > 0 AND INDEX_OF(${value}, ${param}) > INDEX_OF(${value}, '://') AND ` +
  `INDEX_OF(${value}, ${param}) = INDEX_OF(${value}, '/', INDEX_OF(${value}, '://') + 3))`;

/**
 * One stored value names the file: exactly, ending in its media address, or
 * as an address followed by a query string. `queryStarts` says, for each
 * `@q` parameter, whether it is a media-route address (matched anywhere) or
 * a whole one (matched as the start).
 */
function valueTest(suffixCount, queryStarts = []) {
  const suffixes = Array.from({ length: suffixCount }, (_, i) => `@s${i}`);
  return (value) => {
    const withQuery = queryStarts.map((isPath, i) =>
      isPath ? pathOnAnyHost(value, `@q${i}`) : `STARTSWITH(${value}, @q${i})`
    );
    const tests = [
      `ARRAY_CONTAINS(@urls, ${value})`,
      ...suffixes.map((s) => `ENDSWITH(${value}, ${s})`),
      ...withQuery,
    ];
    return `(${tests.join(' OR ')})`;
  };
}

/**
 * Any entry of the list `list` that names the file: the entry itself (a
 * plain address) or any of its `fields`. One EXISTS, never one inside another.
 */
const anyEntry = (alias, list, fields, test) =>
  `EXISTS(SELECT VALUE ${alias} FROM ${alias} IN ${list} WHERE ${[alias, ...fields.map((f) => `${alias}.${f}`)]
    .map(test)
    .join(' OR ')})`;

/**
 * A field that may hold an address, one upload object, or a list of either
 * (the shapes the readers accept): the field itself, each key on it as an
 * object, and each entry of it as a list (#2079 review).
 */
const anyShape = (field, keys, test, alias = 'm') =>
  [test(field), ...keys.map((k) => test(`${field}.${k}`)), anyEntry(alias, field, keys, test)].join(' OR ');

export const PICKED_IMAGE_STORES = Object.freeze([
  Object.freeze({
    key: 'newsletter',
    container: 'newsletters',
    label: 'A newsletter',
    // A manual block's image (ManualBlockDialog), stored as a whole https
    // address (newsletter/section-edit.js `absoluteUrl`). Sent and scheduled
    // issues stay in the same container and are read too: a picture in an
    // email already delivered must never break. Two levels of lists are read
    // with JOIN, the documented way to reach into nested arrays, rather than
    // an EXISTS inside an EXISTS (#2079 review); with TOP 1 the repeats a
    // JOIN can give do not matter.
    from: 'c JOIN s IN c.sections JOIN i IN s.items',
    where: (test) => test('i.imageUrl'),
  }),
  Object.freeze({
    key: 'book-cover',
    container: 'listen_and_learn',
    label: 'A book cover',
    // BookDialog, stored as picked (listen-and-learn/library.js).
    where: (test) => test('c.coverImageUrl'),
  }),
  Object.freeze({
    key: 'certification',
    container: 'certifications',
    label: 'A certification',
    // CertEditor's Image URL, stored as picked; the image mirror copies only
    // an outside address, and points `image` at a site address without
    // copying it (image-mirror.js, #1977), so the gallery file is the one
    // shown. The mirror's own `image` is read as well,
    // in every shape it is written in: a list or one upload object, with the
    // older `downloadUrl` spelling too (legacy-badge-url.js `firstUpload`).
    where: (test) => `${test('c.imageUrl')} OR ${anyShape('c.image', ['downloadURL', 'downloadUrl'], test)}`,
  }),
  Object.freeze({
    key: 'speaking-event',
    container: 'speakerevents',
    label: 'A speaking event',
    // EventForm's Event Image URL, a whole address (PickImageButton
    // `absolute`). The image mirror keeps that address in `images` for this
    // private container, so it is read too, in every shape the public reader
    // accepts: an address, one object or a list, under `downloadURL`, `url`
    // or `src` (sessionizeEvents.js `storedImageOf`).
    where: (test) => `${test('c.eventImageUrl')} OR ${anyShape('c.images', ['downloadURL', 'url', 'src'], test)}`,
  }),
  Object.freeze({
    key: 'ambassador-badge',
    container: 'ambassador',
    label: 'A badge',
    // An application's badge picture, typed as an http(s) address or a site
    // path (ambassador/validate.js `cleanBadgeUrl`), so a gallery address
    // pasted there is read too (#2030).
    where: (test) => test('c.badgeImageUrl'),
  }),
  Object.freeze({
    key: 'speaker-headshot',
    container: 'admin_settings',
    label: 'The speaker profile',
    // The speaker profile's headshot on the integrations settings, typed as an
    // http(s) address (integration-settings.js `cleanHeadshotUrl`); a gallery
    // picture there is a whole address, matched by its ending (#2030).
    where: (test) => `c.id = 'integrations' AND ${test('c.speakerProfile.headshotUrl')}`,
  }),
  Object.freeze({
    key: 'blog-source',
    container: 'admin_settings',
    label: 'A blog source',
    // A blog source's fallback image (BlogsPage, ImageGalleryPicker), stored
    // as the gallery path (rss/source-config.js).
    where: (test) => `c.settingKind = 'blog_source' AND ${test('c.fallbackImageUrl')}`,
    // Its copy on each article the source brought in is read with the pages
    // (usage.js FILE_STILL_NAMED_QUERY).
  }),
  Object.freeze({
    key: 'default-hero',
    container: 'admin_config',
    label: 'A default cover',
    // Platform Settings' default heroes, typed as a gallery path or address
    // (platform-setting-media.js), one per provider.
    where: (test) =>
      `c.id = 'default_heroes' AND EXISTS(SELECT VALUE h FROM h IN (SELECT VALUE OBJECTTOARRAY(c.heroes)) WHERE ${test('h.v')})`,
  }),
]);

/** The addresses matched as the end of a stored value: the media-route ones. */
const suffixesOf = (addresses) => addresses.filter((a) => a.startsWith('/'));

/**
 * Each address followed by `?`, then each followed by `#`, for a stored value
 * with a query string or a fragment after the address (storage-ref.js reads
 * both as the same file, #1977); one that has either already is left out.
 * The same list as file-addresses.js `withQueryStringStart`, written here
 * because this module imports nothing; a test holds the two together.
 */
const queryStartsOf = (addresses) => {
  const plain = addresses.filter((a) => !/[?#]/.test(a));
  return ['?', '#'].flatMap((mark) => plain.map((a) => `${a}${mark}`));
};

/**
 * The one-row question for one entry, and its parameters.
 * @param {{ where: Function }} entry
 * @param {string[]} addresses every address of the file (file-addresses.js)
 */
export function pickedImageQuery(entry, addresses) {
  const suffixes = suffixesOf(addresses);
  const queryStarts = queryStartsOf(addresses);
  const test = valueTest(
    suffixes.length,
    queryStarts.map((start) => start.startsWith('/'))
  );
  return {
    query: `SELECT TOP 1 c.id FROM ${entry.from || 'c'} WHERE ${entry.where(test)}`,
    parameters: [
      { name: '@urls', value: addresses },
      ...suffixes.map((value, i) => ({ name: `@s${i}`, value })),
      ...queryStarts.map((value, i) => ({ name: `@q${i}`, value })),
    ],
  };
}

/**
 * The entries whose records still name the file, one per entry found. Fails
 * closed: an entry whose read cannot be made or throws is counted as found,
 * so the caller keeps the file. No address at all: none.
 *
 * @param {{ queryDocs: Function }} store
 * @param {string[]} addresses
 * @returns {Promise<object[]>}
 */
export async function storesNamingFile(store, addresses) {
  const list = (Array.isArray(addresses) ? addresses : []).filter(Boolean);
  if (list.length === 0) return [];
  if (typeof store?.queryDocs !== 'function') return [...PICKED_IMAGE_STORES];
  const found = [];
  for (const entry of PICKED_IMAGE_STORES) {
    const { query, parameters } = pickedImageQuery(entry, list);
    try {
      const rows = await store.queryDocs(entry.container, query, parameters);
      // An answer that is not a list could not be read: counted as a use.
      if (!Array.isArray(rows) || rows.length > 0) found.push(entry);
    } catch {
      found.push(entry);
    }
  }
  return found;
}

/** Said after a delete that kept the file. Fixed text: no id, no address. */
export const FILE_KEPT_FOR_OTHER_RECORD =
  'The file was kept because a newsletter, book, certification, talk, badge or setting still uses it.';

/** Said after an edit or replace that kept the old file. */
export const OLD_FILE_KEPT_FOR_OTHER_RECORD =
  'The old file was kept because a newsletter, book, certification, talk, badge or setting still uses it.';

/**
 * How the found entries appear in a "used by" list: one entry per kind, by
 * its plain label, with no id or address of any record and nothing to open.
 */
export function otherRecordUses(found) {
  const byLabel = new Map();
  for (const entry of found) {
    if (byLabel.has(entry.label)) continue;
    byLabel.set(entry.label, {
      id: `other-record/${entry.key}`,
      title: entry.label,
      status: '',
      type: '',
      field: 'not changed',
      otherRecord: true,
    });
  }
  return [...byLabel.values()];
}
