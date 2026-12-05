/**
 * mirror-image-names.js — which files the image mirror wrote, and which of
 * them a record still names, for `cleanupUnusedMirrorImages`
 * (mirror-image-cleanup.js, #1977). Split out so each file stays small.
 *
 * Every answer here leans towards keeping a file: a name is collected from
 * any string anywhere in a record, and a check that cannot be made counts as
 * "named".
 */
import { MIRRORS, SOURCE_HASH_LENGTH } from '../triggers/image-mirror.js';
import { parseStorageRef } from '../gallery/storage-ref.js';
import { fileAddressesOf, siteOriginsFrom, storagePathsOf, withQueryStringStart } from '../gallery/file-addresses.js';
import { COMPARE } from '../gallery/cover-field.js';
import { pageStillNamesFile } from '../gallery/usage.js';
import { olderRecordUsesImage } from '../gallery/legacy-blogs.js';
import { storesNamingFile } from '../gallery/picked-image-stores.js';
import { GALLERY_COLLECTIONS } from '../gallery/shared.js';

/** The containers the clean-up sweeps: the mirror's, less certifications (cert-image-cleanup.js). */
export const SWEPT_CONTAINERS = Object.freeze(['speakerevents', 'blogs']);

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The mirror's own file name in one container: `{id}/images/<name>.<ext>`
 * (the fixed name used before #1977) or `{id}/images/<name>-<hash>.<ext>`.
 * The id is one path segment; nothing else in the container matches.
 */
export function mirrorNamePattern(container) {
  const name = escapeRegex(MIRRORS[container].blobName);
  return new RegExp(`^[^/]+/images/${name}(?:-[0-9a-f]{${SOURCE_HASH_LENGTH}})?\\.[a-z0-9]+$`);
}

/** Whether a blob in `container`, one this job sweeps, is one the image mirror wrote. */
export function isMirrorBlobName(container, name) {
  return SWEPT_CONTAINERS.includes(container) && mirrorNamePattern(container).test(String(name || ''));
}

/**
 * The mirror's file name wherever it sits inside a longer text (a page's
 * body, an HTML snippet, a list of links in one string), found anywhere and
 * as often as it appears. The id is the path segment just before `/images/`.
 * A match can be wider than the real name (it then keeps nothing more), but
 * every real name in the text is matched.
 */
function embeddedMirrorNames(container) {
  const name = escapeRegex(MIRRORS[container].blobName);
  return new RegExp(`[^/\\s"'<>()?#]+/images/${name}(?:-[0-9a-f]{${SOURCE_HASH_LENGTH}})?\\.[a-z0-9]+`, 'g');
}

/** Add every blob name in `container` that one string can name, whole or inside a longer text. */
function addNamesOfString(names, container, value) {
  const text = value.trim();
  if (!text) return;
  names.add(text);
  if (text.startsWith(`${container}/`)) names.add(text.slice(container.length + 1));
  const ref = parseStorageRef(text);
  if (ref && ref.container === container) names.add(ref.blobName);
  if (!SWEPT_CONTAINERS.includes(container) || !text.includes('/images/')) return;
  for (const match of text.matchAll(embeddedMirrorNames(container))) names.add(match[0]);
}

/**
 * Every blob name in `container` any of `docs` names, read from every string
 * anywhere in each document, at any depth. Wider than any field list on
 * purpose: the caller deletes what is not in this set.
 */
export function collectNamedBlobs(container, docs) {
  const names = new Set();
  const stack = [...(Array.isArray(docs) ? docs : [])];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === 'string') addNamesOfString(names, container, value);
    else if (Array.isArray(value)) stack.push(...value);
    else if (value && typeof value === 'object') stack.push(...Object.values(value));
  }
  return names;
}

/** A gallery row naming the file by its address or its storage path, exactly. */
export const GALLERY_ROW_QUERY =
  'SELECT TOP 1 c.id FROM c WHERE ARRAY_CONTAINS(@urls, c.imageUrl) OR ARRAY_CONTAINS(@paths, c.storagePath)';

/**
 * The same question for a row that names the file with a query string or a
 * fragment after it (`…/a.png?v=2`, `…/a.png#x`): `@u` is one address or
 * storage path followed by `?` or `#`, compared as the other "may the file
 * be deleted?" questions compare it (cover-field.js `COMPARE.queryString`).
 */
export const GALLERY_ROW_QUERY_STRING_QUERY = `SELECT TOP 1 c.id FROM c WHERE ${COMPARE.queryString('c.imageUrl')} OR ${COMPARE.queryString('c.storagePath')}`;

/**
 * A row naming the file by a site path (`/api/public/media/…`) as the whole
 * path of an address on any host, the shape the gallery list counts as a use
 * whatever the host (`COMPARE.onAnyHost`, #1977).
 */
export const GALLERY_ROW_ANY_HOST_QUERY = `SELECT TOP 1 c.id FROM c WHERE ${COMPARE.onAnyHost('c.imageUrl')}`;

/** Whether one query finds a row; a failed or odd read answers "yes" (fails closed). */
async function anyRow(store, collection, query, parameters) {
  try {
    const rows = await store.queryDocs(collection, query, parameters);
    return !Array.isArray(rows) || rows.length > 0;
  } catch {
    return true;
  }
}

/** Whether a gallery row names the file, exactly or with a suffix; fails closed. */
export async function galleryRowNames(store, addresses, paths) {
  const suffixed = withQueryStringStart([...addresses, ...paths]);
  for (const collection of GALLERY_COLLECTIONS) {
    const exact = [
      { name: '@urls', value: addresses },
      { name: '@paths', value: paths },
    ];
    if (await anyRow(store, collection, GALLERY_ROW_QUERY, exact)) return true;
    for (const path of addresses.filter((address) => address.startsWith('/'))) {
      if (await anyRow(store, collection, GALLERY_ROW_ANY_HOST_QUERY, [{ name: '@u', value: path }])) return true;
    }
    for (const start of suffixed) {
      if (await anyRow(store, collection, GALLERY_ROW_QUERY_STRING_QUERY, [{ name: '@u', value: start }])) return true;
    }
  }
  return false;
}

/**
 * The path a storage address has on ANY storage account,
 * `/{container}/{name}`, as written and as `new URL` encodes it.
 * storage-ref.js reads every `*.blob.core.windows.net` address as the same
 * file, so the gallery counts such an address as a use whatever the account.
 * A site path (it starts with `/`) is asked as the whole path of an address
 * on any host by the any-host questions (`COMPARE.onAnyHost`, and with a
 * `?` or `#` after it by `COMPARE.queryString`), so another account's address
 * keeps the file too. Any other host with the same path keeps it as well,
 * which only keeps more (#1977 review).
 */
export function storageAccountPathsOf(container, name) {
  const path = `/${container}/${name}`;
  let encoded = path;
  try {
    encoded = new URL(path, 'https://account.invalid').pathname;
  } catch {
    // keep the path as written
  }
  return [...new Set([path, encoded])];
}

/**
 * Whether anything outside the file's own container names it: a page, an
 * older record, a gallery row or a record a Pick button writes to. Each
 * check fails closed, so "yes" also means "could not tell".
 */
export async function namedElsewhere(d, container, name) {
  const file = { storagePath: `${container}/${name}` };
  const addresses = [
    ...fileAddressesOf(file, {
      blobUrlFor: d.storage.getBlobUrl,
      siteOrigins: siteOriginsFrom(d.env),
    }),
    ...storageAccountPathsOf(container, name),
  ];
  if (await pageStillNamesFile(d.store, addresses)) return true;
  if (await olderRecordUsesImage(d.store, addresses)) return true;
  if ((await storesNamingFile(d.store, addresses)).length > 0) return true;
  return galleryRowNames(d.store, addresses, storagePathsOf(file));
}

