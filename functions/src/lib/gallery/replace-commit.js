/**
 * Moving a gallery image from its old file to a new one, in a way that can be
 * picked up again after a failure (review of #1962).
 *
 * A replacement is several writes: the new file, the gallery row, and every
 * page that shows the image. Any of them can fail. So the row is NOT pointed
 * at the new file first. The order is:
 *
 *   1. Upload the new file (a new, unique name; never overwrites).
 *   2. Write a marker on the row, `pendingReplace`, naming the old and the
 *      new file. The row still shows the old one. Guarded by the row's
 *      `_etag`, so two requests cannot both start.
 *   3. Rewrite every page that names the old address (each write guarded by
 *      that page's `_etag`; a second pass over a page changes nothing).
 *   4. Ask the database again for pages naming the old address. Only when it
 *      answers "none" is the row pointed at the new file and the marker
 *      cleared, in one write.
 *   5. Delete the old file, unless another gallery row still uses it.
 *
 * A failure at 3 or 4 leaves the marker. The next transform or replace on
 * that row finishes the marked replacement first: the same request (same
 * `requestKey`) then answers with that result and uploads nothing; a
 * different one goes on to do its own. The old file is deleted only after
 * step 4 has seen no page naming it.
 */
import { sha256Hex } from './measure.js';
import { json } from './shared.js';
import { OLD_FILE_KEPT_FOR_OLDER_RECORD } from './legacy-blogs.js';
import { isPreconditionFailed, propagateImageUrl } from './propagate.js';

/** How many times the pages are rewritten and counted again before giving up. */
const PROPAGATE_PASSES = 3;
/** How many times the row write is tried again after someone else changed the row. */
const ROW_WRITE_RETRIES = 3;

const actor = (user) => user.email || user.preferred_username || user.oid || 'admin';

const STILL_REFERENCED =
  'Some pages still show the old image, so nothing was deleted and the gallery still shows the old image. Run the same action again to finish.';
const STILL_REFERENCED_ROW_BUSY =
  'The pages now show the new file, but the gallery image kept being changed by someone else and still shows the old one. Run the same action again to finish.';
const ROW_CHANGED =
  'This image was changed by someone else while the request ran. Nothing was replaced. Reload the gallery and try again.';
// The two below are said only after the pages have been moved to the new
// file. In both the new file is kept: pages show it.
const OLD_FILE_KEPT_FOR_PAGE =
  'The old file was kept because a page still uses it (the page may be in the trash).';
const ROW_GONE_AFTER_PAGES_MOVED =
  'The gallery image was deleted while its file was being replaced. The pages that showed it now show the new file, which was kept. Nothing else was deleted.';
const ROW_CHANGED_AFTER_PAGES_MOVED =
  'The pages that showed this image now show the new file, which was kept, but the gallery image was changed by someone else and could not be updated. Reload the gallery and run the edit or replace again.';

/** JSON with object keys in a fixed order, so equal requests give equal text. */
function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * A fingerprint of one transform or replace request: what was asked for and,
 * for a replace, the bytes that were sent. Two runs of the same request give
 * the same key, which is how a retry is told from a new request.
 */
export function requestKeyFor({ prefix, body = {}, inputBuffer = null }) {
  const options = { ...body };
  delete options.dataBase64;
  const input = inputBuffer ? sha256Hex(inputBuffer) : '';
  return sha256Hex(Buffer.from(stableJson({ prefix, options, input }), 'utf8'));
}

function slugForBlob(value = '') {
  return (
    String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'image'
  );
}

/** The facts about the new file that the row and the answer both carry. */
const fileFacts = (source) => ({
  width: source.width,
  height: source.height,
  bytes: source.bytes,
  format: source.format,
  sha256: source.sha256,
});

const successBody = ({ id, collection, imageUrl, storagePath, facts, propagatedCount }) => ({
  success: true,
  id,
  galleryCollection: collection,
  imageUrl,
  storagePath,
  ...facts,
  propagatedCount,
});

const ifMatchOf = (doc) => (doc?._etag ? { ifMatch: doc._etag } : undefined);

/** `patchDoc`, guarded by the document's `_etag` when it has one. */
function patchGuarded(store, collection, id, updates, doc) {
  const options = ifMatchOf(doc);
  return options
    ? store.patchDoc(collection, id, updates, options)
    : store.patchDoc(collection, id, updates);
}

/**
 * Rewrite the pages naming `oldUrl`, then count what is left. Repeats a few
 * times, because a page can be saved with the old address while this runs.
 * @returns {Promise<{ propagatedCount: number, remaining: number }>}
 */
async function movePages(deps, { oldUrl, newUrl, nowIso, who }) {
  const { store, replaceReferencesQuery } = deps;
  let propagatedCount = 0;
  let remaining = 0;
  for (let pass = 0; pass < PROPAGATE_PASSES; pass += 1) {
    propagatedCount += await propagateImageUrl(store, replaceReferencesQuery, oldUrl, newUrl, {
      nowIso,
      who,
    });
    const left = await store.queryDocs('content', replaceReferencesQuery, [
      { name: '@u', value: oldUrl },
    ]);
    remaining = Array.isArray(left) ? left.length : 0;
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
      if (!isPreconditionFailed(error)) throw error;
    }
  }
  // The marker is still on the row, so running the request again resumes here.
  return { ok: false, status: 409, error: STILL_REFERENCED_ROW_BUSY, pending: true, pagesMoved: true };
}

/**
 * Finish the replacement the row's marker describes: steps 3 to 5 of the
 * header. Safe to run any number of times.
 */
async function finishPending(deps, { collection, id, pending, nowIso, who, context }) {
  const { deleteBlobIfUnshared } = deps;
  const { oldUrl, newUrl } = pending;
  const moving = Boolean(oldUrl) && oldUrl !== newUrl;
  const moved = moving
    ? await movePages(deps, { oldUrl, newUrl, nowIso, who })
    : { propagatedCount: 0, remaining: 0 };
  if (moved.remaining > 0) {
    return { ok: false, status: 409, error: STILL_REFERENCED, pending: true };
  }

  const flipped = await flipRow(deps, { collection, id, pending, nowIso, who });
  if (!flipped.ok) return flipped;

  // Only now, with no page naming it and the row moved off it. The file is
  // still kept when another gallery row shares it or an older record names
  // it (legacy-blogs.js); the answer then says so.
  const removed =
    moving && typeof deleteBlobIfUnshared === 'function'
      ? await deleteBlobIfUnshared(
          { imageUrl: oldUrl, storagePath: pending.oldStoragePath, excludeId: id },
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
        propagatedCount: moved.propagatedCount,
      }),
      ...oldFileKeptFields(removed),
    },
  };
}

/** The fields that say the old file was kept, and why, when it was. */
function oldFileKeptFields(removed) {
  if (removed?.kept === 'older-record') {
    return { oldFileKept: true, storageNote: OLD_FILE_KEPT_FOR_OLDER_RECORD };
  }
  if (removed?.kept === 'page') {
    return { oldFileKept: true, storageNote: OLD_FILE_KEPT_FOR_PAGE };
  }
  return {};
}

const refusalJson = (result) =>
  json(result.status, {
    error: result.error,
    ...(result.pending ? { pending: true } : {}),
    ...(result.pagesMoved ? { pagesMoved: true } : {}),
    ...(result.rowMissing ? { rowMissing: true } : {}),
  });

/** Upload the new file under a new, unique name; an existing name is never overwritten. */
async function uploadNewFile(deps, { row, id, prefix, transformed, nowIso }) {
  const { storage, uuid } = deps;
  const stamp = nowIso.replace(/[-:.TZ]/g, '').slice(0, 14);
  const slug = slugForBlob(row.title || id);
  const blobPath = `image-gallery/${prefix}/${stamp}-${String(uuid()).slice(0, 8)}-${slug}.${transformed.ext}`;
  await storage.uploadBlob('covers', blobPath, transformed.buffer, transformed.contentType, {
    overwrite: false,
  });
  return {
    blobPath,
    newUrl: `/api/public/media/covers/${blobPath}`,
    newStoragePath: `covers/${blobPath}`,
  };
}

/**
 * Write `updates` to the row as read; if that fails, remove the file this
 * request just uploaded (nothing names it yet). A row someone else changed
 * in the meantime is a 409, not an overwrite.
 */
async function writeRowOrRollBack(deps, { collection, id, row, updates, blobPath }) {
  const { store, storage } = deps;
  try {
    await patchGuarded(store, collection, id, updates, row);
    return { ok: true };
  } catch (error) {
    await storage.deleteBlob?.('covers', blobPath).catch(() => {});
    if (isPreconditionFailed(error)) return { ok: false, status: 409, error: ROW_CHANGED };
    throw error;
  }
}

/** Steps 1 and 2, then the rest: a replacement of a row that has no marker. */
async function startReplacement(deps, args) {
  const { collection, id, row, transformed, prefix, requestKey, nowIso, who, context } = args;
  const uploaded = await uploadNewFile(deps, { row, id, prefix, transformed, nowIso });
  const { newUrl, newStoragePath, blobPath } = uploaded;
  const facts = fileFacts(transformed);

  if (args.propagateToContent === false) {
    // The pages keep the old file, so it is kept too and nothing has to be
    // resumed: the row moves in one guarded write.
    const written = await writeRowOrRollBack(deps, {
      collection,
      id,
      row,
      blobPath,
      updates: { imageUrl: newUrl, storagePath: newStoragePath, ...facts, updatedAt: nowIso, updatedBy: who },
    });
    if (!written.ok) return refusalJson(written);
    return json(
      200,
      successBody({ id, collection, imageUrl: newUrl, storagePath: newStoragePath, facts, propagatedCount: 0 })
    );
  }

  const pending = {
    oldUrl: String(row.imageUrl || '').trim(),
    oldStoragePath: String(row.storagePath || ''),
    newUrl,
    newStoragePath,
    ...facts,
    requestKey,
    startedAt: nowIso,
    startedBy: who,
  };
  const marked = await writeRowOrRollBack(deps, {
    collection,
    id,
    row,
    blobPath,
    updates: { pendingReplace: pending, updatedAt: nowIso, updatedBy: who },
  });
  if (!marked.ok) return refusalJson(marked);

  const finished = await finishPending(deps, { collection, id, pending, nowIso, who, context });
  return finished.ok ? json(200, finished.body) : refusalJson(finished);
}

/**
 * Replace a gallery row's file with the result of `produce()`.
 *
 * @param {object} deps the gallery deps (store, storage, now, uuid,
 *   deleteBlobIfUnshared, replaceReferencesQuery)
 * @param {object} args
 * @param {object} args.row the gallery row as just read
 * @param {string} args.requestKey from `requestKeyFor`
 * @param {() => Promise<object>} args.produce makes the new bytes; called only
 *   when this request is not a retry of the replacement the row is marked with
 */
export async function commitReplacedImage(deps, args) {
  const { store, now } = deps;
  const { collection, id, requestKey, produce, user, context } = args;
  const nowIso = now().toISOString();
  const who = actor(user);
  let row = args.row;

  const pending = row.pendingReplace?.newUrl ? row.pendingReplace : null;
  if (pending) {
    const finished = await finishPending(deps, { collection, id, pending, nowIso, who, context });
    if (!finished.ok) return refusalJson(finished);
    if (pending.requestKey === requestKey) return json(200, { ...finished.body, resumed: true });
    row = await store.readDoc(collection, id, id);
    if (!row) return json(404, { error: `${collection}/${id} not found` });
  }

  const transformed = await produce();
  if (!transformed.ok) return json(transformed.status, { error: transformed.error });

  return startReplacement(deps, {
    collection,
    id,
    row,
    transformed,
    prefix: args.prefix,
    propagateToContent: args.propagateToContent,
    requestKey,
    nowIso,
    who,
    context,
  });
}
