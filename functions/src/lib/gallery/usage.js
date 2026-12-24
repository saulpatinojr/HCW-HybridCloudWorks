/**
 * Per-image usage & storage health probe (GET /api/cms/images/{id}/usage).
 */
import { SQL_NOT_SOFT_DELETED } from '../public-read-rules.js';
import {
  COMPARE,
  IMAGE_HISTORY_CLAUSE,
  IMAGE_HISTORY_ON_ANY_HOST_CLAUSE,
  IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE,
  SHOWN_IMAGE_CLAUSE,
  SHOWN_IMAGE_ON_ANY_HOST_CLAUSE,
  SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE,
} from './cover-field.js';
import { OLDER_RECORD_USE } from './legacy-blogs.js';
import { articlesNamingInText, olderRecordNamesFile } from './page-text.js';
import { otherRecordUses, storesNamingFile } from './picked-image-stores.js';
import {
  anyDocumentNames,
  describeFile,
  queryEachSpellingUpTo,
  withQueryStringStart,
} from './file-addresses.js';
import { dateValue } from './filters.js';
import {
  CONTENT_USAGE_PROJECTION,
  buildContentUsageIndex,
  normalizeGalleryRow,
  usesOfFile,
} from './listing.js';
import { GALLERY_COLLECTIONS, json, refuse } from './shared.js';
import { parseStorageRef } from './storage-ref.js';

/**
 * The pages a person would call "using" the image: every page that names it
 * and is not in the trash. "Not in the trash" is the site's shared rule
 * (public-read-rules.js): a page is in the trash when EITHER marker is set,
 * `softDeletedAt` or `softDeleteExpiresAt`.
 */
const USAGE_WHERE = `WHERE ${SQL_NOT_SOFT_DELETED} AND (${SHOWN_IMAGE_CLAUSE})`;

/** How many pages the "used by" list shows (per address asked for). */
export const USAGE_LIST_LIMIT = 100;

/** Live pages naming `@u`, for the "used by" list (capped for display). */
export const USAGE_QUERY = `SELECT TOP ${USAGE_LIST_LIMIT + 1} ${CONTENT_USAGE_PROJECTION} FROM c ${USAGE_WHERE}`;

/**
 * The same, for a page that names the file with a query string or a
 * fragment after the address (`?v=2`, `#x`): `@u` is an address followed by
 * `?` or `#` (#2030, #1977).
 */
const USAGE_WITH_QUERY_STRING_WHERE = `WHERE ${SQL_NOT_SOFT_DELETED} AND (${SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE})`;
export const USAGE_QUERY_STRING_QUERY = `SELECT TOP ${USAGE_LIST_LIMIT + 1} ${CONTENT_USAGE_PROJECTION} FROM c ${USAGE_WITH_QUERY_STRING_WHERE}`;

/**
 * The most pages one "which pages name this file?" question reads (#2030).
 * A delete that would have to change more refuses instead (gallery-images.js);
 * a replace moves them a batch at a time and asks again until none is left
 * (replace-finish.js). "Too many to list" is never read as "unused": the
 * question "may the file be deleted?" is a separate one-row check
 * (`FILE_STILL_NAMED_QUERY`).
 */
export const REFERENCE_LIMIT = 500;

/**
 * Live pages naming `@u`, up to `REFERENCE_LIMIT`: the pages a delete is
 * refused for (409) and, once confirmed, the pages the image is taken off.
 * Pages in the trash are not listed and are not changed.
 */
export const ALL_REFERENCES_QUERY = `SELECT TOP ${REFERENCE_LIMIT + 1} ${CONTENT_USAGE_PROJECTION} FROM c ${USAGE_WHERE}`;

/** `ALL_REFERENCES_QUERY` for an address followed by a query string (#2030). */
export const ALL_REFERENCES_QUERY_STRING_QUERY = `SELECT TOP ${REFERENCE_LIMIT + 1} ${CONTENT_USAGE_PROJECTION} FROM c ${USAGE_WITH_QUERY_STRING_WHERE}`;

/**
 * Every page that names `@u` at all, for replace-in-place (replace-commit.js)
 * to move over. Wider than the usage queries on purpose: it also reads pages
 * in the trash (one can be restored, and must then show a file that exists)
 * and each slot's history of earlier images (a page can go back to one).
 * It reads `REFERENCE_LIMIT` pages at a time: a moved page no longer names
 * the old file, so asking again finds the next ones (replace-finish.js).
 */
const NAMED_ANYWHERE = `${SHOWN_IMAGE_CLAUSE} OR ${IMAGE_HISTORY_CLAUSE}`;
/** `NAMED_ANYWHERE` for an address followed by `?`: the shown images and a slot's history (#2094 review). */
const NAMED_ANYWHERE_WITH_QUERY_STRING = `${SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE} OR ${IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE}`;
export const REPLACE_REFERENCES_QUERY = `SELECT TOP ${REFERENCE_LIMIT} c.id FROM c WHERE ${NAMED_ANYWHERE}`;

/**
 * The replace's question for a page that shows the file with a query string
 * after the address (`?v=2`): `@u` is an address followed by `?`, the same
 * matching the usage and delete questions use (#2094 review). Trash
 * included, like the exact question, and a slot's history is read too.
 */
export const REPLACE_REFERENCES_QUERY_STRING_QUERY = `SELECT TOP ${REFERENCE_LIMIT} c.id FROM c WHERE ${NAMED_ANYWHERE_WITH_QUERY_STRING}`;

/** Both replace questions, as `queryEachSpellingUpTo` takes them. */
export const REPLACE_REFERENCES_QUERIES = Object.freeze({
  exactQuery: REPLACE_REFERENCES_QUERY,
  queryStringQuery: REPLACE_REFERENCES_QUERY_STRING_QUERY,
});

/**
 * "May this file be deleted?" as far as pages go: one row is enough. The
 * same wide reading as the replace query, trash included, so a page that can
 * be restored keeps the file it shows. It also reads the default picture a
 * blog source copied onto an article it brought in (`blogFallbackImageUrl`,
 * rss/feeds.js): that becomes the article's cover when it is published
 * without one, so the file is kept for it (#2077). The blog image defaults
 * write it as a whole address on the API's host, so the site's media route
 * is also matched as its ending (#2079 review). A replace does not move that
 * field, so it is not in the replace query.
 *
 * A whole address on ANY host whose path is the file's media route is a use
 * too (cover-field.js `COMPARE.onAnyHost`): the gallery list counts it
 * (storage-ref.js reads the media route on any host), so the file is kept
 * for it, whatever the host (#1977).
 */
export const FILE_STILL_NAMED_QUERY =
  `SELECT TOP 1 c.id FROM c WHERE ${NAMED_ANYWHERE} OR c.blogFallbackImageUrl = @u OR (STARTSWITH(@u, '/') AND ENDSWITH(c.blogFallbackImageUrl, @u)) OR ` +
  `${SHOWN_IMAGE_ON_ANY_HOST_CLAUSE} OR ${IMAGE_HISTORY_ON_ANY_HOST_CLAUSE}`;

/**
 * The same one-row question for a page whose shown image, or the blog
 * source's default picture copied onto it (`blogFallbackImageUrl`), names the
 * file with a query string or a fragment after the address (`?v=2`, `#x`):
 * `@u` is an address followed by `?` or `#`. Trash included, like the
 * question above (#2030). A site path is also matched as the path of a whole
 * address on any host, as the question above matches it as the ending
 * (#2094 review, #1977).
 */
export const FILE_STILL_NAMED_QUERY_STRING_QUERY = `SELECT TOP 1 c.id FROM c WHERE ${NAMED_ANYWHERE_WITH_QUERY_STRING} OR ${COMPARE.queryString('c.blogFallbackImageUrl')}`;

/**
 * Whether any page, in the trash or not, still names the file by any of its
 * addresses (file-addresses.js lists them), exactly or with a query string
 * after the address. Fails closed: a read that cannot be made or throws
 * answers "yes", so the caller keeps the file.
 *
 * @param {{ queryDocs: Function }} store
 * @param {string[]} addresses
 */
export async function pageStillNamesFile(store, addresses) {
  if (await anyDocumentNames(store, 'content', FILE_STILL_NAMED_QUERY, addresses)) return true;
  return anyDocumentNames(store, 'content', FILE_STILL_NAMED_QUERY_STRING_QUERY, withQueryStringStart(addresses));
}

/**
 * Live pages naming the file by any of its addresses, exactly or with a query
 * string after one, up to `limit` (#2030): the queries of the "used by" list
 * or of the delete's list of pages.
 */
export function livePagesNaming(store, addresses, { forDelete = false } = {}) {
  const queries = forDelete
    ? { exactQuery: ALL_REFERENCES_QUERY, queryStringQuery: ALL_REFERENCES_QUERY_STRING_QUERY }
    : { exactQuery: USAGE_QUERY, queryStringQuery: USAGE_QUERY_STRING_QUERY };
  const limit = forDelete ? REFERENCE_LIMIT : USAGE_LIST_LIMIT;
  return queryEachSpellingUpTo(store, 'content', queries, addresses, limit);
}

/** Other rows generated for the same content and slot. */
const VARIANTS_QUERY =
  'SELECT TOP 50 c.id, c.imageUrl, c.title, c.createdAt, c.promptSet, c.promptName, c.approvalStatus, c.softDeletedAt, c.archivedAt FROM c WHERE c.contentId = @cid AND c.slot = @slot AND c.id != @id';

function usageRefusal(id, collection) {
  if (!id) return refuse(400, 'id required');
  if (!GALLERY_COLLECTIONS.includes(collection)) return refuse(400, 'Invalid collection');
  return null;
}

/**
 * Whether the image's file is in storage. `missing` is said only when
 * storage answered that the file is not there. When storage could not be
 * asked (an outage, a timeout, a refused sign-in) the answer is `unknown`:
 * the admin screen then shows no status and leaves Edit / Crop enabled.
 */
async function probeStorageHealth(storage, item) {
  if (typeof storage?.headBlobForDelivery !== 'function') return null;
  const ref = parseStorageRef(item.storagePath) || parseStorageRef(item.imageUrl);
  if (!ref) return { status: 'external', bytes: null, contentType: null };
  let head;
  try {
    head = await storage.headBlobForDelivery(ref.container, ref.blobName);
  } catch {
    return { status: 'unknown', bytes: null, contentType: null };
  }
  return head
    ? { status: 'healthy', bytes: head.contentLength ?? null, contentType: head.contentType ?? null }
    : { status: 'missing', bytes: null, contentType: null };
}

/**
 * GET /api/cms/images/{id}/usage?collection= — the content documents
 * using this image (by URL match on every image field), its storage health,
 * and its sibling variants (other rows for the same content and slot).
 */
export async function getImageUsageRoute(deps, { request }) {
  const { store, storage } = deps;
  const id = String(request.params.id || '').trim();
  const collection = String(request.query.get('collection') || 'generated_content_images');
  const refused = usageRefusal(id, collection);
  if (refused) return json(refused.status, { error: refused.error });
  const row = await store.readDoc(collection, id, id);
  if (!row) return json(404, { error: `${collection}/${id} not found` });
  const item = normalizeGalleryRow(row, collection);
  // The file under every address it goes by, so a page that names it another
  // way is listed too (file-addresses.js).
  const file = describeFile(item, storage);
  const usedBy = await livePagesNaming(store, file.addresses);
  const usage = usesOfFile(buildContentUsageIndex(usedBy.rows), file.matches);
  // An older record that names the file is listed too, by no name of its
  // own, so the dialog warns before a delete (legacy-blogs.js).
  if (await olderRecordNamesFile(store, file)) usage.push(OLDER_RECORD_USE);
  // So is a newsletter, book, certification, talk or setting that stored the
  // picture from a Pick button (picked-image-stores.js), one entry per kind.
  usage.push(...otherRecordUses(await storesNamingFile(store, file.addresses)));
  // And an article that has the picture in its text (page-text.js).
  usage.push(...(await articlesNamingInText(store, file)));
  const variants =
    item.contentId && item.slot
      ? await store.queryDocs('generated_content_images', VARIANTS_QUERY, [
          { name: '@cid', value: item.contentId },
          { name: '@slot', value: item.slot },
          { name: '@id', value: id },
        ])
      : [];
  const storageHealth = await probeStorageHealth(storage, item);

  return json(200, {
    success: true,
    id,
    imageUrl: item.imageUrl,
    usedBy: usage,
    usageCount: new Set(usage.map((u) => u.id)).size,
    // The list was cut: the image is on more pages than it names.
    ...(usedBy.more ? { usageMoreThan: USAGE_LIST_LIMIT } : {}),
    ...(storageHealth ? { storageHealth } : {}),
    variants: (variants || []).sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt)),
  });
}
