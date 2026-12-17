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
/**
 * The statuses that keep a session out of everything public: an idea, a
 * proposal still waiting and a declined one are the owner's working notes,
 * not talks to show.
 */
export const NOT_PUBLIC_SESSION_STATUSES = Object.freeze(['idea', 'proposed', 'declined']);

/**
 * May this session be published? Yes when it has no status of its own (it
 * then follows its talk, as every session stored before the field did), or
 * is accepted or delivered. No when its own status is idea, proposed or
 * declined: such a session is left out whole, title, abstract and links
 * included. The public speaking snapshot (snapshots-publish.js) and the
 * public developer API (developer-api/directory.js) both ask this.
 */
export const isPublicSession = (session) =>
  !NOT_PUBLIC_SESSION_STATUSES.includes(session?.status);

export const sessionStatus = (value) =>
  typeof value === 'string' && SPEAKER_EVENT_STATUSES.includes(value) ? value : undefined;
