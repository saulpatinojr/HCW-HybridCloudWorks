/** A public talk as a calendar file: at its hours, or on its day, with nothing the page does not show. */
import { describe, expect, it } from 'vitest';
import { speakingLists } from './speakingPage';
import { talkIcs } from './talkIcs';

const row = (over) => ({
  id: 'talk 1',
  name: 'Example Day, 2027',
  date: '2027-02-17',
  status: 'accepted',
  display: true,
  location: 'Austin, Texas',
  eventUrl: 'https://example.com/day',
  sessions: [{ title: 'Zero trust; in plain words' }],
  feedback: 'private note',
  ...over,
});
const talk = (over) => speakingLists([row(over)], '2027-02-09').upcoming[0];
const NOW = new Date('2027-02-09T12:00:00.000Z');

describe('talkIcs', () => {
  it('is at the talk’s hours, in UTC, with its text escaped', () => {
    const file = talkIcs(
      talk({ startTime: '10:30', endTime: '11:15', timeZone: 'America/Chicago' }),
      NOW
    );
    expect(file.split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hybrid Cloud Works//Speaking//EN',
      'BEGIN:VEVENT',
      'UID:talk%201@hybridcloudworks.com',
      'DTSTAMP:20270209T120000Z',
      'DTSTART:20270217T163000Z',
      'DTEND:20270217T171500Z',
      'SUMMARY:Example Day\\, 2027',
      'DESCRIPTION:Zero trust\\; in plain words',
      'LOCATION:Austin\\, Texas',
      'URL:https://example.com/day',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('is on the whole day when no time is set', () => {
    expect(talkIcs(talk(), NOW)).toContain(
      'DTSTART;VALUE=DATE:20270217\r\nDTEND;VALUE=DATE:20270218'
    );
  });
});
