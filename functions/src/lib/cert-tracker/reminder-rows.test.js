/**
 * The Cert tracker's rows on the reminders sheet (#2436, T4b): what they say,
 * when they go, that nothing is said twice, and that only the owner sees
 * them. Placeholder data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { REMINDER_PROVIDERS } from '../reminders/providers.js';
import { PROVIDED_ROWS, normalizeReminders } from '../reminders/settings.js';
import { createReminderCheck } from '../timers/reminders.js';
import { MAX_TRACKER_ROWS, isTrackerRow, syncTrackerReminders, trackerRowId, wantedTrackerRows } from './reminder-rows.js';
import { OPEN_READ_MAX } from './store.js';

const ID = 'cert_tracker_00000000-0000-4000-8000-000000000001';
const at = (day) => new Date(`${day}T13:00:00.000Z`);
const voucher = (over = {}) => ({
  id: 'v_1',
  status: 'live',
  source: { kind: 'mailbox', folder: 'PRIVATE-FOLDER-SENTINEL', hint: 'PRIVATE-HINT-SENTINEL' },
  ...over,
});
const record = (over = {}) => ({ id: ID, kind: 'earn', name: 'Example Cloud Associate', status: 'scheduled', vouchers: [], dates: {}, ...over });
const OWN_ROW = { id: 'own', title: 'Renew the domain', dueDate: '2027-09-01', leadDays: 7, notes: '', url: '', done: false, notified: {} };

/** The tracker, the Certifications records and the sheet, with the real client's conditional write. */
function storeWith({ records = [], certifications = [], reminders = [OWN_ROW] } = {}) {
  let etag = 1;
  const state = { records, doc: { id: 'reminders', _etag: '"1"', reminders } };
  return {
    state,
    rows: () => state.doc.reminders.filter(isTrackerRow),
    readDoc: vi.fn(async () => structuredClone(state.doc)),
    queryDocs: vi.fn(async (container) => {
      const rows = container === 'cert_tracker' ? state.records : certifications;
      if (rows instanceof Error) throw rows;
      return structuredClone(rows);
    }),
    replaceDocIfMatch: vi.fn(async (_container, next) => {
      if (next._etag !== state.doc._etag) throw Object.assign(new Error('changed'), { code: 412 });
      etag += 1;
      state.doc = { ...structuredClone(next), _etag: `"${etag}"` };
      return state.doc;
    }),
    createDoc: vi.fn(),
  };
}
const syncOn = (store, day) => syncTrackerReminders({ store, now: () => at(day), sleep: async () => {} });

describe('a row', () => {
  it('has the label, the name, the day and the link, and never where a voucher is kept', async () => {
    const store = storeWith({ records: [record({ vouchers: [voucher({ expires: '2027-02-28' })], dates: { examDate: '2027-02-11' } })] });
    expect(await syncOn(store, '2027-01-10')).toEqual({ synced: true, changed: true, reminders: 2 });
    expect(store.rows().map(({ title, dueDate, leadDays }) => [title, dueDate, leadDays])).toEqual([
      ['Exam: Example Cloud Associate', '2027-02-11', 7],
      ['Voucher expires: Example Cloud Associate', '2027-02-28', 30],
    ]);
    expect(store.rows()[0].url).toBe(`https://hybridcloudworks.com/admin/cert-tracker?tracker=${ID}`);
    expect(JSON.stringify(store.state.doc)).not.toContain('SENTINEL');
    expect(store.state.doc.reminders[0]).toEqual(OWN_ROW);
  });

  it('says an exam’s hours in its title and its place in its notes, and is said again when the hour changes', async () => {
    const exam = { startTime: '09:00', timeZone: 'America/New_York', place: 'Example Test Center' };
    const store = storeWith({ records: [record({ dates: { examDate: '2027-02-11' }, exam })] });
    await syncOn(store, '2027-02-05');
    expect(store.rows()).toMatchObject([{ title: 'Exam, Feb 11, 9:00 AM EST (8:00 AM CST): Example Cloud Associate', dueDate: '2027-02-11' }]);
    expect(store.rows()[0].notes).toMatch(/^Where: Example Test Center\n/);
    store.state.doc.reminders.find(isTrackerRow).notified = { ahead: '2027-02-05T13:00:00.000Z' };
    store.state.records = [record({ dates: { examDate: '2027-02-11' }, exam: { ...exam, place: 'Online' } })];
    await syncOn(store, '2027-02-06');
    expect(store.rows()[0].notified).toHaveProperty('ahead');
    store.state.records = [record({ dates: { examDate: '2027-02-11' }, exam: { ...exam, startTime: '08:00' } })];
    await syncOn(store, '2027-02-07');
    expect(store.rows()[0]).toMatchObject({ dueDate: '2027-02-10', notified: {} });
    // Gone on the exam's own day: it was said the day before, and it is never called overdue.
    await syncOn(store, '2027-02-11');
    expect(store.rows()).toEqual([]);
  });

  it('fits the sheet whatever the name is, and the soonest are kept when there are too many', () => {
    const items = Array.from({ length: MAX_TRACKER_ROWS + 5 }, (_, i) => ({
      key: `k${i}`, recordId: ID, name: 'N'.repeat(200), label: 'Voucher expires', due: '2027-02-28', leadDays: 30,
    }));
    const rows = wantedTrackerRows(items);
    expect(rows).toHaveLength(MAX_TRACKER_ROWS);
    expect(() => normalizeReminders({ reminders: rows })).not.toThrow();
    expect(rows[0].id).toBe(trackerRowId('k0'));
  });

  it('includes a renewal’s day, read from the Certifications record', async () => {
    const store = storeWith({
      records: [record({ kind: 'renewal', status: 'studying', certificationId: 'cert-example' })],
      certifications: [{ id: 'cert-example', renewalDate: '2027-03-01' }],
    });
    await syncOn(store, '2027-01-10');
    expect(store.rows()).toMatchObject([{ title: 'Renewal due: Example Cloud Associate', dueDate: '2027-03-01', leadDays: 60 }]);
  });
});

describe('a sync', () => {
  it('writes nothing the second time, and removes a row once its voucher is used', async () => {
    const store = storeWith({ records: [record({ vouchers: [voucher({ expires: '2027-02-28' })] })] });
    await syncOn(store, '2027-01-10');
    expect(await syncOn(store, '2027-01-11')).toEqual({ synced: true, changed: false, reminders: 1 });
    expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(1);
    store.state.records = [record({ vouchers: [voucher({ expires: '2027-02-28', status: 'used' })] })];
    await syncOn(store, '2027-01-12');
    expect(store.state.doc.reminders).toEqual([OWN_ROW]);
  });

  it.each([
    ['missing', Object.assign(new Error('store'), { code: 404 })],
    ['truncated', Array.from({ length: OPEN_READ_MAX }, () => record())],
  ])('leaves the sheet as it is when the list is %s', async (reason, records) => {
    const kept = { ...OWN_ROW, id: trackerRowId('kept') };
    const store = storeWith({ records, reminders: [kept] });
    expect(await syncOn(store, '2027-01-10')).toEqual({ synced: false, reason });
    expect(store.state.doc.reminders).toEqual([kept]);
  });

  it('leaves the sheet as it is when a read fails', async () => {
    const store = storeWith({ records: Object.assign(new Error('store'), { code: 503 }) });
    await expect(syncOn(store, '2027-01-10')).rejects.toMatchObject({ code: 503 });
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });
});

describe('an exam that starts before the morning check', () => {
  const EARLY = 'Exam, Apr 12, 8:00 AM CDT: Example Cloud Associate';
  const early = () => record({ dates: { examDate: '2027-04-12' }, exam: { startTime: '08:00', timeZone: 'America/Chicago' } });

  it('is said by its own day and hour a week ahead and the day before, never as due or overdue', async () => {
    const store = storeWith({ records: [early()], reminders: [] });
    const said = [];
    const notifier = {
      notifyTelegram: async ({ title, message }) => {
        said.push(title);
        expect(message).not.toMatch(/Due |today|tomorrow|overdue/i);
        return { sent: true };
      },
    };
    const check = (day, syncProviders) => createReminderCheck({ store, notifier, now: () => at(day), syncProviders }).run();
    const sync = (day) => () => syncTrackerReminders({ store, now: () => at(day) });
    for (const day of ['2027-04-04', '2027-04-05', '2027-04-11']) await check(day, sync(day));
    // A morning whose sync failed still has the row, and says nothing of it.
    await check('2027-04-12', async () => {});
    expect(said).toEqual([`Coming up: ${EARLY}`, EARLY]);
  });
});

describe('what Telegram says, day by day', () => {
  /** The titles the daily timer says from one day to another. */
  async function saidBetween(store, first, days) {
    const said = [];
    for (let i = 0; i < days; i += 1) {
      const now = new Date(at(first).getTime() + i * 86_400_000);
      const notifier = {
        notifyTelegram: async ({ title, message }) => {
          said.push([now.toISOString().slice(5, 10), title]);
          expect(message).toContain(`/admin/cert-tracker?tracker=${ID}`);
          expect(message).not.toContain('SENTINEL');
          return { sent: true };
        },
      };
      const syncProviders = () => syncTrackerReminders({ store, now: () => now });
      await createReminderCheck({ store, notifier, now: () => now, syncProviders }).run();
    }
    return said;
  }

  it('says an exam a week ahead and on the day, then nothing, even with a voucher that ends the day before', async () => {
    const store = storeWith({ records: [record({ vouchers: [voucher({ expires: '2027-02-10' })], dates: { examDate: '2027-02-11' } })] });
    expect(await saidBetween(store, '2027-01-05', 60)).toEqual([
      ['01-11', 'Coming up: Voucher expires: Example Cloud Associate'],
      ['02-04', 'Coming up: Exam: Example Cloud Associate'],
      ['02-10', 'Due today: Voucher expires: Example Cloud Associate'],
      ['02-11', 'Due today: Exam: Example Cloud Associate'],
    ]);
  });

  it('says a portal check on its day and weekly until it is done', async () => {
    const store = storeWith({ records: [record({ status: 'holding', vouchers: [voucher({ portalCheckDate: '2027-01-10' })] })] });
    expect(await saidBetween(store, '2027-01-08', 12)).toEqual([
      ['01-10', 'Due today: Check the portal: Example Cloud Associate'],
      ['01-11', 'Overdue: Check the portal: Example Cloud Associate'],
      ['01-18', 'Overdue: Check the portal: Example Cloud Associate'],
    ]);
  });

  it('starts again when the date is moved', async () => {
    const store = storeWith({ records: [record({ dates: { examDate: '2027-01-12' } })] });
    expect(await saidBetween(store, '2027-01-10', 1)).toHaveLength(1);
    store.state.records = [record({ dates: { examDate: '2027-01-15' } })];
    expect(await saidBetween(store, '2027-01-11', 2)).toHaveLength(1);
  });
});

describe('the provider', () => {
  it('is on both lists, for the owner alone and under no agent key’s switch', () => {
    expect(REMINDER_PROVIDERS.map(({ id }) => id)).toContain('cert-tracker');
    expect(PROVIDED_ROWS.find(({ prefix }) => prefix === 'cert-tracker-')).toMatchObject({
      reserved: 30, agentSection: null, ownDashboardSource: true, ownerOnly: true,
    });
  });
});
