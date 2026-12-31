/**
 * The Cert tracker as a Calendar source (#2436, T4b): the owner's alone, one
 * item for each date, never twice what the Dates tab already shows, and sent
 * to another calendar only when the owner ticked it on the exam. Placeholder data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { COLLECTORS, OWNER_ONLY_SOURCES, collectCalendar, collectorsFor } from '../calendar.js';
import { SOURCES as OUTLOOK_SOURCES, blockOf } from '../outlook-calendar/blocks.js';
import { collectCertPlans } from '../cert-plans/collector.js';
import { collectTrackerDates } from './collector.js';
import { trackerHref } from './links.js';

const WINDOW = { from: new Date('2027-02-01T00:00:00.000Z'), to: new Date('2027-03-01T00:00:00.000Z') };
const ID = 'cert_tracker_00000000-0000-4000-8000-000000000001';
const UUID = '00000000-0000-4000-8000-0000000000';

const voucher = (over = {}) => ({
  id: 'v_1',
  status: 'live',
  label: '',
  source: { kind: 'mailbox', folder: 'PRIVATE-FOLDER-SENTINEL', hint: 'PRIVATE-HINT-SENTINEL' },
  ...over,
});
const record = (over = {}) => ({ id: ID, kind: 'earn', name: 'Example Cloud Associate', examCode: 'EX-100', status: 'scheduled', vouchers: [], dates: {}, ...over });
const exam = (over) => ({ id: `cert_exam_${UUID}01`, docType: 'cert_exam', name: 'Example Cloud Associate', date: '2027-02-11', status: 'booked', ...over });
const plannedVoucher = (over) => ({ id: `cert_voucher_${UUID}02`, docType: 'cert_voucher', name: 'Conference voucher', expiresOn: '2027-02-28', used: false, ...over });

/** The tracker's records and the Dates tab's documents, as the two queries answer them. */
const storeWith = (records, plans = [], movedInto = records.filter(({ exam, voucherPlanIds }) => exam?.planId || voucherPlanIds)) => ({
  queryDocs: vi.fn(async (container, _query, params) => {
    if (container === 'cert_tracker') {
      if (params.length === 0) return structuredClone(movedInto);
      const open = params.find(({ name }) => name === '@open')?.value;
      return structuredClone(records.filter(({ status }) => (open ? open.includes(status) : status === 'passed')));
    }
    const type = params.find(({ name }) => name === '@type').value;
    return structuredClone(plans.filter(({ docType }) => docType === type));
  }),
});
const collect = (records, plans) => collectTrackerDates({ store: storeWith(records, plans), ...WINDOW });

describe('collectTrackerDates', () => {
  it('puts an exam and each voucher date on its own day, opening the record', async () => {
    const vouchers = [voucher({ bookingDeadline: '2027-02-03', expires: '2027-02-28', portalCheckDate: '2027-02-05' })];
    const items = await collect([record({ vouchers, dates: { examDate: '2027-02-11', courseAccessExpiry: '2027-02-20' } })]);
    expect(items.map(({ kind, title, start, status }) => [kind, title, start.slice(0, 10), status])).toEqual([
      ['voucher', 'Book by: Example Cloud Associate', '2027-02-03', 'deadline'],
      ['voucher', 'Voucher expires: Example Cloud Associate', '2027-02-28', 'deadline'],
      ['voucher', 'Check the portal: Example Cloud Associate', '2027-02-05', 'deadline'],
      ['voucher', 'Course access ends: Example Cloud Associate', '2027-02-20', 'deadline'],
      ['exam', 'Example Cloud Associate', '2027-02-11', 'booked'],
    ]);
    expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
    expect(items.every(({ allDay, href }) => allDay && href === trackerHref(ID))).toBe(true);
    expect(JSON.stringify(items)).not.toContain('SENTINEL');
  });

  it('says whether the exam is booked, only aimed for, or did not go well', async () => {
    const dates = { examDate: '2027-02-11' };
    const statusOf = async (status) => (await collect([record({ status, dates })]))[0].status;
    expect(await statusOf('scheduled')).toBe('booked');
    expect(await statusOf('studying')).toBe('pending');
    expect(await statusOf('failed')).toBe('missed');
  });

  it('leaves out a used voucher, a day outside the window, and the renewal day the Calendar already has', async () => {
    const vouchers = [voucher({ status: 'used', expires: '2027-02-28' }), voucher({ id: 'v_2', expires: '2027-04-01' })];
    const store = storeWith([record({ kind: 'renewal', certificationId: 'cert-example', vouchers })]);
    expect(await collectTrackerDates({ store, ...WINDOW })).toEqual([]);
    expect(new Set(store.queryDocs.mock.calls.map(([container]) => container))).toEqual(new Set(['cert_tracker']));
  });

  it('is empty while its container does not exist, and says so when the read fails', async () => {
    const failing = (code) => ({ queryDocs: vi.fn(async () => Promise.reject(Object.assign(new Error('store'), { code }))) });
    expect(await collectTrackerDates({ store: failing(404), ...WINDOW })).toEqual([]);
    await expect(collectTrackerDates({ store: failing(503), ...WINDOW })).rejects.toMatchObject({ code: 503 });
  });
});

describe('an exam with its hours and place', () => {
  const booked = (over = {}) => record({ dates: { examDate: '2027-02-11' }, exam: { startTime: '09:00', endTime: '11:00', timeZone: 'America/Los_Angeles', place: 'Example Test Center', ...over } });

  it('is at its own hours in its own zone, and says where', async () => {
    const [item] = await collect([booked()]);
    expect(item).toMatchObject({
      kind: 'exam',
      start: '2027-02-11T17:00:00.000Z',
      end: '2027-02-11T19:00:00.000Z',
      allDay: false,
      meta: { location: 'Example Test Center', timeZone: 'America/Los_Angeles', inHcwOnly: true },
    });
  });

  it('stays once it is passed, without the record’s other dates', async () => {
    const passed = { ...booked(), status: 'passed', vouchers: [voucher({ expires: '2027-02-28' })] };
    expect((await collect([passed])).map(({ kind, status }) => [kind, status])).toEqual([['exam', 'passed']]);
  });

  it('is shown from here once it was moved, under the id Outlook already has', async () => {
    const moved = booked({ planId: exam().id, onOutlook: true });
    const [item, ...rest] = await collect([moved], [exam({ startTime: '08:00' })]);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ id: `exam:${exam().id}`, start: '2027-02-11T17:00:00.000Z' });
    expect(blockOf(item)).toMatchObject({ id: item.id, subject: 'Exam: Example Cloud Associate', showAs: 'busy' });
    // The Dates tab's own source then leaves its copy out, whatever day it says.
    const datesTab = (records) => collectCertPlans({ store: { queryDocs: storeWith([], [exam()], records).queryDocs }, ...WINDOW });
    expect(await datesTab([moved])).toEqual([]);
    expect(await datesTab([])).toHaveLength(1);
  });

  it('is shown once when its retake is booked on the Dates tab, and again from here once that is moved too', async () => {
    const retake = exam({ id: `cert_exam_${UUID}03` });
    const failedOnce = booked({ planId: exam().id });
    expect(await collect([failedOnce], [retake])).toEqual([]);
    const both = booked({ planId: retake.id, earlierPlanIds: [exam().id] });
    expect((await collect([both], [retake])).map(({ id }) => id)).toEqual([`exam:${retake.id}`]);
    const left = await collectCertPlans({ store: { queryDocs: storeWith([], [exam(), retake], [both]).queryDocs }, ...WINDOW });
    expect(left).toEqual([]);
  });

  it('does not give way to a copy that was moved into another record', async () => {
    const other = { ...booked({ planId: exam().id }), id: ID.replace(/1$/, '2'), status: 'expired-unused' };
    const store = storeWith([booked()], [exam()], [other]);
    expect(await collectTrackerDates({ store, ...WINDOW })).toHaveLength(1);
  });
});

describe('a voucher moved from the Dates tab', () => {
  it('is shown once, from here, on whatever day it says now', async () => {
    const plan = plannedVoucher();
    const moved = record({ vouchers: [voucher({ label: 'Conference voucher', expires: '2027-02-28' })], voucherPlanIds: [plan.id] });
    const old = (records) => collectCertPlans({ store: storeWith([], [plan], records), ...WINDOW });
    // Before the move: the old copy, and none from here.
    expect(await collect([{ ...moved, voucherPlanIds: undefined }], [plan])).toEqual([]);
    expect(await old([])).toHaveLength(1);
    // After it: the other way round.
    expect(await collect([moved], [plan])).toHaveLength(1);
    expect(await old([moved])).toEqual([]);
  });
});

describe('a date the Dates tab already shows', () => {
  const examOn = (over = {}) => [record({ dates: { examDate: '2027-02-11' }, ...over })];
  const expiring = (over = {}, voucherOver = {}) => [record({ vouchers: [voucher({ expires: '2027-02-28', ...voucherOver })], ...over })];

  it.each([
    ['an exam by its name', examOn(), exam()],
    ['an exam whose name holds the exam code', examOn({ name: 'Associate' }), exam({ name: 'EX 100, second try' })],
    ['an exam linked to the same certification', examOn({ certificationId: 'cert-1' }), exam({ name: 'Anything', certificationId: 'cert-1' })],
    ['a voucher called the same in both', expiring({}, { label: 'Conference Voucher' }), plannedVoucher()],
    ['a voucher named for the exam', expiring(), plannedVoucher({ name: 'Voucher for EX-100' })],
  ])('is not shown twice: %s', async (_what, records, plan) => {
    expect(await collect(records, [plan])).toEqual([]);
  });

  it.each([
    ['another day', examOn(), exam({ date: '2027-02-12' })],
    ['another certification on the same day', examOn(), exam({ name: 'Example Security Expert (EX-1000)' })],
    ['a cancelled exam, which is not on the Calendar', examOn(), exam({ status: 'cancelled' })],
    ['a used voucher, which is not on the Calendar', expiring(), plannedVoucher({ name: 'Voucher for EX-100', used: true })],
    ['two vouchers that only share their last day', expiring({}, { label: 'Retake' }), plannedVoucher()],
  ])('stays when the Dates tab has %s', async (_what, records, plan) => {
    expect(await collect(records, [plan])).toHaveLength(1);
  });
});

describe('who sees them, and where they go', () => {
  it('runs for the owner only, never for an editor or an agent key', () => {
    expect(COLLECTORS['cert-tracker']).toBe(collectTrackerDates);
    expect(OWNER_ONLY_SOURCES['cert-tracker']).toBe('super_admin');
    expect(collectorsFor({ role: 'super_admin', user: {} })).toHaveProperty('cert-tracker');
    expect(collectorsFor({ role: 'publisher', user: {} })).not.toHaveProperty('cert-tracker');
    expect(collectorsFor({ role: 'super_admin', user: { agent: 'koda' } })).not.toHaveProperty('cert-tracker');
  });

  it('stays on this Calendar unless the owner ticked Outlook, and then only the exam goes', async () => {
    expect(OUTLOOK_SOURCES).toContain('cert-tracker');
    const dates = { examDate: '2027-02-11' };
    const vouchers = [voucher({ expires: '2027-02-28' })];
    const sent = async (exam) => (await collect([record({ dates, vouchers, exam })])).map(blockOf).filter(Boolean);
    expect(await sent(undefined)).toEqual([]);
    expect(await sent({ onOutlook: true })).toMatchObject([{ subject: 'Exam: Example Cloud Associate' }]);
  });

  it('answers when only exams, or only vouchers, are asked for', async () => {
    const records = [record({ vouchers: [voucher({ expires: '2027-02-28' })], dates: { examDate: '2027-02-11' } })];
    const only = async (kind) => {
      const collectors = { exam: vi.fn(async () => []), 'cert-tracker': collectTrackerDates, content: vi.fn(async () => []) };
      const { items, warnings } = await collectCalendar({ store: storeWith(records), ...WINDOW, kinds: [kind], collectors });
      expect(warnings).toEqual([]);
      expect(collectors.exam).toHaveBeenCalledTimes(1);
      expect(collectors.content).not.toHaveBeenCalled();
      return items.map((item) => item.kind);
    };
    expect(await only('exam')).toEqual(['exam']);
    expect(await only('voucher')).toEqual(['voucher']);
  });
});
