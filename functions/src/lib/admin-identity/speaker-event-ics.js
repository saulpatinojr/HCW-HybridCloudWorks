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

/** The most events one file may hold; a file with more is refused, not cut. */
export const ICS_MAX_EVENTS = 50;

/** The largest file read, in characters (about 1 MB). */
export const ICS_MAX_CHARS = 1_000_000;

/** The longest UID kept; a longer one is not a real calendar's. */
export const ICS_UID_MAX_CHARS = 500;

/** The longest web address kept, the talk form's own limit. */
const URL_MAX_CHARS = 2048;

/**
 * The file's lines with folded lines joined (RFC 5545 §3.1: a line that
 * starts with a space or a tab continues the one before it).
 */
export function unfoldIcsLines(textBody) {
  return String(textBody)
    .replace(/\r\n|\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
}

/** Where the value starts: the first colon that is not inside a quoted parameter. */
function valueStart(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ':' && !quoted) return i;
  }
  return -1;
}

/** One content line as `{ name, params, value }`, or null when it is not one. */
export function parseIcsLine(line) {
  const at = valueStart(line);
  if (at <= 0) return null;
  const [rawName, ...rawParams] = line.slice(0, at).split(';');
  const params = {};
  for (const param of rawParams) {
    const eq = param.indexOf('=');
    if (eq > 0) {
      params[param.slice(0, eq).toUpperCase()] = param.slice(eq + 1).replace(/^"|"$/g, '');
    }
  }
  return { name: rawName.trim().toUpperCase(), params, value: line.slice(at + 1) };
}

/** A TEXT value with its escapes read (RFC 5545 §3.3.11). */
export function unescapeIcsText(value) {
  return String(value).replace(/\\([\\;,nN])/g, (_, ch) => (ch === 'n' || ch === 'N' ? '\n' : ch));
}

const pad = (n) => String(n).padStart(2, '0');

/** A real calendar day, or null for one such as 02-30. */
function realDay(y, m, d) {
  const probe = new Date(Date.UTC(y, m - 1, d));
  const day = `${y}-${pad(m)}-${pad(d)}`;
  return probe.toISOString().slice(0, 10) === day ? day : null;
}

/**
 * A DTSTART or DTEND as `{ day, allDay, startsAt }`, or null when it cannot
 * be read. `startsAt` is the time as written: an ISO instant for UTC, a
 * local `YYYY-MM-DDTHH:MM:SS` with the zone's name beside it otherwise.
 */
export function parseIcsDate(prop) {
  if (!prop) return null;
  const value = String(prop.value).trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss, z] = m;
  const day = realDay(Number(y), Number(mo), Number(d));
  if (!day) return null;
  if (hh === undefined || prop.params.VALUE === 'DATE') {
    return { day, allDay: true, startsAt: null, timeZone: null };
  }
  const local = `${day}T${hh}:${mi}:${ss}`;
  return {
    day,
    allDay: false,
    startsAt: z ? `${local}Z` : local,
    timeZone: z ? 'UTC' : prop.params.TZID || null,
  };
}

/** The day before a `YYYY-MM-DD`. */
const dayBefore = (day) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);

/** The talk's last day: DTEND read as RFC 5545 means it, never before the first day. */
function lastDay(start, end) {
  if (!start) return null;
  if (!end) return start.day;
  const day = end.allDay ? dayBefore(end.day) : end.day;
  return day >= start.day ? day : start.day;
}

/** Text held to the talk form's limit for that field, or null for nothing. */
function clip(value, max) {
  if (value === undefined) return undefined;
  const textValue = unescapeIcsText(value).trim();
  return textValue ? textValue.slice(0, max) : undefined;
}

/**
 * The VEVENT blocks of a file, each as a map of its first property of each
 * name. Lines inside a block nested in an event (VALARM) are not the event's.
 */
export function readIcsEvents(textBody) {
  const events = [];
  const stack = [];
  let current = null;
  for (const line of unfoldIcsLines(textBody)) {
    const prop = parseIcsLine(line);
    if (!prop) continue;
    if (prop.name === 'BEGIN') {
      const block = prop.value.trim().toUpperCase();
      stack.push(block);
      if (block === 'VEVENT' && stack.length <= 2) current = {};
      continue;
    }
    if (prop.name === 'END') {
      const block = stack.pop();
      if (block === 'VEVENT' && current) {
        events.push(current);
        current = null;
      }
      continue;
    }
    if (current && stack[stack.length - 1] === 'VEVENT' && !current[prop.name]) {
      current[prop.name] = prop;
    }
  }
  return events;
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
    eventName: clip(event.SUMMARY?.value, limits.eventName) || 'Untitled event',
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
 * A whole file as `{ events, problems }`, or `{ error }` when the file is not
 * one that can be read at all. `problems` are the per-event sentences.
 */
export function parseSpeakerEventsIcs(textBody) {
  if (typeof textBody !== 'string' || !textBody.trim()) {
    return { error: 'Choose a calendar file (.ics) to import.' };
  }
  if (textBody.length > ICS_MAX_CHARS) {
    return { error: 'The calendar file is larger than 1 MB, so nothing was imported.' };
  }
  if (!/^\s*BEGIN:VCALENDAR/i.test(textBody)) {
    return { error: 'The file is not a calendar file (.ics), so nothing was imported.' };
  }
  const vevents = readIcsEvents(textBody);
  if (vevents.length === 0) return { error: 'The calendar file holds no events.' };
  if (vevents.length > ICS_MAX_EVENTS) {
    return {
      error: `The calendar file holds more than ${ICS_MAX_EVENTS} events. Export fewer and import them in parts.`,
    };
  }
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
