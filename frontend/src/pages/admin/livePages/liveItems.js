/**
 * How Live Pages describes, selects and deletes a live record — pure
 * functions out of LivePagesPage.jsx so the page is a composition root with
 * one return (PR #841).
 */
import { getCanonicalContentType } from '@/lib/contentModel';
import { toMillis } from '@/lib/dateUtils';
import { getLiveUrl, hasAnyAddressValue, isLiveRecord } from '@/lib/livePages';

export function getProvider(item) {
  return item['Cloud Provider'] || item.cloudProvider || item.provider || 'Unknown';
}

export function getTitle(item) {
  return item.Title || item.title || 'Untitled';
}

const TYPE_LABELS = {
  framework: 'Framework',
  architecture: 'Architecture',
  coder_corner: 'Coder Corner',
  interview: 'Interview',
  news: 'News',
  blog: 'Blog',
};

/**
 * The type's name as a reader says it ("Coder Corner", not `coder_corner`).
 * Live Pages and the Editor list both show it, so a piece's type reads the
 * same on both (#2064).
 */
export function getTypeLabel(item) {
  return TYPE_LABELS[getCanonicalContentType(item)] || 'Blog';
}

export function getRecencyScore(item) {
  return Math.max(
    toMillis(item?.publishedDate),
    toMillis(item?.datePublished),
    toMillis(item?.['Published At']),
    toMillis(item?.blogPublishedAt),
    toMillis(item?.publishedAt),
    toMillis(item?.updatedAt),
    toMillis(item?.createdAt)
  );
}

/** The editor opens the source record when the live one carries a pointer to it. */
export function editorTargetId(item) {
  return [item.sourceContentId, item.publishedContentId, item.id].find(Boolean) ?? '';
}

/** The live URL as a dedupe key: trimmed and lower-cased, '' when the record has none. */
export function liveUrlKey(item) {
  return String(getLiveUrl(item) || '')
    .trim()
    .toLowerCase();
}

/**
 * What tells one row from another: its live URL (liveUrlKey), so a content
 * record and the legacy blog at the same address are one row. A row with no
 * web address is told apart by where it came from and its id instead, so two
 * such rows never count as the same one. The page's "archived here" list is
 * kept by this key too (useLivePageArchive.jsx).
 */
export function liveRowKey(item) {
  return liveUrlKey(item) || liveRecordKey(item);
}

/**
 * One record's own name on the page: where it came from and its id. The two
 * stores can each hold a record with the same id, and both can be on the
 * page at once (two rows with no web address are never merged), so the id
 * alone does not tell two rows apart. The page keys each drawn row by this,
 * and so does "this row is being archived".
 */
export function liveRecordKey(item) {
  return `${item.__source}:${item.id}`;
}

/**
 * Whether a record belongs on the page at all: live, with something on it an
 * address could come from, and not archived here since load.
 *
 * "Something an address could come from" and not "an address" (#1976): a
 * live page whose stored address is not a web address is still open to
 * visitors, so it stays listed, and its row says it has no web address
 * (LivePageRow.jsx). A live record with nothing to make an address from was
 * never listed and is not now.
 */
function isShowable(item, locallyDeletedKeys) {
  return isLiveRecord(item) && hasAnyAddressValue(item) && !locallyDeletedKeys[liveRowKey(item)];
}

function matchesQuery(item, normalizedQuery) {
  return [getTitle(item), getProvider(item), getTypeLabel(item), getLiveUrl(item)]
    .join(' ')
    .toLowerCase()
    .includes(normalizedQuery);
}

/**
 * The rows the page lists: content records plus, when asked, the legacy
 * blogs; only live records that hold something an address could come from
 * (isShowable); one row per URL, and one per record for those with no web
 * address; those matching the search; newest first.
 */
export function selectLiveItems({
  contentItems,
  blogItems,
  includeLegacyPages,
  locallyDeletedKeys,
  query,
}) {
  const normalizedQuery = query.trim().toLowerCase();
  const mergedItems = [
    ...(contentItems || []).map((item) => ({ ...item, __source: 'content' })),
    ...(includeLegacyPages
      ? (blogItems || []).map((item) => ({ ...item, __source: 'blogs' }))
      : []),
  ];

  const seen = new Set();
  const deduped = mergedItems.filter((item) => {
    if (!isShowable(item, locallyDeletedKeys)) return false;
    const key = liveRowKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return deduped
    .filter((item) => !normalizedQuery || matchesQuery(item, normalizedQuery))
    .sort((a, b) => getRecencyScore(b) - getRecencyScore(a));
}
