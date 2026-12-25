/**
 * Where an event and its talk no longer agree: the comparison on its own.
 * Every value is made up.
 */
import { describe, expect, it } from 'vitest';
import { normalizeSpeakerEventDate } from '../../../../../functions/src/lib/admin-identity/speaker-event-dates.js';
import { calendarDay, eventPatchFor, sameWebPage, talkDrift, talkPatchFor } from './talkDrift';

const event = (over = {}) => ({
  id: 'attend_event_00000000-0000-4000-8000-000000000001',
  name: 'Example Cloud Summit',
  startDate: '2031-05-12',
  endDate: '',
  city: 'Exampleville',
  venue: 'Example Hall',
  venueAddress: '',
  websiteUrl: 'https://summit.example/2031',
  ...over,
});
const talk = (over = {}) => ({
  id: 'event-1700000000000',
  eventName: 'Example Cloud Summit',
  date: '2031-05-12',
  location: 'Example Hall, Exampleville',
  eventUrl: 'https://summit.example/2031',
  ...over,
});

describe('calendarDay', () => {
  const shapes = [
    '2031-05-12',
    '2031-05-12T23:30:00-07:00',
    ' 2031-05-12 ',
    '2031-02-30',
    'May 12, 2031 10:00 UTC',
    'not a date',
    '',
    null,
    undefined,
    1936396800000,
    Number.NaN,
    { seconds: 1936396800, nanoseconds: 0 },
    { _seconds: 1936396800 },
    { seconds: 'x' },
    {},
    [],
    true,
    new Date('2031-05-12T01:00:00Z'),
    new Date(Number.NaN),
  ];

  it('reads every shape of date exactly as the server does', () => {
    for (const shape of shapes) {
      expect(calendarDay(shape), JSON.stringify(shape)).toBe(normalizeSpeakerEventDate(shape));
    }
  });

  it('keeps the day as written, whatever the time beside it', () => {
    expect(calendarDay('2031-05-12T23:30:00-07:00')).toBe('2031-05-12');
  });
});

describe('sameWebPage', () => {
  it('treats a closing slash, capitals in the host and a #part as the same page', () => {
    expect(sameWebPage('https://Summit.Example/2031/', 'https://summit.example/2031')).toBe(true);
    expect(sameWebPage('https://summit.example/2031#talks', 'https://summit.example/2031')).toBe(
      true
    );
  });

  it('tells two pages apart', () => {
    expect(sameWebPage('https://summit.example/2031', 'https://summit.example/2032')).toBe(false);
    expect(sameWebPage('https://summit.example/?a=1', 'https://summit.example/?a=2')).toBe(false);
    expect(sameWebPage('http://summit.example', 'https://summit.example')).toBe(false);
  });

  it('compares text that is not an address as it is written', () => {
    expect(sameWebPage('summit', 'summit ')).toBe(true);
    expect(sameWebPage('summit', 'other')).toBe(false);
  });
});

describe('talkDrift', () => {
  it('says nothing when the two agree', () => {
    expect(talkDrift(event(), talk())).toEqual([]);
  });

  it('says nothing when there is no talk record to compare with', () => {
    expect(talkDrift(event(), null)).toEqual([]);
    expect(talkDrift(event(), undefined)).toEqual([]);
    expect(talkDrift(null, talk())).toEqual([]);
  });

  it('names the day when the talk is on another day', () => {
    expect(talkDrift(event(), talk({ date: '2031-03-14' }))).toEqual([
      {
        fact: 'day',
        talkValue: '2031-03-14',
        eventValue: '2031-05-12',
        eventEnd: '',
        fitsEvent: true,
      },
    ]);
  });

  it('reads the talk date as a calendar day, so a time of day is not a difference', () => {
    expect(talkDrift(event(), talk({ date: '2031-05-12T00:00:00.000Z' }))).toEqual([]);
    expect(
      talkDrift(event(), talk({ date: { seconds: Date.UTC(2031, 4, 12, 18) / 1000 } }))
    ).toEqual([]);
  });

  it('a talk on any day of a longer event is not a difference', () => {
    const long = event({ endDate: '2031-05-14' });
    for (const date of ['2031-05-12', '2031-05-13', '2031-05-14']) {
      expect(talkDrift(long, talk({ date }))).toEqual([]);
    }
    expect(talkDrift(long, talk({ date: '2031-05-15' }))).toEqual([
      {
        fact: 'day',
        talkValue: '2031-05-15',
        eventValue: '2031-05-12',
        eventEnd: '2031-05-14',
        fitsEvent: true,
      },
    ]);
    expect(talkDrift(long, talk({ date: '2031-05-11' }))).toHaveLength(1);
  });

  it('says nothing about the day when either side has none', () => {
    expect(talkDrift(event(), talk({ date: null }))).toEqual([]);
    expect(talkDrift(event(), talk({ date: 'soon' }))).toEqual([]);
    expect(talkDrift(event({ startDate: '' }), talk())).toEqual([]);
  });

  it('names the web page only when both have one and they are different pages', () => {
    expect(talkDrift(event(), talk({ eventUrl: 'https://summit.example/2032' }))).toEqual([
      {
        fact: 'webPage',
        talkValue: 'https://summit.example/2032',
        eventValue: 'https://summit.example/2031',
        fitsEvent: true,
      },
    ]);
    expect(talkDrift(event(), talk({ eventUrl: 'https://summit.example/2031/' }))).toEqual([]);
    expect(talkDrift(event(), talk({ eventUrl: null }))).toEqual([]);
    expect(talkDrift(event({ websiteUrl: '' }), talk())).toEqual([]);
  });

  it('marks a talk web page the event could not keep, so only the other direction is offered', () => {
    const long = `https://summit.example/${'a'.repeat(500)}`;
    for (const eventUrl of [long, 'summit.example/2032', 'ftp://summit.example/2032']) {
      const [found] = talkDrift(event(), talk({ eventUrl }));
      expect([found.fact, found.fitsEvent], eventUrl.slice(0, 30)).toEqual(['webPage', false]);
    }
  });

  it('never compares the name or the place, which each side words its own way', () => {
    // Each hand-off writes the place differently: these are what the two make.
    expect(
      talkDrift(event(), talk({ location: 'Exampleville', eventName: 'Summit talk' }))
    ).toEqual([]);
    expect(
      talkDrift(event({ city: 'Example Hall, Exampleville', venue: '' }), talk({ name: 'Other' }))
    ).toEqual([]);
  });

  it('lists both when both differ, the day first', () => {
    const found = talkDrift(
      event(),
      talk({ date: '2031-03-14', eventUrl: 'https://other.example' })
    );
    expect(found.map((entry) => entry.fact)).toEqual(['day', 'webPage']);
  });
});

describe('the one-press changes', () => {
  it('taking the talk day moves a one-day event to it', () => {
    const [difference] = talkDrift(event(), talk({ date: '2031-03-14' }));
    expect(eventPatchFor(event(), difference)).toEqual({ startDate: '2031-03-14', endDate: '' });
  });

  it('taking the talk day moves a longer event whole and keeps its length', () => {
    const long = event({ endDate: '2031-05-14' });
    const [later] = talkDrift(long, talk({ date: '2031-06-01' }));
    expect(eventPatchFor(long, later)).toEqual({ startDate: '2031-06-01', endDate: '2031-06-03' });
    const [earlier] = talkDrift(long, talk({ date: '2031-02-27' }));
    expect(eventPatchFor(long, earlier)).toEqual({
      startDate: '2031-02-27',
      endDate: '2031-03-01',
    });
  });

  it('an end day equal to the first day moves with it', () => {
    const same = event({ endDate: '2031-05-12' });
    const [difference] = talkDrift(same, talk({ date: '2031-03-14' }));
    // Still one day: the server refuses an end day before the first day.
    expect(eventPatchFor(same, difference)).toEqual({
      startDate: '2031-03-14',
      endDate: '2031-03-14',
    });
  });

  it('taking the talk web page changes only the web page', () => {
    const [difference] = talkDrift(event(), talk({ eventUrl: 'https://other.example' }));
    expect(eventPatchFor(event(), difference)).toEqual({ websiteUrl: 'https://other.example' });
  });

  it('the change to the talk is one field, the event value', () => {
    const [day] = talkDrift(event({ endDate: '2031-05-14' }), talk({ date: '2031-03-14' }));
    expect(talkPatchFor(day)).toEqual({ date: '2031-05-12' });
    const [page] = talkDrift(event(), talk({ eventUrl: 'https://other.example' }));
    expect(talkPatchFor(page)).toEqual({ eventUrl: 'https://summit.example/2031' });
  });
});
