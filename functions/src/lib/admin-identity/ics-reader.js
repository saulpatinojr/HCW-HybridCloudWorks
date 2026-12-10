/**
 * ics-reader.js: the plain iCalendar reading behind ./speaker-event-ics.js
 * (#2162). iCalendar (`.ics`, RFC 5545) is the file format every calendar app
 * exports. This file only turns the text into events and dates; what a talk
 * keeps from them is decided in ./speaker-event-ics.js. Pure, no I/O.
 *
 * Dates. A talk's date is a calendar day (speaker-event-dates.js), so:
 *   - an all-day event (`VALUE=DATE`, or eight digits) is that day;
 *   - a timed event in a named time zone (`TZID=`) or with no zone is the day
 *     as written, which is the day where the event happens;
 *   - a timed event in UTC (ending in `Z`) is its UTC day.
 * The time itself is answered too (`startsAt`), for the caller to show.
 */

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
 * A real time of day as `HH:MM:SS`, or null for one such as 25:61:00. RFC
 * 5545 §3.3.12 allows second 60 for a leap second; it is kept as :59, because
 * nothing downstream can read a :60.
 */
function realTime(hh, mi, ss) {
  if (Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 60) return null;
  return `${hh}:${mi}:${ss === '60' ? '59' : ss}`;
}

const ICS_DATE = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/;

/** A timed value on a real day, or null when its time cannot be real. */
function timedValue(day, prop, [hh, mi, ss, z]) {
  const time = realTime(hh, mi, ss);
  if (!time) return null;
  const local = `${day}T${time}`;
  return {
    day,
    allDay: false,
    startsAt: z ? `${local}Z` : local,
    timeZone: z ? 'UTC' : prop.params.TZID || null,
  };
}

/**
 * A DTSTART or DTEND as `{ day, allDay, startsAt }`, or null when it cannot
 * be read. `startsAt` is the time as written: an ISO instant for UTC, a
 * local `YYYY-MM-DDTHH:MM:SS` with the zone's name beside it otherwise.
 */
export function parseIcsDate(prop) {
  const parts = prop ? ICS_DATE.exec(String(prop.value).trim()) : null;
  const day = parts && realDay(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  if (!day) return null;
  if (parts[4] === undefined || prop.params.VALUE === 'DATE') {
    return { day, allDay: true, startsAt: null, timeZone: null };
  }
  return timedValue(day, prop, parts.slice(4));
}

/**
 * Reading the blocks of a file, one line at a time. `stack` is the blocks
 * open around the line; `current` is the event being read, or null.
 */
function openBlock(state, prop) {
  const block = prop.value.trim().toUpperCase();
  state.stack.push(block);
  if (block === 'VEVENT' && state.stack.length <= 2) state.current = {};
}

function closeBlock(state) {
  const block = state.stack.pop();
  if (block !== 'VEVENT' || !state.current) return;
  state.events.push(state.current);
  state.current = null;
}

/** An event keeps the first property of each name, and none from a block inside it (VALARM). */
function keepProperty(state, prop) {
  const inEvent = state.current && state.stack[state.stack.length - 1] === 'VEVENT';
  if (inEvent && !state.current[prop.name]) state.current[prop.name] = prop;
}

const BLOCK_LINES = new Map([
  ['BEGIN', openBlock],
  ['END', closeBlock],
]);

/**
 * The VEVENT blocks of a file, each as a map of its first property of each
 * name. Lines inside a block nested in an event (VALARM) are not the event's.
 */
export function readIcsEvents(textBody) {
  const state = { events: [], stack: [], current: null };
  for (const prop of unfoldIcsLines(textBody).map(parseIcsLine)) {
    if (prop) (BLOCK_LINES.get(prop.name) || keepProperty)(state, prop);
  }
  return state.events;
}
