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
 *      cleared, in one write. One more pass then moves any page saved with
 *      the old address between that read and the write.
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
import { isChangedSinceRead } from './propagate.js';
import {
  fileFacts,
  finishPending,
  oldFileKeptFields,
  patchGuarded,
  successBody,
} from './replace-finish.js';

const actor = (user) => user.email || user.preferred_username || user.oid || 'admin';

const ROW_CHANGED =
  'This image was changed by someone else while the request ran. Nothing was replaced. Reload the gallery and try again.';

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
    if (isChangedSinceRead(error)) return { ok: false, status: 409, error: ROW_CHANGED };
    throw error;
  }
}

/**
 * A replace that leaves the pages alone: the row moves to the new file in
 * one guarded write and nothing has to be resumed. The old file then goes
 * the way any unused file goes (#2030): it is kept while a page, another
 * gallery row or an older record still names it, so a page that keeps
 * showing it is never broken, and deleted otherwise, so it is not left in
 * storage with no row.
 */
async function replaceRowOnly(deps, { collection, id, row, uploaded, facts, nowIso, who, context }) {
  const { newUrl, newStoragePath, blobPath } = uploaded;
  const written = await writeRowOrRollBack(deps, {
    collection,
    id,
    row,
    blobPath,
    updates: { imageUrl: newUrl, storagePath: newStoragePath, ...facts, updatedAt: nowIso, updatedBy: who },
  });
  if (!written.ok) return refusalJson(written);
  const oldUrl = String(row.imageUrl || '').trim();
  const removed =
    oldUrl && oldUrl !== newUrl && typeof deps.deleteBlobIfUnshared === 'function'
      ? await deps.deleteBlobIfUnshared(
          { imageUrl: oldUrl, storagePath: row.storagePath, excludeId: id },
          context
        )
      : null;
  return json(200, {
    ...successBody({ id, collection, imageUrl: newUrl, storagePath: newStoragePath, facts, propagatedCount: 0 }),
    ...oldFileKeptFields(removed),
  });
}

/** Steps 1 and 2, then the rest: a replacement of a row that has no marker. */
async function startReplacement(deps, args) {
  const { collection, id, row, transformed, prefix, requestKey, nowIso, who, context } = args;
  const uploaded = await uploadNewFile(deps, { row, id, prefix, transformed, nowIso });
  const { newUrl, newStoragePath, blobPath } = uploaded;
  const facts = fileFacts(transformed);

  if (args.propagateToContent === false) {
    return replaceRowOnly(deps, { collection, id, row, uploaded, facts, nowIso, who, context });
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
