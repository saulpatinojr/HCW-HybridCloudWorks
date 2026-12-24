/**
 * The cover fields of a `content` document, and the one place that knows the
 * shapes they come in.
 *
 * Three of the five are always a plain address. The two legacy ones,
 * `Cover Image` and `coverImage`, are not: the image mirror
 * (`triggers/image-mirror.js`, `rowyImageField`) and older data store a list
 * of uploads, or one upload, where each upload is an object with its address
 * in `downloadURL`. A reader that compares the whole field with an address
 * misses those, and a delete then removes a file a page still shows. So the
 * usage query, the usage index and the patches that rewrite or clear a cover
 * all read the field through this module.
 */

export const COVER_FIELDS = Object.freeze([
  'heroImageUrl',
  'altCoverImage',
  'contentImageUrl',
  'coverImage',
  'Cover Image',
]);

/** The cover fields that may hold an upload or a list of uploads. */
export const SHAPED_COVER_FIELDS = Object.freeze(['coverImage', 'Cover Image']);

const isUpload = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** The address one entry names: the entry itself, or its `downloadURL`. */
function entryUrl(entry) {
  if (typeof entry === 'string') return entry.trim();
  if (isUpload(entry) && typeof entry.downloadURL === 'string') return entry.downloadURL.trim();
  return '';
}

/** Every image address a cover field holds, whatever shape it is stored in. */
export function coverUrlsOf(value) {
  const entries = Array.isArray(value) ? value : [value];
  return entries.map(entryUrl).filter(Boolean);
}

/**
 * "Is this value the image?" as a function. Callers pass either one address
 * (compared exactly) or a function that already knows every address of the
 * file (file-addresses.js `sameFileMatcher`).
 */
export const asMatcher = (target) =>
  typeof target === 'function' ? target : (value) => Boolean(target) && value === target;

/** Whether a cover field names the image. */
export const coverHasUrl = (value, target) => coverUrlsOf(value).some(asMatcher(target));

/**
 * The keys of an upload that describe its file (image-mirror.js
 * `rowyImageField` writes them). After a replace they would describe the old
 * file, so they are dropped and, where the new file's are known, written
 * again from those (#2030). Every reader of these fields reads only
 * `downloadURL`; the shape (an object with its address there) is kept.
 */
const FILE_FACT_KEYS = Object.freeze(['name', 'type', 'size', 'ref']);

/** The new file's facts that are known; an unknown one is left out, never blank. */
const isKnown = (value) => value !== undefined && value !== null && value !== '';
const knownFacts = (facts = {}) =>
  Object.fromEntries(
    FILE_FACT_KEYS.filter((key) => isKnown(facts[key])).map((key) => [key, facts[key]])
  );

/** An upload moved to `newUrl`: its own other keys, the new address and the new file's facts. */
function movedUpload(entry, newUrl, facts) {
  const others = Object.fromEntries(
    Object.entries(entry).filter(([key]) => !FILE_FACT_KEYS.includes(key))
  );
  return { ...others, downloadURL: newUrl, ...knownFacts(facts) };
}

/**
 * One entry with the image swapped for `newUrl`; anything else is returned
 * as it is. `newUrl` may be a function of the old address, for a caller that
 * keeps part of it (propagate.js keeps a query string, #2094 review).
 */
function replacedEntry(entry, same, newUrl, facts) {
  const oldUrl = entryUrl(entry);
  if (!same(oldUrl)) return entry;
  const next = typeof newUrl === 'function' ? newUrl(oldUrl) : newUrl;
  return isUpload(entry) ? movedUpload(entry, next, facts) : next;
}

/**
 * The field with the image swapped for `newUrl`, in the shape it was stored
 * in. An upload that named the image takes `facts` (`name`, `type`, `size`,
 * `ref` of the new file, each optional) in place of its old ones.
 */
export function coverWithUrlReplaced(value, target, newUrl, facts) {
  const same = asMatcher(target);
  return Array.isArray(value)
    ? value.map((entry) => replacedEntry(entry, same, newUrl, facts))
    : replacedEntry(value, same, newUrl, facts);
}

/**
 * The field with the image taken out, in the shape it was stored in. A plain
 * address becomes `fallback` (or is deleted when there is none). An upload
 * that named the image is dropped, never rewritten: its name, size and type
 * describe the file that is gone. `undefined` means "delete the field".
 */
export function coverWithUrlRemoved(value, target, fallback) {
  const same = asMatcher(target);
  if (Array.isArray(value)) {
    const remaining = value.filter((entry) => !same(entryUrl(entry)));
    return remaining.length > 0 ? remaining : undefined;
  }
  if (isUpload(value)) return undefined;
  return fallback || undefined;
}

/**
 * Whether `@u`, a site path (it starts with `/`), is the PATH of a whole
 * address `value` on any host: the first `/` after the scheme's `://` is
 * where `@u` first appears. So `https://any.host/api/public/media/a.png?v=2`
 * is matched by `/api/public/media/a.png?`, and a value whose own query
 * string merely holds the path (`https://other.host/x?u=/api/public/media/a.png?`)
 * is not (#2094 review). Written with INDEX_OF and its start position
 * (https://learn.microsoft.com/cosmos-db/query/index-of), since Cosmos SQL
 * has no way to read an address's parts; on a value that is not a string
 * every INDEX_OF is undefined, and so is the whole test, which a WHERE reads
 * as false. `param` names the parameter, `@u` unless said.
 */
export const pathOnAnyHost = (value, param = '@u') =>
  `(INDEX_OF(${value}, '://') > 0 AND INDEX_OF(${value}, ${param}) > INDEX_OF(${value}, '://') AND ` +
  `INDEX_OF(${value}, ${param}) = INDEX_OF(${value}, '/', INDEX_OF(${value}, '://') + 3))`;

/**
 * How one stored value is compared with `@u`. `exact`: equal. `queryString`:
 * the value starts with `@u`, which the caller sets to an address followed by
 * `?` or `#`, so a value that carries a query string or a fragment after the
 * address (`…/a.png?v=2`, `…/a.png#x`) is found too (#2030, #1977). When `@u`
 * is a site path (it starts with `/`), it is also found as the path of a
 * whole address on any host (`https://host/api/public/media/…/a.png?v=2`,
 * `pathOnAnyHost`), as the delete check reads a blog source's default
 * picture and the other records (#2094 review). `onAnyHost`: `@u`, a site
 * path, is the whole path of an address on any host, with nothing after it;
 * the gallery list counts such an address as a use, whatever its host
 * (storage-ref.js reads the media route on any host), so the "may the file
 * be deleted?" questions keep the file for it too (#1977). STARTSWITH,
 * ENDSWITH and INDEX_OF on a value that is not a string are false or
 * undefined, so the other shapes a field can hold are simply passed over.
 */
export const COMPARE = Object.freeze({
  exact: (value) => `${value} = @u`,
  queryString: (value) => `(STARTSWITH(${value}, @u) OR (STARTSWITH(@u, '/') AND ${pathOnAnyHost(value)}))`,
  onAnyHost: (value) => `(STARTSWITH(@u, '/') AND ENDSWITH(${value}, @u) AND ${pathOnAnyHost(value)})`,
});

/** The SQL that matches `@u` in one cover field, in every shape it may hold. */
function coverFieldClause(field, is) {
  const path = `c["${field}"]`;
  if (!SHAPED_COVER_FIELDS.includes(field)) return is(path);
  return (
    `${is(path)} OR ${is(`${path}.downloadURL`)} OR ` +
    `EXISTS(SELECT VALUE e FROM e IN ${path} WHERE ${is('e')} OR ${is('e.downloadURL')})`
  );
}

/** The SQL that matches `@u` in any cover field. */
export const COVER_FIELDS_CLAUSE = COVER_FIELDS.map((field) => coverFieldClause(field, COMPARE.exact)).join(' OR ');

/**
 * The SQL that matches `@u` in an image slot of ANY name. A page's slots are
 * an object keyed by slot name, and the names are not a fixed list (a page
 * can ask for its own targets; stored data has `card`). OBJECTTOARRAY turns
 * the object into `[{ k, v }]` so every value can be compared
 * (https://learn.microsoft.com/cosmos-db/query/objecttoarray). It is read
 * through a subquery, `s IN (SELECT VALUE OBJECTTOARRAY(…))`: with the
 * function straight after IN the database answered 400, which stopped every
 * gallery delete until 2026-12-24 (objecttoarray-shape.test.js). The five
 * usual names are also compared directly, which the index can serve.
 */
const ANY_SLOT_CLAUSE =
  'c.aiImageUrls.hero = @u OR c.aiImageUrls.secondary1 = @u OR c.aiImageUrls.secondary2 = @u OR c.aiImageUrls.secondary3 = @u OR c.aiImageUrls.content = @u ' +
  'OR EXISTS(SELECT VALUE s FROM s IN (SELECT VALUE OBJECTTOARRAY(c.aiImageUrls)) WHERE s.v = @u)';

/**
 * The SQL that matches `@u` in every field a page shows an image through:
 * a cover field (any shape), an image slot of any name, or the secondary
 * images.
 */
export const SHOWN_IMAGE_CLAUSE = `${COVER_FIELDS_CLAUSE} OR ${ANY_SLOT_CLAUSE} OR ARRAY_CONTAINS(c.secondaryImageUrls, @u)`;

/**
 * The fields SHOWN_IMAGE_CLAUSE reads, each value compared with `is`: every
 * cover field in every shape, an image slot of any name, and the secondary
 * images.
 */
const shownImageClauseWith = (is) =>
  [
    ...COVER_FIELDS.map((field) => coverFieldClause(field, is)),
    `EXISTS(SELECT VALUE s FROM s IN (SELECT VALUE OBJECTTOARRAY(c.aiImageUrls)) WHERE ${is('s.v')})`,
    `EXISTS(SELECT VALUE x FROM x IN c.secondaryImageUrls WHERE ${is('x')})`,
  ].join(' OR ');

/**
 * The same fields as SHOWN_IMAGE_CLAUSE, each value read as STARTING WITH
 * `@u`: asked with an address followed by `?` or `#`, it finds a page that
 * names the file with a query string or a fragment after the address
 * (`?v=2`). The gallery list already counts such a page, because it reads
 * the address in code (listing-usage.js); the details dialog, the delete
 * check and the "which pages" list now find it in the database as well, so
 * the counts agree (#2030).
 */
export const SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE = shownImageClauseWith(COMPARE.queryString);

/**
 * The same fields as SHOWN_IMAGE_CLAUSE, each value read as a whole address
 * on ANY host whose path is `@u` (a site path): what the gallery list counts
 * as a use and the exact question cannot list, since hosts are not known.
 * For the "may the file be deleted?" questions only (#1977).
 */
export const SHOWN_IMAGE_ON_ANY_HOST_CLAUSE = shownImageClauseWith(COMPARE.onAnyHost);

/** The five usual slot names, which the history clauses read by name. */
const HISTORY_SLOTS = Object.freeze(['hero', 'secondary1', 'secondary2', 'secondary3', 'content']);

/** The SQL that matches `@u` in any slot's history of earlier images. */
export const IMAGE_HISTORY_CLAUSE =
  HISTORY_SLOTS.map((slot) => `ARRAY_CONTAINS(c.aiImageHistory.${slot}, @u)`).join(' OR ') +
  ' OR EXISTS(SELECT VALUE s FROM s IN (SELECT VALUE OBJECTTOARRAY(c.aiImageHistory)) WHERE ARRAY_CONTAINS(s.v, @u))';

/**
 * A slot's history, each value compared with `is`. Each history is a list
 * inside an object, so a slot of any name could be read only with one EXISTS
 * inside another, which this module never writes; the five usual slots, the
 * ones the cover job writes a history for (triggers/ai-cover.js), are read
 * by name, one EXISTS each.
 */
const historyClauseWith = (is) =>
  HISTORY_SLOTS.map((slot) => `EXISTS(SELECT VALUE h FROM h IN c.aiImageHistory.${slot} WHERE ${is('h')})`).join(
    ' OR '
  );

/**
 * A slot's history read as STARTING WITH `@u` (an address followed by `?`
 * or `#`), for the replace and the "may the file be deleted?" questions
 * (#2094 review); the live "used by" list leaves history out, as its exact
 * question does.
 */
export const IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE = historyClauseWith(COMPARE.queryString);

/** A slot's history read as a whole address on any host whose path is `@u` (#1977). */
export const IMAGE_HISTORY_ON_ANY_HOST_CLAUSE = historyClauseWith(COMPARE.onAnyHost);
