/**
 * certification-rules.js — what a certification write may carry (ADR 0033
 * §4, Spotlight slice). Pure: the handlers are in ./certifications.js, and
 * admin-crud.js re-exports the public names so callers and tests are
 * unchanged.
 */
import { isValidBlobPath } from '../blob-paths.js';
import {
  STUDY_GUIDE_URL_MAX_CHARS,
  cleanLinkList,
  isHttpUrl,
  isHttpsUrl,
  isImageRef,
  studyGuideLink,
  toCalendarDate,
} from './cert-values.js';

export { toCalendarDate } from './cert-values.js';

const CERT_DATE_FIELDS = ['issueDate', 'expDate', 'renewalDate'];
const CERT_URL_FIELDS = ['verifyUrl', 'learnUrl'];

export const CERTIFICATION_FIELDS = Object.freeze([
  'id',
  'name',
  'Name',
  'issuer',
  'Issuer',
  'issueDate',
  'issue_date',
  'IssueDate',
  'expDate',
  'exp_date',
  'ExpDate',
  'renewalDate',
  'certState',
  'isValid',
  'is_valid',
  'cert_state',
  'code',
  'Code',
  'verifyUrl',
  'verify_url',
  'VerifyUrl',
  'learnUrl',
  // The link to the exam's study guide, the page that lists its weighted
  // skill areas (#1984). It is another page than `learnUrl`, the provider's
  // page about the certification. Kept in the admin document only:
  // sanitizeCertification (snapshots-publish.js) does not publish it. It has
  // one spelling: no older record holds it under another.
  'studyGuideUrl',
  'image',
  'Image',
  'badge',
  'Badge',
  'imageUrl',
  'credentialImage',
  'displayOrder',
  'display_order',
  'DisplayOrder',
  'tags',
  'Tags',
  'featured',
  'Featured',
  'display',
  'Display',
  'evidence',
  'relatedLearning',
  'renewalRequirements',
  // The editor's "Description / story" box. It was missing from this list,
  // so every save from the editor was refused (#1663). Kept in the admin
  // document only: sanitizeCertification (snapshots-publish.js) does not
  // publish it.
  'description',
  'status',
  'notes',
]);

/** What is wrong with the body as a whole (not an object, unknown keys, a flag that is not a boolean), or null. */
function certBodyShapeError(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Body must be a JSON object';
  }
  const unknown = Object.keys(body).filter((key) => !CERTIFICATION_FIELDS.includes(key));
  if (unknown.length > 0) {
    return `Unknown field(s) for certification: ${unknown.join(', ')}`;
  }
  const notBoolean = ['display', 'featured'].find(
    (key) => body[key] !== undefined && typeof body[key] !== 'boolean'
  );
  return notBoolean ? `${notBoolean} must be a boolean` : null;
}

/**
 * The certification fields a write may carry, cleaned, or an error
 * sentence (AP-B6). Unknown keys are refused. Every field that has a shape
 * is checked: dates become calendar days and the expiry may not precede the
 * issue date, URLs must be http(s) (the study guide link https only),
 * display_order is a whole number.
 */
export function validateCertification(body, existing = null) {
  const shapeError = certBodyShapeError(body);
  if (shapeError) return { error: shapeError };
  const out = { ...body };
  delete out.id;
  for (const step of CERT_STEPS) {
    const error = step(out, existing);
    if (error) return { error };
  }
  return { value: out };
}

const isBlank = (value) => value === undefined || value === null || value === '';

/** One date field cleaned in place to a calendar day (null stays null): the error sentence, or null. */
function cleanCertDate(out, key) {
  if (out[key] === null || out[key] === '') {
    out[key] = null;
    return null;
  }
  const day = toCalendarDate(out[key]);
  if (!day) return `${key} must be a YYYY-MM-DD date`;
  out[key] = day;
  return null;
}

/** Does the expiry precede the issue date, reading from `existing` what a partial patch left out? */
function expiryBeforeIssue(out, existing) {
  const issue = 'issueDate' in out ? out.issueDate : toCalendarDate(existing?.issueDate);
  const exp = 'expDate' in out ? out.expDate : toCalendarDate(existing?.expDate);
  return Boolean(issue && exp && exp < issue);
}

/** Each step cleans `out` in place and answers an error sentence, or null. */
function cleanCertDates(out, existing) {
  for (const key of CERT_DATE_FIELDS) {
    const error = key in out ? cleanCertDate(out, key) : null;
    if (error) return error;
  }
  return expiryBeforeIssue(out, existing) ? 'expDate must be on or after issueDate' : null;
}

function cleanCertUrls(out) {
  for (const key of CERT_URL_FIELDS) {
    if (isBlank(out[key])) continue;
    if (!isHttpUrl(out[key])) return `${key} must be an http(s) URL`;
    out[key] = String(out[key]).trim();
  }
  if (isBlank(out.imageUrl)) return null;
  if (!isImageRef(out.imageUrl)) return 'imageUrl must be an http(s) URL or an uploaded media path';
  out.imageUrl = String(out.imageUrl).trim();
  return null;
}

/**
 * The study guide link, cleaned in place. Left as it was sent when it is
 * blank (the editor sends null to clear it), and never written when the
 * body does not name it, so a save that leaves the field out keeps what is
 * stored. Otherwise it must pass the one rule for the link
 * (cert-values.js studyGuideLink): the study guide run takes nothing else.
 */
function cleanStudyGuideUrl(out) {
  if (isBlank(out.studyGuideUrl)) return null;
  if (!isHttpsUrl(out.studyGuideUrl)) return 'studyGuideUrl must be an https:// URL';
  const link = studyGuideLink(out.studyGuideUrl);
  if (!link) return `studyGuideUrl must be ${STUDY_GUIDE_URL_MAX_CHARS} characters or fewer`;
  out.studyGuideUrl = link;
  return null;
}

function cleanDisplayOrder(out) {
  const order = 'display_order' in out ? out.display_order : null;
  if (order === null || order === undefined) return null;
  const n = Number(out.display_order);
  if (!Number.isInteger(n) || n < 0) return 'display_order must be a whole number of 0 or more';
  out.display_order = n;
  return null;
}

function cleanCertLists(out) {
  if ('evidence' in out) out.evidence = cleanLinkList(out.evidence);
  if ('relatedLearning' in out) out.relatedLearning = cleanLinkList(out.relatedLearning);
  for (const key of ['renewalRequirements', 'description']) {
    if (key in out && out[key] !== null) out[key] = String(out[key]).trim().slice(0, 4000);
  }
  return null;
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
function cleanCertNames(out) {
  for (const key of ['name', 'code', 'issuer']) {
    if (typeof out[key] === 'string') out[key] = tidy(out[key]);
  }
  if (Array.isArray(out.issuer)) {
    out.issuer = out.issuer.map((entry) => (typeof entry === 'string' ? tidy(entry) : entry));
  }
  if (out.code === '') out.code = null;
  return out.name === '' ? 'name is required' : null;
}

/** In the order their errors are reported. */
const CERT_STEPS = [
  cleanCertNames,
  cleanCertDates,
  cleanCertUrls,
  cleanStudyGuideUrl,
  cleanDisplayOrder,
  cleanCertLists,
];

/**
 * A POST body as the certification it creates: `{ value }` or `{ error }`.
 * Name is the page's one required field.
 */
export function checkNewCertification(body) {
  if (!body) return { error: 'Body must be a JSON object' };
  if (!String(body.name || '').trim()) return { error: 'name is required' };
  return validateCertification(body);
}

/** `{docId}/images/…` inside the certifications container — the only shape the editor uploads. */
export function isCertImagePath(path) {
  return isValidBlobPath(path) && /^[^/]+\/images\/[^/]+$/.test(path);
}
