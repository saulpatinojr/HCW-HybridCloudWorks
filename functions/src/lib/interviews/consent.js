/**
 * consent.js — the guest's agreement to be published (ADR 0040, D9).
 *
 * The admin form shows one fixed sentence and a checkbox with a date. The
 * sentence lives here, in code, under a version name: if the wording ever
 * changes it gets a new version, so a stored record always says which words
 * the guest agreed to. The record also says who confirmed it, taken from the
 * signed-in administrator's token and never from the form.
 *
 * Nothing here is ever public: the public interview routes list their fields
 * by name (lib/public-reads.js) and `consent` is not on either list.
 */
import { AuthoredError } from '../http/error-response.js';

/** The version the form shows today. */
export const CONSENT_WORDING_VERSION = 'v2';

/** The sentence the form showed until 2026-12-26. Never edited: records name it. */
export const CONSENT_WORDING_V1 =
  'The guest has agreed that this interview may be published on hybridcloudworks.com, ' +
  'and knows the recording is kept privately for the site’s records.';

/**
 * The sentence the form shows. It adds that an outside service turns the
 * recording into text, so the guest knows before saying yes. A change to it
 * is a new version, never an edit.
 */
export const CONSENT_WORDING_V2 =
  'The guest has agreed that this interview may be published on hybridcloudworks.com, ' +
  'and knows that an outside service turns the recording into text and that the recording ' +
  'is kept privately for the site’s records.';

/** Every sentence a record may name. */
export const CONSENT_WORDINGS = Object.freeze({ v1: CONSENT_WORDING_V1, v2: CONSENT_WORDING_V2 });

const isKnownWording = (version) => typeof version === 'string' && Object.hasOwn(CONSENT_WORDINGS, version);

/** The code a refusal carries, on create and at publish. */
export const CONSENT_REQUIRED = 'CONSENT_REQUIRED';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A consent the create or the publish refuses; the message is for the editor. */
export class ConsentError extends AuthoredError {
  /** @param {string} message - the refusal, in plain words */
  constructor(message) {
    super(message);
    this.status = 422;
    this.code = CONSENT_REQUIRED;
  }
}

/** `YYYY-MM-DD` when it names a real calendar day, else null. */
function realDate(value) {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE.exec(value.trim());
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const real = new Date(Date.UTC(year, month - 1, day));
  const ok =
    real.getUTCFullYear() === year &&
    real.getUTCMonth() === month - 1 &&
    real.getUTCDate() === day;
  return ok ? value.trim() : null;
}

/** Today as `YYYY-MM-DD` in UTC, from the clock the caller injects. */
export const todayOf = (now) => now().toISOString().slice(0, 10);

/**
 * The consent block the form sent, checked.
 *
 * The form says which sentence it showed (`wording`). A page opened before the
 * second version sends none, and it showed the first.
 *
 * @param {unknown} input - `{ confirmed, date, wording? }` from the request body
 * @param {{ now: () => Date }} clock
 * @returns {{ confirmed: true, date: string, wording: string }}
 * @throws {ConsentError}
 */
export function validateConsent(input, { now }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ConsentError('Tick the consent box and give the date the guest agreed.');
  }
  if (input.confirmed !== true) {
    throw new ConsentError('The guest’s agreement to publish must be confirmed before saving.');
  }
  const date = realDate(input.date);
  if (!date) {
    throw new ConsentError('The consent date must be a real date written YYYY-MM-DD.');
  }
  if (date > todayOf(now)) {
    throw new ConsentError('The consent date cannot be in the future.');
  }
  const wording = input.wording ?? 'v1';
  if (!isKnownWording(wording)) {
    throw new ConsentError('The form showed an agreement this site does not know. Reload the page and try again.');
  }
  return { confirmed: true, date, wording };
}

/**
 * The stored record: the checked consent plus who confirmed it and when.
 * `confirmedBy` comes from the token's claims, not the form.
 *
 * @param {{ confirmed: true, date: string, wording: string }} consent
 * @param {{ oid?: string, sub?: string, email?: string, preferred_username?: string }} user
 * @param {string} nowIso
 */
export function attributeConsent(consent, user = {}, nowIso) {
  return {
    ...consent,
    confirmedBy: {
      oid: user.oid || user.sub || null,
      email: user.email || user.preferred_username || null,
    },
    confirmedAt: nowIso,
  };
}

/**
 * Why a stored interview may not be published on the strength of its consent
 * record, as `{ code, error }`, or null when the record is in order: present,
 * confirmed, carrying a real date that is not in the future, attributed to a
 * signed-in administrator (`confirmedBy.oid`) and agreeing to a wording
 * version this code knows. A record missing the attribution did not come
 * from POST cms/interviews, whatever else it says.
 *
 * @param {object} doc - the content document
 * @param {{ now: () => Date }} clock
 */
export function consentRefusal(doc = {}, { now }) {
  const consent = doc?.consent;
  const broken = CONSENT_RULES.find(([breaks]) => breaks(consent, now));
  return broken ? { code: CONSENT_REQUIRED, error: broken[1] } : null;
}

const hasNoAdministrator = (consent) => {
  const oid = consent.confirmedBy?.oid;
  return typeof oid !== 'string' || !oid.trim();
};

/** The rules a consent record must keep, in the order they are checked, each with the sentence for breaking it. */
const CONSENT_RULES = Object.freeze([
  [
    (consent) => !consent || typeof consent !== 'object',
    'This interview has no consent record; confirm the guest’s agreement first.',
  ],
  [(consent) => consent.confirmed !== true, 'The guest’s agreement to publish has not been confirmed.'],
  [(consent) => !realDate(consent.date), 'The consent record has no valid date.'],
  [(consent, now) => realDate(consent.date) > todayOf(now), 'The consent date is in the future.'],
  [
    (consent) => !isKnownWording(consent.wording),
    'The consent record does not name the wording the guest agreed to.',
  ],
  [hasNoAdministrator, 'The consent record was not confirmed by a signed-in administrator.'],
]);
