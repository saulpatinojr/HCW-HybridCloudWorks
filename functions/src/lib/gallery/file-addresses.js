/**
 * Every address one stored file goes by, and the one way to ask "does this
 * value name that file?".
 *
 * A gallery row names its file by `imageUrl` and often `storagePath`. A page,
 * another gallery row or an older record can name the SAME file differently:
 *   - the storage path, `covers/a/b.png`;
 *   - the site's own media address, `/api/public/media/covers/a/b.png`
 *     (written with and without percent-encoding);
 *   - the storage account's full address, `https://…/covers/a/b.png`.
 * A reference decision made on one exact string misses the others, and a
 * file can then be deleted while something still shows it. So every such
 * decision (the "used by" list, a refused delete, the clean-up of pages, a
 * replace, the last check before a file is deleted, other gallery rows,
 * older records) goes through this module.
 *
 * Two tools, because the database and the code can do different things:
 *   - `fileAddressesOf` lists the exact strings to ASK THE DATABASE for. The
 *     queries compare whole values, so only spellings this site writes can be
 *     listed.
 *   - `sameFileMatcher` decides IN CODE whether a value read from a document
 *     names the file. It parses the value (`parseStorageRef`), so it also
 *     recognises a query string or fragment after the address (`?v=3`) and
 *     the older address shapes that function reads.
 *
 * What is deliberately NOT normalised:
 *   - A database query does not find a value that carries a query string or
 *     fragment, an address on a host name other than the storage account's
 *     own, or one of the older Google address shapes: those cannot be
 *     listed as exact strings. A page found another way is still matched in
 *     code.
 *   - An address that names no file in this site's storage (`parseStorageRef`
 *     answers null) is only ever equal to itself, exactly as before.
 */
import { mediaUrlFor } from '../blob-paths.js';
import { parseStorageRef } from './storage-ref.js';
import { PRODUCTION_ORIGINS } from '../auth/cors.js';

const MEDIA_ROUTE_PREFIX = '/api/public/media/';
const refKey = (ref) => `${ref.container}/${ref.blobName}`;
const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

/** The stored files a row's two fields name: usually one, two if they disagree. */
function refsOf({ imageUrl, storagePath } = {}) {
  const byKey = new Map();
  for (const value of [storagePath, imageUrl]) {
    const ref = parseStorageRef(value);
    if (ref) byKey.set(refKey(ref), ref);
  }
  return [...byKey.values()];
}

/** The storage account's full address of a file, or '' when it is not known here. */
function blobUrlOf(blobUrlFor, ref) {
  if (typeof blobUrlFor !== 'function') return '';
  try {
    return trimmed(blobUrlFor(ref.container, ref.blobName));
  } catch {
    return '';
  }
}

/** `relative` made whole on `origin`, as `new URL` spells it; '' when it cannot be. */
function onOrigin(relative, origin) {
  try {
    return new URL(relative, origin).href;
  } catch {
    return '';
  }
}

/** A site path as `new URL` encodes it, or '' when it cannot be parsed. */
function pathAsUrlWrites(path) {
  try {
    return new URL(path, 'https://site.invalid').pathname;
  } catch {
    return '';
  }
}

/**
 * The site's https origins a stored value may carry before the media route:
 * the API's public origin, which the blog image defaults write in front of a
 * gallery path (rss/source-config.js `blogImageDefaults`, #2030), and the
 * site's production origins (auth/cors.js), which the image mirror keeps as
 * a link when a record names a gallery file on one of them (#2094 review).
 * The mirror's `ownSiteOrigins` reads this list, so the two agree.
 */
export function siteOriginsFrom(env = process.env) {
  const origin = trimmed(env?.PUBLIC_API_ORIGIN);
  const api = origin.startsWith('https://') ? [origin] : [];
  return [...new Set([...api, ...PRODUCTION_ORIGINS])];
}

/**
 * Every spelling this site writes for one stored file: the storage path, the
 * media route as written, percent-encoded segment by segment
 * (`mediaUrlFor`) and as `new URL` encodes it (a screen that makes an
 * address whole, the newsletter's, encodes fewer characters than
 * `encodeURIComponent` does, #2030), each media route on the site's origins,
 * and the storage account's own address.
 */
function spellingsOf(ref, blobUrlFor, siteOrigins = []) {
  const path = refKey(ref);
  const blobUrl = blobUrlOf(blobUrlFor, ref);
  const asWritten = `${MEDIA_ROUTE_PREFIX}${path}`;
  const encoded = mediaUrlFor(ref.container, ref.blobName);
  const asUrl = pathAsUrlWrites(asWritten);
  const routes = [asWritten, encoded, asUrl];
  return [
    path,
    ...routes,
    ...siteOrigins.flatMap((origin) => routes.map((route) => onOrigin(route, origin))),
    blobUrl,
    blobUrl ? encodeURI(blobUrl) : '',
  ];
}

/**
 * The exact addresses to ask the database for: the row's own `imageUrl` as
 * stored, then every spelling of each file its fields name. No blanks, no
 * repeats. For an address the site does not store, the list is that address
 * alone.
 *
 * @param {{ imageUrl?: string, storagePath?: string }} file
 * @param {{ blobUrlFor?: (container: string, blobName: string) => string, siteOrigins?: string[] }} [options]
 * @returns {string[]}
 */
export function fileAddressesOf(file = {}, { blobUrlFor, siteOrigins } = {}) {
  const spellings = refsOf(file).flatMap((ref) => spellingsOf(ref, blobUrlFor, siteOrigins));
  return [...new Set([trimmed(file.imageUrl), ...spellings].filter(Boolean))];
}

/** The storage paths (`container/blobName`) a row's fields name. */
export function storagePathsOf(file = {}) {
  return refsOf(file).map(refKey);
}

/**
 * A function that says whether a value read from a document names the same
 * file: it is one of the listed addresses, or it parses to the same stored
 * file. Anything that is not a non-empty string names nothing.
 *
 * @returns {(value: unknown) => boolean}
 */
export function sameFileMatcher(file = {}, options = {}) {
  const addresses = new Set(fileAddressesOf(file, options));
  const keys = new Set(storagePathsOf(file));
  return (value) => {
    const text = trimmed(value);
    if (!text) return false;
    if (addresses.has(text)) return true;
    const ref = keys.size > 0 ? parseStorageRef(text) : null;
    return Boolean(ref) && keys.has(refKey(ref));
  };
}

/**
 * Everything the gallery needs to know about one file, built once per
 * request: the addresses to query for, the storage paths, and the matcher.
 *
 * @param {{ imageUrl?: string, storagePath?: string }} file
 * @param {{ getBlobUrl?: Function }} [storage]
 * @param {{ env?: Record<string, string | undefined> }} [settings] where the site's origin is read
 */
export function describeFile(file = {}, storage, { env = process.env } = {}) {
  const options = { blobUrlFor: storage?.getBlobUrl, siteOrigins: siteOriginsFrom(env) };
  return {
    imageUrl: trimmed(file.imageUrl),
    storagePath: trimmed(file.storagePath),
    addresses: fileAddressesOf(file, options),
    storagePaths: storagePathsOf(file),
    matches: sameFileMatcher(file, options),
  };
}

/**
 * How many of these questions are asked at once. One picture takes about 90
 * of them, and the page waits 60 seconds for five pictures, so asking them
 * one after another can run out of time; asking all at once could pass the
 * database's rate limit.
 */
const ASKED_AT_ONCE = 4;

/** `list` cut into groups of `ASKED_AT_ONCE`, in order. */
const inGroups = (list) =>
  Array.from({ length: Math.ceil(list.length / ASKED_AT_ONCE) }, (_, i) =>
    list.slice(i * ASKED_AT_ONCE, (i + 1) * ASKED_AT_ONCE)
  );

/** One group's answers, in the order the addresses were given. */
const askGroup = (store, container, query, group) =>
  Promise.all(group.map((address) => store.queryDocs(container, query, [{ name: '@u', value: address }])));

/**
 * Run one "which documents name `@u`?" query for each address and join the
 * answers, one row per document id. The query text is the same one that was
 * used for a single address; only the question is asked once per spelling.
 */
export async function queryEachAddress(store, container, query, addresses, onAnswer) {
  const byId = new Map();
  for (const group of inGroups(addresses)) {
    for (const rows of await askGroup(store, container, query, group)) {
      const answer = Array.isArray(rows) ? rows : [];
      onAnswer?.(answer);
      for (const row of answer) {
        if (row?.id !== undefined && !byId.has(row.id)) byId.set(row.id, row);
      }
    }
  }
  return [...byId.values()];
}

/**
 * `queryEachAddress` for a query that asks for one row more than `limit`
 * (`SELECT TOP limit + 1`), so that "more than `limit`" is proven, never
 * guessed: `more` is true when one address's answer held more than `limit`
 * rows, or the answers joined (one row per document) did. Exactly `limit`
 * documents is not "more" (#2076 review). The rows handed back are at most
 * `limit`. A caller never reads a cut list as "these are all": it says
 * "more than `limit`", or refuses, or asks again once the listed ones have
 * moved.
 *
 * @returns {Promise<{ rows: object[], more: boolean }>}
 */
export async function queryEachAddressUpTo(store, container, query, addresses, limit) {
  let cut = false;
  const rows = await queryEachAddress(store, container, query, addresses, (answer) => {
    if (answer.length > limit) cut = true;
  });
  return { rows: rows.slice(0, limit), more: cut || rows.length > limit };
}

/**
 * Whether ANY document in `container` names the file, by any of its
 * addresses. `query` asks for one row (`TOP 1`), and a group with a hit
 * ends the search. This answers "may the file be deleted?", so it fails closed: when
 * the read cannot be made, or throws, the answer is "yes" and the caller
 * keeps the file. No address at all means nothing to look for: "no".
 */
export async function anyDocumentNames(store, container, query, addresses) {
  const list = (Array.isArray(addresses) ? addresses : []).filter(Boolean);
  if (list.length === 0) return false;
  if (typeof store?.queryDocs !== 'function') return true;
  try {
    for (const group of inGroups(list)) {
      const answers = await askGroup(store, container, query, group);
      // An answer that is not a list could not be read, so it counts as
      // "named": the callers ask whether a file may be deleted (#1977).
      if (answers.some((rows) => !Array.isArray(rows) || rows.length > 0)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * The characters that may follow a file's address in a stored value and
 * still name the same file: a query string (`?v=2`) or a fragment (`#x`).
 * storage-ref.js `parseStorageRef` reads both as the same file, so every
 * "starts with" question asks for both (#1977).
 */
export const ADDRESS_SUFFIX_STARTS = Object.freeze(['?', '#']);

/**
 * The addresses with a `?` after each, and again with a `#` after each, for
 * a query that reads a stored value as STARTING WITH `@u` (cover-field.js
 * `SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE`): a page that names the file with a
 * query string (`?v=2`) or a fragment (`#x`) after it. An address that
 * already carries either is left out.
 */
export const withQueryStringStart = (addresses) => {
  const plain = (Array.isArray(addresses) ? addresses : []).filter((a) => a && !/[?#]/.test(a));
  return ADDRESS_SUFFIX_STARTS.flatMap((mark) => plain.map((a) => `${a}${mark}`));
};

/**
 * `queryEachAddressUpTo` twice, joined: once with `exactQuery` for every
 * address, once with `queryStringQuery` for every address followed by `?` or `#`
 * (#2030, #1977). One row per document; "more than `limit`" is proven by either
 * answer, or by the two joined. `suffixable` are the addresses the second
 * question is asked for, all of them unless a caller says otherwise.
 *
 * @returns {Promise<{ rows: object[], more: boolean }>}
 */
export async function queryEachSpellingUpTo(
  store,
  container,
  { exactQuery, queryStringQuery, suffixable },
  addresses,
  limit
) {
  const exact = await queryEachAddressUpTo(store, container, exactQuery, addresses, limit);
  const withQuery = await queryEachAddressUpTo(
    store,
    container,
    queryStringQuery,
    withQueryStringStart(suffixable || addresses),
    limit
  );
  const byId = new Map();
  for (const row of [...exact.rows, ...withQuery.rows]) {
    if (row?.id !== undefined && !byId.has(row.id)) byId.set(row.id, row);
  }
  const rows = [...byId.values()];
  return { rows: rows.slice(0, limit), more: exact.more || withQuery.more || rows.length > limit };
}
