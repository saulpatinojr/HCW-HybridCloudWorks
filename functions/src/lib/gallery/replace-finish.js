/**
 * The second half of replacing a gallery image's file: finishing the
 * replacement that the marker on the row (`pendingReplace`) describes.
 * replace-commit.js has the whole order of steps in its header; this module
 * is steps 3 to 5: move the pages, count what is left, move the row and
 * clear the marker in one guarded write, then delete the old file if nothing
 * uses it. Split out of replace-commit.js so each file stays small.
 */
import { OLD_FILE_KEPT_FOR_OLDER_RECORD } from './legacy-blogs.js';
import { OLD_FILE_KEPT_FOR_OTHER_RECORD } from './picked-image-stores.js';
import { describeFile } from './file-addresses.js';
import { isChangedSinceRead, pagesNamingFile, propagateImageUrl } from './propagate.js';

/** How many times the pages are rewritten and counted again before giving up. */
const PROPAGATE_PASSES = 3;
/** How many times the row write is tried again after someone else changed the row. */
const ROW_WRITE_RETRIES = 3;

const STILL_REFERENCED =
  'Some pages still show the old image, so nothing was deleted and the gallery still shows the old image. Run the same action again to finish.';
// Said instead when the image is on more pages than one request moves: each
// request moves a batch, so running it again moves the next one (#2030 review).
const STILL_REFERENCED_MANY =
  'This image is on more pages than one run moves, so a batch was moved and the gallery still shows the old image. Run the same action again to move the next batch.';
const STILL_REFERENCED_ROW_BUSY =
  'The pages now show the new file, but the gallery image kept being changed by someone else and still shows the old one. Run the same action again to finish.';
// The two below are said only after the pages have been moved to the new
// file. In both the new file is kept: pages show it.
const OLD_FILE_KEPT_FOR_PAGE =
  'The old file was kept because a page still uses it (the page may be in the trash).';
const ROW_GONE_AFTER_PAGES_MOVED =
  'The gallery image was deleted while its file was being replaced. The pages that showed it now show the new file, which was kept. Nothing else was deleted.';
const ROW_CHANGED_AFTER_PAGES_MOVED =
  'The pages that showed this image now show the new file, which was kept, but the gallery image was changed by someone else and could not be updated. Reload the gallery and run the edit or replace again.';

/** The facts about the new file that the row and the answer both carry. */
export const fileFacts = (source) => ({
  width: source.width,
  height: source.height,
  bytes: source.bytes,
  format: source.format,
  sha256: source.sha256,
});

export const successBody = ({ id, collection, imageUrl, storagePath, facts, propagatedCount }) => ({
  success: true,
  id,
  galleryCollection: collection,
  imageUrl,
  storagePath,
  ...facts,
  propagatedCount,
});

/** The content type of each format the editor writes (transform.js TRANSFORM_FORMATS). */
const CONTENT_TYPES = Object.freeze({ webp: 'image/webp', png: 'image/png', jpeg: 'image/jpeg' });

/**
 * What a page's upload record says about the new file once it is moved
 * there (cover-field.js): its name, type and size. An unknown one is left
 * out, so the old file's is never kept in its place (#2030).
 */
const uploadFactsOf = (pending) => ({
  name: String(pending.newStoragePath || '').split('/').pop(),
  type: CONTENT_TYPES[pending.format],
  size: Number.isFinite(pending.bytes) ? pending.bytes : undefined,
});

const ifMatchOf = (doc) => (doc?._etag ? { ifMatch: doc._etag } : undefined);

/** `patchDoc`, guarded by the document's `_etag` when it has one. */
export function patchGuarded(store, collection, id, updates, doc) {
  const options = ifMatchOf(doc);
  return options
    ? store.patchDoc(collection, id, updates, options)
    : store.patchDoc(collection, id, updates);
}

/**
 * Rewrite the pages naming the old file, by any of its addresses, then count
 * what is left. Repeats a few times, because a page can be saved with an old
 * address while this runs.
 * @returns {Promise<{ propagatedCount: number, remaining: number }>}
 */
async function movePages(deps, { old, newUrl, nowIso, who, facts }) {
  const { store, replaceReferencesQueries } = deps;
  let propagatedCount = 0;
  let remaining = 0;
  for (let pass = 0; pass < PROPAGATE_PASSES; pass += 1) {
    propagatedCount += await propagateImageUrl(store, replaceReferencesQueries, old, newUrl, {
      nowIso,
      who,
      facts,
    });
    // The same questions as the move, so a page that names the old file
    // with a query string is counted too (#2094 review).
    const left = await pagesNamingFile(store, replaceReferencesQueries, old.addresses);
    remaining = left.length;
    if (remaining === 0) break;
  }
  return { propagatedCount, remaining };
}

/**
 * Point the row at the new file and clear the marker, in one guarded write.
 * Re-reads the row each try, so it never writes over a change it has not seen.
 * @returns {Promise<{ ok: true } | { ok: false, status: number, error: string }>}
 */
async function flipRow(deps, { collection, id, pending, nowIso, who }) {
  const { store } = deps;
  for (let attempt = 0; attempt < ROW_WRITE_RETRIES; attempt += 1) {
    const fresh = await store.readDoc(collection, id, id);
    // Deleting a row that carries the marker is refused (gallery-images.js),
    // so a missing row here is rare; the pages already show the new file, so
    // it is never deleted on this path and the answer says what happened.
    if (!fresh) {
      return { ok: false, status: 409, error: ROW_GONE_AFTER_PAGES_MOVED, pagesMoved: true, rowMissing: true };
    }
    if (fresh.pendingReplace?.newUrl !== pending.newUrl) {
      // Another request finished this replacement, or the row moved on.
      return fresh.imageUrl === pending.newUrl
        ? { ok: true }
        : { ok: false, status: 409, error: ROW_CHANGED_AFTER_PAGES_MOVED, pagesMoved: true };
    }
    try {
      await patchGuarded(
        store,
        collection,
        id,
        {
          imageUrl: pending.newUrl,
          storagePath: pending.newStoragePath,
          ...fileFacts(pending),
          pendingReplace: undefined,
          updatedAt: nowIso,
          updatedBy: who,
        },
        fresh
      );
      return { ok: true };
    } catch (error) {
      if (!isChangedSinceRead(error)) throw error;
    }
  }
  // The marker is still on the row, so running the request again resumes here.
  return { ok: false, status: 409, error: STILL_REFERENCED_ROW_BUSY, pending: true, pagesMoved: true };
}

/**
 * One more pass over the pages once the row has moved (#2030). A page saved
 * with the old address after the last count and before the row moved would
 * be found by no later retry, the marker being gone; this moves it. A page
 * saved after this pass keeps the old file, which the delete check keeps.
 * @returns {Promise<number>} the pages written
 */
function moveLatePages(deps, { old, pending, nowIso, who }) {
  return propagateImageUrl(deps.store, deps.replaceReferencesQueries, old, pending.newUrl, {
    nowIso,
    who,
    facts: uploadFactsOf(pending),
  });
}

/**
 * Finish the replacement the row's marker describes: steps 3 to 5 of the
 * header. Safe to run any number of times.
 */
export async function finishPending(deps, { collection, id, pending, nowIso, who, context }) {
  const { deleteBlobIfUnshared } = deps;
  const { oldUrl, newUrl } = pending;
  const moving = Boolean(oldUrl) && oldUrl !== newUrl;
  // The old file under every address it goes by (file-addresses.js), so a
  // page that names it another way is moved too.
  const old = describeFile({ imageUrl: oldUrl, storagePath: pending.oldStoragePath }, deps.storage);
  const moved = moving
    ? await movePages(deps, { old, newUrl, nowIso, who, facts: uploadFactsOf(pending) })
    : { propagatedCount: 0, remaining: 0 };
  if (moved.remaining > 0) {
    const error = moved.propagatedCount > 0 ? STILL_REFERENCED_MANY : STILL_REFERENCED;
    return { ok: false, status: 409, error, pending: true };
  }

  const flipped = await flipRow(deps, { collection, id, pending, nowIso, who });
  if (!flipped.ok) return flipped;
  const lateMoves = moving ? await moveLatePages(deps, { old, pending, nowIso, who }) : 0;

  // Only now, with no page naming it and the row moved off it. The file is
  // still kept when another gallery row shares it, an older record names it
  // (legacy-blogs.js) or another screen's record does (picked-image-stores.js);
  // the answer then says so.
  const removed =
    moving && typeof deleteBlobIfUnshared === 'function'
      ? await deleteBlobIfUnshared(
          { imageUrl: oldUrl, storagePath: pending.oldStoragePath, excludeId: id, excludeCollection: collection },
          context
        )
      : null;
  return {
    ok: true,
    body: {
      ...successBody({
        id,
        collection,
        imageUrl: newUrl,
        storagePath: pending.newStoragePath,
        facts: fileFacts(pending),
        propagatedCount: moved.propagatedCount + lateMoves,
      }),
      ...oldFileKeptFields(removed),
    },
  };
}

/** The fields that say the old file was kept, and why, when it was. */
export function oldFileKeptFields(removed) {
  if (removed?.kept === 'older-record') {
    return { oldFileKept: true, storageNote: OLD_FILE_KEPT_FOR_OLDER_RECORD };
  }
  if (removed?.kept === 'page') {
    return { oldFileKept: true, storageNote: OLD_FILE_KEPT_FOR_PAGE };
  }
  if (removed?.kept === 'other-record') {
    return { oldFileKept: true, storageNote: OLD_FILE_KEPT_FOR_OTHER_RECORD };
  }
  return {};
}
