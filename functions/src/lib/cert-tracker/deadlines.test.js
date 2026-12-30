/**
 * The Cert Tracker's typed deadlines and the Dashboard answer (#2436, T2d).
 * Placeholder data only.
 */
import { describe, expect, it } from 'vitest';
import { compareRows, daysBetween, deadlinesAnswer, nearestDeadline, recordDeadlines, todayIn } from './deadlines.js';
import { DEADLINE_KINDS } from './lists.js';

const TODAY = '2026-12-29';

const voucher = (over = {}) => ({
  id: 'v_1',
  status: 'live',
  bookingDeadline: null,
  expires: null,
  portalCheckDate: null,
  source: { kind: 'mailbox', folder: 'PRIVATE-FOLDER-SENTINEL', hint: 'PRIVATE-HINT-SENTINEL' },
  ...over,
});

const record = (over = {}) => ({
  id: 'cert_tracker_1',
  kind: 'earn',
  name: 'Example Cloud Associate',
  status: 'holding',
  vouchers: [],
  dates: { courseAccessExpiry: null, examDate: null },
  certificationId: null,
  ...over,
});

describe('which deadlines a record raises', () => {
  it('raises each typed kind from where it is kept', () => {
    const r = record({
      kind: 'renewal',
      vouchers: [voucher({ bookingDeadline: '2027-01-10', expires: '2027-02-01', portalCheckDate: '2027-01-05' })],
      dates: { courseAccessExpiry: '2027-03-01', examDate: '2027-01-20' },
    });
    const kinds = recordDeadlines(r, { renewalDate: '2027-06-01' }).map((d) => d.kind).sort();
    expect(kinds).toEqual(DEADLINE_KINDS.map((k) => k.kind).sort());
  });

  it('warns each kind at its own time', () => {
    for (const { kind, warnDays } of DEADLINE_KINDS.filter((k) => k.dated)) {
      const field = { bookingDeadline: 'bookingDeadline', eligibilityExpiry: 'expires' }[kind];
      const at = (days) => {
        const day = new Date(Date.UTC(2026, 11, 29 + days)).toISOString().slice(0, 10);
        const r = field
          ? record({ vouchers: [voucher({ [field]: day })] })
          : kind === 'renewalDue'
            ? record({ kind: 'renewal', certificationId: 'cert-example' })
            : record({ dates: { [kind]: day } });
        return nearestDeadline(r, { today: TODAY, renewalDate: kind === 'renewalDue' ? day : null });
      };
      expect(at(warnDays).warning, kind).toBe(true);
      expect(at(warnDays + 1).warning, kind).toBe(false);
    }
  });

  it('raises nothing for a used or expired voucher', () => {
    for (const status of ['used', 'expired']) {
      const r = record({ vouchers: [voucher({ status, expires: '2027-01-10', portalCheckDate: '2027-01-01' })] });
      expect(recordDeadlines(r)).toEqual([]);
    }
  });

  it('reads renewalDue only on a renewal record, from the live renewal day', () => {
    expect(recordDeadlines(record({ certificationId: 'c' }), { renewalDate: '2027-06-01' })).toEqual([]);
    expect(recordDeadlines(record({ kind: 'renewal' }), { renewalDate: '2027-06-01' })[0]).toMatchObject({
      kind: 'renewalDue',
      label: 'Renewal due',
      date: '2027-06-01',
    });
  });

  it('never counts a portal check as the nearest dated deadline', () => {
    const r = record({ vouchers: [voucher({ portalCheckDate: '2026-12-30' })] });
    expect(nearestDeadline(r, { today: TODAY })).toBeNull();
  });

  it('marks a deadline urgent at 7 days or less', () => {
    const r = record({ dates: { examDate: '2027-01-05' } });
    expect(nearestDeadline(r, { today: TODAY })).toMatchObject({ daysLeft: 7, urgent: true, warning: true });
  });
});

describe('the Dashboard answer', () => {
  const records = [
    record({ id: 'cert_tracker_a', vouchers: [voucher({ expires: '2027-01-15' })] }),
    record({ id: 'cert_tracker_b', status: 'scheduled', dates: { examDate: '2027-01-02', courseAccessExpiry: null } }),
    record({ id: 'cert_tracker_c', vouchers: [voucher({ portalCheckDate: '2026-12-20' }), voucher({ id: 'v_2', portalCheckDate: '2027-02-01' })] }),
    record({ id: 'cert_tracker_d', status: 'passed', dates: { examDate: '2027-01-01', courseAccessExpiry: null } }),
    record({ id: 'cert_tracker_e', dates: { examDate: '2026-12-01', courseAccessExpiry: null } }),
  ];

  it('lists dated deadlines of open records soonest first, counts portal checks apart', () => {
    const answer = deadlinesAnswer(records, { today: TODAY });
    expect(answer.deadlines.map((d) => d.recordId)).toEqual(['cert_tracker_b', 'cert_tracker_a']);
    expect(answer.portalChecksDue).toBe(1);
    expect(answer.insideWarning).toBe(2);
    expect(answer.total).toBe(2);
  });

  it('carries no source pointer, hint or note', () => {
    const text = JSON.stringify(deadlinesAnswer(records, { today: TODAY }));
    expect(text).not.toContain('PRIVATE-FOLDER-SENTINEL');
    expect(text).not.toContain('PRIVATE-HINT-SENTINEL');
  });

  it('lists at most 10', () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      record({ id: `cert_tracker_${i}`, dates: { examDate: `2027-01-${String(i + 1).padStart(2, '0')}`, courseAccessExpiry: null } })
    );
    const answer = deadlinesAnswer(many, { today: TODAY });
    expect(answer.deadlines).toHaveLength(10);
    expect(answer.total).toBe(15);
  });

  it('reads renewal days from the map it is given', () => {
    const r = record({ id: 'cert_tracker_r', kind: 'renewal', certificationId: 'cert-example' });
    const answer = deadlinesAnswer([r], { today: TODAY, renewalDates: new Map([['cert-example', '2027-02-01']]) });
    expect(answer.deadlines[0]).toMatchObject({ kind: 'renewalDue', date: '2027-02-01', warning: true });
  });
});

describe('the list order', () => {
  it('puts dated rows first, then rows with a portal check, then the rest', () => {
    const rows = [
      { id: '3', name: 'C', nearestDeadline: null, hasPortalCheck: false },
      { id: '2', name: 'B', nearestDeadline: null, hasPortalCheck: true },
      { id: '1', name: 'A', nearestDeadline: { date: '2027-02-01' } },
      { id: '0', name: 'Z', nearestDeadline: { date: '2027-01-01' } },
    ];
    expect(rows.sort(compareRows).map((r) => r.id)).toEqual(['0', '1', '2', '3']);
  });
});

describe('days', () => {
  it('counts whole days and reads today in the owner time zone', () => {
    expect(daysBetween('2026-12-29', '2027-01-05')).toBe(7);
    expect(daysBetween('2027-03-10', '2027-03-09')).toBe(-1);
    // 03:00 UTC on 30 December is still the 29th in Chicago.
    expect(todayIn(new Date('2026-12-30T03:00:00Z'))).toBe('2026-12-29');
  });
});
