/** A time on the wall and the instant it is: the clock changes are where this goes wrong. */
import { describe, expect, it } from 'vitest';
import { instantOf, isTime, isTimeZone, timedSpan, timesProblem } from './wall-time.js';

describe('instantOf', () => {
  it.each([
    ['2027-02-17', '10:30', 'America/Chicago', '2027-02-17T16:30:00.000Z'],
    ['2027-07-17', '10:30', 'America/Chicago', '2027-07-17T15:30:00.000Z'],
    // The morning the clocks go forward (March 14, 2027) and the one they go back (November 7).
    ['2027-03-14', '01:30', 'America/Chicago', '2027-03-14T07:30:00.000Z'],
    ['2027-03-14', '03:30', 'America/Chicago', '2027-03-14T08:30:00.000Z'],
    // 2:30 does not happen that night; it is read as 1:30.
    ['2027-03-14', '02:30', 'America/Chicago', '2027-03-14T07:30:00.000Z'],
    ['2027-11-07', '00:30', 'America/Chicago', '2027-11-07T05:30:00.000Z'],
    ['2027-11-07', '03:00', 'America/Chicago', '2027-11-07T09:00:00.000Z'],
    // Ahead of Greenwich, where the instant is on the day before.
    ['2027-02-17', '08:00', 'Asia/Tokyo', '2027-02-16T23:00:00.000Z'],
    ['2027-02-17', '00:00', 'UTC', '2027-02-17T00:00:00.000Z'],
    ['2027-02-17', '09:00', 'Asia/Kolkata', '2027-02-17T03:30:00.000Z'],
  ])('%s %s in %s', (day, time, zone, expected) => {
    expect(instantOf(day, time, zone)).toBe(expected);
  });

  it('reads an unknown or missing zone as Central, and answers null for a time that is not one', () => {
    expect(instantOf('2027-02-17', '10:30', 'Mars/Base')).toBe('2027-02-17T16:30:00.000Z');
    expect(instantOf('2027-02-17', '10:30')).toBe('2027-02-17T16:30:00.000Z');
    for (const time of ['25:00', '9:00', '', null, undefined, '10:30:00']) expect(instantOf('2027-02-17', time)).toBeNull();
    expect(instantOf('17 Feb', '10:30')).toBeNull();
    expect(instantOf('2027-13-41', '10:30')).toBeNull();
  });
});

describe('timedSpan', () => {
  it('has a start and an end, an hour when no end was given', () => {
    const talk = { day: '2027-02-17', startTime: '10:30', endTime: '11:15', timeZone: 'America/Chicago' };
    expect(timedSpan(talk)).toEqual({ start: '2027-02-17T16:30:00.000Z', end: '2027-02-17T17:15:00.000Z' });
    expect(timedSpan({ ...talk, endTime: null }).end).toBe('2027-02-17T17:30:00.000Z');
    expect(timedSpan({ ...talk, startTime: null })).toBeNull();
  });
});

describe('the checks', () => {
  it('knows a time and a zone', () => {
    expect([isTime('00:00'), isTime('23:59'), isTime('24:00'), isTime(930)]).toEqual([true, true, false, false]);
    expect([isTimeZone('America/Toronto'), isTimeZone('Nowhere'), isTimeZone(''), isTimeZone(5)]).toEqual([true, false, false, false]);
  });

  it('says what is wrong with the three together', () => {
    expect(timesProblem({})).toBeNull();
    expect(timesProblem({ startTime: '09:00', endTime: '10:00', timeZone: 'America/Chicago' })).toBeNull();
    expect(timesProblem({ startTime: '', endTime: '', timeZone: '' })).toBeNull();
    expect(timesProblem({ endTime: '10:00' })).toMatch(/needs a start/);
    expect(timesProblem({ startTime: '10:00', endTime: '10:00' })).toMatch(/after the start/);
    expect(timesProblem({ startTime: 'ten' })).toMatch(/start must be/);
    expect(timesProblem({ startTime: '10:00', endTime: 'x' })).toMatch(/end must be/);
    expect(timesProblem({ timeZone: 'Nowhere' })).toMatch(/time zone/);
  });
});
