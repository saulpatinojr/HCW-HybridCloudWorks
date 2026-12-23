/**
 * snapshots-speaker-sessions.js: what the public list of talks publishes of
 * a talk's sessions. Split from snapshots-publish.js, which calls both
 * functions; the rule for which status is public is in
 * admin-identity/speaker-event-statuses.js.
 */
import { isPublicSession, sessionStatus } from './admin-identity/speaker-event-statuses.js';

const isRecord = (value) => Boolean(value) && typeof value === 'object';

/** The entries that are set: an absent value leaves no key behind. */
function compact(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined && value !== null)
  );
}

/** A session with a title that its own status keeps out of the public list. */
const isWithheld = (session) => isRecord(session) && Boolean(session.title) && !isPublicSession(session);

/**
 * True when at least one session of the talk that has a title is kept out
 * of the public list by its own status (idea, proposed, declined or not_going).
 *
 * The talk is then published without its own slides link. The public page
 * shows that link only as a stand-in when a talk lists no sessions, and it
 * may be the slides of the very session being withheld. Once that session
 * is gone from the list, a reader can no longer tell one was held back, so
 * the link has to go with it.
 */
export function withheldASession(sessions) {
  return Array.isArray(sessions) && sessions.some(isWithheld);
}

/** The sessions as published, or undefined when there are none to publish. */
export function sanitizeSessions(value) {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter(isRecord)
    // A session marked idea, proposed, declined or not_going is not published at all:
    // this snapshot is read by anyone, so leaving only its status out would
    // still hand out its title, abstract and links.
    .filter(isPublicSession)
    .map((s) =>
      compact({
        title: s.title,
        abstract: s.abstract,
        slidesUrl: s.slidesUrl,
        videoUrl: s.videoUrl,
        // A published session's own status (accepted or delivered), when it
        // has one; a session without one is published without the field.
        status: sessionStatus(s.status),
      })
    )
    .filter((s) => s.title);
  return out.length ? out : undefined;
}
