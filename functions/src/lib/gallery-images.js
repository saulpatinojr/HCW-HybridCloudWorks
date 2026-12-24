/**
 * Gallery image-record RPCs — saveContentImageOrder,
 * updateGalleryImageMetadata, createManualGalleryImageRecord,
 * deleteCuratedGeneratedImage, deleteContentGeneratedImage,
 * deleteRejectedContent — plus, since ADR 0033 (Creative slice), the media
 * library the Image Gallery page is: `buildGalleryListing` (search, filters,
 * sort, pagination, usage and duplicate detection over both image
 * containers), bulk edits, persisted folders (admin_config/gallery_folders),
 * import-from-URL, and per-image usage.
 *
 * Ported from Site-Main cms-functions.js (:2376-2440, :4967-5330, :7095-7250).
 *
 * The pure parts live in ./gallery/ (PR #841), each re-exported from here so
 * the callers and tests that import them from this path still do:
 *   storage-ref.js  URL or path → the Azure blob it names (and why the
 *                   legacy Google branches stay, #518)
 *   metadata.js     the metadata request and the patch it produces (the
 *                   missing `slot` default is deliberate — see there)
 *   listing.js      the one row shape, usage index, duplicates, listing
 *   bulk.js         bulk edits against each item's own document
 *   import.js       import-from-URL
 *   filters.js, measure.js  the listing filters and the byte readers
 * What stays here is what touches the store and the blobs: the folder list,
 * the row delete, and the routes.
 *
 * A BLOB IS DELETED ONLY WHEN NO OTHER ROW POINTS AT IT. Before the stamped
 * paths, every regeneration of a slot wrote the same blob, so deleting an old
 * history row deleted the CURRENT cover's bytes. The delete now checks both
 * containers for another row with the same URL and leaves the blob when one
 * exists (`storageDeleted: false, sharedWith: n`).
 */
import { randomUUID } from 'node:crypto';
import { fetchImage as defaultFetchImage } from './triggers/fetch-image.js';
import { measureImage, sha256Hex } from './gallery/measure.js';
import { GALLERY_MAX_LIMIT, parseGalleryListParams } from './gallery/filters.js';
import {
  GALLERY_COLLECTIONS,
  REPLACEMENT_NOT_FINISHED,
  hasPendingReplace,
  refuse,
} from './gallery/shared.js';
import { recoverOldPicturesRoute } from './gallery/recover-old-files.js';
import { articlesNamingInText, olderRecordNamesFile, pageTextNamesFile } from './gallery/page-text.js';
import { parseStorageRef } from './gallery/storage-ref.js';
import { buildContentUsageIndex, usesOfFile } from './gallery/listing.js';
import { describeFile } from './gallery/file-addresses.js';
import {
  buildContentImageRemovalUpdates,
  patchContentWithEtag,
} from './gallery/propagate.js';
import {
  REFERENCE_LIMIT,
  REPLACE_REFERENCES_QUERIES,
  livePagesNaming,
  pageStillNamesFile,
} from './gallery/usage.js';
import {
  FILE_KEPT_FOR_OLDER_RECORD,
  OLDER_RECORD_USE,
} from './gallery/legacy-blogs.js';
import {
  FILE_KEPT_FOR_OTHER_RECORD,
  otherRecordUses,
  storesNamingFile,
} from './gallery/picked-image-stores.js';
import { inUseSentence } from './gallery/in-use-sentence.js';
import { errorResponse, errorFacts } from './http/error-response.js';
import { isSoftDeleted } from './public-read-rules.js';
import {
  saveContentImageOrderRoute,
  updateGalleryImageMetadataRoute,
  createManualGalleryImageRecordRoute,
  deleteCuratedGeneratedImageRoute,
  deleteContentGeneratedImageRoute,
  bulkGalleryImagesRoute,
  getGalleryFoldersRoute,
  putGalleryFoldersRoute,
  importGalleryImageRoute,
  getImageUsageRoute,
  transformGalleryImageRoute,
  replaceGalleryImageRoute,
  deleteRejectedContentRoute,
} from './gallery-image-routes.js';

export { measureImage, sha256Hex, parseGalleryListParams, GALLERY_MAX_LIMIT };
export { GALLERY_COLLECTIONS } from './gallery/shared.js';
export { KNOWN_STORAGE_CONTAINERS, parseStorageRef } from './gallery/storage-ref.js';
export { validateGalleryImageMetadataRequest, buildMetadataPatch } from './gallery/metadata.js';
export {
  sourceIdFor,
  GALLERY_SOURCES,
  normalizeGalleryRow,
  CONTENT_USAGE_PROJECTION,
  buildContentUsageIndex,
  markDuplicates,
  buildGalleryListing,
} from './gallery/listing.js';
export { BULK_ACTIONS, BULK_LIMIT, buildBulkPatch } from './gallery/bulk.js';
export {
  GALLERY_FOLDERS_CONFIG_ID,
  GALLERY_FOLDER_LIMIT,
  SEED_FOLDERS,
  cleanFolderList,
} from './gallery-image-routes.js';

/** admin_config document the gallery's folder list lives in (ADR 0033 §4). */
/**
 * Source :7160 — dotted paths; undefined = patchDoc deletion. Extended under
 * ADR 0033 to scrub every field a content document can point at an image
 * with: the AI slot map and history, the hero/cover trio, and the secondary
 * list. Before, deleting a gallery row left `heroImageUrl` pointing at a blob
 * that no longer existed.
 */
export { buildContentImageRemovalUpdates };

// ── store and blob operations the routes share ────────────────────────────

/**
 * The scaffold every route shares: the role guard, then the route body,
 * with any throw logged under `label` and answered as a 500 carrying
 * `message` (and the error's own message where the route always has). The
 * body answers everything else (PR #841).
 */
const guardedWith =
  (guard) =>
  (role, label, message, run, { withMessage = true } = {}) =>
  async (request, context) => {
    const auth = await guard.requireRole(request, role);
    if (auth.error) return auth.error;
    try {
      return await run({ request, context, auth, user: auth.user });
    } catch (error) {
      return errorResponse(context, message, error, 500, request);
    }
  };

/**
 * One question per gallery container: which other rows name this file? A row
 * names it when its `imageUrl` is any of the file's addresses or its
 * `storagePath` is the file's storage path, so two rows that spell one file
 * differently are still seen to share it (file-addresses.js).
 */
const OTHER_ROWS_QUERY =
  'SELECT TOP 10 c.id FROM c WHERE (ARRAY_CONTAINS(@urls, c.imageUrl) OR ARRAY_CONTAINS(@paths, c.storagePath)) AND c.id != @id';

/**
 * How many rows in either container, other than the row being deleted or
 * replaced, name the file. That row is `excludeId` in `excludeCollection`
 * only: an id is unique within one container, not across both, so a row with
 * the same id in the other container is another row and counts (#2076
 * review). Without `excludeCollection` no row is left out, so the row itself
 * counts and the file is kept (fails closed). A container query that errors
 * also returns 1, so callers retain the blob.
 */
async function otherRowsSharing(store, file, excludeId, excludeCollection) {
  if (file.addresses.length === 0 || typeof store.queryDocs !== 'function') return 0;
  let count = 0;
  for (const collection of GALLERY_COLLECTIONS) {
    const leaveOut = collection === excludeCollection ? excludeId || '' : '';
    try {
      const rows = await store.queryDocs(collection, OTHER_ROWS_QUERY, [
        { name: '@urls', value: file.addresses },
        { name: '@paths', value: file.storagePaths },
        { name: '@id', value: leaveOut },
      ]);
      count += (rows || []).length;
    } catch {
      return 1;
    }
  }
  return count;
}

async function deleteBlobFor(storage, { imageUrl, storagePath }, context) {
  const ref = parseStorageRef(storagePath) || parseStorageRef(imageUrl);
  if (!ref) return false;
  try {
    await storage.deleteBlob(ref.container, ref.blobName);
    return true;
  } catch (error) {
    context.warn?.('gallery blob delete failed:', ref.container, errorFacts(error));
    return false;
  }
}

/** Scrub every reference to `imageUrl` on a single content doc (with ETag check, failing closed). */
async function scrubOneContentDoc(store, { contentId, slot, file }) {
  if (!contentId || contentId === 'manual-upload') return false;
  // Decided on the page as just read, under its version: a page in the
  // trash (either marker) is left exactly as it is, whether it was listed as
  // a use a moment ago or is the page the image was made for. Its file is
  // then kept by removeFileIfUnused, because the page can be restored.
  return patchContentWithEtag(store, contentId, (contentData) =>
    isSoftDeleted(contentData)
      ? {}
      : buildContentImageRemovalUpdates(contentData, {
          slot,
          imageUrl: file.imageUrl,
          matches: file.matches,
        })
  );
}

/**
 * The live `content` documents that name the file, by any of its addresses,
 * up to `REFERENCE_LIMIT` for each; `more` says an answer was cut there.
 * Fails closed: a failed read throws.
 * @returns {Promise<{ rows: object[], more: boolean }>}
 */
async function findContentReferencing(store, file) {
  if (file.addresses.length === 0 || typeof store.queryDocs !== 'function') {
    return { rows: [], more: false };
  }
  return livePagesNaming(store, file.addresses, { forDelete: true });
}

const TOO_MANY_PAGES = `This image is shown on more than ${REFERENCE_LIMIT} pages, too many to take off in one go. Nothing was changed.`;

const FILE_KEPT_FOR_PAGE =
  'The file was kept because a page still uses it (the page may be in the trash).';

/**
 * The one place a gallery file is deleted from storage (a brand-new upload
 * being rolled back is the only exception). Every check is a fresh read made
 * here, at the moment of the delete, never an answer taken from earlier in
 * the request: a page can be saved with the image while the request runs.
 * The file is kept when
 *   - another gallery row shares it;
 *   - any page names it, in the trash or not (usage.js `pageStillNamesFile`:
 *     a page in the trash can be restored and must then show a file that
 *     exists);
 *   - a page has it anywhere in its text (page-text.js);
 *   - an older record names it (legacy-blogs.js);
 *   - a record another screen stored a picked gallery picture in names it
 *     (a newsletter, a book cover, a certification, a talk, a setting:
 *     picked-image-stores.js, #2077).
 * A read that fails keeps the file.
 * @returns {Promise<{ storageDeleted: boolean, sharedWith: number, kept: '' | 'page' | 'older-record' | 'other-record' }>}
 */
async function removeFileIfUnused({ store, storage }, { imageUrl, storagePath, excludeId, excludeCollection }, context) {
  // Every address the file goes by: something that names it another way
  // from this row is still using it (file-addresses.js).
  const file = describeFile({ imageUrl, storagePath }, storage);
  const sharedWith = await otherRowsSharing(store, file, excludeId, excludeCollection);
  if (sharedWith > 0) return { storageDeleted: false, sharedWith, kept: '' };
  const onPage =
    (await pageStillNamesFile(store, file.addresses)) || (await pageTextNamesFile(store, file));
  if (onPage) {
    return { storageDeleted: false, sharedWith, kept: 'page' };
  }
  if (await olderRecordNamesFile(store, file)) {
    return { storageDeleted: false, sharedWith, kept: 'older-record' };
  }
  if ((await storesNamingFile(store, file.addresses)).length > 0) {
    return { storageDeleted: false, sharedWith, kept: 'other-record' };
  }
  const storageDeleted = await deleteBlobFor(storage, { imageUrl, storagePath }, context);
  return { storageDeleted, sharedWith, kept: '' };
}

/** The fields that say why a deleted row's file was kept, when it was. */
function keptFields(removed) {
  if (removed.kept === 'page') return { keptForPage: true, storageNote: FILE_KEPT_FOR_PAGE };
  if (removed.kept === 'older-record') {
    return { keptForOlderRecord: true, storageNote: FILE_KEPT_FOR_OLDER_RECORD };
  }
  if (removed.kept === 'other-record') {
    return { keptForOtherRecord: true, storageNote: FILE_KEPT_FOR_OTHER_RECORD };
  }
  return {};
}

/**
 * Who uses the row's image right now: the live pages that name it, whether
 * an older record does (legacy-blogs.js), and which kinds of record another
 * screen stored the picture in (picked-image-stores.js). Those count as uses,
 * so the owner is warned, but none of them is changed. Each is named by its
 * kind only, apart from an article with the picture in its text, which is
 * named by its title (page-text.js).
 */
async function usageOfRow({ store, storage }, row) {
  const file = describeFile(row, storage);
  const referencing = await findContentReferencing(store, file);
  const pagesUsing = usesOfFile(buildContentUsageIndex(referencing.rows), file.matches);
  const olderRecord = await olderRecordNamesFile(store, file);
  // Records other screens stored a picked picture in (picked-image-stores.js):
  // one entry per kind, never changed by the delete.
  // An article with the picture in its text is listed the same way: the
  // delete leaves the text alone and keeps the file (page-text.js).
  const otherUses = [
    ...otherRecordUses(await storesNamingFile(store, file.addresses)),
    ...(await articlesNamingInText(store, file)),
  ];
  const pageCount = new Set(pagesUsing.map((u) => u.id)).size;
  return {
    file,
    pagesUsing,
    olderRecord,
    otherUses,
    pageCount,
    more: referencing.more,
    usageCount: pageCount + (olderRecord ? 1 : 0) + otherUses.length,
    usedBy: [...pagesUsing, ...(olderRecord ? [OLDER_RECORD_USE] : []), ...otherUses],
  };
}

/** The page a generated image was made for, and its slot; blank for a curated row. */
function ownerOfRow(galleryCollection, row) {
  if (galleryCollection !== 'generated_content_images') return { contentId: '', slot: '' };
  return {
    contentId: String(row.contentId || row.articleId || '').trim(),
    slot: String(row.slot || 'hero').trim(),
  };
}

/**
 * Take the image off every live page that names it, and off the page it was
 * made for. Counted by what was really written: the owning document is
 * always looked at, but it is changed only if the image is still somewhere
 * on it.
 */
async function scrubPages(store, { pagesUsing, contentId, slot, file }) {
  const contentIdsToScrub = new Set(pagesUsing.map((u) => u.id));
  if (contentId && contentId !== 'manual-upload') contentIdsToScrub.add(contentId);
  let scrubbedCount = 0;
  for (const cid of contentIdsToScrub) {
    const scrubbed = await scrubOneContentDoc(store, {
      contentId: cid,
      slot: cid === contentId ? slot : '',
      file,
    });
    if (scrubbed) scrubbedCount += 1;
  }
  return scrubbedCount;
}

/**
 * Permanent delete of one row:
 * - Refuses with 409 Conflict if any non-deleted `content` document still
 *   references `imageUrl`, unless `force === true`.
 * - When `force === true` (or unreferenced), scrubs every referencing content
 *   document (plus the row's own `contentId`) and deletes the gallery record
 *   FIRST, then deletes the blob only if unshared. When another row shares
 *   the file, the file is kept and no page is changed.
 */
async function deleteOneRow({ store, storage }, { galleryCollection, id, force = false }, context) {
  const row = await store.readDoc(galleryCollection, id, id);
  if (!row) return refuse(404, `${galleryCollection}/${id} not found`);
  // An unfinished file replacement is resumed from a marker on this row, and
  // pages may already show its new file: the row stays until that is done.
  if (hasPendingReplace(row)) return refuse(409, REPLACEMENT_NOT_FINISHED);

  const usage = await usageOfRow({ store, storage }, row);
  const { file } = usage;
  // The API field that confirms is `force: true`; the sentence is for a person.
  if (usage.usageCount > 0 && force !== true) {
    return {
      ok: false,
      status: 409,
      error: inUseSentence(usage),
      inUse: true,
      usageCount: usage.usageCount,
      usedBy: usage.usedBy,
      ...(usage.more ? { moreThan: REFERENCE_LIMIT } : {}),
    };
  }
  // The pages to change were not all listed: refuse rather than leave some
  // showing a picture whose gallery row is gone (#2030).
  if (usage.more) return refuse(409, TOO_MANY_PAGES);

  const { contentId, slot } = ownerOfRow(galleryCollection, row);
  // Another gallery row names the same file, so the file is kept and every
  // page that shows it still shows a file that exists: the pages are left
  // as they are (#2030). A failed read counts as shared (fails closed).
  const fileStays = (await otherRowsSharing(store, file, id, galleryCollection)) > 0;
  const scrubbedCount = fileStays
    ? 0
    : await scrubPages(store, { pagesUsing: usage.pagesUsing, contentId, slot, file });

  await store.deleteDoc(galleryCollection, id);
  const removed = await removeFileIfUnused(
    { store, storage },
    { imageUrl: file.imageUrl, storagePath: row.storagePath, excludeId: id, excludeCollection: galleryCollection },
    context
  );

  return {
    ok: true,
    id,
    galleryCollection,
    contentId,
    slot,
    storageDeleted: removed.storageDeleted,
    sharedWith: removed.sharedWith,
    ...keptFields(removed),
    scrubbedCount,
  };
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, readDoc: Function, upsertDoc: Function, patchDoc: Function, deleteDoc: Function }} deps.store
 * @param {{ deleteBlob: Function, uploadBlob?: Function }} deps.storage
 * @param {Function} [deps.fetchImage] the guarded fetcher (import-from-URL)
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
export function createGalleryImageHandlers({
  guard,
  store,
  storage,
  fetchImage = defaultFetchImage,
  now = () => new Date(),
  uuid = randomUUID,
}) {
  const guarded = guardedWith(guard);
  const deps = {
    store,
    storage,
    fetchImage,
    now,
    uuid,
    replaceReferencesQueries: REPLACE_REFERENCES_QUERIES,
    deleteOne: (target, context) => deleteOneRow({ store, storage }, target, context),
    deleteBlobIfUnshared: (file, context) => removeFileIfUnused({ store, storage }, file, context),
  };
  /** A route body over the shared deps, as the guarded scaffold calls it. */
  const route = (body) => (args) => body(deps, args);

  return {
    saveContentImageOrder: guarded(
      'editor',
      'saveContentImageOrder',
      'Failed to save image order',
      route(saveContentImageOrderRoute)
    ),
    updateGalleryImageMetadata: guarded(
      'editor',
      'updateGalleryImageMetadata',
      'Failed to update image metadata',
      route(updateGalleryImageMetadataRoute)
    ),
    createManualGalleryImageRecord: guarded(
      'editor',
      'createManualGalleryImageRecord',
      'Failed to create image record',
      route(createManualGalleryImageRecordRoute)
    ),
    deleteCuratedGeneratedImage: guarded(
      'editor',
      'deleteCuratedGeneratedImage',
      'Failed to delete curated image',
      route(deleteCuratedGeneratedImageRoute)
    ),
    deleteContentGeneratedImage: guarded(
      'editor',
      'deleteContentGeneratedImage',
      'Failed to delete generated image',
      route(deleteContentGeneratedImageRoute)
    ),
    bulkGalleryImages: guarded(
      'editor',
      'bulkGalleryImages',
      'Failed to update images',
      route(bulkGalleryImagesRoute)
    ),
    getGalleryFolders: guarded(
      'editor',
      'getGalleryFolders',
      'Failed to load folders',
      route(getGalleryFoldersRoute),
      { withMessage: false }
    ),
    putGalleryFolders: guarded(
      'editor',
      'putGalleryFolders',
      'Failed to save folders',
      route(putGalleryFoldersRoute),
      { withMessage: false }
    ),
    recoverOldPictures: guarded(
      'publisher',
      'recoverOldPictures',
      'Failed to bring back old pictures',
      route(recoverOldPicturesRoute)
    ),
    importGalleryImage: guarded(
      'editor',
      'importGalleryImage',
      'Failed to import image',
      route(importGalleryImageRoute)
    ),
    getImageUsage: guarded(
      'editor',
      'getImageUsage',
      'Failed to read image usage',
      route(getImageUsageRoute),
      { withMessage: false }
    ),
    transformGalleryImage: guarded(
      'editor',
      'transformGalleryImage',
      'Failed to transform image',
      route(transformGalleryImageRoute)
    ),
    replaceGalleryImage: guarded(
      'editor',
      'replaceGalleryImage',
      'Failed to replace image',
      route(replaceGalleryImageRoute)
    ),
    deleteRejectedContent: guarded(
      'publisher',
      'deleteRejectedContent',
      'Failed to delete rejected content',
      route(deleteRejectedContentRoute)
    ),
  };
}
