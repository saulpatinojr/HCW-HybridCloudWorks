/**
 * Phase 3 Gallery transform & replace-in-place routes:
 *   POST /api/cms/images/{id}/transform
 *   POST /api/cms/images/{id}/replace
 */
import { GALLERY_COLLECTIONS, json, refuse } from './shared.js';
import { parseStorageRef } from './storage-ref.js';
import { MAX_TRANSFORM_BYTES, transformImageBuffer } from './transform.js';

const actor = (user) => user.email || user.preferred_username || user.oid || 'admin';
const readBody = async (request) => (await request.json().catch(() => null)) || {};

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

function targetRefusal(id, collection) {
  if (!id) return refuse(400, 'id required');
  if (!GALLERY_COLLECTIONS.includes(collection)) return refuse(400, 'Invalid collection');
  return null;
}

function replaceSlotEntries(contentData, oldUrl, newUrl) {
  const updates = {};
  for (const [slot, url] of Object.entries(contentData.aiImageUrls || {})) {
    if (url === oldUrl) updates[`aiImageUrls.${slot}`] = newUrl;
  }
  for (const [slot, list] of Object.entries(contentData.aiImageHistory || {})) {
    if (Array.isArray(list) && list.includes(oldUrl)) {
      updates[`aiImageHistory.${slot}`] = list.map((u) => (u === oldUrl ? newUrl : u));
    }
  }
  return updates;
}

/** Build a Cosmos patch replacing every reference to `oldUrl` with `newUrl`. */
export function buildContentImageReplaceUpdates(contentData, oldUrl, newUrl) {
  if (!oldUrl || !newUrl || oldUrl === newUrl) return {};
  const updates = replaceSlotEntries(contentData, oldUrl, newUrl);
  for (const field of ['heroImageUrl', 'altCoverImage', 'contentImageUrl', 'coverImage']) {
    if (contentData[field] === oldUrl) updates[field] = newUrl;
  }
  const secondary = contentData.secondaryImageUrls;
  if (Array.isArray(secondary) && secondary.includes(oldUrl)) {
    updates.secondaryImageUrls = secondary.map((u) => (u === oldUrl ? newUrl : u));
  }
  return updates;
}

/** Propagate a replacement URL to every non-deleted content doc referencing `oldUrl`. */
async function propagateImageUrl(store, usageQuery, oldUrl, newUrl, { nowIso, who }) {
  if (!oldUrl || !newUrl || oldUrl === newUrl || typeof store.queryDocs !== 'function') return 0;
  const referencing = await store
    .queryDocs('content', usageQuery, [{ name: '@u', value: oldUrl }])
    .catch(() => []);
  let count = 0;
  for (const stub of referencing || []) {
    const doc = await store.readDoc('content', stub.id, stub.id).catch(() => null);
    const updates = doc ? buildContentImageReplaceUpdates(doc, oldUrl, newUrl) : {};
    if (Object.keys(updates).length > 0) {
      await store.patchDoc('content', stub.id, { ...updates, updatedAt: nowIso, updatedBy: who });
      count += 1;
    }
  }
  return count;
}

/** Persist transformed/replaced bytes as a new immutable blob and update the row + references. */
async function commitReplacedImage(
  deps,
  { collection, id, row, transformed, prefix, propagateToContent, user, context }
) {
  const { store, storage, now, uuid, deleteBlobIfUnshared, usageQuery } = deps;
  const nowIso = now().toISOString();
  const who = actor(user);
  const stamp = nowIso.replace(/[-:.TZ]/g, '').slice(0, 14);
  const slug = slugForBlob(row.title || id);
  const blobPath = `image-gallery/${prefix}/${stamp}-${String(uuid()).slice(0, 8)}-${slug}.${transformed.ext}`;
  const newUrl = `/api/public/media/covers/${blobPath}`;
  const newStoragePath = `covers/${blobPath}`;
  const oldUrl = String(row.imageUrl || '').trim();

  await storage.uploadBlob('covers', blobPath, transformed.buffer, transformed.contentType, {
    overwrite: false,
  });

  const patch = {
    imageUrl: newUrl,
    storagePath: newStoragePath,
    width: transformed.width,
    height: transformed.height,
    bytes: transformed.bytes,
    format: transformed.format,
    sha256: transformed.sha256,
    updatedAt: nowIso,
    updatedBy: who,
  };
  try {
    await store.patchDoc(collection, id, patch);
  } catch (error) {
    await storage.deleteBlob?.('covers', blobPath).catch(() => {});
    throw error;
  }

  const propagatedCount =
    propagateToContent !== false && oldUrl
      ? await propagateImageUrl(store, usageQuery, oldUrl, newUrl, { nowIso, who })
      : 0;

  if (typeof deleteBlobIfUnshared === 'function' && oldUrl && oldUrl !== newUrl) {
    await deleteBlobIfUnshared(
      { imageUrl: oldUrl, storagePath: row.storagePath, excludeId: id },
      context
    );
  }

  return json(200, {
    success: true,
    id,
    galleryCollection: collection,
    imageUrl: newUrl,
    storagePath: newStoragePath,
    width: transformed.width,
    height: transformed.height,
    bytes: transformed.bytes,
    format: transformed.format,
    sha256: transformed.sha256,
    propagatedCount,
  });
}

async function loadTransformSource(deps, { id, collection }) {
  const { store, storage } = deps;
  const refused = targetRefusal(id, collection);
  if (refused) return refused;
  if (
    typeof storage?.readBlobForDelivery !== 'function' ||
    typeof storage?.uploadBlob !== 'function'
  ) {
    return refuse(503, 'Image storage transform is not configured');
  }
  const row = await store.readDoc(collection, id, id);
  if (!row) return refuse(404, `${collection}/${id} not found`);
  const ref = parseStorageRef(row.storagePath) || parseStorageRef(row.imageUrl);
  if (!ref) return refuse(400, 'Only Azure-hosted gallery images can be transformed');
  const existingBlob = await storage.readBlobForDelivery(ref.container, ref.blobName);
  return existingBlob?.buffer
    ? { ok: true, row, buffer: existingBlob.buffer }
    : refuse(404, 'Source image blob is missing from storage');
}

/**
 * POST /api/cms/images/{id}/transform — crop, rotate, flip, resize, and
 * re-encode an existing gallery blob via `sharp`, writing a new immutable blob.
 */
export async function transformGalleryImageRoute(deps, { request, user, context }) {
  const id = String(request.params.id || '').trim();
  const body = await readBody(request);
  const collection = String(body.collection || 'generated_content_images').trim();

  const source = await loadTransformSource(deps, { id, collection });
  if (!source.ok) return json(source.status, { error: source.error });

  const transformed = await transformImageBuffer(source.buffer, body);
  if (!transformed.ok) return json(transformed.status, { error: transformed.error });

  return commitReplacedImage(deps, {
    collection,
    id,
    row: source.row,
    transformed,
    prefix: 'edited',
    propagateToContent: body.propagateToContent,
    user,
    context,
  });
}

function defaultFormatForContentType(contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  if (ct === 'image/png') return 'png';
  if (ct === 'image/jpeg' || ct === 'image/jpg') return 'jpeg';
  return 'webp';
}

async function loadReplaceInput(deps, { id, collection, body }) {
  const { store, storage } = deps;
  const refused = targetRefusal(id, collection);
  if (refused) return refused;
  if (typeof storage?.uploadBlob !== 'function') {
    return refuse(503, 'Image storage upload is not configured');
  }
  const rawBase64 = String(body.dataBase64 || '').trim();
  const inputBuffer = rawBase64 ? Buffer.from(rawBase64, 'base64') : Buffer.alloc(0);
  if (inputBuffer.length === 0) return refuse(400, 'dataBase64 is required');
  if (inputBuffer.length > MAX_TRANSFORM_BYTES) {
    return refuse(413, `Image exceeds the ${MAX_TRANSFORM_BYTES} byte limit`);
  }
  const row = await store.readDoc(collection, id, id);
  return row ? { ok: true, row, inputBuffer } : refuse(404, `${collection}/${id} not found`);
}

/**
 * POST /api/cms/images/{id}/replace — replace an existing gallery image's
 * binary with a newly uploaded file while preserving its ID, metadata, and
 * optionally updating every referencing content document.
 */
export async function replaceGalleryImageRoute(deps, { request, user, context }) {
  const id = String(request.params.id || '').trim();
  const body = await readBody(request);
  const collection = String(body.collection || 'generated_content_images').trim();

  const input = await loadReplaceInput(deps, { id, collection, body });
  if (!input.ok) return json(input.status, { error: input.error });

  const transformed = await transformImageBuffer(input.inputBuffer, {
    ...body,
    format: body.format || defaultFormatForContentType(body.contentType),
  });
  if (!transformed.ok) return json(transformed.status, { error: transformed.error });

  return commitReplacedImage(deps, {
    collection,
    id,
    row: input.row,
    transformed,
    prefix: 'replaced',
    propagateToContent: body.propagateToContent,
    user,
    context,
  });
}
