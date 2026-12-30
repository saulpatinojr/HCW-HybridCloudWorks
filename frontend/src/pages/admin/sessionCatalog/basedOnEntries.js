/**
 * Which entries are based on one entry (#2451), for the warning before it is
 * deleted. The catalog's list does not carry the link, so the list is read
 * for the entries that have a profile and then each of those is opened, a few
 * at a time. The catalog is the owner's own talks, so that is a short list.
 */
import { getJSON } from '@/lib/api';
import { CATALOG_ROUTE, entryRoute } from './catalogModel';

/** How many entries are read at once. */
const AT_ONCE = 5;

/** One entry, or null when it was deleted since the list was read (the API's own 404). */
async function readEntry(catalogId) {
  try {
    const answer = await getJSON(entryRoute(catalogId));
    return answer.item;
  } catch (error) {
    if (error?.code === 'NOT_FOUND') return null;
    throw error;
  }
}

/** The entries whose profile says it is based on `catalogId`. Throws when one could not be read. */
export async function readEntriesBasedOn(catalogId) {
  const { items = [] } = await getJSON(CATALOG_ROUTE);
  const ids = items
    .filter((item) => item.profile && item.catalogId !== catalogId)
    .map((item) => item.catalogId);
  const found = [];
  for (let at = 0; at < ids.length; at += AT_ONCE) {
    const entries = await Promise.all(ids.slice(at, at + AT_ONCE).map(readEntry));
    found.push(...entries.filter((entry) => entry?.profile?.basedOn?.catalogId === catalogId));
  }
  return found;
}
