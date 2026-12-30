/**
 * The Calendar's tabs. `#alerts` is the address the sign-in pop-up and an
 * alert on the calendar have always used, so it opens the Alerts tab.
 *
 * A tab may name the lowest role it is shown to (`minRole`). The page hides a
 * tab below that role, and the admin search (config/adminSearchIndex.js)
 * leaves it out for the same role, so a tab's name is never shown to someone
 * who cannot open it. The alerts routes need the editor role; what leaves the
 * site (the owner's other calendars) is the owner's alone, on the server too.
 */
export const TABS = Object.freeze([
  { id: 'calendar', label: 'Calendar' },
  { id: 'waiting', label: 'Waiting for a date' },
  { id: 'alerts', label: 'Alerts', minRole: 'editor' },
  { id: 'outside', label: 'Your other calendars', minRole: 'super_admin' },
]);

/** The tab an address opens: its `?tab=`, else `#alerts`, else the calendar. */
export function resolveTab(requested, hash = '') {
  if (TABS.some(({ id }) => id === requested)) return requested;
  return !requested && hash === '#alerts' ? 'alerts' : 'calendar';
}
