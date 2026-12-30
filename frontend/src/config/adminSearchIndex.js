/**
 * What the admin search box (the command palette) can find besides Pages:
 * every Tab of every Page, and every setting on the settings index.
 *
 * NOTHING IS TYPED HERE TWICE. The Tabs are read from each Page's own
 * `tabs.js` (its `TABS` list), found by looking in the two folders they live
 * in, so a Tab added to a Page is found by the search with no second list.
 * The settings are the rows Platform settings → All settings already draws
 * (components/admin/platform-settings/settingsIndex.js).
 *
 * WHICH PAGE A `tabs.js` BELONGS TO is worked out in this order:
 *
 *   1. a `…_PATH` it exports that is a Page's route (most do);
 *   2. its folder's name, when that is a Page's id (calendar, health);
 *   3. `TAB_FOLDER_PAGES` below, for a folder that keeps an older name and
 *      whose `tabs.js` says it imports nothing.
 *
 * A `tabs.js` that none of the three places is listed in `UNPLACED_TAB_FOLDERS`,
 * and adminSearchIndex.test.js fails while that list is not empty.
 *
 * CUT TO THE ROLE. Every entry carries its Page, and the palette asks only
 * for the Pages the signed-in role is shown, so a Tab or a setting of a Page
 * the role cannot open is never offered.
 */
import { NAV_ITEMS, navItemById } from './adminNav';
import { SETTINGS_INDEX } from '@/components/admin/platform-settings/settingsIndex';

/** Every Page's `tabs.js`, by its file path. */
const TAB_MODULES = import.meta.glob(
  ['../components/admin/*/tabs.js', '../pages/admin/*/tabs.js'],
  { eager: true }
);

/**
 * Folders whose name is not their Page's id and whose `tabs.js` exports no
 * route: the folder, then the Page's id in the nav registry.
 */
const TAB_FOLDER_PAGES = Object.freeze({
  newsletter: 'newsletter-hub',
  'search-console': 'search-insights',
});

/** The Page whose route this is, or null. */
const pageAt = (route) => NAV_ITEMS.find((item) => item.to === route) || null;

/** The Page a `tabs.js` names by a `…_PATH` export that is a Page's route, or null. */
function pageByPathExport(module) {
  const routes = Object.entries(module)
    .filter(([name, value]) => name.endsWith('_PATH') && typeof value === 'string')
    .map(([, value]) => value);
  return routes.map(pageAt).find(Boolean) || null;
}

/** The Page a `tabs.js` in `folder` belongs to, or null when nothing places it. */
function pageForTabs(folder, module) {
  return (
    pageByPathExport(module) ||
    navItemById(folder) ||
    navItemById(TAB_FOLDER_PAGES[folder] ?? '') ||
    null
  );
}

/** The address that opens `page` on the Tab `id`: the Page's own `tabHref`, or `?tab=`. */
function tabAddress(module, page, id) {
  if (typeof module.tabHref === 'function') return module.tabHref(id);
  return `${page.to}?tab=${encodeURIComponent(id)}`;
}

/** Every `tabs.js` as `{ folder, module, page }`, in file order. */
const TAB_FILES = Object.entries(TAB_MODULES).map(([file, module]) => {
  const folder = file.split('/').at(-2);
  return { folder, module, page: pageForTabs(folder, module) };
});

/** The folders of every `tabs.js` no Page could be found for. Empty when all is well. */
export const UNPLACED_TAB_FOLDERS = Object.freeze(
  TAB_FILES.filter(({ page }) => !page).map(({ folder }) => folder)
);

/**
 * Every Page that has Tabs, with them: `{ page, folder, tabs: [{ id, label, to }] }`.
 * `to` is the address that opens the Page on that Tab.
 */
export const PAGE_TABS = Object.freeze(
  TAB_FILES.filter(({ page, module }) => page && Array.isArray(module.TABS)).map(
    ({ folder, module, page }) => ({
      page,
      folder,
      tabs: module.TABS.map((tab) => ({
        id: tab.id,
        label: tab.label,
        to: tabAddress(module, page, tab.id),
      })),
    })
  )
);

/** One Tab as a search entry: found by its own name, shown with its Page's. */
const tabEntry = (page, tab) => ({
  id: `tab-${page.id}-${tab.id}`,
  kind: 'tab',
  label: tab.label,
  page,
  tabLabel: tab.label,
  to: tab.to,
});

/** Every Tab of every Page, as search entries. */
export const TAB_ENTRIES = Object.freeze(
  PAGE_TABS.flatMap(({ page, tabs }) => tabs.map((tab) => tabEntry(page, tab)))
);

/** The label of the Tab `tabId` on `page`, or '' when the Page has no such Tab. */
function tabLabelOn(page, tabId) {
  const tabs = PAGE_TABS.find((entry) => entry.page === page)?.tabs ?? [];
  return tabs.find((tab) => tab.id === tabId)?.label ?? '';
}

/**
 * One settings row as a search entry. The Page and the Tab are read from the
 * row's address, never from its "Edited in" sentence, so the entry names the
 * Tab as it is called today.
 */
function settingEntry(row) {
  const [route, query = ''] = row.href.split('?');
  const page = pageAt(route);
  const tabId = new URLSearchParams(query).get('tab') ?? '';
  return {
    id: `setting-${row.id}`,
    kind: 'setting',
    label: row.label,
    page,
    tabId,
    tabLabel: page ? tabLabelOn(page, tabId) : '',
    to: row.href,
  };
}

/** Every settings row as a search entry, whether or not its Page was found (the test reads this). */
export const ALL_SETTING_ENTRIES = Object.freeze(SETTINGS_INDEX.map(settingEntry));

/**
 * The settings the search offers: those whose Page exists, without a row that
 * is only its Tab's own name ("Reminders" on the Reminders Tab), because the
 * Tab is already found and opens the same place.
 */
export const SETTING_ENTRIES = Object.freeze(
  ALL_SETTING_ENTRIES.filter((entry) => entry.page && entry.label !== entry.tabLabel)
);

/** The Tabs and settings on the Pages in `pages` (the ones a role is shown). */
export function searchEntriesFor(pages) {
  const shown = new Set(pages);
  return [...TAB_ENTRIES, ...SETTING_ENTRIES].filter((entry) => shown.has(entry.page));
}

/** Where an entry is, in words: "Platform settings → Audio", or the Page alone. */
export function entryPlace(entry) {
  return entry.tabLabel ? `${entry.page.label} → ${entry.tabLabel}` : entry.page.label;
}

/** The words typed, lower case. */
const wordsOf = (query) =>
  String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

/**
 * The entries that carry every word typed. A word may be in the entry's own
 * name or in its Page's or Tab's, so "cost alerts" finds the Alerts Tab on
 * Cost; but at least one word must be in the entry's own name, so typing a
 * Page's name alone lists the Page and not every Tab on it. Nothing typed
 * finds nothing: the palette opens on the Pages.
 */
export function filterEntries(query, entries) {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  return entries.filter((entry) => {
    const own = entry.label.toLowerCase();
    const all = `${own} ${entryPlace(entry)}`.toLowerCase();
    return words.every((word) => all.includes(word)) && words.some((word) => own.includes(word));
  });
}
