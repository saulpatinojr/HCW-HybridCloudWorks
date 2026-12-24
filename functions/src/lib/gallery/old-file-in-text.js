/**
 * Whether a page still names a file of the old Google storage anywhere in it.
 *
 * The other checks before a delete compare whole addresses in image fields.
 * An old file goes by several (two hosts, any token), and older articles
 * name it in their text, where the site now draws it from the same public
 * copy (legacy-storage.js). So before that copy is deleted, every page is
 * asked whether it holds the file's own name, however the address around it
 * is spelled. A page in the trash counts, because it can be restored. A read
 * that fails counts as "yes" (file-addresses.js), so the file is kept.
 */
import { anyDocumentNames } from './file-addresses.js';
import { legacyAddress } from './legacy-storage.js';

export const PAGE_HOLDING_QUERY = 'SELECT TOP 1 c.id FROM c WHERE CONTAINS(ToString(c), @u)';
const PAGE_CONTAINERS = Object.freeze(['content', 'blogs']);

export async function pageTextNamesOldFile(store, imageUrl) {
  const name = legacyAddress(imageUrl)?.path.split('/').pop();
  if (!name) return false;
  const spellings = [...new Set([name, encodeURIComponent(name), encodeURI(name)])];
  for (const container of PAGE_CONTAINERS) {
    if (await anyDocumentNames(store, container, PAGE_HOLDING_QUERY, spellings)) return true;
  }
  return false;
}
