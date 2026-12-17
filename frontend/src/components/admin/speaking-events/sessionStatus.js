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

/** The pull-down's choices: "Same as the talk", then the talk statuses in their own order. */
export const SESSION_STATUS_OPTIONS = Object.freeze([
  { value: '', label: 'Same as the talk' },
  ...SPEAKING_STATUSES.map((status) => ({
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

/** The sessions of a payload that carry a status, as `{ title, status }`. */
export function sentSessionStatuses(sessions) {
  return (Array.isArray(sessions) ? sessions : [])
    .filter((session) => sessionStatusOf(session))
    .map((session) => ({ title: session.title, status: session.status }));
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
  return sent.some(
    (wanted) =>
      !stored.some(
        (session) => session?.title === wanted.title && session?.status === wanted.status
      )
  );
}

export const SESSION_STATUS_NOT_KEPT =
  'The talk was saved, but the status picked for a session was not: the server that is live ' +
  'does not keep a status for a session yet. Each session follows its talk until the server ' +
  'is updated; pick the status again after that.';
