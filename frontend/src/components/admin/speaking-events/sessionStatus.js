/**
 * A session's own status on the talk form.
 *
 * One event can hold several sessions, and each can be answered on its own
 * (two proposed, one accepted). So a session row has a status pull-down with
 * the same statuses a talk has, plus an empty first choice, "Same as the
 * talk", which stores nothing.
 *
 * The status is sent only when one is picked, so a session nobody touched is
 * sent exactly as before. A server from before the field existed drops it
 * without refusing the save; `statusesNotKept` compares what was sent with
 * what the stored talk holds afterwards, so the page can say so. No React and
 * no fetch, so sessionStatus.test.js pins every rule.
 */
import { SPEAKING_STATUSES, SPEAKING_STATUS_INFO } from '@/lib/speakingEvents';

/**
 * The pull-down's choices: "Same as the talk", then the talk statuses in their
 * own order. "Not going" is about a whole event, so it is not offered for one
 * session. It would also be unsafe: a server that does not know a session
 * status drops it and answers 200, so a Declined session changed to Not going
 * would follow its talk again and could be published.
 */
export const SESSION_STATUS_OPTIONS = Object.freeze([
  { value: '', label: 'Same as the talk' },
  ...SPEAKING_STATUSES.filter((status) => status !== 'not_going').map((status) => ({
    value: status,
    label: SPEAKING_STATUS_INFO[status].label,
  })),
]);

/** A session's own status when it has a real one, otherwise '' (it follows its talk). */
export function sessionStatusOf(session) {
  return SPEAKING_STATUSES.includes(session?.status) ? session.status : '';
}

/** `{ status }` for a session that has its own, `{}` for one that follows its talk. */
export function sessionStatusPart(session) {
  const status = sessionStatusOf(session);
  return status ? { status } : {};
}

/** The most sessions the server keeps for one talk; the rest of the list is dropped whole. */
const SESSIONS_KEPT = 50;

/**
 * The sessions of a payload that carry a status, as `{ index, status }`.
 * `index` is the session's place in the payload's list. The server keeps
 * the list in order and drops nothing from it but what this page already
 * dropped (a session with no title), so the place is what ties a sent
 * session to the stored one; its title may come back cut to 300 characters.
 * A session past the fiftieth is left out: the server drops it whole, which
 * is nothing to do with its status.
 */
export function sentSessionStatuses(sessions) {
  return (Array.isArray(sessions) ? sessions : [])
    .slice(0, SESSIONS_KEPT)
    .map((session, index) => ({ index, status: sessionStatusOf(session) }))
    .filter((entry) => entry.status);
}

/**
 * True when a status that was sent is not on the stored talk afterwards.
 * `sent` is `sentSessionStatuses` of the payload; `storedDoc` is the talk as
 * the list holds it after the save. A talk that is not in the list (the read
 * failed, or it was deleted) answers false: nothing can be said about it.
 */
export function statusesNotKept(sent, storedDoc) {
  if (!storedDoc || !Array.isArray(sent) || sent.length === 0) return false;
  const stored = Array.isArray(storedDoc.sessions) ? storedDoc.sessions : [];
  return sent.some((wanted) => stored[wanted.index]?.status !== wanted.status);
}

/**
 * The note for one save, or '': decided once, from the talk as it was
 * re-read right after that save. `check` is `{ docId, sent }`.
 */
export function statusNoteFor(check, storedDocs) {
  const doc = (Array.isArray(storedDocs) ? storedDocs : []).find((fd) => fd._docId === check.docId);
  return statusesNotKept(check.sent, doc) ? SESSION_STATUS_NOT_KEPT : '';
}

/**
 * What a finished save leaves to be checked: the talk and the statuses it
 * sent, or null when it sent none or the list could not be re-read (there
 * is then nothing to hold them against).
 */
export function statusCheckFor(docId, sessions, landed) {
  const sent = sentSessionStatuses(sessions);
  return landed && sent.length > 0 ? { docId, sent } : null;
}

export const SESSION_STATUS_NOT_KEPT =
  'The talk was saved, but the status picked for a session was not: the server that is live ' +
  'does not keep a status for a session yet. Each session follows its talk until the server ' +
  'is updated; pick the status again after that.';
