/**
 * Content-document image reference replacement & ETag-guarded patching:
 *   - `buildContentImageReplaceUpdates`: swap an old image URL for a new immutable URL.
 *   - `patchContentWithEtag`: read-decide-write with `_etag` `ifMatch` and 412 retry.
 *   - `propagateImageUrl`: apply replacement across every content doc the given query finds.
 */
import { buildContentImageRemovalUpdates, slotUpdates } from './content-removal.js';
import { COVER_FIELDS, coverHasUrl, coverWithUrlReplaced } from './cover-field.js';

export { buildContentImageRemovalUpdates };

const ETAG_RETRIES = 3;

/** Swap `oldUrl` for `newUrl` in every slot and every slot's history, whatever the slot is called. */
function replaceSlotEntries(contentData, oldUrl, newUrl) {
  const urlMap = contentData.aiImageUrls || {};
  const historyMap = contentData.aiImageHistory || {};
  const urlChanges = {};
  for (const [slot, url] of Object.entries(urlMap)) {
    if (url === oldUrl) urlChanges[slot] = newUrl;
  }
  const historyChanges = {};
  for (const [slot, list] of Object.entries(historyMap)) {
    if (Array.isArray(list) && list.includes(oldUrl)) {
      historyChanges[slot] = list.map((u) => (u === oldUrl ? newUrl : u));
    }
  }
  // slotUpdates never builds a patch path from a slot name that is not plain.
  return {
    ...slotUpdates('aiImageUrls', urlMap, urlChanges),
    ...slotUpdates('aiImageHistory', historyMap, historyChanges),
  };
}

/** Build a Cosmos patch replacing every reference to `oldUrl` with `newUrl`. */
export function buildContentImageReplaceUpdates(contentData, oldUrl, newUrl) {
  if (!oldUrl || !newUrl || oldUrl === newUrl) return {};
  const updates = replaceSlotEntries(contentData, oldUrl, newUrl);
  for (const field of COVER_FIELDS) {
    // A cover may be a plain address, one upload or a list of uploads; the
    // address is swapped and the field keeps the shape it was stored in.
    if (coverHasUrl(contentData[field], oldUrl)) {
      updates[field] = coverWithUrlReplaced(contentData[field], oldUrl, newUrl);
    }
  }
  const secondary = contentData.secondaryImageUrls;
  if (Array.isArray(secondary) && secondary.includes(oldUrl)) {
    updates.secondaryImageUrls = secondary.map((u) => (u === oldUrl ? newUrl : u));
  }
  return updates;
}

/** Whether a write was refused because the document changed since it was read (HTTP 412). */
export function isPreconditionFailed(error) {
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

/**
 * Swap `oldUrl` for `newUrl` on every content doc `referenceQuery` finds
 * (fails closed: a failed read or write throws). Safe to run again: a page
 * already moved gives an empty patch and is not written.
 */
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
