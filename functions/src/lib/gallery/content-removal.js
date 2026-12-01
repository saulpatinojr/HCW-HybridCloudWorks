/**
 * Pure Cosmos patch builder for scrubbing a deleted image URL from every
 * structured image field on a `content` document.
 */

export const COVER_FIELDS = Object.freeze([
  'heroImageUrl',
  'altCoverImage',
  'contentImageUrl',
  'coverImage',
  'Cover Image',
]);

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
