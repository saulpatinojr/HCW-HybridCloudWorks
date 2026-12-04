/**
 * The Newsletter Hub's tabs, and where old addresses land (#578).
 *
 * Kept out of the page module so the admin shell's Tabs sidebar
 * (config/adminTabs.js) can list them without pulling the lazily loaded page
 * into the main bundle (#1951). It imports nothing.
 *
 * The ids are the `?tab=` values links already use: the Dashboard's
 * "waiting on you" list (`newsletter`, `drafts`), the Calendar
 * (`published`), the Telegram message after the weekly build (`drafts`) and
 * the settings links elsewhere in the admin (`settings`).
 */

export const TABS = Object.freeze([
  { id: 'newsletter', label: 'Newsletter' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'published', label: 'Published' },
  { id: 'audience', label: 'Audience' },
  { id: 'settings', label: 'Settings' },
]);

/** Newsletter, this week's issue, where the page has always opened. */
export const DEFAULT_TAB = 'newsletter';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/**
 * Tabs that moved: a bookmark to one lands where its content went. The
 * Resend connection check was its own tab before it joined Settings. A
 * bookmark to a tab that no longer exists at all (`lists`, `campaigns`)
 * lands on Newsletter.
 */
export const MOVED_TABS = Object.freeze({ connection: 'settings' });

/** The tab to show for a `?tab=` value: its own, where it moved, or Newsletter. */
export function resolveTab(requested) {
  // Own properties only: `?tab=constructor` must not read Object.prototype.
  const id = Object.hasOwn(MOVED_TABS, requested ?? '') ? MOVED_TABS[requested] : requested;
  return TAB_IDS.has(id) ? id : DEFAULT_TAB;
}
