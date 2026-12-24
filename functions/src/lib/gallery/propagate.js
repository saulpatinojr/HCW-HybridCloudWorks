/**
 * Content-document image reference replacement & ETag-guarded patching:
 *   - `buildContentImageReplaceUpdates`: swap an old image URL for a new immutable URL.
 *   - `patchContentWithEtag`: read-decide-write with `_etag` `ifMatch` and 412 retry.
 *   - `propagateImageUrl`: apply replacement across every content doc the given query finds.
 */
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { isSoftDeleted } from '../public-read-rules.js';
import { buildContentImageRemovalUpdates, slotUpdates } from './content-removal.js';
import { COVER_FIELDS, asMatcher, coverHasUrl, coverWithUrlReplaced } from './cover-field.js';
import { queryEachAddress, queryEachSpellingUpTo } from './file-addresses.js';
import { parseStorageRef } from './storage-ref.js';
import { REFERENCE_LIMIT } from './usage.js';

/** The most pages one call moves (#2030): the size of one reference read. */
export const PROPAGATE_BATCH = REFERENCE_LIMIT;

export { buildContentImageRemovalUpdates };

const ETAG_RETRIES = 3;

/**
 * The new address for one stored value of the old file: `newUrl`, followed
 * by the query string or fragment the stored value had (`?v=2`, `#x`), so
 * only the base address is replaced (#2094 review, #1977). A `newUrl` that
 * has its own query string or fragment is written as it is.
 */
export function newAddressFor(stored, newUrl) {
  const text = typeof stored === 'string' ? stored.trim() : '';
  const at = text.search(/[?#]/);
  if (at < 0 || /[?#]/.test(newUrl)) return newUrl;
  return `${newUrl}${text.slice(at)}`;
}

/** Swap the old image for its new address in every slot and every slot's history, whatever the slot is called. */
function replaceSlotEntries(contentData, same, swap) {
  const urlMap = contentData.aiImageUrls || {};
  const historyMap = contentData.aiImageHistory || {};
  const urlChanges = {};
  for (const [slot, url] of Object.entries(urlMap)) {
    if (same(url)) urlChanges[slot] = swap(url);
  }
  const historyChanges = {};
  for (const [slot, list] of Object.entries(historyMap)) {
    if (Array.isArray(list) && list.some(same)) {
      historyChanges[slot] = list.map((u) => (same(u) ? swap(u) : u));
    }
  }
  // slotUpdates never builds a patch path from a slot name that is not plain.
  return {
    ...slotUpdates('aiImageUrls', urlMap, urlChanges),
    ...slotUpdates('aiImageHistory', historyMap, historyChanges),
  };
}

/** The cover fields and the secondary images with the old image swapped for the new file. */
function replaceCoverEntries(contentData, same, { swap, facts }) {
  const updates = {};
  for (const field of COVER_FIELDS) {
    // A cover may be a plain address, one upload or a list of uploads; the
    // address is swapped and the field keeps the shape it was stored in. An
    // upload takes the new file's facts, never keeps the old one's.
    if (coverHasUrl(contentData[field], same)) {
      updates[field] = coverWithUrlReplaced(contentData[field], same, swap, facts);
    }
  }
  const secondary = contentData.secondaryImageUrls;
  if (Array.isArray(secondary) && secondary.some(same)) {
    updates.secondaryImageUrls = secondary.map((u) => (same(u) ? swap(u) : u));
  }
  return updates;
}

/**
 * Build a Cosmos patch replacing every reference to the old image with
 * `newUrl`. `matches` (file-addresses.js) recognises every address of the old
 * file; without it only `oldUrl` itself is matched. A stored value with a
 * query string keeps it (`newAddressFor`). A value that already is its new
 * address is never touched, so a second pass over a page changes nothing.
 */
export function buildContentImageReplaceUpdates(contentData, oldUrl, newUrl, matches) {
  return replaceUpdatesFor(contentData, { oldUrl, newUrl, matches });
}

/**
 * `buildContentImageReplaceUpdates`, with `facts` about the new file (its
 * `name`, `type`, `size`) for the uploads in a cover field.
 */
function replaceUpdatesFor(contentData, { oldUrl, newUrl, matches, facts }) {
  if (!oldUrl || !newUrl || oldUrl === newUrl) return {};
  const isOld = asMatcher(matches || oldUrl);
  const swap = (value) => newAddressFor(value, newUrl);
  const same = (value) => isOld(value) && swap(value) !== value;
  return {
    ...replaceSlotEntries(contentData, same, swap),
    ...replaceCoverEntries(contentData, same, { swap, facts }),
  };
}

/**
 * Whether a write was refused because the page or gallery row changed since
 * it was read (HTTP 412): the shared test (isPreconditionFailed in
 * cosmos-precondition.js), and also the number under the name `status`,
 * which this file has accepted since it was written (#1962). Nothing known
 * sends it under that name; it is kept so that moving to the shared test
 * narrowed nothing here (#2051). It has a name of its own because it accepts
 * more than the shared test does.
 */
export function isChangedSinceRead(error) {
  return isPreconditionFailed(error) || error?.status === 412;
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
      if (!isChangedSinceRead(error) || attempt === ETAG_RETRIES - 1) throw error;
    }
  }
  return false;
}

/**
 * The stamp a moved page gets. A live page records who changed it and when,
 * as before. A page in the trash (either marker, the site's shared rule) is
 * moved too, so a restore shows a file that exists, but its "last edited"
 * stamp is left alone: nobody edited it (#2030).
 */
const editStampFor = (doc, { nowIso, who }) =>
  isSoftDeleted(doc) ? {} : { updatedAt: nowIso, updatedBy: who };

/**
 * The pages naming the old file, by any of its addresses, up to one batch.
 * `referenceQueries` is either one query, asked once for each address, or
 * the pair usage.js `REPLACE_REFERENCES_QUERIES` gives: the exact question,
 * and the one for an address followed by a query string (#2094 review).
 * That second one is asked only for files this site stores. On another site
 * `?w=800` can be another picture, and `file.matches` does not take it for
 * this one, so a page found that way would never be moved and the replace
 * would never finish.
 * @returns {Promise<object[]>}
 */
export async function pagesNamingFile(store, referenceQueries, addresses) {
  if (typeof referenceQueries === 'string') {
    const found = await queryEachAddress(store, 'content', referenceQueries, addresses);
    return found.slice(0, PROPAGATE_BATCH);
  }
  const { rows } = await queryEachSpellingUpTo(
    store,
    'content',
    { ...referenceQueries, suffixable: addresses.filter((address) => parseStorageRef(address)) },
    addresses,
    PROPAGATE_BATCH
  );
  return rows;
}

/**
 * Move every page that names the old file over to `newUrl`.
 *
 * `old` is the file as file-addresses.js describes it: `referenceQueries`
 * (see `pagesNamingFile`) is asked for each of its addresses, and each page
 * found is rewritten wherever it names the file by any of them. Fails closed: a failed read or
 * write throws. Safe to run again: a page already moved gives an empty patch
 * and is not written.
 *
 * @param {{ imageUrl: string, addresses: string[], matches: Function }} old
 * @param {{ nowIso: string, who: string, facts?: object }} edit `facts` are the
 *   new file's `name`, `type` and `size`, for an upload in a cover field
 * @returns {Promise<number>} the pages written
 */
export async function propagateImageUrl(store, referenceQueries, old, newUrl, { nowIso, who, facts }) {
  if (!old?.imageUrl || !newUrl || old.imageUrl === newUrl) return 0;
  if (typeof store.queryDocs !== 'function') return 0;
  // One batch per call, however many spellings the file has: each spelling
  // is asked for up to `REFERENCE_LIMIT` pages, and the pages found are
  // joined, so without the cut one call could move several batches. A page
  // left over still names the old file, so the caller's next pass finds it
  // (#2030).
  const referencing = await pagesNamingFile(store, referenceQueries, old.addresses);
  let count = 0;
  for (const stub of referencing) {
    const patched = await patchContentWithEtag(store, stub.id, (doc) => {
      const updates = replaceUpdatesFor(doc, {
        oldUrl: old.imageUrl,
        newUrl,
        matches: old.matches,
        facts,
      });
      return Object.keys(updates).length > 0
        ? { ...updates, ...editStampFor(doc, { nowIso, who }) }
        : {};
    });
    if (patched) count += 1;
  }
  return count;
}
