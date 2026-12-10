/**
 * speaker-event-ics.js: reading a calendar file (`.ics`, the iCalendar format
 * every calendar app exports, RFC 5545) into talk records (#2162). Pure: the
 * route that stores what it reads is ./speaker-event-import.js.
 *
 * Only the parts a talk needs are read, from each VEVENT (one event in the
 * file): UID, DTSTART, DTEND, SUMMARY, LOCATION, DESCRIPTION and URL. Alarms
 * inside an event (VALARM) and every other kind of block are skipped, and a
 * repeating event (RRULE) is read as its first date only.
 *
 * Dates. A talk's date is a calendar day (speaker-event-dates.js), so:
 *   - an all-day event (`VALUE=DATE`, or eight digits) is that day, and its
 *     DTEND is the day AFTER it ends (RFC 5545 §3.6.1), so a day is taken off;
 *   - a timed event in a named time zone (`TZID=`) or with no zone is the day
 *     as written, which is the day where the event happens;
 *   - a timed event in UTC (ending in `Z`) is its UTC day.
 * The time itself is answered too (`startsAt`), for the caller to show.
 */
import { createHash } from 'node:crypto';
import { SPEAKER_EVENT_TEXT_LIMITS } from './speaker-event-rules.js';
import { isHttpUrl } from './speaker-event-lists.js';
import { parseIcsDate, readIcsEvents, unescapeIcsText } from './ics-reader.js';

// The plain iCalendar reading lives in ./ics-reader.js; it is answered from here
// too, so a caller (and the tests) has one place to import the reader from.
export {
  parseIcsDate,
  parseIcsLine,
  readIcsEvents,
  unescapeIcsText,
  unfoldIcsLines,
} from './ics-reader.js';

/** The most events one file may hold; a file with more is refused, not cut. */
export const ICS_MAX_EVENTS = 50;

/** The largest file read, in characters (about 1 MB). */
export const ICS_MAX_CHARS = 1_000_000;

/** The longest UID kept; a longer one is not a real calendar's. */
export const ICS_UID_MAX_CHARS = 500;

/** The longest web address kept, the talk form's own limit. */
const URL_MAX_CHARS = 2048;

/** The day before a `YYYY-MM-DD`. */
const dayBefore = (day) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * The talk's last day: DTEND read as RFC 5545 means it, never before the
 * first day. With no DTEND, or one that cannot be read, there is no last day
 * to write, so a re-import keeps the range the owner set in the hub.
 */
function lastDay(start, end) {
  if (!start || !end) return undefined;
  const day = end.allDay ? dayBefore(end.day) : end.day;
  return day >= start.day ? day : start.day;
}

/** Text held to the talk form's limit for that field, or null for nothing. */
function clip(value, max) {
  if (value === undefined) return undefined;
  const textValue = unescapeIcsText(value).trim();
  return textValue ? textValue.slice(0, max) : undefined;
}

/** The record id for a UID: the same UID gives the same id, so a second import updates. */
export const icsDocId = (uid) =>
  `ics-${createHash('sha256').update(String(uid)).digest('hex').slice(0, 32)}`;

/**
 * One VEVENT as `{ uid, docId, data, startsAt, timeZone }` for a talk record,
 * or `{ error }` (a sentence that repeats nothing from the file). `data` holds
 * only what the event carries; the import adds the status and the stamps.
 */
export function speakerEventFromVevent(event) {
  const uid = event.UID ? unescapeIcsText(event.UID.value).trim() : '';
  if (!uid) return { error: 'An event in the file has no UID, so it was skipped.' };
  if (uid.length > ICS_UID_MAX_CHARS) {
    return { error: 'An event in the file has a UID too long to be a real one, so it was skipped.' };
  }
  const start = parseIcsDate(event.DTSTART);
  if (event.DTSTART && !start) {
    return { error: 'An event in the file has a start date that cannot be read, so it was skipped.' };
  }
  const limits = SPEAKER_EVENT_TEXT_LIMITS;
  const url = event.URL ? event.URL.value.trim() : '';
  const data = {
    // No title in the event writes none: a new talk is named by the import,
    // and a re-import keeps the title already stored.
    eventName: clip(event.SUMMARY?.value, limits.eventName),
    location: clip(event.LOCATION?.value, limits.location),
    description: clip(event.DESCRIPTION?.value, limits.description),
    eventUrl: url && isHttpUrl(url) && url.length <= URL_MAX_CHARS ? url : undefined,
    date: start ? start.day : undefined,
    endDate: start ? lastDay(start, parseIcsDate(event.DTEND)) : undefined,
  };
  const kept = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
  return {
    uid,
    docId: icsDocId(uid),
    data: kept,
    startsAt: start?.startsAt ?? null,
    timeZone: start?.timeZone ?? null,
  };
}

/**
 * The checks a whole file must pass, in order, each with the sentence shown
 * when it fails. None repeats anything from the file.
 */
const FILE_CHECKS = [
  [(textBody) => typeof textBody !== 'string' || !textBody.trim(), 'Choose a calendar file (.ics) to import.'],
  [(textBody) => textBody.length > ICS_MAX_CHARS, 'The calendar file is larger than 1 MB, so nothing was imported.'],
  [
    (textBody) => !/^\s*BEGIN:VCALENDAR/i.test(textBody),
    'The file is not a calendar file (.ics), so nothing was imported.',
  ],
];

/** The checks on how many events the file holds. */
const EVENT_COUNT_CHECKS = [
  [(vevents) => vevents.length === 0, 'The calendar file holds no events.'],
  [
    (vevents) => vevents.length > ICS_MAX_EVENTS,
    `The calendar file holds more than ${ICS_MAX_EVENTS} events. Export fewer and import them in parts.`,
  ],
];

/** The sentence of the first check that fails, or null when all pass. */
const firstFailure = (checks, value) => checks.find(([fails]) => fails(value))?.[1] ?? null;

/** Each event read as a talk, with a sentence for each one skipped and each repeat. */
function talksFromVevents(vevents) {
  const events = [];
  const problems = [];
  const seen = new Set();
  for (const vevent of vevents) {
    const read = speakerEventFromVevent(vevent);
    if (read.error) problems.push(read.error);
    else if (seen.has(read.docId)) problems.push('An event appears twice in the file; it was imported once.');
    else {
      seen.add(read.docId);
      events.push(read);
    }
  }
  return { events, problems };
}

/**
 * A whole file as `{ events, problems }`, or `{ error }` when the file is not
 * one that can be read at all. `problems` are the per-event sentences.
 */
export function parseSpeakerEventsIcs(textBody) {
  const fileError = firstFailure(FILE_CHECKS, textBody);
  if (fileError) return { error: fileError };
  const vevents = readIcsEvents(textBody);
  const countError = firstFailure(EVENT_COUNT_CHECKS, vevents);
  if (countError) return { error: countError };
  return talksFromVevents(vevents);
}
