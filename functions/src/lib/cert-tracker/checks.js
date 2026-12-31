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

/** The runs of twelve or more letters, digits and dashes in a row that hold a digit. */
const codeRuns = (text) =>
  (text.match(/[A-Za-z0-9-]+/g) || []).filter((run) => run.replaceAll('-', '').length >= 12 && /\d/.test(run));

const SLUG_WORD = /^[A-Za-z]?[a-z]{3,}$/;
const SLUG_SMALL = /^(?:[A-Za-z]{1,3}|\d{1,4}|[A-Za-z]{1,3}\d{1,4}[a-z]?)$/;

/**
 * Whether a run reads as the name of a page ("example-cloud-associate-2027"):
 * at least one ordinary word, and otherwise only short words and numbers.
 * Groups all of one length ("abcd-efgh-1234") are how codes are printed, so
 * those are never a page name, in capitals or not.
 */
function isPageName(run) {
  const groups = run.split('-').filter(Boolean);
  if (groups.length < 2 || groups.every((g) => g.length === groups[0].length)) return false;
  return groups.some((g) => SLUG_WORD.test(g)) && groups.every((g) => SLUG_WORD.test(g) || SLUG_SMALL.test(g));
}

const hasCode = (text) => codeRuns(text).some((run) => !isPageName(run));

/** Text with %2D and the like undone, so an escaped dash hides nothing. */
function unescaped(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Whether any word of `text` holds a code: `inUrl` judges a web address, `inWord` the rest. */
const anyWord = (text, { inUrl, inWord }) =>
  String(text ?? '')
    .split(/\s+/)
    .some((word) => {
      const at = word.search(/https?:\/\//i);
      if (at < 0) return inWord(word);
      return inWord(word.slice(0, at)) || inUrl(word.slice(at));
    });

/**
 * Whether text holds something shaped like a voucher code: twelve or more
 * letters, digits and dashes in a row with a digit among them (the same rule
 * the exam-voucher stopgap on the Certifications page uses). The digit is
 * required so that an ordinary long word ("Certifications") passes; so a code
 * of letters alone, or one split by spaces, dots or underscores, is not
 * caught, and the field list stays the real guard.
 *
 * A web address is let through, because a portal's page is a good place to
 * name, but only its host and path: an address with anything after `?` or
 * `#` (where a redemption link carries its code) counts as code-shaped, and
 * so does a code-shaped run in its host or path that is not a page's name.
 */
export const looksLikeVoucherCode = (text) =>
  anyWord(text, { inWord: (word) => codeRuns(word).length > 0, inUrl: (url) => /[?#]/.test(url) || hasCode(unescaped(url)) });

const CODE_PARAM = /^(?:code|voucher|coupon|promo|token|redeem)|(?:code|voucher|coupon|token)$/i;
const REDEEM_PATH = /\/(?:redeem|redemption|vouchers?|coupons?)\/([^/?#]+)/gi;

/**
 * Whether a link carries a code where a redemption link does: in a part named
 * for one (`?code=`, `?couponCode=`), or as the path part after `/redeem/` or
 * `/voucher/`. Narrower than looksLikeVoucherCode on purpose: a course video
 * or a Notion page has a long id of its own in its address, and that id must
 * not be refused.
 */
export function linkCarriesCode(link) {
  const [path, ...rest] = String(link ?? '').split(/[?#&]/);
  if ([...path.matchAll(REDEEM_PATH)].some(([, part]) => hasCode(unescaped(part)))) return true;
  return rest.some((pair) => {
    const [name, ...value] = pair.split('=');
    return CODE_PARAM.test(name) && unescaped(value.join('=')).replace(/[^A-Za-z0-9]/g, '').length >= 8;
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

/** An email address: a mailbox name with a year in it ("examplevouchers2027@") is not a code. */
const EMAIL = /[\w.+-]{1,64}@[a-z0-9-]{1,63}\.[a-z0-9.-]{2,190}/gi;

/**
 * Whether ordinary text (a name, a note, a mailbox), where links, page names
 * and email addresses are expected, holds a code on its own or in a link that
 * carries one. The long id a page's address has does not count.
 */
export const textCarriesCode = (text) => anyWord(String(text ?? '').replace(EMAIL, ''), { inWord: hasCode, inUrl: linkCarriesCode });

/** Text beside a voucher's own words, refused when it carries a code. */
export function plainText(value, label, max, options) {
  const text = textOf(value, label, max, options);
  if (textCarriesCode(text)) fail(CODE_MESSAGE(label));
  return text;
}

/** An https:// link to a page, refused when it carries a code. */
export function pageLink(value, label) {
  const href = httpsUrl(value, label);
  if (linkCarriesCode(href)) fail(`${label} carries a code or a token. Link the page without it.`);
  return href;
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
  const href = pageLink(value, 'Notion link');
  if (!href) return '';
  const host = new URL(href).hostname.toLowerCase();
  if (!NOTION_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    fail('Notion link must be a page on notion.so or notion.site.');
  }
  return href;
}

/**
 * A portal's sign-in page. Nothing after `?` or `#` is kept, because that is
 * where a code or a token would ride in a link, and a code in the path is
 * refused too.
 */
export function portalUrl(value) {
  const href = httpsUrl(value, 'Portal link');
  if (!href) return '';
  const parsed = new URL(href);
  if (parsed.search || parsed.hash) {
    fail("Portal link must be the portal's sign-in page with nothing after ? or #, so no code or token is stored.");
  }
  if (looksLikeVoucherCode(href)) fail(CODE_MESSAGE('Portal link'));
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
