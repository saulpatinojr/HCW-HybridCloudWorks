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
 * words, ignoring case and punctuation, and not followed straight away by a
 * number (a later edition of the same event). The acceptance check is a short list
 * of phrases; any wording of a refusal ("unfortunately", "not selected")
 * stops an email from reading as an acceptance.
 */
import { createHash } from 'node:crypto';

import { normalizeEmail } from './senders.js';

const senderKey = (from) => normalizeEmail(from) || String(from ?? '').trim().toLowerCase();

/** Words that make an email read as an acceptance. */
const ACCEPT_RE =
  /\b(accepted|approved|selected|congratulations|confirmed as (?:a )?speaker|(?:pleased|happy|delighted|thrilled) to (?:welcome|confirm) you as (?:a |an |our )?speaker)\b/i;

/**
 * Words that announce an open call rather than answer a proposal ("submissions
 * are now open", "proposals accepted until"). They stop an email from reading
 * as an acceptance, so it becomes a talk for the owner to review instead.
 */
const OPEN_CALL_RE =
  /\b(submissions? (?:are |is )?(?:now )?open|(?:now|currently) accepting|(?:are|is) being accepted|accepted (?:until|through|by)|call for (?:speakers|papers|proposals|sessions|presentations) (?:is |are )?(?:now )?open)\b/i;

/** Words that make it read as a refusal, which is never an acceptance. */
const REFUSAL_RE =
  /\b(not (?:been )?(?:accepted|selected|approved|chosen|successful)|unfortunately|sadly|we regret|regret to|declined|unable to (?:accept|offer|include)|were not able|was not able|not be able|will not be|won't be|waitlist(?:ed)?|wait list)\b/i;

/** The shortest event name that is matched; shorter names match too much. */
/** The name the intake writes as `createdBy` and `updatedBy` on what it stores. */
export const INTAKE_ACTOR_ID = 'speaking-email-intake';

/**
 * Whether a talk is one the intake made that no person has saved since: it
 * still names the intake (or no one) as its last editor. Saving the talk on
 * the Speaking page makes a person its last editor, which is the owner's
 * review. `meta.needsReview` is not read here: the Speaking page does not
 * clear it, so a flagged talk would stay unmatched after the owner saved it.
 */
export function isUnreviewedIntakeTalk(event) {
  if (event?.meta?.source !== 'email-intake') return false;
  return !event.updatedBy || event.updatedBy === INTAKE_ACTOR_ID;
}

export const MIN_MATCH_CHARS = 4;

/** The statuses an acceptance may move a talk out of. */
export const OPEN_STATUSES = new Set(['idea', 'proposed']);

/** Whether an acceptance may still move a talk with this status to accepted (no status reads as idea). */
export const isOpenStatus = (status) => OPEN_STATUSES.has(status || 'idea');

/** Why a new talk was flagged for review, in the words the owner reads. */
export const REVIEW_REASONS = Object.freeze({
  severalMatches: 'The subject names more than one stored talk.',
  acceptanceWithoutMatch: 'It reads as an acceptance, but the subject names no stored talk.',
  mentionsStoredTalk: 'The subject names a talk that is already stored.',
  statusNotOpen: 'It reads as an acceptance for a talk whose status is no longer idea or proposed.',
  notAllTalksRead: 'Too many talks are stored to check them all, so it may be about an older talk.',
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
  return ACCEPT_RE.test(all) && !REFUSAL_RE.test(all) && !OPEN_CALL_RE.test(all);
}

/**
 * Whether `name` (padded whole words) appears in `haystack` without a number
 * straight after it: "Example Conference 2027" names a later edition, not the
 * stored "Example Conference".
 */
function namedIn(haystack, name) {
  for (let at = haystack.indexOf(name); at !== -1; at = haystack.indexOf(name, at + 1)) {
    if (!/\d/.test(haystack.charAt(at + name.length))) return true;
  }
  return false;
}

/** The stored talks whose event name appears in the subject. */
export function matchingEvents(events, subject) {
  const haystack = words(cleanSubject(subject));
  return events.filter((event) => {
    const name = words(event?.eventName || event?.name);
    return name.trim().length >= MIN_MATCH_CHARS && namedIn(haystack, name);
  });
}

/**
 * The same id every time for the same email, so a webhook that is sent twice
 * finds the first record instead of making a second (`createDoc` answers 409).
 */
export function intakeDocId({ messageId, from, subject, text, icsUrl }) {
  // Tied to the sender's address as written in lower case, so one sender
  // cannot make another's email count as a repeat by reusing its Message-ID.
  // Without a message id, everything the email carries is the key, its
  // calendar link included, so two emails that differ only there stay two.
  const sender = senderKey(from);
  const key = messageId ? `m:${sender}\n${messageId}` : `b:${sender}\n${subject}\n${text}\n${icsUrl ?? ''}`;
  return `email-${createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
}

/**
 * The outcome for one email from an allowed sender.
 *
 * @param {{ subject: string, text: string }} email
 * @param {object[]} events - the stored talks: `{ id, eventName?, name?, status?, meta?, updatedBy? }`
 * @param {{ complete?: boolean }} [options] - `complete: false` when `events`
 *        is not every stored talk; a new talk that matched none of them is
 *        then flagged for review instead of passing as new
 * @returns {{ action: 'accept'|'unchanged', event: object } | { action: 'create', needsReview: boolean, reason: string|null, candidateIds: string[] }}
 */
export function decideIntake(email, events, { complete = true } = {}) {
  const acceptance = readsAsAcceptance(email.subject, email.text);
  // A talk the intake made itself is never matched until a person has saved
  // it: its name is an earlier email's subject, so a later email naming that
  // subject would otherwise accept a hidden talk the owner has not seen.
  const reviewed = events.filter((event) => !isUnreviewedIntakeTalk(event));
  const matches = matchingEvents(reviewed, email.subject);
  // One match among some of the talks is not one match among all of them, so
  // an acceptance is applied only when every stored talk was read.
  const event = acceptance && complete && matches.length === 1 ? matches[0] : null;

  if (event?.status === 'accepted') return { action: 'unchanged', event };
  if (event && isOpenStatus(event.status)) return { action: 'accept', event };
  const reasonKey = reviewReasonKey(acceptance, matches.length, complete);
  return {
    action: 'create',
    needsReview: Boolean(reasonKey),
    reason: reasonKey ? REVIEW_REASONS[reasonKey] : null,
    candidateIds: matches.map((match) => match.id),
  };
}

/** Why a new talk needs review (a key of REVIEW_REASONS), or null when it does not. */
function reviewReasonKey(acceptance, matchCount, complete) {
  if (matchCount > 1) return 'severalMatches';
  if (!complete && (matchCount === 0 || acceptance)) return 'notAllTalksRead';
  if (!acceptance) return matchCount === 1 ? 'mentionsStoredTalk' : null;
  return matchCount === 0 ? 'acceptanceWithoutMatch' : 'statusNotOpen';
}
