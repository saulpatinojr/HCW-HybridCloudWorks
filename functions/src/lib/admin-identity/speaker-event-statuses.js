/**
 * speaker-event-statuses.js: the stages a talk can be at, and since
 * 2026-12-17 each of its sessions too. Kept in a file of its own so the
 * talk's rules (speaker-event-rules.js), the session list
 * (speaker-event-lists.js) and the public snapshot (snapshots-publish.js)
 * can all read the one list without importing each other.
 */
export const SPEAKER_EVENT_STATUSES = Object.freeze([
  'idea',
  'proposed',
  'accepted',
  'declined',
  'delivered',
]);

/**
 * A session's own status, or `undefined` when it has none. A value that is
 * not on the list is treated as not sent: it is not an error and nothing is
 * put in its place, so a session saved by a screen that knows no session
 * status is stored exactly as before, and reads as following its talk.
 */
export const sessionStatus = (value) =>
  typeof value === 'string' && SPEAKER_EVENT_STATUSES.includes(value) ? value : undefined;
