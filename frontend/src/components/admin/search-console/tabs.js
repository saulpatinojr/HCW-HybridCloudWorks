/**
 * Search Insights' tabs, and where guessed addresses land (#1612).
 *
 * Kept out of the page module, and out of lib/searchConsole.js (which turns
 * Google's codes into words and is only needed once the page is open), so
 * the admin shell's Tabs sidebar (config/adminTabs.js) can list them without
 * pulling either into the main bundle (#1951). It imports nothing.
 * lib/searchConsole.js passes these on, so code that read them there still
 * does.
 *
 * The folder keeps the product's name, as the page's other files do; only
 * the Page's label, address and nav id changed in #1951.
 */

/** The page's tabs. Deep links are `?tab=`. */
export const TABS = Object.freeze([
  { id: 'performance', label: 'Performance' },
  { id: 'indexing', label: 'Indexing' },
  { id: 'sitemaps', label: 'Sitemaps' },
]);

export const DEFAULT_TAB = 'performance';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/** Words someone might type or bookmark, sent to the tab that holds them. */
export const MOVED_TABS = Object.freeze({
  pages: 'indexing',
  coverage: 'indexing',
  inspection: 'indexing',
  traffic: 'performance',
  queries: 'performance',
  sitemap: 'sitemaps',
});

/** The tab to show for a `?tab=` value: its own, where it moved, or Performance. */
export function resolveTab(requested) {
  const id = Object.hasOwn(MOVED_TABS, requested ?? '') ? MOVED_TABS[requested] : requested;
  return TAB_IDS.has(id) ? id : DEFAULT_TAB;
}
