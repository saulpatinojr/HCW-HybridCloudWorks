/**
 * An exam's hours, time zone and place on a tracker record (#2436): how they
 * are checked, and what the Telegram reminder says and when. Placeholder data only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECK_HOUR_UTC, NO_EXAM, examOf, examReminder, examSpan, storedExam } from './exam-details.js';
import { validateFields } from './fields.js';
import { changedFields } from './model.js';

const DAY = '2027-02-11';
const PLAN = 'cert_exam_00000000-0000-4000-8000-000000000001';
const uuid = () => '00000000-0000-4000-8000-000000000009';
const exam = (startTime, timeZone = 'America/Chicago', examDate = DAY) => ({ dates: { examDate }, exam: { startTime, timeZone } });

describe('what a save sends', () => {
  const check = (value, options = {}) => examOf(value, { examDate: DAY, ...options });

  it('keeps the hours, their zone and the place, and names the owner’s zone when none is sent', () => {
    expect(check({ startTime: '09:00', endTime: '11:00', timeZone: 'America/New_York', place: ' Example Test Center ', onOutlook: true })).toEqual({
      startTime: '09:00',
      endTime: '11:00',
      timeZone: 'America/New_York',
      place: 'Example Test Center',
      onOutlook: true,
      planId: null,
      earlierPlanIds: [],
    });
    expect(check({ startTime: '09:00' }).timeZone).toBe('America/Chicago');
    expect(check({ place: 'Online', timeZone: 'America/New_York' })).toEqual({ ...NO_EXAM, place: 'Online' });
  });

  it.each([
    ['a time that is not one', { startTime: '9am' }, /24-hour/],
    ['an end with no start', { endTime: '10:00' }, /needs a start/],
    ['an end before the start', { startTime: '10:00', endTime: '09:00' }, /after the start/],
    ['a zone nobody knows', { startTime: '10:00', timeZone: 'Example/Nowhere' }, /time zone/],
    ['a field with no name here', { room: '4' }, /does not know/],
    ['a tick that is not one', { onOutlook: 'yes' }, /ticked or not/],
    ['a voucher code for a place', { place: 'ABCD-1234-EFGH-5678' }, /voucher code/],
  ])('refuses %s', (_what, value, message) => {
    expect(() => check(value)).toThrow(message);
  });

  it('refuses hours with no exam day', () => {
    expect(() => check({ startTime: '09:00' }, { examDate: null })).toThrow(/needs an exam day/);
  });

  it('keeps what is stored when a page from before these fields leaves them out', () => {
    const current = { exam: { startTime: '09:00', timeZone: 'America/Chicago', place: 'Online', planId: PLAN } };
    expect(check(undefined, { current })).toEqual({ ...NO_EXAM, ...current.exam });
    const saved = validateFields({ name: 'Example', vouchers: [], dates: { examDate: DAY } }, { current: { ...current, status: 'holding', kind: 'earn' }, uuid });
    expect(saved.exam.startTime).toBe('09:00');
  });

  it('drops the hours when such a page clears the exam day', () => {
    const current = { exam: { startTime: '09:00', timeZone: 'America/Chicago', place: 'Online' } };
    expect(check(undefined, { current, examDate: null })).toEqual({ ...NO_EXAM, place: 'Online' });
  });

  it('never lets a save say which Dates-tab exam it took over', () => {
    const current = { exam: { planId: PLAN } };
    expect(check({ place: 'Online' }, { current }).planId).toBe(PLAN);
    expect(check({ planId: PLAN }, { current }).planId).toBe(PLAN);
    expect(() => check({ planId: null }, { current })).toThrow(/Move it here/);
    expect(() => check({ planId: PLAN })).toThrow(/Move it here/);
  });

  it('is no change to a record from before these fields', () => {
    expect(storedExam({})).toEqual(NO_EXAM);
    expect(changedFields({ name: 'Example' }, { name: 'Example', exam: { ...NO_EXAM } })).toEqual([]);
    expect(changedFields({}, { exam: { ...NO_EXAM, place: 'Online' } })).toEqual(['exam']);
  });
});

describe('the instant', () => {
  it('follows the zone and the clocks, and is none without a start', () => {
    expect(examSpan(exam('09:00', 'America/Los_Angeles'))).toEqual({ start: '2027-02-11T17:00:00.000Z', end: '2027-02-11T18:00:00.000Z' });
    expect(examSpan(exam('09:00', 'America/Chicago', '2027-07-11')).start).toBe('2027-07-11T14:00:00.000Z');
    expect(examSpan({ dates: { examDate: DAY } })).toBeNull();
  });
});

describe('the reminder', () => {
  it('names the test center’s time, and the owner’s when it reads another', () => {
    expect(examReminder(exam('09:00')).when).toBe('Feb 11, 9:00 AM CST');
    expect(examReminder(exam('09:00', 'America/Los_Angeles')).when).toBe('Feb 11, 9:00 AM PST (11:00 AM CST)');
    expect(examReminder(exam('09:00', 'Asia/Tokyo')).when).toBe('Feb 11, 9:00 AM GMT+9 (Feb 10, 6:00 PM CST)');
    expect(examReminder({ dates: { examDate: DAY } })).toBeNull();
  });

  it.each([
    ['on the day', exam('08:00'), '2027-02-11'],
    ['the day before, when it starts too soon after the morning check', exam('07:30'), '2027-02-10'],
    ['the day before in summer, when the check is an hour later here', exam('08:00', 'America/Chicago', '2027-07-11'), '2027-07-10'],
    ['before an exam far to the east begins', exam('09:00', 'Asia/Tokyo'), '2027-02-10'],
    ['on the owner’s day for an evening exam to the west', exam('19:00', 'Pacific/Honolulu'), '2027-02-11'],
  ])('is said %s', (_when, record, due) => {
    expect(examReminder(record).due).toBe(due);
  });

  it('counts from the hour the daily check really runs', () => {
    const schedulers = readFileSync(new URL('../../functions/schedulers.js', import.meta.url), 'utf8');
    expect(schedulers).toContain(`timer('sendReminders', 'SEND_REMINDERS', '0 0 ${CHECK_HOUR_UTC} * * *'`);
  });
});
