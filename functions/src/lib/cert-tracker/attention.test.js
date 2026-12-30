/** Which of the tracker's dates the owner is reminded of (#2436, T4b). Placeholder data only. */
import { describe, expect, it } from 'vitest';
import { trackerAttention } from './attention.js';
import { DEADLINE_KINDS } from './lists.js';

const TODAY = '2027-01-10';

const voucher = (over = {}) => ({
  id: 'v_1',
  status: 'live',
  source: { kind: 'mailbox', folder: 'PRIVATE-FOLDER-SENTINEL', hint: 'PRIVATE-HINT-SENTINEL' },
  ...over,
});
const record = (over = {}) => ({ id: 'cert_tracker_1', kind: 'earn', name: 'Example Cloud Associate', status: 'studying', vouchers: [], dates: {}, ...over });
const said = (records, options = {}) => trackerAttention(records, { today: TODAY, ...options }).map(({ label, due }) => [label, due]);

describe('trackerAttention', () => {
  it('lists every date of a record, soonest first, each with its own warning time', () => {
    const items = trackerAttention(
      [
        record({
          kind: 'renewal',
          certificationId: 'cert-example',
          vouchers: [voucher({ bookingDeadline: '2027-01-20', expires: '2027-02-11', portalCheckDate: '2027-01-12' })],
          dates: { courseAccessExpiry: '2027-03-01', examDate: '2027-02-12' },
        }),
      ],
      { today: TODAY, renewalDates: new Map([['cert-example', '2027-06-01']]) }
    );
    expect(items.map(({ label, due }) => [label, due])).toEqual([
      ['Check the portal', '2027-01-12'],
      ['Book by', '2027-01-20'],
      ['Voucher expires', '2027-02-11'],
      ['Exam', '2027-02-12'],
      ['Course access ends', '2027-03-01'],
      ['Renewal due', '2027-06-01'],
    ]);
    for (const { label, leadDays } of items) {
      expect(leadDays, label).toBe(DEADLINE_KINDS.find((kind) => kind.label === label).warnDays);
    }
  });

  it('keeps a date on its own day and drops it the day after, but keeps a portal check until it is done', () => {
    const on = (day) => record({ vouchers: [voucher({ expires: day, portalCheckDate: day })], dates: { examDate: day } });
    expect(said([on(TODAY)])).toHaveLength(3);
    expect(said([on('2027-01-09')])).toEqual([['Check the portal', '2027-01-09']]);
  });

  it('drops "Book by" once the exam is booked, and nothing else', () => {
    const fields = { vouchers: [voucher({ bookingDeadline: '2027-01-20', expires: '2027-02-11' })], dates: { examDate: '2027-02-01' } };
    expect(said([record({ ...fields, status: 'scheduled' })])).toEqual([['Exam', '2027-02-01'], ['Voucher expires', '2027-02-11']]);
    expect(said([record({ ...fields, status: 'failed' })])).toContainEqual(['Book by', '2027-01-20']);
  });

  it('says nothing for a used or expired voucher, or a closed record', () => {
    const vouchers = [voucher({ status: 'used', expires: '2027-02-11' }), voucher({ id: 'v_2', status: 'expired', expires: '2027-02-11' })];
    expect(said([record({ vouchers })])).toEqual([]);
    const live = { vouchers: [voucher({ expires: '2027-02-11' })] };
    expect(said([record({ ...live, status: 'passed' }), record({ ...live, status: 'expired-unused' })])).toEqual([]);
  });

  it('names each voucher’s date apart, and never says where one is kept', () => {
    const vouchers = [voucher({ expires: '2027-02-11' }), voucher({ id: 'v_2', expires: '2027-02-11' })];
    const items = trackerAttention([record({ vouchers })], { today: TODAY });
    expect(new Set(items.map(({ key }) => key)).size).toBe(2);
    expect(JSON.stringify(items)).not.toContain('SENTINEL');
  });
});
