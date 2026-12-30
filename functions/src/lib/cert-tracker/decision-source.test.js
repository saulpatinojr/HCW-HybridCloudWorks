/** The tracker's part of the Dashboard's "waiting on you" list (#2436, T4b). Placeholder data only. */
import { describe, expect, it, vi } from 'vitest';
import { certTrackerDecisions } from './decision-source.js';

const NOW = new Date('2027-01-10T15:00:00Z');
const ID = 'cert_tracker_00000000-0000-4000-8000-000000000001';

const voucher = (over = {}) => ({
  id: 'v_1',
  status: 'live',
  source: { kind: 'mailbox', folder: 'PRIVATE-FOLDER-SENTINEL', hint: 'PRIVATE-HINT-SENTINEL' },
  ...over,
});
const record = (over = {}) => ({ id: ID, kind: 'earn', name: 'Example Cloud Associate', status: 'studying', vouchers: [], dates: {}, ...over });
const collect = (records) => certTrackerDecisions.collect({ store: { queryDocs: vi.fn(async () => records) }, now: () => NOW });
const listed = async (over) => (await collect([record(over)])).items.map(({ title, priority }) => [title, priority]);

describe('the Cert tracker source of the Decision Center', () => {
  it('is the owner’s alone', () => {
    expect(certTrackerDecisions).toMatchObject({ role: 'super_admin', ownerOnly: true });
  });

  it('lists a voucher’s book-by day and last day once each is inside its own warning time', async () => {
    expect(await listed({ vouchers: [voucher({ bookingDeadline: '2027-01-31', expires: '2027-02-09' })] })).toEqual([
      ['Book by: Example Cloud Associate', 'normal'],
      ['Voucher expires: Example Cloud Associate', 'normal'],
    ]);
    expect(await listed({ vouchers: [voucher({ bookingDeadline: '2027-02-01', expires: '2027-02-10' })] })).toEqual([]);
    expect(await listed({ vouchers: [voucher({ expires: '2027-01-17' })] })).toEqual([['Voucher expires: Example Cloud Associate', 'high']]);
  });

  it('leaves a voucher out once an exam is booked, and once it is used', async () => {
    const vouchers = [voucher({ bookingDeadline: '2027-01-12', expires: '2027-01-20' })];
    expect(await listed({ status: 'scheduled', vouchers })).toEqual([]);
    expect(await listed({ vouchers: [voucher({ status: 'used', expires: '2027-01-20' })] })).toEqual([]);
    // After a fail the retake's voucher can be lost the same way.
    expect(await listed({ status: 'failed', vouchers })).toHaveLength(2);
  });

  it('lists a portal check from its day on, booked or not', async () => {
    expect(await listed({ vouchers: [voucher({ portalCheckDate: '2027-01-11' })] })).toEqual([]);
    for (const portalCheckDate of ['2027-01-10', '2026-12-20']) {
      expect(await listed({ status: 'scheduled', vouchers: [voucher({ portalCheckDate })] })).toEqual([['Check the portal: Example Cloud Associate', 'normal']]);
    }
  });

  it('leaves out an exam, the end of a course and a renewal, which are dates and not decisions', async () => {
    expect(await listed({ kind: 'renewal', certificationId: 'cert-example', dates: { examDate: '2027-01-12', courseAccessExpiry: '2027-01-12' } })).toEqual([]);
  });

  it('opens the record, dates the wait from the start of the warning time, and never says where a voucher is', async () => {
    const { items } = await collect([record({ vouchers: [voucher({ expires: '2027-01-20' })] })]);
    expect(items[0]).toMatchObject({
      category: 'other',
      stage: 'deadline',
      href: `/admin/cert-tracker?tracker=${ID}`,
      waitingSince: '2026-12-21T00:00:00.000Z',
      source: { collection: 'cert_tracker', id: ID },
    });
    expect(JSON.stringify(items)).not.toContain('SENTINEL');
  });

  it('reads as nothing waiting before the container exists, and fails for any other error', async () => {
    const failing = (code) => certTrackerDecisions.collect({ store: { queryDocs: async () => { throw Object.assign(new Error('x'), { code }); } }, now: () => NOW });
    expect(await failing(404)).toEqual({ items: [], truncated: false });
    await expect(failing(503)).rejects.toThrow();
  });
});
