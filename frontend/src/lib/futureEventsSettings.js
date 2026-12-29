/**
 * The settings of Speaking → Events to apply to: what each may be, its words and
 * what it is until the owner picks. The server's list
 * (functions/src/lib/admin-integrations/future-events-settings.js) decides
 * what may be saved; futureEventsSettings.test.js fails when the two differ.
 */
export const FUTURE_EVENTS_CHOICES = Object.freeze({
  view: Object.freeze([
    'all',
    'open',
    '',
    'interested',
    'applied',
    'accepted',
    'declined',
    'not_going',
  ]),
  sort: Object.freeze(['event', 'close']),
  daysKept: Object.freeze([7, 14, 30, 60, 90, 0]),
  warnDays: Object.freeze([3, 7, 14, 30]),
  match: Object.freeze([60, 70, 80, 90, 0]),
});

export const FUTURE_EVENTS_DEFAULTS = Object.freeze({
  view: 'all',
  sort: 'event',
  daysKept: 30,
  warnDays: 7,
  match: 60,
});

/** Only the settings this page knows, each holding one of its choices. */
export function knownSettings(stored) {
  const known = {};
  for (const [key, choices] of Object.entries(FUTURE_EVENTS_CHOICES)) {
    if (choices.includes(stored?.[key])) known[key] = stored[key];
  }
  return known;
}
