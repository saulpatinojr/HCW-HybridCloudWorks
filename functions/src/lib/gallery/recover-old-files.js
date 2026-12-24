/**
 * POST /api/cms/images/recover — "Bring back old pictures".
 *
 * Finds the pictures that gallery rows and public pages still name in the
 * old Google storage, and makes the public copy legacy-storage.js says each
 * one is served from. Owner-approved 2026-12-24.
 *
 * Only copies: no record is written, nothing is deleted, and an existing
 * file is never overwritten, so it can be run again at any time. A picture
 * in the gallery's trash is left out, and so is an article's history of
 * pictures it no longer shows, because a copy is public.
 *
 * One request handles one batch. The caller sends back `next` until it is
 * null. The list is worked out anew each time and ordered by file, so a row
 * added or removed between two requests cannot make a batch skip another.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { SQL_NOT_SOFT_DELETED, SQL_PUBLIC_DOCUMENT } from '../public-read-rules.js';
import { errorFacts } from '../http/error-response.js';
import { OLD_BUCKET, legacyAddress, legacyFile } from './legacy-storage.js';
import { GALLERY_COLLECTIONS, json } from './shared.js';
import { MAX_TRANSFORM_BYTES } from './transform.js';

/** Files handled by one request: few enough for a slow read of each to fit in one. */
export const RECOVER_BATCH = 10;

export const OLD_ROWS_QUERY =
  "SELECT c.id, c.title, c.articleTitle, c.imageUrl FROM c WHERE CONTAINS(c.imageUrl, '.googleapis.com/') " +
  `AND ${SQL_NOT_SOFT_DELETED}`;
/** Whole documents: a page can name a picture in its text, inside a module. */
export const PUBLIC_PAGES_QUERY = `SELECT * FROM c WHERE ${SQL_PUBLIC_DOCUMENT}`;
const PAGE_CONTAINERS = Object.freeze(['content', 'blogs']);

const OLD_ADDRESS = /https?:\/\/(?:firebasestorage|storage)\.googleapis\.com\/[^\s"'<>\\)]+/gi;
/** The pictures a page showed before, kept for the editor; the public page does not name them. */
const withoutHistory = (key, value) => (key === 'aiImageHistory' ? undefined : value);

/** Every address on the old storage that a page's document names. */
export const oldAddressesIn = (doc) => JSON.stringify(doc, withoutHistory).match(OLD_ADDRESS) || [];

/** The pictures to look at: one entry per file, in the order of its key. */
async function oldPictures(store) {
  const found = new Map();
  const add = (url, title) => {
    const address = legacyAddress(url);
    if (address?.bucket !== OLD_BUCKET || !address.path) return;
    if (!found.has(address.path)) {
      found.set(address.path, { key: address.path, title, file: legacyFile(address.path) });
    }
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
  return [...found.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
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

const isSameFile = ({ source, target }) =>
  source.container === target.container && source.blobName === target.blobName;

/** Make one picture's public copy: 'there', 'copied', 'missing' or 'refused'. */
async function recoverOne(storage, file) {
  if (!file) return 'missing';
  if (await storage.headBlobForDelivery(file.target.container, file.target.blobName)) return 'there';
  return isSameFile(file) ? 'missing' : copyFile(storage, file);
}

/** `recoverOne`, with a storage error reported for that picture alone. */
async function outcomeOf(storage, picture, context) {
  try {
    return await recoverOne(storage, picture.file);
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
  for (const picture of batch) {
    titles[await outcomeOf(storage, picture, context)].push(picture.title);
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
