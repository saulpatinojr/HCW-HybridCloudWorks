/**
 * readiness-period.js: which dates readiness scores, and which rows the
 * dates bound. Split out of readiness.js, which re-exports every name here,
 * so callers and tests import what they always did. Pure functions.
 */
import { toCalendarDate } from './model.js';

/** What `?period=` is sent as to ask for every date, with no bound at either end. */
export const ALL_TIME = 'all';

/**
 * `?period=` as `{ start, end }`: `2026`, `2026-01-01..2026-12-31`, or null
 * when it names no dates (empty, `all`, or text that is not a period). What
 * null then means is the caller's: the evidence list shows every date, and
 * readiness scores its default window (readinessPeriod).
 */
export function parsePeriod(text) {
  const value = String(text || '').trim();
  if (!value || isAllTime(value)) return null;
  if (/^\d{4}$/.test(value)) return { start: `${value}-01-01`, end: `${value}-12-31` };
  const [start, end] = value.split('..').map((part) => toCalendarDate(part));
  if (!start && !end) return null;
  return { start, end };
}

/**
 * The twelve months that end on `today`, as `{ start, end }`: from the same
 * day a year earlier (29 February reads as 28 February) to today. This is
 * what readiness scores when no period is asked for.
 */
export function trailingYear(today) {
  const end = toCalendarDate(today) || new Date().toISOString().slice(0, 10);
  const [year, month, day] = end.split('-').map(Number);
  const before = new Date(Date.UTC(year - 1, month - 1, day));
  // A day that does not exist a year earlier rolls into the next month; step back to the month's last day.
  if (before.getUTCMonth() !== month - 1) before.setUTCDate(0);
  return { start: before.toISOString().slice(0, 10), end };
}

/**
 * The calendar year holding `today`. A program scored in credits starts its
 * count again each January, so this is its default period: with the twelve
 * months ending today, last year's credits would still show in a new year.
 */
export function calendarYear(today) {
  const year = (toCalendarDate(today) || new Date().toISOString()).slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

/**
 * The period readiness scores for what `?period=` said: the dates it names;
 * `all` for every date, as readiness read before the default existed; and
 * otherwise (nothing sent, or text that names no dates) null, which
 * computeReadiness reads as its default: the twelve months ending today, or
 * the calendar year for a program scored in credits.
 */
export function readinessPeriod(text) {
  return isAllTime(text) ? ALL_TIME : parsePeriod(text);
}

/** True for `all` in any letter case, with or without spaces around it (`ALL`, ` All `). */
function isAllTime(text) {
  return String(text || '').trim().toLowerCase() === ALL_TIME;
}

/** True when `day` falls inside `period`; no period means every day, no day means never. */
export function inPeriod(day, period) {
  if (!period) return true;
  if (!day) return false;
  if (period.start && day < period.start) return false;
  if (period.end && day > period.end) return false;
  return true;
}

/**
 * True for a row imported from the Certifications page. A certification is
 * something held, not a piece of work done on a day: its date is the day it
 * was issued, and it goes on counting after that day. So the period that is
 * scored does not bound it (owner decision 2026-12-24): it counts whatever
 * its date, and with no date at all, and it never reads as about to stop
 * counting. Every other row is held to the period by its date.
 */
export const countsAtAnyDate = (item) => item?.sourceModule === 'certifications';
