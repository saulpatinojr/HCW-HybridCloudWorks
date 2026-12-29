/** The website's copy of the wall-clock rules answers what the server's does, and says it in words. */
import { describe, expect, it } from 'vitest';
import * as server from '../../../functions/src/lib/wall-time.js';
import * as site from './wallTime';

const DAYS = ['2027-02-17', '2027-03-14', '2027-07-01', '2027-11-07', '2027-13-01', '', null];
const TIMES = ['00:00', '01:30', '02:30', '10:30', '23:45', '24:00', '9:00', '', null];

describe('the website’s copy and the server’s', () => {
  it('read every day, time and zone the same', () => {
    expect(site.DEFAULT_TIME_ZONE).toBe(server.DEFAULT_TIME_ZONE);
    for (const day of DAYS) {
      for (const startTime of TIMES) {
        for (const timeZone of [
          'America/Chicago',
          'Europe/London',
          'Asia/Kolkata',
          'Nowhere',
          '',
        ]) {
          const hours = { day, startTime, endTime: '11:15', timeZone };
          expect(site.instantOf(day, startTime, timeZone)).toBe(
            server.instantOf(day, startTime, timeZone)
          );
          expect(site.timedSpan(hours)).toEqual(server.timedSpan(hours));
          expect(site.timesProblem(hours)).toBe(server.timesProblem(hours));
        }
      }
    }
  });

  it('offers only zones the server accepts, each once', () => {
    for (const { id } of site.ZONE_CHOICES) expect(server.isTimeZone(id), id).toBe(true);
    expect(new Set(site.ZONE_CHOICES.map(({ label }) => label)).size).toBe(
      site.ZONE_CHOICES.length
    );
  });
});

describe('hours in words', () => {
  it('says a start, an end and the zone', () => {
    const talk = { startTime: '10:30', endTime: '13:15', timeZone: 'America/New_York' };
    expect(site.hoursWords(talk)).toBe('10:30 AM to 1:15 PM Eastern');
    expect(site.hoursWords({ startTime: '00:05' })).toBe('12:05 AM Central');
    expect(site.hoursWords({ startTime: '09:00', timeZone: 'America/Bogota' })).toBe(
      '9:00 AM Bogota'
    );
    expect(site.hoursWords({})).toBe('');
  });
});
