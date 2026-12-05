/**
 * public-settings.js — the Labs page's own public settings (owner decision
 * 2026-12-05): things only the owner knows, shown on the public labs pages,
 * kept in the admin portal rather than written into a public file.
 *
 * One `admin_config` document, `labs_public`, edited on Admin → Labs →
 * Settings through the platform-settings routes
 * (`cms/platform-settings/labs-public`, platform-setting-catalogue.js) and
 * read by the anonymous `GET public/labs/host-referral` (host-referral.js).
 *
 * Today it holds one field, `hostReferralUrl`: the owner's referral link for
 * the server the Hybrid Lab host runs on. Empty means the line is not shown.
 * A link must be https, with no user name or password, no spaces or quotes,
 * and no longer than MAX_URL_LENGTH. A query string is allowed, because a
 * referral link usually carries its code in one.
 */
import { MAX_URL_LENGTH, assertOnlyKeys, fail, isPlainObject } from '../platform-setting-checks.js';

export const LABS_PUBLIC_CONFIG_ID = 'labs_public';

/** What the page shows before anything is saved: no referral line. */
export const emptyLabsPublic = () => ({ hostReferralUrl: '' });

/**
 * Whether a value is a referral link the public page may render as an href:
 * an absolute https URL with a host, no user name or password, and none of
 * the characters that would break out of an attribute, and no invisible
 * (control, zero-width or direction-changing) characters.
 */
const UNSAFE_CHARACTERS = /[\s<>"'`\\]/;
// Control and format characters (zero-width, soft hyphen, direction
// changes and the rest of Unicode's Cc and Cf groups): invisible in a
// pasted link, and they would make it fail or read differently.
const INVISIBLE_CHARACTERS = /[\p{Cc}\p{Cf}]/u;
const HTTPS_WITH_HOST = /^https:\/\/[^/?#]+/;

/** Checks on the text itself, before it is parsed; each must pass. */
const TEXT_CHECKS = [
  (text) => text.length > 0,
  (text) => text.length <= MAX_URL_LENGTH,
  (text) => !UNSAFE_CHARACTERS.test(text),
  (text) => !INVISIBLE_CHARACTERS.test(text),
  (text) => HTTPS_WITH_HOST.test(text),
  (text) => URL.canParse(text),
];

/** Checks on the parsed link; each must pass. */
const PARSED_CHECKS = [
  (url) => url.protocol === 'https:',
  (url) => Boolean(url.hostname),
  (url) => !url.username,
  (url) => !url.password,
];

export function isAcceptableReferralUrl(value) {
  if (typeof value !== 'string' || !TEXT_CHECKS.every((check) => check(value))) return false;
  const parsed = new URL(value);
  return PARSED_CHECKS.every((check) => check(parsed));
}

/** `{ hostReferralUrl }` → exactly the shape the public route reads. */
export function normalizeLabsPublic(body) {
  if (!isPlainObject(body)) fail('Body must be a JSON object');
  assertOnlyKeys(body, ['hostReferralUrl'], 'body');
  const raw = body.hostReferralUrl ?? '';
  if (typeof raw !== 'string') fail('hostReferralUrl must be text');
  const hostReferralUrl = raw.trim();
  if (hostReferralUrl !== '' && !isAcceptableReferralUrl(hostReferralUrl)) {
    fail(
      `hostReferralUrl must be empty or a full https:// link of at most ${MAX_URL_LENGTH} characters, with no spaces or quotes`
    );
  }
  return { hostReferralUrl };
}
