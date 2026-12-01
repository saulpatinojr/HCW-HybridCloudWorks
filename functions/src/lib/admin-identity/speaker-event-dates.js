/**
 * speaker-event-dates.js: how a talk's date is read. A talk's date is a
 * calendar day, whatever shape it was sent in. Split out of
 * speaker-event-rules.js, which re-exports the one public name, so callers
 * and tests are unchanged.
 */

/** The UTC calendar day of a Date, or null for an invalid one. */
const utcDay = (date) => (Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10));

/**
 * A date string's calendar day. A leading `YYYY-MM-DD` is kept as written
 * (an invalid day such as 02-30 is refused rather than rolled forward);
 * anything else is whatever `Date` makes of it.
 */
function dateOfString(value) {
  const head = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(head)) return new Date(value);
  const [y, m, d] = head.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return utcDay(probe) === head ? probe : new Date(NaN);
}

/** A Firestore-shaped `{ seconds, nanoseconds }` (or `_seconds`) as a Date. */
function dateOfTimestamp(value) {
  const seconds = value.seconds ?? value._seconds;
  const nanos = value.nanoseconds ?? value._nanoseconds ?? 0;
  return new Date(seconds * 1000 + Math.floor(nanos / 1e6));
}

const hasSeconds = (value) => typeof (value.seconds ?? value._seconds) === 'number';

/** The date shapes accepted, each with the parser that turns it into a Date. */
const SPEAKER_DATE_SHAPES = [
  { accepts: (value) => typeof value === 'string', parse: dateOfString },
  { accepts: (value) => value instanceof Date, parse: (value) => value },
  { accepts: (value) => typeof value === 'number', parse: (value) => new Date(value) },
  { accepts: (value) => typeof value === 'object' && hasSeconds(value), parse: dateOfTimestamp },
];

/**
 * A speaker event's calendar date as plain `YYYY-MM-DD` (ADR 0033 §4).
 *
 * Until 2026-10-03 this produced a UTC-midnight ISO timestamp, which the
 * admin and the public widget then read in local time — a day early west of
 * Greenwich. An event date is a calendar day, so the day is what is stored:
 * the leading day of a string is kept as written, and a Date, epoch or
 * Firestore-shaped `{ seconds }` takes its UTC day. Null for nothing usable.
 */
export function normalizeSpeakerEventDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const shape = SPEAKER_DATE_SHAPES.find((candidate) => candidate.accepts(value));
  return shape ? utcDay(shape.parse(value)) : null;
}
