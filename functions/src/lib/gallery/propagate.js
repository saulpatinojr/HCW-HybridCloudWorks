/**
 * Content-document image reference updates:
 *   - `buildContentImageRemovalUpdates`: scrub a deleted image URL across all slots & cover fields.
 *   - `buildContentImageReplaceUpdates`: swap an old image URL for a new immutable URL across all slots & cover fields.
 *   - `propagateImageUrl`: apply replacement across every non-deleted referencing content doc.
 */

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

  for (const field of ['heroImageUrl', 'altCoverImage', 'contentImageUrl', 'coverImage']) {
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
export async function propagateImageUrl(store, usageQuery, oldUrl, newUrl, { nowIso, who }) {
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
