/**
 * future-events-settings.js: what the owner chose for the Speaking page's
 * Future Events tab, kept as `futureEvents` on `admin_settings/integrations`
 * (owner request 2026-12-23). It is on the server, not in the browser, so the
 * choices are the same after signing out and on another device.
 *
 * Every setting is a pick from a fixed list. The browser's copy of the lists
 * is frontend/src/lib/futureEventsSettings.js; its test fails when the two
 * differ. This file imports only the status list, so that test can read it.
 */
import { NOTE_STATUSES } from '../community-days/note-fields.js';

export const FUTURE_EVENTS_CHOICES = Object.freeze({
  // What the list shows: everything, everything but Declined and Not going, or one status ('' is Not decided).
  view: Object.freeze(['all', 'open', '', ...NOTE_STATUSES]),
  // The order of the list: by the event's day, or by the day its call for speakers closes.
  sort: Object.freeze(['event', 'close']),
  // Days a Declined or Not going event stays listed; 0 keeps it for good.
  daysKept: Object.freeze([7, 14, 30, 60, 90, 0]),
  // From how many days before a call for speakers closes its date is a warning.
  warnDays: Object.freeze([3, 7, 14, 30]),
  // How alike two names must be, in percent, to ask about a duplicate; 0 never asks.
  match: Object.freeze([60, 70, 80, 90, 0]),
});

/** The settings sent, as `{ value }`, or `{ error }` naming the first one refused. */
export function cleanFutureEvents(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'futureEvents must be an object' };
  }
  const value = {};
  for (const [key, chosen] of Object.entries(raw)) {
    if (!Object.hasOwn(FUTURE_EVENTS_CHOICES, key)) {
      return { error: 'futureEvents names a setting this server does not have' };
    }
    if (!FUTURE_EVENTS_CHOICES[key].includes(chosen)) {
      return { error: `futureEvents.${key} is not one of its choices` };
    }
    value[key] = chosen;
  }
  if (Object.keys(value).length === 0) return { error: 'futureEvents names no setting' };
  return { value };
}

/** The settings that have a pull-down on the list itself. */
const ON_THE_LIST = new Set(['view', 'sort']);

/** Whether a save only remembers how the list was last looked at, which is not a change to log. */
export const isListChoice = (updates) =>
  Object.keys(updates).join() === 'futureEvents' &&
  Object.keys(updates.futureEvents).every((key) => ON_THE_LIST.has(key));
