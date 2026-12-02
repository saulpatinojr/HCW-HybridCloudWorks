/**
 * Per-image usage & storage health probe (GET /api/cms/images/{id}/usage).
 */
import { COVER_FIELDS_CLAUSE } from './cover-field.js';
import { dateValue } from './filters.js';
import {
  CONTENT_USAGE_PROJECTION,
  buildContentUsageIndex,
  normalizeGalleryRow,
} from './listing.js';
import { GALLERY_COLLECTIONS, json, refuse } from './shared.js';
import { parseStorageRef } from './storage-ref.js';

const NOT_IN_TRASH = '(NOT IS_DEFINED(c.softDeletedAt) OR IS_NULL(c.softDeletedAt))';

/**
 * Every field a page shows an image through. The cover fields come from
 * cover-field.js, which also matches the address inside an upload or a list
 * of uploads (the two legacy cover fields are not always a plain address).
 */
const SHOWN_IMAGE_CLAUSE =
  `${COVER_FIELDS_CLAUSE} ` +
  'OR c.aiImageUrls.hero = @u OR c.aiImageUrls.secondary1 = @u OR c.aiImageUrls.secondary2 = @u OR c.aiImageUrls.secondary3 = @u OR c.aiImageUrls.content = @u ' +
  'OR ARRAY_CONTAINS(c.secondaryImageUrls, @u)';

const USAGE_WHERE = `WHERE ${NOT_IN_TRASH} AND (${SHOWN_IMAGE_CLAUSE})`;

/** Live content documents pointing at `@u` through any image field (capped for dialog display). */
export const USAGE_QUERY = `SELECT TOP 100 ${CONTENT_USAGE_PROJECTION} FROM c ${USAGE_WHERE}`;

/** Unbounded reference query used by the destructive delete. */
export const ALL_REFERENCES_QUERY = `SELECT ${CONTENT_USAGE_PROJECTION} FROM c ${USAGE_WHERE}`;

const HISTORY_CLAUSE = ['hero', 'secondary1', 'secondary2', 'secondary3', 'content']
  .map((slot) => `ARRAY_CONTAINS(c.aiImageHistory.${slot}, @u)`)
  .join(' OR ');

/**
 * Every page that names `@u` at all, for replace-in-place (replace-commit.js).
 * Wider than the usage queries on purpose, because the old file is deleted
 * once this answers "none": it also reads pages in the trash (one can be
 * restored, and would then show a deleted file) and each slot's history of
 * earlier images (a page can go back to one).
 */
export const REPLACE_REFERENCES_QUERY = `SELECT c.id FROM c WHERE ${SHOWN_IMAGE_CLAUSE} OR ${HISTORY_CLAUSE}`;

/** Other rows generated for the same content and slot. */
const VARIANTS_QUERY =
  'SELECT TOP 50 c.id, c.imageUrl, c.title, c.createdAt, c.promptSet, c.promptName, c.approvalStatus, c.softDeletedAt, c.archivedAt FROM c WHERE c.contentId = @cid AND c.slot = @slot AND c.id != @id';

function usageRefusal(id, collection) {
  if (!id) return refuse(400, 'id required');
  if (!GALLERY_COLLECTIONS.includes(collection)) return refuse(400, 'Invalid collection');
  return null;
}

async function probeStorageHealth(storage, item) {
  if (typeof storage?.headBlobForDelivery !== 'function') return null;
  const ref = parseStorageRef(item.storagePath) || parseStorageRef(item.imageUrl);
  if (!ref) return { status: 'external', bytes: null, contentType: null };
  const head = await storage.headBlobForDelivery(ref.container, ref.blobName).catch(() => null);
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
  const usedBy = item.imageUrl
    ? await store.queryDocs('content', USAGE_QUERY, [{ name: '@u', value: item.imageUrl }])
    : [];
  const usage = buildContentUsageIndex(usedBy).get(item.imageUrl) || [];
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
    ...(storageHealth ? { storageHealth } : {}),
    variants: (variants || []).sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt)),
  });
}
