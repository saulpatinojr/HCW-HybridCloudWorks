/**
 * The gallery list's "Used in" for each row, read from the usage index the
 * list builds once (listing.js `buildContentUsageIndex`). Split out of
 * listing.js so each file stays small (#2030).
 */
import { parseStorageRef } from './storage-ref.js';

/** The stored file (`container/blobName`) a value names, or '' when it names none. */
function storedFileOf(value) {
  const ref = parseStorageRef(value);
  return ref ? `${ref.container}/${ref.blobName}` : '';
}

const useKey = (entry) => `${entry.id}\n${entry.field}`;

/**
 * The uses with each page and field once, in the order first seen. By key,
 * not by looking through the list for each one: thousands of pages can share
 * one cover, and that took seconds.
 */
export function onePerField(entries) {
  const byKey = new Map();
  for (const entry of entries) if (!byKey.has(useKey(entry))) byKey.set(useKey(entry), entry);
  return [...byKey.values()];
}

/**
 * The usage index regrouped by stored file: every address that parses to the
 * same file (file-addresses.js `sameFileMatcher` reads them the same way)
 * under one key. Built once for the whole listing, so a row's uses are a few
 * map reads, not a scan of the index per row (#2030).
 */
export function usageByStoredFile(index) {
  const byFile = new Map();
  for (const [url, entries] of index) {
    const key = storedFileOf(url);
    if (!key) continue;
    const list = byFile.get(key) || [];
    for (const entry of entries) list.push(entry);
    byFile.set(key, list);
  }
  return byFile;
}

/**
 * The uses of one row's file: the pages naming its exact address, and every
 * page naming the stored file its `imageUrl` or `storagePath` points at, by
 * any spelling. The same answer `usesOfFile` gives the details dialog for the
 * pages the list read; a page that names the file twice in one field is
 * listed once.
 */
export function usesOfRow(usage, byFile, item) {
  const files = new Set([item.storagePath, item.imageUrl].map(storedFileOf).filter(Boolean));
  const found = [usage.get(item.imageUrl.trim()) || [], ...[...files].map((f) => byFile.get(f) || [])];
  return onePerField(found.flat());
}
