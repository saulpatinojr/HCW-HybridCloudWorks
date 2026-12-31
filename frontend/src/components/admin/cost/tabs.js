/**
 * The Cost page's tabs, and where an old or guessed `?tab=` lands.
 *
 * Kept out of the page module so a link builder (the Decision Center, the
 * calendar's renewal items) can import the route without pulling the lazily
 * loaded page into the main bundle.
 */

export const COST_PATH = '/admin/cost';

export const TABS = Object.freeze([
  { id: 'overview', label: 'Overview' },
  // Labelled "Azure" until #1951 (no Tab is named for a vendor). The id is
  // unchanged, so every `?tab=azure` link written before still opens it.
  { id: 'azure', label: 'Cloud spend' },
  { id: 'ai', label: 'AI' },
  { id: 'services', label: 'Services' },
  // Labelled "Alerts" until 2026-12-30: Health and the Calendar have a Tab of that name too.
  { id: 'alerts', label: 'Cost alerts' },
]);

export const DEFAULT_TAB = 'overview';

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

/**
 * Words someone might reasonably type or bookmark that are not tab ids here,
 * sent to the tab holding what they mean: budgets live on the Cloud spend tab,
 * credits on the AI tab. The settings moved to Platform settings → Alerts and
 * reminders, which the Cost alerts tab links to.
 */
export const MOVED_TABS = Object.freeze({
  budgets: 'azure',
  spend: 'overview',
  subscriptions: 'services',
  credits: 'ai',
  signals: 'alerts',
  settings: 'alerts',
});

/** The tab to show for a `?tab=` value: its own, where it moved, or Overview. */
export function resolveTab(requested) {
  const id = Object.hasOwn(MOVED_TABS, requested) ? MOVED_TABS[requested] : requested;
  return TAB_IDS.has(id) ? id : DEFAULT_TAB;
}

export function tabHref(tab) {
  return `${COST_PATH}?tab=${encodeURIComponent(tab)}`;
}
