/**
 * How the Editor list reads an item — its type, provider and public URL —
 * and the filters and sorts its boards apply. Shared by EditorListPage and
 * its Archive board (PR #841 split).
 */
import { byNewest, toMillis } from '@/lib/dateUtils';
import { getLiveUrl } from '@/lib/livePages';
import { getCanonicalContentType } from '@/lib/contentModel';

/**
 * The status the Archive board lists, and the one Live Pages' Archive moves
 * a page into (AP-F13, #937): one name, so "deleting a live page moves it to
 * the Archive board" is the same word on both sides.
 */
export const ARCHIVED_STATUS = 'archived';

/** The type's name as Live Pages shows it ("Coder Corner"), so the Editor list reads the same (#2064). */
export { getTypeLabel } from '@/pages/admin/livePages/liveItems';

export function getContentType(item) {
  return getCanonicalContentType(item);
}

/** The one live-URL rule every surface shares (lib/livePages.js, ADR 0033 §2). */
export const getPublicUrl = (item) => getLiveUrl(item) || null;

export function getProviderDisplay(item) {
  return item['Cloud Provider'] || item.cloudProvider || '—';
}

// A content type is a label, not a state, so every type's chip is the same
// grey; the word on the chip says which type it is.
const TYPE_CHIP = 'bg-muted text-foreground';

export const TYPE_BADGE = {
  blog: TYPE_CHIP,
  framework: TYPE_CHIP,
  architecture: TYPE_CHIP,
  coder_corner: TYPE_CHIP,
  interview: TYPE_CHIP,
  news: TYPE_CHIP,
};

export function matchesProviderFilter(item, providerFilter) {
  if (providerFilter === 'All') return true;
  const raw = (item['Cloud Provider'] || item.cloudProvider || '').toLowerCase();
  return raw.includes(providerFilter.toLowerCase());
}

export function matchesItemSearch(item, queryText) {
  const query = queryText.trim().toLowerCase();
  if (!query) return true;
  const title = String(item.Title || item.title || '').toLowerCase();
  const provider = String(item['Cloud Provider'] || item.cloudProvider || '').toLowerCase();
  return title.includes(query) || provider.includes(query);
}

export function filterByType(items, typeFilter) {
  if (typeFilter === 'all') return items;
  return items.filter((item) => getContentType(item) === typeFilter);
}

// Every comparator in this file was timestamp-object-only, so against the ISO strings
// Cosmos returns each scored 0 and the sorts were permanent no-ops — the lists
// rendered in raw Cosmos order while the controls appeared to work
// (T-304).
const sortByPublishedDateDesc = byNewest('blogPublishedAt');
const sortByUpdatedDateDesc = byNewest('updatedAt', 'blogEditedAt');

export function filterAndSortLiveItems(items, typeFilter, searchText) {
  const byType = filterByType(items, typeFilter);
  const bySearch = byType.filter((item) => matchesItemSearch(item, searchText));
  return [...bySearch].sort(sortByPublishedDateDesc);
}

export function filterAndSortDraftItems(items, typeFilter, searchText) {
  const notLive = items.filter((item) => item.Live !== true);
  const byType = filterByType(notLive, typeFilter);
  const bySearch = byType.filter((item) => matchesItemSearch(item, searchText));
  return [...bySearch].sort(sortByUpdatedDateDesc);
}

/**
 * When a page was archived, as a number to sort on: its archived date, or its
 * updated date for a page that has no archived date (one archived before that
 * date was kept). The row shows its date by the same rule, so the order
 * matches the dates that are read. It used to be the later of the two dates,
 * so a page edited after it was archived moved to the top under a date the
 * row did not show (#2064).
 */
const archivedMillis = (item = {}) => toMillis(item.archivedAt) || toMillis(item.updatedAt);

// Each comparison here is written in the "desc" order: newest first for a
// date, Z to A for the technology. compareArchivedItems turns it round for
// "asc". The dates were turned round for "desc" before, so the board opened
// oldest first under an arrow that pointed down (#2064).
const ARCHIVE_SORT_DESC = {
  archivedAt: (a, b) => archivedMillis(b) - archivedMillis(a),
  publishedAt: byNewest('blogPublishedAt'),
  provider: (a, b) => getProviderDisplay(b).localeCompare(getProviderDisplay(a)),
};

function compareArchivedItems(a, b, archiveSortField, archiveSortDir) {
  const compare = ARCHIVE_SORT_DESC[archiveSortField];
  if (!compare) return 0;
  return archiveSortDir === 'asc' ? compare(b, a) : compare(a, b);
}

export function filterAndSortArchivedItems(
  items,
  archiveProviderFilter,
  archiveSearch,
  archiveSortField,
  archiveSortDir
) {
  const byProvider =
    archiveProviderFilter === 'All'
      ? items
      : items.filter((item) => matchesProviderFilter(item, archiveProviderFilter));
  const query = archiveSearch.trim().toLowerCase();
  const bySearch =
    query.length === 0
      ? byProvider
      : byProvider.filter((item) =>
          String(item.Title || item.title || '')
            .toLowerCase()
            .includes(query)
        );
  return [...bySearch].sort((a, b) => compareArchivedItems(a, b, archiveSortField, archiveSortDir));
}
