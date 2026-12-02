/**
 * Pure Cosmos patch builder for scrubbing a deleted image URL from every
 * structured image field on a `content` document.
 */
import { COVER_FIELDS, asMatcher, coverHasUrl, coverWithUrlRemoved } from './cover-field.js';

export { COVER_FIELDS };

/** A slot name that is safe to use as the last step of a dotted patch path. */
const SAFE_SLOT_NAME = /^[A-Za-z0-9_-]+$/;
const UNSAFE_SLOT_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const isSafeSlotName = (name) => SAFE_SLOT_NAME.test(name) && !UNSAFE_SLOT_NAMES.has(name);

/**
 * The patch that applies `changes` (slot name → new value, `undefined` to
 * remove the slot) to one of a page's slot objects, `aiImageUrls` or
 * `aiImageHistory`.
 *
 * Slot names are whatever the stored page holds, not a fixed list. A plain
 * name is patched on its own (`aiImageUrls.card`), which leaves the other
 * slots untouched. A name that could not be a safe step in a patch path (it
 * holds a dot, a slash or any other odd character) is never put in a path:
 * the whole object is written back under its own name with the change made.
 */
export function slotUpdates(field, map, changes) {
  const names = Object.keys(changes);
  if (names.length === 0) return {};
  if (names.every(isSafeSlotName)) {
    return Object.fromEntries(names.map((name) => [`${field}.${name}`, changes[name]]));
  }
  const entries = Object.entries(map || {})
    .map(([name, value]) => [name, Object.hasOwn(changes, name) ? changes[name] : value])
    .filter(([, value]) => value !== undefined);
  return { [field]: entries.length > 0 ? Object.fromEntries(entries) : undefined };
}

/**
 * What taking `imageUrl` out of one slot changes. A slot is changed only
 * when the image is really in it (its history or its current URL): a gallery
 * row can outlive the image's place on the page, and deleting such a stale
 * row must not clear the history of the images that replaced it.
 */
function scrubSlotEntry({ key, slot, historyMap, urlMap, same }) {
  const currentHistory = Array.isArray(historyMap[key]) ? historyMap[key] : [];
  const hasInHistory = currentHistory.some(same);
  const hasInUrl = same(urlMap[key]);
  if (!hasInHistory && !hasInUrl) return null;

  const nextHistory = currentHistory.filter((url) => !same(url));
  const fallbackUrl = nextHistory[nextHistory.length - 1] || '';
  return {
    hasInHistory,
    hasInUrl,
    history: nextHistory.length > 0 ? nextHistory : undefined,
    url: fallbackUrl || undefined,
    coverFallback: key === 'hero' || key === slot ? fallbackUrl : '',
  };
}

/**
 * The slot part of a removal: the patch for the slots and their histories,
 * and the earlier image that takes the deleted one's place as a cover (the
 * hero's, or the row's own slot's), '' when there is none.
 */
function slotRemovalUpdates(contentData, { slot, same }) {
  const historyMap = contentData.aiImageHistory || {};
  const urlMap = contentData.aiImageUrls || {};
  const slots = new Set([slot, ...Object.keys(historyMap), ...Object.keys(urlMap)].filter(Boolean));

  let coverFallback = '';
  const historyChanges = {};
  const urlChanges = {};
  for (const key of slots) {
    const scrubbed = scrubSlotEntry({ key, slot, historyMap, urlMap, same });
    if (!scrubbed) continue;
    if (scrubbed.hasInHistory) historyChanges[key] = scrubbed.history;
    if (scrubbed.hasInUrl) urlChanges[key] = scrubbed.url;
    if (!coverFallback && scrubbed.coverFallback) coverFallback = scrubbed.coverFallback;
  }
  return {
    coverFallback,
    updates: {
      ...slotUpdates('aiImageHistory', historyMap, historyChanges),
      ...slotUpdates('aiImageUrls', urlMap, urlChanges),
    },
  };
}

/** The cover fields that name the image, each cleared or given the fallback. */
function coverRemovalUpdates(contentData, same, coverFallback) {
  const updates = {};
  for (const field of COVER_FIELDS) {
    // A cover may be a plain address, one upload or a list of uploads.
    if (coverHasUrl(contentData[field], same)) {
      updates[field] = coverWithUrlRemoved(contentData[field], same, coverFallback);
    }
  }
  return updates;
}

/** The secondary images without the deleted one; the field is deleted when none is left. */
function secondaryRemovalUpdates(contentData, same) {
  const secondary = contentData.secondaryImageUrls;
  if (!Array.isArray(secondary) || !secondary.some(same)) return {};
  const remaining = secondary.filter((url) => !same(url));
  return { secondaryImageUrls: remaining.length > 0 ? remaining : undefined };
}

/**
 * The patch that takes one image off a page.
 *
 * @param {object} contentData the page as read
 * @param {object} target
 * @param {string} target.slot the slot the gallery row was made for, or ''
 * @param {string} target.imageUrl the image's address
 * @param {(value: unknown) => boolean} [target.matches] every address of the
 *   image's file (file-addresses.js); without it only `imageUrl` is matched
 */
export function buildContentImageRemovalUpdates(contentData, { slot, imageUrl, matches }) {
  const same = asMatcher(matches || imageUrl);
  const slots = slotRemovalUpdates(contentData, { slot, same });
  return {
    ...slots.updates,
    ...coverRemovalUpdates(contentData, same, slots.coverFallback),
    ...secondaryRemovalUpdates(contentData, same),
  };
}
