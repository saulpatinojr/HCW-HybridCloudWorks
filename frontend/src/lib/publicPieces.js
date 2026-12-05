/**
 * Every piece a visitor can open, read once for the admin pages that list
 * them: Live Pages and the Link Hub (#1992).
 *
 * The server answers `public=true` by the public site's own rule
 * (isPublicDocument), ordered by `_ts`, the time Cosmos last wrote the
 * document. Every document carries `_ts`, so the order leaves nothing out,
 * which an order by `publishedAt` did: Cosmos drops a document without the
 * field it orders by, so a live page with no publish date was never listed.
 *
 * A server from before #1992 does not know `_ts` as an order and answers 400.
 * It also ignores `public`, so `public=true` alone would bring back 500 of
 * every status in no order, and the container holds more pieces than that.
 * So on a 400 the list is read the way that server can answer it: the pieces
 * with the Live flag, and the pieces with a published status, merged. That
 * covers a piece published without "mark live", which `live=true` alone left
 * out. Each row is then held to isLiveRecord, the browser's copy of the rule.
 */
import { getJSON } from '@/lib/api';
import { isLiveRecord, PUBLIC_STATUSES } from './livePages.js';

export const PUBLIC_PIECES_QUERY = 'cms/content?public=true&sort=_ts&limit=500';

/** The two reads a server from before #1992 can answer. */
export const PUBLIC_PIECES_OLD_SERVER_QUERIES = Object.freeze([
  'cms/content?live=true&limit=500',
  `cms/content?status=${[...PUBLIC_STATUSES].join(',')}&limit=500`,
]);

function mergeById(lists) {
  const byId = new Map();
  for (const list of lists) {
    for (const item of list?.items || []) {
      const key = item?.id ?? item?.contentId;
      if (key !== undefined && key !== null && !byId.has(key)) byId.set(key, item);
    }
  }
  return [...byId.values()];
}

/**
 * The public pieces, as rows the rule admits. Throws what getJSON throws,
 * apart from the older server's 400 for the order, which it answers with the
 * two reads above.
 */
export async function fetchPublicPieces() {
  let items;
  try {
    const res = await getJSON(PUBLIC_PIECES_QUERY);
    items = res?.items || [];
  } catch (error) {
    if (error?.status !== 400) throw error;
    const lists = await Promise.all(PUBLIC_PIECES_OLD_SERVER_QUERIES.map((q) => getJSON(q)));
    items = mergeById(lists);
  }
  return items.filter(isLiveRecord);
}
