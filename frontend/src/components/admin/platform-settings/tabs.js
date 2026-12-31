/**
 * Platform settings' tabs, and the tab a `?tab=` value lands on (#571).
 *
 * Kept out of the page module so a link elsewhere can name a tab without
 * pulling the lazily loaded page into the main bundle. It imports nothing.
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
  // Labelled "Reminders" until 2026-12-30, when every alert setting became
  // findable here (AlertSettingsTab.jsx). The id, and every link, is unchanged.
  { id: 'reminders', label: 'Alerts and reminders' },
  { id: 'schedules', label: 'Scheduled tasks' },
  { id: 'history', label: 'Change history' },
]);

/** The Tab every alert setting is found from, and its address. */
export const ALERT_SETTINGS_TAB = 'reminders';
export const ALERT_SETTINGS_HREF = `/admin/platform-settings?tab=${ALERT_SETTINGS_TAB}`;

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
