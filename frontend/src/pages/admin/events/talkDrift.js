/**
 * Where an event and one of its talks on Speaking no longer agree.
 *
 * An event made from a talk, or a talk made from an event, takes the other's
 * name, first day, place and web page once, when it is made. After that each
 * record keeps its own copy, so a conference that moves its date can be
 * corrected on one page and left as it was on the other, and the Calendar
 * then draws the two on different days. This file works out the difference;
 * EventView.jsx shows it as a note on the Events page with a button for each
 * direction.
 *
 * Two facts are compared, the two a plain comparison can answer without
 * crying wolf:
 *
 *  - the day: a difference only when the talk's day is outside the event's
 *    days. A talk on the second day of a three-day event is not one.
 *  - the event's web page: a difference only when both records have one and
 *    the two addresses are not the same page.
 *
 * The name and the place are left out on purpose. An event keeps a place in
 * three boxes (venue, city, venue address) and a talk in one, and each
 * hand-off maps them a different way, so the texts differ even when nothing
 * has changed. A name is often worded differently on purpose. A note that
 * cannot be told from "nothing is wrong" would be ignored.
 *
 * Pure: no React, no request. The server's own reading of a talk's date is
 * functions/src/lib/admin-identity/speaker-event-dates.js; talkDrift.test.js
 * holds `calendarDay` equal to it.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC calendar day of a Date as `YYYY-MM-DD`, or null for an invalid one. */
const utcDay = (date) => (Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10));

function dateOfString(value) {
  const head = value.trim().slice(0, 10);
  if (!DAY.test(head)) return new Date(value);
  const [y, m, d] = head.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return utcDay(probe) === head ? probe : new Date(NaN);
}

function dateOfObject(value) {
  if (value instanceof Date) return value;
  const seconds = value.seconds ?? value._seconds;
  if (typeof seconds !== 'number') return null;
  const nanos = value.nanoseconds ?? value._nanoseconds ?? 0;
  return new Date(seconds * 1000 + Math.floor(nanos / 1e6));
}

/**
 * A talk's date as a calendar day (`YYYY-MM-DD`), whatever shape it is stored
 * in: text, a number of milliseconds, or an older `{ seconds }` record. Null
 * when there is no usable date. The same answers as the server's
 * `normalizeSpeakerEventDate`.
 */
export function calendarDay(value) {
  if (value === null || value === undefined || value === '') return null;
  let date = null;
  if (typeof value === 'string') date = dateOfString(value);
  else if (typeof value === 'number') date = new Date(value);
  else if (typeof value === 'object') date = dateOfObject(value);
  return date ? utcDay(date) : null;
}

/** A web address reduced to what makes it the same page: no capitals in the host, no closing slash, no `#part`. */
function pageKey(address) {
  const text = String(address || '').trim();
  try {
    const url = new URL(text);
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${url.search}`;
  } catch {
    return text;
  }
}

/** True when two web addresses open the same page. */
export const sameWebPage = (a, b) => pageKey(a) === pageKey(b);

/** `day` moved by `days` calendar days. */
function shiftDay(day, days) {
  const [y, m, d] = day.split('-').map(Number);
  return utcDay(new Date(Date.UTC(y, m - 1, d + days)));
}

/** Whole calendar days from `from` to `to`. */
function daysBetween(from, to) {
  const at = (day) => {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(to) - at(from)) / 86400000);
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function dayDifference(event, talk) {
  const start = DAY.test(event.startDate || '') ? event.startDate : '';
  const talkDay = calendarDay(talk.date);
  if (!start || !talkDay) return null;
  const end = DAY.test(event.endDate || '') && event.endDate > start ? event.endDate : start;
  if (talkDay >= start && talkDay <= end) return null;
  return {
    fact: 'day',
    talkValue: talkDay,
    eventValue: start,
    eventEnd: end === start ? '' : end,
    fitsEvent: true,
  };
}

/** The longest web address an event keeps (functions/src/lib/attend-events/field-checks.js LIMITS.url). */
const EVENT_URL_MAX = 500;

/** True when the event's own save would take this address: http(s), and short enough. */
function eventTakes(address) {
  if (address.length > EVENT_URL_MAX) return false;
  try {
    return /^https?:$/.test(new URL(address).protocol);
  } catch {
    return false;
  }
}

function webPageDifference(event, talk) {
  const eventPage = text(event.websiteUrl);
  const talkPage = text(talk.eventUrl);
  if (!eventPage || !talkPage || sameWebPage(eventPage, talkPage)) return null;
  // `fitsEvent` false: the talk's address is one an event cannot keep, so only the other direction is offered.
  return {
    fact: 'webPage',
    talkValue: talkPage,
    eventValue: eventPage,
    fitsEvent: eventTakes(talkPage),
  };
}

/**
 * The facts an event and one of its talks no longer agree on: a list of
 * `{ fact, talkValue, eventValue, fitsEvent }`, empty when they agree or when
 * nothing can be said. `fitsEvent` is false when the event could not keep the
 * talk's value, so that direction is not offered. `talk` is the talk's stored record as Speaking's list answers
 * it; with no record (the list could not be read, or the talk is gone) the
 * answer is empty, because there is nothing to compare with.
 */
export function talkDrift(event, talk) {
  if (!event || !talk) return [];
  return [dayDifference(event, talk), webPageDifference(event, talk)].filter(Boolean);
}

/**
 * The change to the event that takes the talk's value. For the day the whole
 * event moves and keeps its length: a three-day event stays three days.
 */
export function eventPatchFor(event, difference) {
  if (difference.fact === 'webPage') return { websiteUrl: difference.talkValue };
  const startDate = difference.talkValue;
  if (difference.eventEnd) {
    const moved = daysBetween(difference.eventValue, startDate);
    return { startDate, endDate: shiftDay(difference.eventEnd, moved) };
  }
  // One day: an end day that repeats the first day moves with it.
  return { startDate, endDate: event.endDate ? startDate : '' };
}

/** The change to the talk that takes the event's value, as Speaking's own save takes it. */
export const talkPatchFor = (difference) =>
  difference.fact === 'webPage'
    ? { eventUrl: difference.eventValue }
    : { date: difference.eventValue };
