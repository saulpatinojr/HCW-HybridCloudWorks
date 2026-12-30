/**
 * cert-tracker/checks.js: the small value checks the Cert Tracker's fields are
 * built from (text, a calendar day, a web address, an id, a list), and the
 * test for text shaped like a voucher code (#2436, design section 1).
 *
 * Split out of fields.js so each file stays small; fields.js holds the rules
 * for a whole record and uses these. A refusal names the field and the rule,
 * never the value sent.
 */
import { AuthoredError } from '../http/error-response.js';
import { LIMITS } from './lists.js';

export class TrackerValidationError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

export const fail = (message) => {
  throw new TrackerValidationError(message);
};

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const missing = (value) => value === undefined || value === null || value === '';
export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const CODE_MESSAGE = (label) =>
  `${label} looks like a voucher code. Codes stay in the email or portal; write where to find it instead.`;

/** Twelve or more letters, digits and dashes in a row, with a digit among them. */
const codeRun = (text) =>
  (text.match(/[A-Za-z0-9-]+/g) || []).some((run) => run.replaceAll('-', '').length >= 12 && /\d/.test(run));

/**
 * Whether text holds something shaped like a voucher code: twelve or more
 * letters, digits and dashes in a row with a digit among them (the same rule
 * the exam-voucher stopgap on the Certifications page uses). The digit is
 * required so that an ordinary long word ("Certifications") passes; so a code
 * of letters alone, or one split by dots or underscores, is not caught, and
 * the field list stays the real guard.
 *
 * A web address is let through, because a portal's page is a good place to
 * name, but only its host and path: an address with anything after `?` or
 * `#` (where a redemption link carries its code) counts as code-shaped, and
 * so does a code-shaped run in its host or path.
 */
export function looksLikeVoucherCode(text) {
  return String(text ?? '')
    .split(/\s+/)
    .some((word) => {
      if (!/^https?:\/\//i.test(word)) return codeRun(word);
      if (/[?#]/.test(word)) return true;
      const rest = word.replace(/^https?:\/\//i, '');
      // Only whole path segments and host labels are read, so a long page name with no digit passes.
      return rest.split(/[/.]/).some((part) => codeRun(part) && !/[a-z]{4,}-[a-z]/i.test(part));
    });
}

export function onlyKnown(value, allowed, label) {
  if (!isObject(value)) fail(`${label} must be a set of fields.`);
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) fail(`${label} names a field this page does not know, so nothing was saved.`);
}

/** Text, trimmed, at most `max` characters; '' when missing. */
export function textOf(value, label, max, { required = false } = {}) {
  if (missing(value)) {
    if (required) fail(`${label} is required.`);
    return '';
  }
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const text = value.replace(/\r\n/g, '\n').trim();
  if (required && !text) fail(`${label} is required.`);
  if (text.length > max) fail(`${label} is longer than ${max} characters.`);
  return text;
}

/** Text a person might paste a code into. */
export function guardedText(value, label, max, options) {
  const text = textOf(value, label, max, options);
  if (looksLikeVoucherCode(text)) fail(CODE_MESSAGE(label));
  return text;
}

export function oneOf(value, label, allowed, { fallback } = {}) {
  if (missing(value) && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) fail(`${label} must be one of: ${allowed.join(', ')}.`);
  return value;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written YYYY-MM-DD. */
export function isDay(value) {
  if (typeof value !== 'string') return false;
  const m = DAY.exec(value);
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** A calendar day, or null when missing. */
export function dayOf(value, label, { required = false } = {}) {
  if (missing(value)) {
    if (required) fail(`${label} is required.`);
    return null;
  }
  if (!isDay(value)) fail(`${label} must be a calendar day written YYYY-MM-DD.`);
  return value;
}

/** The day `days` after `day` (both YYYY-MM-DD). */
export function addDays(day, days) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** An https:// address, or '' when missing. */
export function httpsUrl(value, label) {
  const text = textOf(value, label, LIMITS.url);
  if (!text) return '';
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    fail(`${label} must be a whole web address starting with https://.`);
  }
  if (parsed.protocol !== 'https:') fail(`${label} must be a whole web address starting with https://.`);
  if (parsed.username || parsed.password) fail(`${label} must not carry a user name or password.`);
  return parsed.toString();
}

const NOTION_HOSTS = ['notion.so', 'notion.site'];

/** A link to a Notion page: https, on notion.so or notion.site (or a workspace's subdomain of either). */
export function notionUrl(value) {
  const href = httpsUrl(value, 'Notion link');
  if (!href) return '';
  const host = new URL(href).hostname.toLowerCase();
  if (!NOTION_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    fail('Notion link must be a page on notion.so or notion.site.');
  }
  return href;
}

/**
 * A portal's sign-in page. Nothing after `?` or `#` is kept, because that is
 * where a code or a token would ride in a link.
 */
export function portalUrl(value) {
  const href = httpsUrl(value, 'Portal link');
  if (!href) return '';
  const parsed = new URL(href);
  if (parsed.search || parsed.hash) {
    fail("Portal link must be the portal's sign-in page with nothing after ? or #, so no code or token is stored.");
  }
  return href;
}

const REF = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

/** An id of a record on another Page (a reference only), or '' when missing. */
export function refOf(value, label) {
  const text = textOf(value, label, LIMITS.ref);
  if (text && !REF.test(text)) fail(`${label} must be an id of letters, digits, dots, dashes, colons and underscores.`);
  return text;
}

export function listOf(value, label, max) {
  if (missing(value)) return [];
  if (!Array.isArray(value)) fail(`${label} must be a list.`);
  if (value.length > max) fail(`${label} holds more than ${max} items.`);
  return value;
}
