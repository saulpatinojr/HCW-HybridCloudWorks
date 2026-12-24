/**
 * POST /api/cms/images/recover — "Bring back old pictures".
 *
 * Finds the pictures that gallery rows and public pages still name in the
 * old Google storage, and makes the public copy legacy-storage.js says each
 * one is served from. Owner-approved 2026-12-24.
 *
 * Only copies: no record is written, nothing is deleted, and an existing
 * file is never overwritten, so it can be run again at any time. A picture
 * in the gallery's trash is left out. Of a page, only what the public site
 * is sent is read, by the same rules (`isPublicDocument` and its fields), so
 * a picture named in a review note or a draft stays private.
 *
 * One request handles one batch. The caller sends back `next` until it is
 * null. The list is worked out anew each time and ordered by file, so a row
 * added or removed between two requests cannot make a batch skip another.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import {
  CONTENT_DETAIL_PROJECTION,
  PUBLIC_CONTENT_DETAIL_FIELDS,
  SQL_NOT_SOFT_DELETED,
  SQL_PUBLIC_DOCUMENT,
  isPublicDocument,
  projectFields,
} from '../public-read-rules.js';
import { errorFacts } from '../http/error-response.js';
import { OLD_BUCKET, legacyAddress, legacyFile } from './legacy-storage.js';
import { GALLERY_COLLECTIONS, json } from './shared.js';
import { MAX_TRANSFORM_BYTES } from './transform.js';

/** Files handled by one request, and how many of them at the same time. */
export const RECOVER_BATCH = 20;
const AT_ONCE = 5;

export const OLD_ROWS_QUERY =
  "SELECT c.id, c.title, c.articleTitle, c.imageUrl FROM c WHERE CONTAINS(c.imageUrl, '.googleapis.com/') " +
  `AND ${SQL_NOT_SOFT_DELETED}`;
export const PUBLIC_PAGES_QUERY = `SELECT ${CONTENT_DETAIL_PROJECTION} FROM c WHERE ${SQL_PUBLIC_DOCUMENT}`;
const PAGE_CONTAINERS = Object.freeze(['content', 'blogs']);

// A name may hold brackets, in pairs: `photo (1).png`. One without its pair
// belongs to the text around the address, as in Markdown's `![](address)`.
const OLD_ADDRESS =
  /https?:\/\/(?:firebasestorage|storage)\.googleapis\.com\/(?:[^\s"'<>\\()]|\([^\s"'<>\\()]*\))+/gi;

/** Every address on the old storage that the public site is sent for a page: none unless it is public. */
export function oldAddressesIn(doc) {
  if (!isPublicDocument(doc)) return [];
  return JSON.stringify(projectFields(doc, PUBLIC_CONTENT_DETAIL_FIELDS)).match(OLD_ADDRESS) || [];
}

const nameOf = ({ container, blobName }) => `${container}/${blobName}`;
const isSameFile = ({ source, target }) => nameOf(source) === nameOf(target);

/**
 * Two files whose names differ only in a replaced character would share one
 * copy. The one whose name needs no replacing keeps it, else the first; the
 * others are marked, so no picture is shown in place of another.
 */
function markClashes(pictures) {
  const owners = new Map();
  for (const picture of pictures.filter(({ file }) => file)) {
    const name = nameOf(picture.file.target);
    const keepsName = picture.file.source.blobName === picture.file.target.blobName;
    if (keepsName || !owners.has(name)) owners.set(name, picture);
  }
  return pictures.map((picture) => ({
    ...picture,
    clash: Boolean(picture.file) && owners.get(nameOf(picture.file.target)) !== picture,
  }));
}

/** The pictures to look at: one entry per file, in the order of its key. */
async function oldPictures(store) {
  const found = new Map();
  const add = (url, title) => {
    const address = legacyAddress(url);
    if (address?.bucket !== OLD_BUCKET || !address.path || found.has(address.path)) return;
    found.set(address.path, { key: address.path, title, file: legacyFile(address.path) });
  };
  for (const collection of GALLERY_COLLECTIONS) {
    for (const row of await store.queryDocs(collection, OLD_ROWS_QUERY, [])) {
      add(row.imageUrl, String(row.title || row.articleTitle || row.id));
    }
  }
  for (const container of PAGE_CONTAINERS) {
    for (const doc of await store.queryDocs(container, PUBLIC_PAGES_QUERY, [])) {
      for (const url of oldAddressesIn(doc)) add(url, String(doc.Title || doc.title || doc.id));
    }
  }
  return markClashes([...found.values()].sort((a, b) => (a.key < b.key ? -1 : 1)));
}

/** The first bytes of each kind of picture the site stores: `[type, text, where it starts]`. */
const PICTURE_STARTS = Object.freeze([
  ['image/png', '\x89PNG\r\n\x1a\n', 0],
  ['image/jpeg', '\xff\xd8\xff', 0],
  ['image/gif', 'GIF8', 0],
  ['image/webp', 'WEBP', 8],
  ['image/avif', 'ftypavif', 4],
]);

/**
 * The type of a picture, read from its first bytes: the stored type came
 * from an upload. Null for anything else, an SVG included, because an SVG
 * can carry a script.
 */
export function pictureType(bytes) {
  const head = bytes.toString('latin1', 0, 16);
  return PICTURE_STARTS.find(([, text, at]) => head.startsWith(text, at))?.[0] ?? null;
}

/** Copy a file the move left in private storage: 'copied', 'there', 'missing' or 'refused'. */
async function copyFile(storage, { source, target }) {
  const facts = await storage.headBlobForDelivery(source.container, source.blobName);
  if (!facts) return 'missing';
  if (facts.contentLength > MAX_TRANSFORM_BYTES) return 'refused';
  const blob = await storage.readBlobForDelivery(source.container, source.blobName);
  const type = blob && pictureType(blob.body);
  if (!type) return 'refused';
  try {
    await storage.uploadBlob(target.container, target.blobName, blob.body, type, {
      overwrite: false,
    });
    return 'copied';
  } catch (error) {
    // Another run made the copy in the meantime.
    if (isLostWriteRace(error)) return 'there';
    throw error;
  }
}

/** Make one picture's public copy: 'there', 'copied', 'missing' or 'refused'. */
async function recoverOne(storage, { file, clash }) {
  if (!file) return 'missing';
  if (clash) return 'refused';
  if (await storage.headBlobForDelivery(file.target.container, file.target.blobName)) return 'there';
  return isSameFile(file) ? 'missing' : copyFile(storage, file);
}

/** `recoverOne`, with a storage error reported for that picture alone. */
async function outcomeOf(storage, picture, context) {
  try {
    return await recoverOne(storage, picture);
  } catch (error) {
    context.warn?.('recoverOldPictures: one file failed:', errorFacts(error));
    return 'failed';
  }
}

export async function recoverOldPicturesRoute({ store, storage }, { request, context }) {
  const body = (await request.json().catch(() => null)) || {};
  const after = typeof body.after === 'string' ? body.after : '';

  const pictures = await oldPictures(store);
  const left = pictures.filter((picture) => picture.key > after);
  const batch = left.slice(0, RECOVER_BATCH);
  const titles = { there: [], copied: [], missing: [], refused: [], failed: [] };
  for (let from = 0; from < batch.length; from += AT_ONCE) {
    const group = batch.slice(from, from + AT_ONCE);
    const outcomes = await Promise.all(group.map((picture) => outcomeOf(storage, picture, context)));
    outcomes.forEach((outcome, index) => titles[outcome].push(group[index].title));
  }

  context.log?.(
    `[recoverOldPictures] ${batch.length} looked at: ${titles.copied.length} copied, ` +
      `${titles.there.length} already there, ${titles.missing.length} not found, ` +
      `${titles.refused.length + titles.failed.length} not copied`
  );
  return json(200, {
    success: true,
    total: pictures.length,
    looked: pictures.length - left.length + batch.length,
    next: left.length > batch.length ? batch.at(-1).key : null,
    copied: titles.copied.length,
    alreadyThere: titles.there.length,
    notFound: titles.missing,
    notCopied: [...titles.refused, ...titles.failed],
  });
}
