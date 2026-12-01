/**
 * Content-document image reference updates (with ETag optimistic concurrency):
 *   - `buildContentImageRemovalUpdates`: scrub a deleted image URL across all slots & cover fields.
 *   - `buildContentImageReplaceUpdates`: swap an old image URL for a new immutable URL.
 *   - `patchContentWithEtag`: read-decide-write with `_etag` `ifMatch` and 412 retry.
 *   - `propagateImageUrl`: apply replacement across every non-deleted referencing content doc.
 */

const COVER_FIELDS = Object.freeze([
  'heroImageUrl',
  'altCoverImage',
  'contentImageUrl',
  'coverImage',
  'Cover Image',
]);

const ETAG_RETRIES = 3;

function scrubSlotEntry(updates, { key, slot, historyMap, urlMap, imageUrl }) {
  const currentHistory = Array.isArray(historyMap[key]) ? historyMap[key] : [];
  const hasInHistory = currentHistory.includes(imageUrl);
  const hasInUrl = urlMap[key] === imageUrl;
  if (!hasInHistory && !hasInUrl && key !== slot) return '';

  const nextHistory = currentHistory.filter((url) => url !== imageUrl);
  const fallbackUrl = nextHistory[nextHistory.length - 1] || '';
  if (hasInHistory || key === slot) {
    updates[`aiImageHistory.${key}`] = nextHistory.length > 0 ? nextHistory : undefined;
  }
  if (hasInUrl) updates[`aiImageUrls.${key}`] = fallbackUrl || undefined;
  return key === 'hero' || key === slot ? fallbackUrl : '';
}

export function buildContentImageRemovalUpdates(contentData, { slot, imageUrl }) {
  const updates = {};
  const historyMap = contentData.aiImageHistory || {};
  const urlMap = contentData.aiImageUrls || {};
  const slots = new Set([slot, ...Object.keys(historyMap), ...Object.keys(urlMap)].filter(Boolean));

  let heroFallback = '';
  for (const key of slots) {
    const candidate = scrubSlotEntry(updates, { key, slot, historyMap, urlMap, imageUrl });
    if (!heroFallback && candidate) heroFallback = candidate;
  }

  for (const field of COVER_FIELDS) {
    if (contentData[field] === imageUrl) updates[field] = heroFallback || undefined;
  }
  const secondary = contentData.secondaryImageUrls;
  if (Array.isArray(secondary) && secondary.includes(imageUrl)) {
    const remaining = secondary.filter((url) => url !== imageUrl);
    updates.secondaryImageUrls = remaining.length > 0 ? remaining : undefined;
  }
  return updates;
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
  for (const field of COVER_FIELDS) {
    if (contentData[field] === oldUrl) updates[field] = newUrl;
  }
  const secondary = contentData.secondaryImageUrls;
  if (Array.isArray(secondary) && secondary.includes(oldUrl)) {
    updates.secondaryImageUrls = secondary.map((u) => (u === oldUrl ? newUrl : u));
  }
  return updates;
}

function isPreconditionFailed(error) {
  return error?.code === 412 || error?.statusCode === 412 || error?.status === 412;
}

/**
 * Read-decide-write a single `content` document using its `_etag` as `ifMatch`
 * when present, retrying on 412 Precondition Failed so concurrent edits are
 * never silently overwritten.
 */
export async function patchContentWithEtag(store, contentId, computePatch) {
  for (let attempt = 0; attempt < ETAG_RETRIES; attempt += 1) {
    const doc = await store.readDoc('content', contentId, contentId);
    if (!doc) return false;
    const updates = computePatch(doc);
    if (!updates || Object.keys(updates).length === 0) return false;
    try {
      const opts = doc._etag ? { ifMatch: doc._etag } : undefined;
      if (opts) await store.patchDoc('content', contentId, updates, opts);
      else await store.patchDoc('content', contentId, updates);
      return true;
    } catch (error) {
      if (!isPreconditionFailed(error) || attempt === ETAG_RETRIES - 1) throw error;
    }
  }
  return false;
}

/** Propagate a replacement URL to every non-deleted content doc referencing `oldUrl` (fails closed). */
export async function propagateImageUrl(store, referenceQuery, oldUrl, newUrl, { nowIso, who }) {
  if (!oldUrl || !newUrl || oldUrl === newUrl || typeof store.queryDocs !== 'function') return 0;
  const referencing = await store.queryDocs('content', referenceQuery, [{ name: '@u', value: oldUrl }]);
  let count = 0;
  for (const stub of referencing || []) {
    const patched = await patchContentWithEtag(store, stub.id, (doc) => {
      const updates = buildContentImageReplaceUpdates(doc, oldUrl, newUrl);
      return Object.keys(updates).length > 0 ? { ...updates, updatedAt: nowIso, updatedBy: who } : {};
    });
    if (patched) count += 1;
  }
  return count;
}
