/**
 * speaking-intake/intake.js — what an inbound email about speaking means
 * (#2163). Pure: the handler (intake-handler.js) reads and writes.
 *
 * One email becomes one of three outcomes:
 *   - `accept`: it reads as an acceptance AND its subject names exactly one
 *     stored talk whose status is still `idea` or `proposed`; that talk's
 *     status becomes `accepted`.
 *   - `unchanged`: as above, but the talk is already `accepted`.
 *   - `create`: anything else creates a new talk with status `idea`. It is
 *     flagged `needsReview` whenever the email could be about a talk that is
 *     already stored, or reads as an acceptance that matched nothing, so the
 *     owner decides instead of the code guessing.
 *
 * Matching is on the talk's event name appearing in the subject as whole
 * words, ignoring case and punctuation. The acceptance check is a short list
 * of phrases; any wording of a refusal ("unfortunately", "not selected")
 * stops an email from reading as an acceptance.
 */
import { createHash } from 'node:crypto';

import { normalizeEmail } from './senders.js';

const senderKey = (from) => normalizeEmail(from) || String(from ?? '').trim().toLowerCase();

/** Words that make an email read as an acceptance. */
const ACCEPT_RE =
  /\b(accepted|approved|selected|congratulations|confirmed as (?:a )?speaker|(?:pleased|happy|delighted|thrilled) to (?:inform|confirm|let you know|welcome))\b/i;

/** Words that make it read as a refusal, which is never an acceptance. */
const REFUSAL_RE =
  /\b(not (?:been )?(?:accepted|selected|approved|chosen|successful)|unfortunately|sadly|we regret|regret to|declined|unable to (?:accept|offer|include)|were not able|was not able|not be able|will not be|won't be|waitlist(?:ed)?|wait list)\b/i;

/** The shortest event name that is matched; shorter names match too much. */
export const MIN_MATCH_CHARS = 4;

/** The statuses an acceptance may move a talk out of. */
export const OPEN_STATUSES = new Set(['idea', 'proposed']);

/** Why a new talk was flagged for review, in the words the owner reads. */
export const REVIEW_REASONS = Object.freeze({
  severalMatches: 'The subject names more than one stored talk.',
  acceptanceWithoutMatch: 'It reads as an acceptance, but the subject names no stored talk.',
  mentionsStoredTalk: 'The subject names a talk that is already stored.',
  statusNotOpen: 'It reads as an acceptance for a talk whose status is no longer idea or proposed.',
});

const words = (value) =>
  ` ${String(value ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** The subject without any number of `Re:`, `Fwd:` and `Fw:` in front. */
export function cleanSubject(subject) {
  let text = String(subject ?? '').trim();
  for (;;) {
    const next = text.replace(/^(?:re|fwd?|aw|sv)\s*:\s*/i, '');
    if (next === text) return text;
    text = next;
  }
}

/** Whether the subject and body read as an acceptance. */
export function readsAsAcceptance(subject, text) {
  const all = `${subject ?? ''}\n${text ?? ''}`;
  return ACCEPT_RE.test(all) && !REFUSAL_RE.test(all);
}

/** The stored talks whose event name appears in the subject. */
export function matchingEvents(events, subject) {
  const haystack = words(cleanSubject(subject));
  return events.filter((event) => {
    const name = words(event?.eventName || event?.name);
    return name.trim().length >= MIN_MATCH_CHARS && haystack.includes(name);
  });
}

/**
 * The same id every time for the same email, so a webhook that is sent twice
 * finds the first record instead of making a second (`createDoc` answers 409).
 */
export function intakeDocId({ messageId, from, subject, text }) {
  // Tied to the sender's address as written in lower case, so one sender
  // cannot make another's email count as a repeat by reusing its Message-ID.
  const sender = senderKey(from);
  const key = messageId ? `m:${sender}\n${messageId}` : `b:${sender}\n${subject}\n${text}`;
  return `email-${createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
}

/**
 * The outcome for one email from an allowed sender.
 *
 * @param {{ subject: string, text: string }} email
 * @param {object[]} events - the stored talks: `{ id, eventName?, name?, status? }`
 * @returns {{ action: 'accept'|'unchanged', event: object } | { action: 'create', needsReview: boolean, reason: string|null, candidateIds: string[] }}
 */
export function decideIntake(email, events) {
  const acceptance = readsAsAcceptance(email.subject, email.text);
  // A talk the intake made itself and the owner has not reviewed is never
  // matched: its name is an earlier email's subject, so a repeat of that
  // email would otherwise accept it.
  const reviewed = events.filter((event) => !(event?.meta?.source === 'email-intake' && event?.meta?.needsReview));
  const matches = matchingEvents(reviewed, email.subject);
  const candidateIds = matches.map((event) => event.id);
  const create = (reasonKey) => ({
    action: 'create',
    needsReview: Boolean(reasonKey),
    reason: reasonKey ? REVIEW_REASONS[reasonKey] : null,
    candidateIds,
  });

  if (matches.length > 1) return create('severalMatches');
  if (!acceptance) return create(matches.length === 1 ? 'mentionsStoredTalk' : null);
  if (matches.length === 0) return create('acceptanceWithoutMatch');

  const [event] = matches;
  if (event.status === 'accepted') return { action: 'unchanged', event };
  if (OPEN_STATUSES.has(event.status || 'idea')) return { action: 'accept', event };
  return create('statusNotOpen');
}
