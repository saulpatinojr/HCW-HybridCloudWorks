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
import { fileAddressesOf, siteOriginsFrom, storagePathsOf } from '../gallery/file-addresses.js';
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

/** Add every blob name in `container` that one string can name. */
function addNamesOfString(names, container, value) {
  const text = value.trim();
  if (!text) return;
  names.add(text);
  if (text.startsWith(`${container}/`)) names.add(text.slice(container.length + 1));
  const ref = parseStorageRef(text);
  if (ref && ref.container === container) names.add(ref.blobName);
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

/** A gallery row naming the file by its address or its storage path; fails closed. */
const GALLERY_ROW_QUERY =
  'SELECT TOP 1 c.id FROM c WHERE ARRAY_CONTAINS(@urls, c.imageUrl) OR ARRAY_CONTAINS(@paths, c.storagePath)';

async function galleryRowNames(store, addresses, paths) {
  for (const collection of GALLERY_COLLECTIONS) {
    try {
      const rows = await store.queryDocs(collection, GALLERY_ROW_QUERY, [
        { name: '@urls', value: addresses },
        { name: '@paths', value: paths },
      ]);
      if (Array.isArray(rows) && rows.length > 0) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/**
 * Whether anything outside the file's own container names it: a page, an
 * older record, a gallery row or a record a Pick button writes to. Each
 * check fails closed, so "yes" also means "could not tell".
 */
export async function namedElsewhere(d, container, name) {
  const file = { storagePath: `${container}/${name}` };
  const addresses = fileAddressesOf(file, {
    blobUrlFor: d.storage.getBlobUrl,
    siteOrigins: siteOriginsFrom(d.env),
  });
  if (await pageStillNamesFile(d.store, addresses)) return true;
  if (await olderRecordUsesImage(d.store, addresses)) return true;
  if ((await storesNamingFile(d.store, addresses)).length > 0) return true;
  return galleryRowNames(d.store, addresses, storagePathsOf(file));
}

