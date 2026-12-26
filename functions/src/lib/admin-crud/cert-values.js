/**
 * cert-values.js — the value checks a certification write is cleaned with:
 * calendar days, http(s) links, badge references and link lists. Pure, and
 * split out of certification-rules.js so that file holds the rules only;
 * certification-rules.js re-exports toCalendarDate for its callers.
 */

/**
 * A calendar date as plain `YYYY-MM-DD`, from a day, a timestamp (its
 * leading day) or a Date; null for nothing usable. Dates used to be stored
 * as UTC midnight and shown a day early west of Greenwich (ADR 0033 §1).
 */
export function toCalendarDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = value instanceof Date ? value.toISOString() : String(value).trim();
  const head = text.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(head)) return null;
  const [y, m, d] = head.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === head ? head : null;
}

export const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\/\S+$/i.test(value.trim());
/** An uploaded badge is stored site-relative (`/api/public/media/…`, blob-paths.js). */
export const isImageRef = (value) =>
  isHttpUrl(value) || (typeof value === 'string' && /^\/[^\s]+$/.test(value.trim()));

/**
 * A whole web address that starts with `https://`: isHttpUrl's rule, with
 * the start spelled in small letters. Small letters on purpose: the study
 * guide run fetches the address on the server and takes only one that starts
 * exactly so (src/functions/listen-and-learn-jobs.js guidePayloadError).
 */
export const isHttpsUrl = (value) => isHttpUrl(value) && value.trim().startsWith('https://');

/**
 * The longest study guide link a certification stores. 2048 is the limit
 * this code base puts on a link wherever it sets one (the reminders sheet,
 * a submission and a platform setting each name it MAX_URL_LENGTH). A
 * certification's two older links, `verifyUrl` and `learnUrl`, have no
 * limit of their own.
 */
export const STUDY_GUIDE_URL_MAX_CHARS = 2048;

/**
 * A certification's study guide link (the page that lists the exam's
 * weighted skill areas) as it may be stored and offered to a form: a whole
 * `https://` address of STUDY_GUIDE_URL_MAX_CHARS at most, without the
 * spaces around it. '' for anything else.
 *
 * This is the one rule for the link. Saving a certification holds the field
 * to it (certification-rules.js), and a record picker's row carries the
 * stored value only when it passes (record-sources/readers.js), so a form
 * is never handed a link the study guide run would refuse.
 */
export function studyGuideLink(value) {
  if (!isHttpsUrl(value)) return '';
  const link = value.trim();
  return link.length <= STUDY_GUIDE_URL_MAX_CHARS ? link : '';
}

/** One evidence or related-learning entry as `{ label, url }`, or null for an unusable one. */
function cleanLink(item) {
  if (typeof item === 'string') {
    return isHttpUrl(item) ? { label: item.trim(), url: item.trim() } : null;
  }
  if (!item || typeof item !== 'object' || !isHttpUrl(item.url)) return null;
  const url = String(item.url).trim();
  return {
    label:
      String(item.label || '')
        .trim()
        .slice(0, 200) || url,
    url,
  };
}

export function cleanLinkList(value, max = 50) {
  if (!Array.isArray(value)) return [];
  return value.map(cleanLink).filter(Boolean).slice(0, max);
}

/**
 * A certification's evidence links. The same rows as cleanLinkList, and a
 * row keeps `public: true` when it was sent exactly so: the owner's tick
 * that this link may be shown on the public site (owner decision
 * 2026-12-26). Anything else is no tick, so a row is private unless it says
 * otherwise. Related learning has no tick and stays on cleanLinkList.
 */
export function cleanEvidenceLinks(value, max = 50) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const link = cleanLink(item);
      return link && item?.public === true ? { ...link, public: true } : link;
    })
    .filter(Boolean)
    .slice(0, max);
}

/**
 * Characters that take no room on the screen: the zero-width space, joiner
 * and non-joiner, the word joiner and the byte-order mark. They arrive when
 * a name is pasted from a web page, cannot be seen in the editor, and make
 * two names that look the same differ.
 */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** Text without invisible characters and without the spaces around it. Nothing inside it is changed. */
const tidy = (text) => text.replace(INVISIBLE, '').trim();

/**
 * The name, the exam code and the issuer, cleaned in place when the body
 * sends them as text: no invisible characters and no spaces around them. An
 * issuer sent as a list (the older shape) has each of its names cleaned the
 * same way. A name that is empty after that is refused, so a save cannot
 * blank the one required field; a code that is empty after that is saved as
 * no code, which is what the editor sends for an empty box.
 */
export function cleanCertNames(out) {
  for (const key of ['name', 'code', 'issuer']) {
    if (typeof out[key] === 'string') out[key] = tidy(out[key]);
  }
  if (Array.isArray(out.issuer)) {
    out.issuer = out.issuer.map((entry) => (typeof entry === 'string' ? tidy(entry) : entry));
  }
  if (out.code === '') out.code = null;
  return out.name === '' ? 'name is required' : null;
}
