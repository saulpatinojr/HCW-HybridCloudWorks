/**
 * attend-events/fields.js — what an event the owner wants to attend holds,
 * and how a request body is checked into it (#2228).
 *
 * Every field is built here, one by one, from a checked value: no value is
 * ever `undefined`, and no field name comes from the request, so an
 * unexpected or dotted key never reaches the store. A field the page did not
 * mean to send is refused by name, never stored.
 *
 * A refusal names the field and the rule it broke, never the value sent: the
 * values are the owner's private plans (where, when, how much, who pays).
 */
import { AuthoredError } from '../http/error-response.js';
import {
  APPROVAL_STATUSES,
  COST_LINES,
  EVENT_STATUSES,
  PAYERS,
  TRIP_TYPES,
} from './lists.js';

export const LIMITS = Object.freeze({
  name: 200,
  place: 120,
  address: 300,
  url: 500,
  notes: 4000,
  reimbursementNotes: 2000,
  keyDates: 20,
  keyDateLabel: 120,
  priceWindows: 6,
  priceWindowLabel: 60,
  amount: 1_000_000,
  tripItems: 60,
  tripTitle: 160,
  tripNotes: 2000,
});

export class EventValidationError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

const fail = (message) => {
  throw new EventValidationError(message);
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const missing = (value) => value === undefined || value === null;

/** Refuse any key outside `allowed`, naming at most five of them. */
function onlyKnown(value, allowed, where) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    const names = unknown.slice(0, 5).map((key) => String(key).slice(0, 30));
    fail(`${where} has field(s) this page does not know: ${names.join(', ')}.`);
  }
}

/** Text, trimmed, at most `max` characters; '' when missing. */
function textOf(value, field, max, { required = false } = {}) {
  if (missing(value)) value = '';
  if (typeof value !== 'string') fail(`${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) fail(`${field} can be at most ${max} characters.`);
  if (required && !trimmed) fail(`${field} is required.`);
  return trimmed;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when `value` is a `YYYY-MM-DD` that names a real calendar day. */
export function isDay(value) {
  const match = typeof value === 'string' ? DAY.exec(value) : null;
  if (!match) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A day as `YYYY-MM-DD`, or '' when empty and allowed. */
function dayOf(value, field, { required = false } = {}) {
  if (missing(value) || value === '') {
    if (required) fail(`${field} is required.`);
    return '';
  }
  if (!isDay(value)) fail(`${field} must be a date written YYYY-MM-DD.`);
  return value;
}

/** A 24-hour `HH:MM`, or ''. */
function timeOf(value, field) {
  if (missing(value) || value === '') return '';
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    fail(`${field} must be a time written HH:MM (24-hour), or empty.`);
  }
  return value;
}

/** An http or https address, or ''. Never any other scheme. */
function urlOf(value, field) {
  const trimmed = textOf(value, field, LIMITS.url);
  if (!trimmed) return '';
  let parsed = null;
  try {
    parsed = new URL(trimmed);
  } catch {
    parsed = null;
  }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
    fail(`${field} must be a web address starting with http:// or https://, or empty.`);
  }
  return parsed.toString();
}

/** One of `choices`, or `fallback` when missing or ''. */
function choiceOf(value, field, choices, fallback) {
  if (missing(value) || value === '') return fallback;
  if (!choices.includes(value)) fail(`${field} must be one of: ${choices.join(', ')}.`);
  return value;
}

/** An amount of money: null when empty, else 0 to LIMITS.amount, to the cent. */
function amountOf(value, field) {
  if (missing(value) || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > LIMITS.amount) {
    fail(`${field} must be a number from 0 to ${LIMITS.amount}, or empty.`);
  }
  return Math.round(value * 100) / 100;
}

/** A list, at most `max` long; [] when missing. */
function listOf(value, field, max) {
  if (missing(value)) return [];
  if (!Array.isArray(value)) fail(`${field} must be a list.`);
  if (value.length > max) fail(`${field} can hold at most ${max} entries.`);
  return value;
}

function keyDatesOf(value) {
  return listOf(value, 'keyDates', LIMITS.keyDates).map((entry, index) => {
    const where = `keyDates[${index}]`;
    if (!isObject(entry)) fail(`${where} must be an object.`);
    onlyKnown(entry, ['label', 'date'], where);
    return {
      label: textOf(entry.label, `${where}.label`, LIMITS.keyDateLabel, { required: true }),
      date: dayOf(entry.date, `${where}.date`, { required: true }),
    };
  });
}

function priceWindowsOf(value) {
  return listOf(value, 'priceWindows', LIMITS.priceWindows).map((entry, index) => {
    const where = `priceWindows[${index}]`;
    if (!isObject(entry)) fail(`${where} must be an object.`);
    onlyKnown(entry, ['label', 'amount', 'endsOn'], where);
    return {
      label: textOf(entry.label, `${where}.label`, LIMITS.priceWindowLabel, { required: true }),
      amount: amountOf(entry.amount, `${where}.amount`),
      endsOn: dayOf(entry.endsOn, `${where}.endsOn`),
    };
  });
}

/** One cost line: an estimate, the actual amount once booked, and who pays ('' = same as the event). */
function costLineOf(value, line) {
  if (missing(value)) value = {};
  if (!isObject(value)) fail(`costs.${line} must be an object.`);
  onlyKnown(value, ['estimate', 'actual', 'payer'], `costs.${line}`);
  return {
    estimate: amountOf(value.estimate, `costs.${line}.estimate`),
    actual: amountOf(value.actual, `costs.${line}.actual`),
    payer: choiceOf(value.payer, `costs.${line}.payer`, PAYERS, ''),
  };
}

function costsOf(value) {
  if (missing(value)) value = {};
  if (!isObject(value)) fail('costs must be an object.');
  onlyKnown(value, COST_LINES, 'costs');
  return Object.fromEntries(COST_LINES.map((line) => [line, costLineOf(value[line], line)]));
}

function currencyOf(value) {
  if (missing(value) || value === '') return '';
  if (typeof value !== 'string' || !/^[A-Za-z]{3}$/.test(value.trim())) {
    fail('currency must be a three-letter code such as USD or EUR, or empty.');
  }
  return value.trim().toUpperCase();
}

/** The fields of an event a request may set. */
export const EVENT_FIELDS = Object.freeze([
  'name',
  'startDate',
  'endDate',
  'city',
  'venue',
  'venueAddress',
  'websiteUrl',
  'registrationUrl',
  'status',
  'notes',
  'keyDates',
  'currency',
  'priceWindows',
  'costs',
  'payer',
  'approval',
  'reimbursementNotes',
]);

/**
 * An event's fields from a request, checked. Every field is set in the
 * answer, to its empty value when the request left it out.
 *
 * @param {unknown} value the request's `fields`
 */
export function parseEventFields(value) {
  if (!isObject(value)) fail('fields must be an object.');
  onlyKnown(value, EVENT_FIELDS, 'fields');
  const startDate = dayOf(value.startDate, 'startDate', { required: true });
  const endDate = dayOf(value.endDate, 'endDate');
  if (endDate && endDate < startDate) fail('endDate cannot be before startDate.');
  return {
    name: textOf(value.name, 'name', LIMITS.name, { required: true }),
    startDate,
    endDate,
    city: textOf(value.city, 'city', LIMITS.place),
    venue: textOf(value.venue, 'venue', LIMITS.place),
    venueAddress: textOf(value.venueAddress, 'venueAddress', LIMITS.address),
    websiteUrl: urlOf(value.websiteUrl, 'websiteUrl'),
    registrationUrl: urlOf(value.registrationUrl, 'registrationUrl'),
    status: choiceOf(value.status, 'status', EVENT_STATUSES, 'interested'),
    notes: textOf(value.notes, 'notes', LIMITS.notes),
    keyDates: keyDatesOf(value.keyDates),
    currency: currencyOf(value.currency),
    priceWindows: priceWindowsOf(value.priceWindows),
    costs: costsOf(value.costs),
    payer: choiceOf(value.payer, 'payer', PAYERS, 'undecided'),
    approval: choiceOf(value.approval, 'approval', APPROVAL_STATUSES, 'not_asked'),
    reimbursementNotes: textOf(value.reimbursementNotes, 'reimbursementNotes', LIMITS.reimbursementNotes),
  };
}

/** The fields of a trip item a request may set. */
export const TRIP_FIELDS = Object.freeze(['title', 'date', 'time', 'type', 'notes', 'url']);

/**
 * A trip item's fields from a request, checked.
 *
 * @param {unknown} value the request's `fields`
 */
export function parseTripFields(value) {
  if (!isObject(value)) fail('fields must be an object.');
  onlyKnown(value, TRIP_FIELDS, 'fields');
  return {
    title: textOf(value.title, 'title', LIMITS.tripTitle, { required: true }),
    date: dayOf(value.date, 'date', { required: true }),
    time: timeOf(value.time, 'time'),
    type: choiceOf(value.type, 'type', TRIP_TYPES, 'other'),
    notes: textOf(value.notes, 'notes', LIMITS.tripNotes),
    url: urlOf(value.url, 'url'),
  };
}

/**
 * A stored event's fields, read back through the same checks so a document
 * edited by hand, or written by an older version, still answers in shape.
 * A field that no longer passes is answered empty rather than refused.
 */
export function storedEventFields(doc) {
  const safe = (field, read, empty) => {
    try {
      return read(doc?.[field]);
    } catch {
      return empty;
    }
  };
  return {
    name: safe('name', (v) => textOf(v, 'name', LIMITS.name), ''),
    startDate: safe('startDate', (v) => dayOf(v, 'startDate'), ''),
    endDate: safe('endDate', (v) => dayOf(v, 'endDate'), ''),
    city: safe('city', (v) => textOf(v, 'city', LIMITS.place), ''),
    venue: safe('venue', (v) => textOf(v, 'venue', LIMITS.place), ''),
    venueAddress: safe('venueAddress', (v) => textOf(v, 'venueAddress', LIMITS.address), ''),
    websiteUrl: safe('websiteUrl', (v) => urlOf(v, 'websiteUrl'), ''),
    registrationUrl: safe('registrationUrl', (v) => urlOf(v, 'registrationUrl'), ''),
    status: safe('status', (v) => choiceOf(v, 'status', EVENT_STATUSES, 'interested'), 'interested'),
    notes: safe('notes', (v) => textOf(v, 'notes', LIMITS.notes), ''),
    keyDates: safe('keyDates', keyDatesOf, []),
    currency: safe('currency', currencyOf, ''),
    priceWindows: safe('priceWindows', priceWindowsOf, []),
    costs: safe('costs', costsOf, costsOf({})),
    payer: safe('payer', (v) => choiceOf(v, 'payer', PAYERS, 'undecided'), 'undecided'),
    approval: safe('approval', (v) => choiceOf(v, 'approval', APPROVAL_STATUSES, 'not_asked'), 'not_asked'),
    reimbursementNotes: safe('reimbursementNotes', (v) => textOf(v, 'reimbursementNotes', LIMITS.reimbursementNotes), ''),
  };
}

const TRIP_ID = /^[A-Za-z0-9-]{1,64}$/;
export const isTripId = (value) => typeof value === 'string' && TRIP_ID.test(value);

/** A stored trip item, read back through the same checks; null when it cannot be read. */
export function storedTripItem(row) {
  if (!isObject(row) || !isTripId(row.id)) return null;
  try {
    const fields = parseTripFields(Object.fromEntries(TRIP_FIELDS.map((field) => [field, row[field]])));
    return { id: row.id, ...fields };
  } catch {
    return null;
  }
}

/** Trip items soonest first, then by time (an item with no time first on its day), then by title. */
export function compareTripItems(a, b) {
  return (
    a.date.localeCompare(b.date) ||
    (a.time || '').localeCompare(b.time || '') ||
    a.title.localeCompare(b.title)
  );
}
