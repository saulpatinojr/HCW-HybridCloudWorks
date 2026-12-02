/**
 * A certification's study guide link, as this build checks it (#1984).
 *
 * The study guide link is the address of the page that lists an exam's
 * weighted skill areas. A study guide run (Listen & Learn, Generate) fetches
 * that page on the server, and the server takes only an address that starts
 * with `https://` in small letters. So the link is held to one rule wherever
 * it is stored or offered, and this file is the browser's copy of it:
 *
 *   - the certification editor checks the box with it before saving, so the
 *     owner sees the reason beside the field and not after a round trip;
 *   - the study guide form fills its link from a picked certification only
 *     when the value passes it.
 *
 * The server's rule is `studyGuideLink` in
 * functions/src/lib/admin-crud/cert-values.js, and the two sentences are the
 * ones the save route answers with (certification-rules.js), without the
 * field's name. studyGuideLink.test.js holds this file to both.
 */

/** The longest study guide link a certification stores. */
export const STUDY_GUIDE_URL_MAX_CHARS = 2048;

/** What is wrong with a link that is not a whole https:// address. */
export const NOT_HTTPS_MESSAGE = 'Must be an https:// URL.';

/** What is wrong with a link that is too long. */
export const TOO_LONG_MESSAGE = `Must be ${STUDY_GUIDE_URL_MAX_CHARS} characters or fewer.`;

/** A whole web address with no space in it, starting `https://` in small letters. */
const isHttpsUrl = (link) => /^https:\/\/\S+$/.test(link);

/**
 * What is wrong with a study guide link, as the sentence to show beside the
 * box, or '' when it can be saved. An empty box is fine: the certification
 * then stores no link. The spaces around the text are not counted, because
 * they are not saved.
 *
 * @param {unknown} value what the box holds
 * @returns {string}
 */
export function studyGuideLinkProblem(value) {
  const link = String(value ?? '').trim();
  if (!link) return '';
  if (!isHttpsUrl(link)) return NOT_HTTPS_MESSAGE;
  return link.length > STUDY_GUIDE_URL_MAX_CHARS ? TOO_LONG_MESSAGE : '';
}

/**
 * A study guide link a form may use: the text without the spaces around it
 * when it passes the rule, '' for anything else (nothing, text that is not a
 * link, an `http://` address, one that is too long).
 *
 * @param {unknown} value
 * @returns {string}
 */
export function studyGuideLink(value) {
  if (typeof value !== 'string') return '';
  const link = value.trim();
  return link && !studyGuideLinkProblem(link) ? link : '';
}
