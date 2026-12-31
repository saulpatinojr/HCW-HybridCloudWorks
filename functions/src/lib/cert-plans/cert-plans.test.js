/**
 * The old list of exam dates and vouchers, read only. What must hold: only the
 * owner reaches it, it says what the Cert tracker took over, and the Calendar
 * shows an exam at its hour and leaves out what no longer needs anything.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { collectorsFor } from '../calendar.js';
import { collectCertPlans } from './collector.js';
import { createCertPlanHandlers } from './handlers.js';

const idOf = (type, n) => `${type}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TRACKER = idOf('cert_tracker', 1);
const EXAM = { name: 'Example exam', date: '2027-02-11', startTime: '09:00', endTime: '11:00', timeZone: 'America/Chicago', place: 'Online' };
const VOUCHER = { name: 'Conference voucher', covers: 'The full price', expiresOn: '2027-02-28', codeAt: 'Work mail, the Vouchers folder' };

let docs;
/** What the Cert tracker says it took over: [{ id, planId?, voucherPlanIds? }]. */
let movedInto;
let store;
beforeEach(() => {
  docs = [];
  movedInto = [];
  store = {
    queryDocs: async (container, _sql, params) => {
      if (container === 'cert_tracker') return movedInto;
      const at = (name) => params.find((p) => p.name === name)?.value;
      return docs.filter((doc) => {
        const day = doc.date || doc.expiresOn;
        return doc.docType === at('@type') && (!at('@fromDay') || (day >= at('@fromDay') && day < at('@toDay')));
      });
    },
  };
});
const put = (docType, fields) => {
  const doc = { id: idOf(docType, docs.length + 1), docType, ...fields };
  docs.push(doc);
  return doc;
};
const exam = (fields = EXAM) => put('cert_exam', fields);
const voucher = (fields = VOUCHER) => put('cert_voucher', fields);
const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

describe('the list', () => {
  const read = async () => {
    const res = await createCertPlanHandlers({ guard: { requireRole: async () => ({ user: { oid: 'owner' } }) }, store }).list({}, context);
    return { status: res.status, headers: res.headers, ...JSON.parse(res.body) };
  };

  it('has each exam and voucher, and the tracker record that took it over', async () => {
    const [first, second] = [exam(), voucher()];
    voucher({ ...VOUCHER, name: 'Not moved yet' });
    movedInto = [{ id: TRACKER, exam: { planId: first.id }, voucherPlanIds: [second.id] }];
    const answer = await read();
    expect(answer).toMatchObject({ status: 200, exams: [{ ...EXAM, trackerId: TRACKER }], vouchers: [{ ...VOUCHER, trackerId: TRACKER }, { name: 'Not moved yet', trackerId: null }] });
    expect(answer.headers['Cache-Control']).toBe('private, no-store');
  });

  it('is the owner’s alone, and a refusal reads nothing', async () => {
    const requireRole = vi.fn(async () => ({ error: { status: 403, headers: {}, body: '{}' } }));
    const closed = createCertPlanHandlers({ guard: { requireRole }, store: {} });
    expect(Object.keys(closed)).toEqual(['list']);
    const res = await closed.list({}, context);
    expect(res).toMatchObject({ status: 403, headers: { 'Cache-Control': 'private, no-store' } });
    expect(requireRole.mock.calls[0][1]).toBe('super_admin');
  });

  it('is needed by the Calendar source too, and an agent key never has it', () => {
    const collectors = { speaking: vi.fn(), exam: vi.fn() };
    expect(Object.keys(collectorsFor({ role: 'super_admin' }, collectors))).toEqual(['speaking', 'exam']);
    expect(Object.keys(collectorsFor({ role: 'editor' }, collectors))).toEqual(['speaking']);
    expect(Object.keys(collectorsFor({ role: 'super_admin', user: { agent: 'koda' } }, collectors))).toEqual(['speaking']);
  });
});

describe('on the Calendar', () => {
  const window = { from: new Date('2027-02-01T00:00:00.000Z'), to: new Date('2027-03-01T00:00:00.000Z') };

  it('puts a timed exam at its hour, one with no time on the whole day, and a voucher on its last day', async () => {
    voucher();
    exam();
    exam({ name: 'No time yet', date: '2027-02-20' });
    const items = await collectCertPlans({ store, ...window });
    expect(items.map(({ kind, title, start, end, allDay, status }) => [kind, title, start, end, allDay, status])).toEqual([
      ['exam', 'Example exam', '2027-02-11T15:00:00.000Z', '2027-02-11T17:00:00.000Z', false, 'booked'],
      ['exam', 'No time yet', '2027-02-20T00:00:00.000Z', null, true, 'booked'],
      ['voucher', 'Conference voucher runs out', '2027-02-28T00:00:00.000Z', null, true, 'deadline'],
    ]);
    expect(items[0].href).toBe('/admin/certifications?tab=dates');
  });

  it('leaves out a used voucher, a cancelled exam and anything outside the window', async () => {
    voucher({ ...VOUCHER, used: true });
    exam({ ...EXAM, status: 'cancelled' });
    exam({ ...EXAM, date: '2027-04-01' });
    expect(await collectCertPlans({ store, ...window })).toEqual([]);
  });

  it('leaves out what the tracker took over, a voucher as well as an exam', async () => {
    const [moved, spent] = [exam(), voucher()];
    movedInto = [{ id: TRACKER, exam: { planId: moved.id }, voucherPlanIds: [spent.id] }];
    voucher({ ...VOUCHER, name: 'Still here' });
    expect((await collectCertPlans({ store, ...window })).map(({ title }) => title)).toEqual(['Still here runs out']);
  });
});

/** Every file outside this folder that names the documents or imports it, with why. */
const ALLOWED = Object.freeze({
  'functions/cert-plans-http.js': 'registers the owner-only list',
  'lib/calendar.js': 'runs the Calendar source for the owner only (OWNER_ONLY_SOURCES)',
  'lib/cert-tracker/carry-over.js': 'moves a booked exam into the owner-only tracker, and changes nothing here (#2436)',
  'lib/cert-tracker/carry-over-vouchers.js': 'moves a voucher the same way, and never its code (#2436)',
  'lib/cert-tracker/collector.js': 'leaves out a date this source already shows; owner only itself (#2436)',
  'lib/calendar/collectors.js': 'lists the Calendar source; calendar.js decides who may run it',
  'lib/backup/archive-classification-admin.js': 'keeps the documents in the private backup',
});

describe('nothing public reads them', () => {
  const SRC = join(import.meta.dirname, '..', '..');
  const files = (dir) =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return files(path);
      return name.endsWith('.js') && !name.endsWith('.test.js') ? [path] : [];
    });

  it('names them only where they are guarded', () => {
    const found = files(SRC)
      .map((path) => relative(SRC, path).split(sep).join('/'))
      .filter((path) => !path.startsWith('lib/cert-plans/'))
      .filter((path) => /cert_exam|cert_voucher|cert-plans\//.test(readFileSync(join(SRC, path), 'utf8')));
    expect(found.sort()).toEqual(Object.keys(ALLOWED).sort());
  });
});
