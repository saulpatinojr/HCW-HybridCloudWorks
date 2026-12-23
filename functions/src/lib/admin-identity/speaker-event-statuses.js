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
  'not_going',
  'delivered',
]);

/**
 * A session's own status, or `undefined` when it has none. A value that is
 * not on the list is treated as not sent: it is not an error and nothing is
 * put in its place, so a session saved by a screen that knows no session
 * status is stored exactly as before, and reads as following its talk.
 */
/**
 * The statuses that keep a talk, or one session of a talk, out of everything
 * public: an idea, a proposal still waiting, a declined one and one the
 * owner decided against (`not_going`) are the owner's working notes, not talks to show. One list for both, so a talk and
 * its sessions cannot be held to different words.
 */
export const NOT_PUBLIC_STATUSES = Object.freeze(['idea', 'proposed', 'declined', 'not_going']);

/**
 * May something with this status be published? Yes with no status at all
 * (every talk and session stored before the field existed has none, and is
 * published as it always was), and yes when it is accepted or delivered. No
 * when it is idea, proposed, declined or not_going.
 */
export const isPublicStatus = (status) => !NOT_PUBLIC_STATUSES.includes(status);

/**
 * May this session be published? By its own status (isPublicStatus). A
 * session that may not is left out whole, title, abstract and links
 * included. The public speaking snapshot (snapshots-publish.js) and the
 * public developer API (developer-api/directory.js) both ask this.
 */
export const isPublicSession = (session) => isPublicStatus(session?.status);

/**
 * May this talk be published, going by its own status? The same rule as a
 * session's. Whether the talk is ticked for display is a separate question
 * the snapshot asks first.
 */
export const isPublicTalk = (talk) => isPublicStatus(talk?.status);

export const sessionStatus = (value) =>
  typeof value === 'string' && SPEAKER_EVENT_STATUSES.includes(value) ? value : undefined;
