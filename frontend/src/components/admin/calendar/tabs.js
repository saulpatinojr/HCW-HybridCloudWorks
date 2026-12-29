/**
 * The Calendar's tabs. `#alerts` is the address the sign-in pop-up and an
 * alert on the calendar have always used, so it opens the Alerts tab.
 */
export const TABS = Object.freeze([
  { id: 'calendar', label: 'Calendar' },
  { id: 'waiting', label: 'Waiting for a date' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'outside', label: 'Your other calendars' },
]);

/** The tab an address opens: its `?tab=`, else `#alerts`, else the calendar. */
export function resolveTab(requested, hash = '') {
  if (TABS.some(({ id }) => id === requested)) return requested;
  return !requested && hash === '#alerts' ? 'alerts' : 'calendar';
}
