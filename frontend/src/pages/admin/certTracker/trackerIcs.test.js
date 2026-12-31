/**
 * The Cert tracker's calendar file (#2436, T3c): one event per hard
 * deadline, no portal checks, and nothing about where a voucher is or the
 * owner's notes. Every record here is made up.
 */
import { describe, expect, it } from 'vitest';
import { TRACKER_ICS_NAMES, buildTrackerIcs, trackerDeadlineRows } from './trackerIcs';

const ORIGIN = 'https://example.com';
const NOW = new Date('2026-03-01T09:00:00.000Z');

const record = (over = {}) => ({
  id: 'cert_tracker_00000000-0000-4000-8000-000000000001',
  name: 'Example Cloud Associate',
  status: 'studying',
  vouchers: [
    {
      id: 'v_00000000-0000-4000-8000-000000000001',
      label: 'Example grant',
      status: 'live',
      source: {
        kind: 'mailbox',
        mailbox: 'Example inbox',
        folder: 'Secret folder name',
        hint: 'Example hint',
      },
      bookingDeadline: '2026-03-20',
      expires: '2026-04-01',
      portalCheckDate: '2026-03-05',
    },
    { id: 'v_used', status: 'used', expires: '2026-03-02' },
  ],
  dates: { courseAccessExpiry: '2026-05-01', examDate: '2026-03-25' },
  notes: 'Example private note',
  nearestDeadline: null,
  ...over,
});

const unfold = (text) => text.replace(/\r\n /g, '');

describe('trackerDeadlineRows', () => {
  it('makes one event per hard deadline of a live voucher and of the record', () => {
    const rows = trackerDeadlineRows([record()], ORIGIN);
    expect(rows.map((r) => [r.dueDate, r.title])).toEqual([
      ['2026-03-20', 'Book by: Example Cloud Associate'],
      ['2026-03-25', 'Exam: Example Cloud Associate'],
      ['2026-04-01', 'Voucher expires: Example Cloud Associate'],
      ['2026-05-01', 'Course access ends: Example Cloud Associate'],
    ]);
    expect(rows[0].link).toBe(
      'https://example.com/admin/cert-tracker?tracker=cert_tracker_00000000-0000-4000-8000-000000000001'
    );
  });

  it('puts an exam with its hours at them, in UTC, and says where it is', () => {
    const exam = {
      startTime: '18:00',
      endTime: '20:00',
      timeZone: 'America/Chicago',
      place: 'Example Test Center',
    };
    const text = unfold(
      buildTrackerIcs([record({ vouchers: [], exam })], { origin: ORIGIN, now: NOW })
    );
    expect(text).toContain('DTSTART:20260325T230000Z');
    expect(text).toContain('DTEND:20260326T010000Z');
    expect(text).toContain('Where: Example Test Center');
  });

  it('leaves out portal checks, used vouchers and closed records', () => {
    expect(trackerDeadlineRows([record()], ORIGIN).some((r) => r.title.startsWith('Check'))).toBe(
      false
    );
    expect(trackerDeadlineRows([record()], ORIGIN).some((r) => r.dueDate === '2026-03-02')).toBe(
      false
    );
    expect(trackerDeadlineRows([record({ status: 'passed' })], ORIGIN)).toEqual([]);
    expect(trackerDeadlineRows([record({ status: 'expired-unused' })], ORIGIN)).toEqual([]);
  });

  it('includes a renewal due day when it is the nearest deadline the server answered', () => {
    const rows = trackerDeadlineRows(
      [
        record({
          vouchers: [],
          dates: {},
          nearestDeadline: { kind: 'renewalDue', date: '2026-08-01' },
        }),
      ],
      ORIGIN
    );
    expect(rows.map((r) => r.title)).toEqual(['Renewal due: Example Cloud Associate']);
  });
});

describe('buildTrackerIcs', () => {
  it('names its own calendar and event ids', () => {
    const text = unfold(buildTrackerIcs([record()], { origin: ORIGIN, now: NOW }));
    expect(text).toContain(`X-WR-CALNAME:${TRACKER_ICS_NAMES.calendarName}`);
    expect(text).toContain(`@${TRACKER_ICS_NAMES.uidDomain}`);
    expect(text).not.toContain('calendar-alerts.hybridcloudworks.com');
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(4);
  });

  it('carries no source pointer, hint or note in any event', () => {
    const text = unfold(buildTrackerIcs([record()], { origin: ORIGIN, now: NOW }));
    for (const secret of [
      'Example inbox',
      'Secret folder name',
      'Example hint',
      'Example private note',
      'Example grant',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
