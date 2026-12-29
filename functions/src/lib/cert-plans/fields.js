/**
 * cert-plans/fields.js: what an exam date and an exam voucher hold, and how a
 * request body is checked into one.
 *
 * AN EXAM is a certification the owner means to pass on a day: which
 * certification (by its id on the Certifications page, or by name when it is
 * not there yet), the day, the hours and their time zone, where it is taken,
 * the voucher that pays for it, and how it went.
 *
 * A VOUCHER is what pays: its name, what it covers, the last day it is good,
 * the certification it is for (or none, when it is good for several) and
 * WHERE ITS CODE IS KEPT: the mail folder or the vendor's portal.
 *
 * THE CODE ITSELF IS NEVER STORED (owner decision 3 in
 * docs/architecture/cert-tracker.md, 2026-12-28). There is no field for it,
 * an unknown field is refused, and so is text that is shaped like a code.
 *
 * Every field is built here from a checked value; no field name comes from
 * the request. A refusal names the field and the rule, never the value.
 */
import { AuthoredError } from '../http/error-response.js';
import { DEFAULT_TIME_ZONE, timesProblem } from '../wall-time.js';

/** The lowest role that may read or change either: the owner's own, as on the Events page. */
export const CERT_PLANS_ROLE = 'super_admin';

export const LIMITS = Object.freeze({ name: 200, place: 200, covers: 200, codeAt: 300, notes: 2000, id: 200 });

/** How an exam went. `booked` until the owner says otherwise. */
export const EXAM_STATUSES = Object.freeze(['booked', 'passed', 'missed', 'cancelled']);

export class PlanValidationError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

const fail = (message) => {
  throw new PlanValidationError(message);
};
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const missing = (value) => value === undefined || value === null || value === '';

function onlyKnown(value, allowed) {
  if (!isObject(value)) fail('fields must be an object.');
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    fail('The save names a field this page does not know, so nothing was saved.');
  }
}

/**
 * Twelve or more letters, digits and dashes in a row with a digit among them
 * is what a voucher code looks like. A web address is let through: a portal's
 * page is a good place to name.
 */
function looksLikeCode(text) {
  return text
    .split(/\s+/)
    .filter((word) => !/^https?:\/\//i.test(word))
    .flatMap((word) => word.match(/[A-Za-z0-9-]+/g) || [])
    .some((run) => run.replaceAll('-', '').length >= 12 && /\d/.test(run));
}

/** Text a person might paste a code into. */
function noteOf(value, label, max, options) {
  const text = textOf(value, label, max, options);
  if (looksLikeCode(text)) {
    fail(`${label} looks like it holds a voucher code. Codes stay in the email or the portal, so write where to find it instead.`);
  }
  return text;
}

/** Text, trimmed, at most `max` characters; '' when missing. */
function textOf(value, label, max, { required = false } = {}) {
  if (missing(value)) {
    if (required) fail(`${label} is needed.`);
    return '';
  }
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) fail(`${label} can be at most ${max} characters.`);
  if (required && !trimmed) fail(`${label} is needed.`);
  return trimmed;
}

/** True when `value` is a `YYYY-MM-DD` that names a real calendar day. */
function isDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dayOf(value, label, { required = false } = {}) {
  if (missing(value)) {
    if (required) fail(`${label} is needed.`);
    return '';
  }
  if (!isDay(value)) fail(`${label} must be a real date written YYYY-MM-DD.`);
  return value;
}

/** The hours of an exam: all empty, or a start with its zone and perhaps an end. */
function hoursOf(value) {
  const problem = timesProblem(value);
  if (problem) fail(problem);
  if (missing(value.startTime)) return { startTime: '', endTime: '', timeZone: '' };
  return {
    startTime: value.startTime,
    endTime: value.endTime || '',
    timeZone: value.timeZone || DEFAULT_TIME_ZONE,
  };
}

function statusOf(value) {
  if (missing(value)) return 'booked';
  if (!EXAM_STATUSES.includes(value)) fail(`status must be one of: ${EXAM_STATUSES.join(', ')}.`);
  return value;
}

export const EXAM_FIELDS = Object.freeze([
  'certificationId',
  'name',
  'date',
  'startTime',
  'endTime',
  'timeZone',
  'place',
  'voucherId',
  'status',
  'notes',
]);

export function parseExam(value) {
  onlyKnown(value, EXAM_FIELDS);
  return {
    certificationId: textOf(value.certificationId, 'The certification', LIMITS.id),
    name: textOf(value.name, 'The exam’s name', LIMITS.name, { required: true }),
    date: dayOf(value.date, 'The exam’s date', { required: true }),
    ...hoursOf(value),
    place: textOf(value.place, 'Where', LIMITS.place),
    voucherId: textOf(value.voucherId, 'The voucher', LIMITS.id),
    status: statusOf(value.status),
    notes: noteOf(value.notes, 'Notes', LIMITS.notes),
  };
}

export const VOUCHER_FIELDS = Object.freeze([
  'certificationId',
  'name',
  'covers',
  'expiresOn',
  'used',
  'codeAt',
  'notes',
]);

export function parseVoucher(value) {
  onlyKnown(value, VOUCHER_FIELDS);
  if (!missing(value.used) && typeof value.used !== 'boolean') fail('used must be true or false.');
  return {
    certificationId: textOf(value.certificationId, 'The certification', LIMITS.id),
    name: noteOf(value.name, 'The voucher’s name', LIMITS.name, { required: true }),
    covers: noteOf(value.covers, 'What it covers', LIMITS.covers),
    expiresOn: dayOf(value.expiresOn, 'The last day'),
    used: value.used === true,
    codeAt: noteOf(value.codeAt, 'Where its code is', LIMITS.codeAt),
    notes: noteOf(value.notes, 'Notes', LIMITS.notes),
  };
}

/** What a stored record's fields read as: each as stored when it is text of the right kind, else empty. */
const storedText = (value) => (typeof value === 'string' ? value : '');
const storedDay = (value) => (isDay(value) ? value : '');

export function storedExam(doc) {
  const hours = timesProblem(doc) ? { startTime: '', endTime: '', timeZone: '' } : doc;
  return {
    certificationId: storedText(doc.certificationId),
    name: storedText(doc.name),
    date: storedDay(doc.date),
    startTime: storedText(hours.startTime),
    endTime: storedText(hours.endTime),
    timeZone: storedText(hours.timeZone),
    place: storedText(doc.place),
    voucherId: storedText(doc.voucherId),
    status: EXAM_STATUSES.includes(doc.status) ? doc.status : 'booked',
    notes: storedText(doc.notes),
  };
}

export function storedVoucher(doc) {
  return {
    certificationId: storedText(doc.certificationId),
    name: storedText(doc.name),
    covers: storedText(doc.covers),
    expiresOn: storedDay(doc.expiresOn),
    used: doc.used === true,
    notes: storedText(doc.notes),
    codeAt: storedText(doc.codeAt),
  };
}
