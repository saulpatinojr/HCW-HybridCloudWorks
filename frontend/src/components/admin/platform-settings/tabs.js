/**
 * Platform Settings' tabs, and the tab a `?tab=` value lands on (#571).
 *
 * Kept out of the page module so the admin shell's Tabs sidebar
 * (config/adminTabs.js) can list them without pulling the lazily loaded page
 * into the main bundle (#1951). It imports nothing.
 *
 * A tab is one entry here plus its panel in PlatformSettingsPage's `PANELS`.
 * The ids are the `?tab=` values links already use (the Dashboard's reminder
 * links, the Health page's fix links, the runbooks), so they never change.
 */

export const TABS = Object.freeze([
  { id: 'index', label: 'All settings' },
  { id: 'platform', label: 'Platform' },
  { id: 'content', label: 'Content defaults' },
  { id: 'taxonomy', label: 'Content types & origins' },
  { id: 'social', label: 'Social automation' },
  { id: 'audio', label: 'Audio' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'schedules', label: 'Scheduled tasks' },
  { id: 'history', label: 'Change history' },
]);

/** All settings, the index, where the page has always opened. */
export const DEFAULT_TAB = 'index';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/**
 * The tab to show for a `?tab=` value: its own, or the index. This page has
 * never had a renamed tab, so there is no list of old ids to send on.
 */
export function resolveTab(requested) {
  return TAB_IDS.has(requested) ? requested : DEFAULT_TAB;
}
