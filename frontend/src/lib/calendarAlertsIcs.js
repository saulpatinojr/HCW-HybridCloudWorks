/**
 * Calendar Alerts → an .ics file the owner can import into a calendar app.
 *
 * Built in the browser from the alerts the page already holds and saved to
 * the owner's own disk, so there is no address anyone else could fetch it
 * from: the file exists only where the owner clicked the button. The format is
 * RFC 5545 (https://www.rfc-editor.org/rfc/rfc5545): CRLF line ends, text
 * escaped, lines folded at 75 octets.
 *
 * Alerts with no time become all-day events; alerts with a time become
 * 30-minute events at that UTC time, or as long as the row's `minutes` say. An alert marked done is left out.
 */

import { safeAlertLink } from './calendarAlertsLink';
import { downloadText } from './downloadText';
import { escapeIcsText, foldIcsLine } from './icsText';

export { escapeIcsText, foldIcsLine };

export const ICS_FILENAME = 'hcw-calendar-alerts.ics';
const EVENT_MINUTES = 30;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const compactDay = (day) => day.replaceAll('-', '');

const addDay = (day) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** `20261030T140000Z` from a UTC day and an HH:MM. */
const compactInstant = (day, time) => `${compactDay(day)}T${time.replace(':', '')}00Z`;

function endInstant(day, time, minutes = EVENT_MINUTES) {
  const end = new Date(Date.parse(`${day}T${time}:00.000Z`) + minutes * 60 * 1000);
  return end
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

/**
 * The names the Calendar Alerts file has always used. Another page that
 * builds a file (the Cert Tracker's deadlines, #2436) passes its own, so its
 * events never share an id with an alert's.
 */
export const DEFAULT_ICS_NAMES = Object.freeze({
  calendarName: 'HCW calendar alerts',
  productName: 'Calendar Alerts',
  uidDomain: 'calendar-alerts.hybridcloudworks.com',
});

function eventLines(alert, stamp, uidDomain) {
  const link = safeAlertLink(alert.link);
  const time = TIME.test(alert.dueTime) ? alert.dueTime : null;
  const lines = ['BEGIN:VEVENT', `UID:${alert.id}@${uidDomain}`, `DTSTAMP:${stamp}`];
  if (time) {
    lines.push(
      `DTSTART:${compactInstant(alert.dueDate, time)}`,
      `DTEND:${endInstant(alert.dueDate, time, alert.minutes)}`
    );
  } else {
    lines.push(
      `DTSTART;VALUE=DATE:${compactDay(alert.dueDate)}`,
      `DTEND;VALUE=DATE:${compactDay(addDay(alert.dueDate))}`
    );
  }
  lines.push(`SUMMARY:${escapeIcsText(alert.title)}`);
  const description = [alert.note, link?.href].filter(Boolean).join('\n');
  if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  if (link?.kind === 'external') lines.push(`URL:${link.href}`);
  lines.push('END:VEVENT');
  return lines;
}

/**
 * The calendar file's text for every alert not yet done.
 *
 * @param {object[]} alerts as the server sends them
 * @param {Date} [now]
 * @param {{ calendarName?: string, productName?: string, uidDomain?: string }} [names]
 *   the calendar's name, the product named in PRODID and the domain after `@`
 *   in each event's id; left out, the Calendar Alerts names
 * @returns {string} CRLF-separated, ending in a CRLF
 */
export function buildIcs(alerts, now = new Date(), names = {}) {
  const { calendarName, productName, uidDomain } = { ...DEFAULT_ICS_NAMES, ...names };
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  // A row without a real day cannot be an event; the server never sends one.
  const events = alerts.filter((alert) => alert.state !== 'done' && DAY.test(alert.dueDate));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//HybridCloudWorks//${productName}//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    ...events.flatMap((alert) => eventLines(alert, stamp, uidDomain)),
    'END:VCALENDAR',
  ];
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

/** Save the calendar file on the owner's disk. */
export function downloadIcs(text, filename = ICS_FILENAME) {
  downloadText(text, filename, 'text/calendar');
}
