/**
 * One public talk as a calendar file a visitor can add to their own calendar.
 * Built in the browser from what the page already shows, so it holds nothing
 * the page does not. A talk with no time yet is on the whole day.
 */
import { downloadText } from './downloadText';
import { escapeIcsText, foldIcsLine } from './icsText';

const compactDay = (day) => day.replaceAll('-', '');
const compactInstant = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const dayAfter = (day) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);

const whenLines = ({ day, span }) =>
  span
    ? [`DTSTART:${compactInstant(span.start)}`, `DTEND:${compactInstant(span.end)}`]
    : [`DTSTART;VALUE=DATE:${compactDay(day)}`, `DTEND;VALUE=DATE:${compactDay(dayAfter(day))}`];

/** @param {object} talk a talk as speakingPage.js reads it */
export function talkIcs(talk, now = new Date()) {
  const titles = talk.sessions.map((session) => session.title).join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hybrid Cloud Works//Speaking//EN',
    'BEGIN:VEVENT',
    `UID:${encodeURIComponent(talk.id)}@hybridcloudworks.com`,
    `DTSTAMP:${compactInstant(now.toISOString())}`,
    ...whenLines(talk),
    `SUMMARY:${escapeIcsText(talk.name)}`,
    ...(titles ? [`DESCRIPTION:${escapeIcsText(titles)}`] : []),
    ...(talk.location ? [`LOCATION:${escapeIcsText(talk.location)}`] : []),
    ...(talk.eventUrl ? [`URL:${new URL(talk.eventUrl).href}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

/** Saves the file on the visitor's own device. */
export const downloadTalk = (talk) =>
  downloadText(talkIcs(talk), `talk-${talk.day}.ics`, 'text/calendar');
