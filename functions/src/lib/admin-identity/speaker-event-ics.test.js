import { describe, expect, it } from 'vitest';
import {
  ICS_MAX_EVENTS,
  icsDocId,
  parseIcsDate,
  parseIcsLine,
  parseSpeakerEventsIcs,
  readIcsEvents,
  unescapeIcsText,
} from './speaker-event-ics.js';

// Placeholder data only (#2162): no real event, person or address.
const ics = (...events) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Example//Test//EN', ...events.flat(), 'END:VCALENDAR'].join(
    '\r\n'
  );

const ALL_DAY = [
  'BEGIN:VEVENT',
  'UID:example-allday@example.com',
  'DTSTART;VALUE=DATE:20300914',
  'DTEND;VALUE=DATE:20300916',
  'SUMMARY:Example Conference',
  'LOCATION:Example City\\, Example Country',
  'DESCRIPTION:Line one\\nLine two',
  'URL:https://example.com/conference',
  'END:VEVENT',
];

const TIMED = [
  'BEGIN:VEVENT',
  'UID:example-timed@example.com',
  'DTSTART;TZID=Europe/Example:20300920T093000',
  'DTEND;TZID=Europe/Example:20300920T103000',
  'SUMMARY:Example Meetup',
  ' talk',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'DESCRIPTION:An alarm, not the event',
  'TRIGGER:-PT15M',
  'END:VALARM',
  'END:VEVENT',
];

describe('speaker-event-ics: reading the lines', () => {
  it('reads a property with parameters, a quoted colon, and escaped text', () => {
    expect(parseIcsLine('DTSTART;VALUE=DATE:20300914')).toEqual({
      name: 'DTSTART',
      params: { VALUE: 'DATE' },
      value: '20300914',
    });
    expect(parseIcsLine('ATTENDEE;CN="Example: Speaker":mailto:speaker@example.com').value).toBe(
      'mailto:speaker@example.com'
    );
    expect(unescapeIcsText('a\\, b\; c\\\\d\\Ne')).toBe('a, b; c\\d\ne');
    expect(parseIcsLine('not a property')).toBeNull();
  });

  it('joins folded lines and skips what is inside an alarm', () => {
    const [event] = readIcsEvents(ics(TIMED));
    expect(event.SUMMARY.value).toBe('Example Meetuptalk');
    expect(event.DESCRIPTION).toBeUndefined();
  });

  it('reads dates: all-day, timed in a named zone, timed in UTC, and refuses an impossible day', () => {
    expect(parseIcsDate({ params: { VALUE: 'DATE' }, value: '20300914' })).toMatchObject({
      day: '2030-09-14',
      allDay: true,
    });
    expect(parseIcsDate({ params: {}, value: '20300914' }).allDay).toBe(true);
    expect(parseIcsDate({ params: { TZID: 'Europe/Example' }, value: '20300920T093000' })).toEqual({
      day: '2030-09-20',
      allDay: false,
      startsAt: '2030-09-20T09:30:00',
      timeZone: 'Europe/Example',
    });
    expect(parseIcsDate({ params: {}, value: '20300920T233000Z' })).toMatchObject({
      day: '2030-09-20',
      startsAt: '2030-09-20T23:30:00Z',
      timeZone: 'UTC',
    });
    expect(parseIcsDate({ params: {}, value: '20300230' })).toBeNull();
    expect(parseIcsDate({ params: {}, value: 'tomorrow' })).toBeNull();
  });

  it('refuses an impossible time, and keeps a leap second as :59', () => {
    expect(parseIcsDate({ params: {}, value: '20300920T250000' })).toBeNull();
    expect(parseIcsDate({ params: {}, value: '20300914T256199' })).toBeNull();
    expect(parseIcsDate({ params: {}, value: '20300914T106000Z' })).toBeNull();
    expect(parseIcsDate({ params: {}, value: '20300914T100061' })).toBeNull();
    expect(parseIcsDate({ params: {}, value: '20300914T235960Z' }).startsAt).toBe('2030-09-14T23:59:59Z');
    expect(parseIcsDate({ params: {}, value: '20300914T000000' }).startsAt).toBe('2030-09-14T00:00:00');
  });

  it('skips an event whose start time is impossible, instead of storing it', () => {
    const bad = [
      'BEGIN:VEVENT',
      'UID:example-badtime@example.com',
      'DTSTART:20300920T250000',
      'SUMMARY:Example Bad Time',
      'END:VEVENT',
    ];
    const { events, problems } = parseSpeakerEventsIcs(ics(bad, ALL_DAY));
    expect(events.map((e) => e.uid)).toEqual(['example-allday@example.com']);
    expect(problems).toEqual([
      'An event in the file has a start date that cannot be read, so it was skipped.',
    ]);
  });
});

describe('speaker-event-ics: a file into talk records', () => {
  it('maps an all-day VEVENT: the end day is the day before DTEND', () => {
    const { events, problems } = parseSpeakerEventsIcs(ics(ALL_DAY));
    expect(problems).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      uid: 'example-allday@example.com',
      docId: icsDocId('example-allday@example.com'),
      data: {
        eventName: 'Example Conference',
        location: 'Example City, Example Country',
        description: 'Line one\nLine two',
        eventUrl: 'https://example.com/conference',
        date: '2030-09-14',
        endDate: '2030-09-15',
      },
      startsAt: null,
      timeZone: null,
    });
  });

  it('maps a timed VEVENT to its day, with the time and zone beside it', () => {
    const { events } = parseSpeakerEventsIcs(ics(TIMED));
    expect(events[0]).toMatchObject({
      uid: 'example-timed@example.com',
      data: { eventName: 'Example Meetuptalk', date: '2030-09-20', endDate: '2030-09-20' },
      startsAt: '2030-09-20T09:30:00',
      timeZone: 'Europe/Example',
    });
    expect(events[0].data).not.toHaveProperty('location');
  });

  it('leaves the last day out when DTEND is missing or unreadable, so a re-import keeps the range', () => {
    const noEnd = ['BEGIN:VEVENT', 'UID:example-noend@example.com', 'DTSTART;VALUE=DATE:20300914', 'END:VEVENT'];
    const badEnd = [
      'BEGIN:VEVENT',
      'UID:example-badend@example.com',
      'DTSTART;VALUE=DATE:20300914',
      'DTEND:20300916T250000',
      'END:VEVENT',
    ];
    const { events } = parseSpeakerEventsIcs(ics(noEnd, badEnd));
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(event.data.date).toBe('2030-09-14');
      expect(event.data).not.toHaveProperty('endDate');
    }
  });

  it('gives the same id to the same UID, and a different one to another', () => {
    expect(icsDocId('example-allday@example.com')).toBe(icsDocId('example-allday@example.com'));
    expect(icsDocId('example-allday@example.com')).not.toBe(icsDocId('example-timed@example.com'));
    expect(icsDocId('x')).toMatch(/^ics-[0-9a-f]{32}$/);
  });

  it('skips an event with no UID, keeps a UID once, and drops a link that is not http(s)', () => {
    const noUid = ['BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20300901', 'SUMMARY:Example', 'END:VEVENT'];
    const badUrl = ALL_DAY.map((line) => (line.startsWith('URL:') ? 'URL:javascript:alert(1)' : line));
    const { events, problems } = parseSpeakerEventsIcs(ics(noUid, badUrl, ALL_DAY));
    expect(events).toHaveLength(1);
    expect(events[0].data).not.toHaveProperty('eventUrl');
    expect(problems).toHaveLength(2);
  });

  it('refuses what is not a calendar, an empty one, and one with too many events', () => {
    expect(parseSpeakerEventsIcs('').error).toMatch(/Choose/);
    expect(parseSpeakerEventsIcs('hello').error).toMatch(/not a calendar/);
    expect(parseSpeakerEventsIcs(ics()).error).toMatch(/no events/);
    const many = Array.from({ length: ICS_MAX_EVENTS + 1 }, (_, i) => [
      'BEGIN:VEVENT',
      `UID:example-${i}@example.com`,
      'END:VEVENT',
    ]);
    expect(parseSpeakerEventsIcs(ics(...many)).error).toMatch(/more than/);
  });
});
