/**
 * Exam dates and vouchers. What must hold: only the owner reaches them; a
 * voucher's code cannot be saved, by name or pasted into another box; two
 * tabs never overwrite each other; and the Calendar shows an exam at its
 * hour, and leaves out what no longer needs anything.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { collectorsFor } from '../calendar.js';
import { collectCertPlans } from './collector.js';
import { createCertPlanHandlers } from './handlers.js';

const CODE = 'EXAMPLE-CODE-123';
const NOW = new Date('2027-02-09T15:00:00.000Z');

/** Just enough of the store: one container, a version stamp that changes on every write. */
function memoryStore() {
  const docs = new Map();
  let version = 0;
  const stamp = (doc) => {
    const saved = { ...structuredClone(doc), _etag: `"${(version += 1)}"` };
    docs.set(doc.id, saved);
    return structuredClone(saved);
  };
  const failure = (code) => Object.assign(new Error('store'), { code });
  const check = (id, etag) => {
    if (!docs.has(id)) throw failure(404);
    if (docs.get(id)._etag !== etag) throw failure(412);
  };
  return {
    docs,
    audits: [],
    readDoc: async (_container, id) => structuredClone(docs.get(id)) ?? null,
    queryDocs: async (container, _sql, params) => {
      // Which exams the Cert tracker took over: none here.
      if (container === 'cert_tracker') return [];
      const type = params.find((p) => p.name === '@type').value;
      const from = params.find((p) => p.name === '@fromDay')?.value;
      const to = params.find((p) => p.name === '@toDay')?.value;
      return [...docs.values()].filter((doc) => {
        const day = doc.date || doc.expiresOn;
        return doc.docType === type && (!from || (day >= from && day < to));
      });
    },
    createDoc: async (_container, doc) => stamp(doc),
    replaceDocIfMatch: async (_container, doc) => {
      check(doc.id, doc._etag);
      return stamp(doc);
    },
    deleteDocIfMatch: async (_container, id, etag) => {
      check(id, etag);
      docs.delete(id);
    },
    async upsertDoc(_container, doc) {
      this.audits.push(doc);
    },
  };
}

let store;
let handlers;
let context;
let number;
beforeEach(() => {
  store = memoryStore();
  number = 0;
  context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  handlers = createCertPlanHandlers({
    guard: { requireRole: async () => ({ user: { oid: 'owner' } }) },
    store,
    now: () => NOW,
    uuid: () => `00000000-0000-4000-8000-${String((number += 1)).padStart(12, '0')}`,
  });
});

const request = (params, body) => {
  const text = JSON.stringify(body ?? {});
  return { params, headers: new Headers({ 'content-length': String(text.length) }), text: async () => text, json: async () => body, body: new Response(text).body };
};
const answer = (res) => ({ status: res.status, headers: res.headers, ...JSON.parse(res.body) });
const create = async (type, fields) => answer(await handlers.create(request({ type }, { fields }), context));
const update = async (type, id, fields, etag) => answer(await handlers.update(request({ type, id }, { fields, etag }), context));

const EXAM = { name: 'Example exam', date: '2027-02-11', startTime: '09:00', endTime: '11:00', timeZone: 'America/Chicago', place: 'Online' };
const VOUCHER = { name: 'Conference voucher', covers: 'The full price', expiresOn: '2027-02-28', codeAt: 'Work mail, the Vouchers folder' };

describe('the owner’s role', () => {
  it('is asked for by every route, and a refusal runs nothing', async () => {
    const requireRole = vi.fn(async () => ({ error: { status: 403, headers: {}, body: '{}' } }));
    const closed = createCertPlanHandlers({ guard: { requireRole }, store: {} });
    for (const run of Object.values(closed)) {
      const res = await run(request({ type: 'exams', id: 'x' }), context);
      expect(res.status).toBe(403);
      expect(res.headers['Cache-Control']).toBe('private, no-store');
    }
    expect(requireRole.mock.calls.map(([, role]) => role)).toEqual(Array(4).fill('super_admin'));
  });

  it('is needed by the Calendar source too, and an agent key never has it', () => {
    const collectors = { speaking: vi.fn(), exam: vi.fn() };
    expect(Object.keys(collectorsFor({ role: 'super_admin' }, collectors))).toEqual(['speaking', 'exam']);
    expect(Object.keys(collectorsFor({ role: 'editor' }, collectors))).toEqual(['speaking']);
    expect(Object.keys(collectorsFor({ role: 'super_admin', user: { agent: 'koda' } }, collectors))).toEqual(['speaking']);
  });
});

describe('a voucher’s code', () => {
  it('has no field, and is refused when pasted into another box', async () => {
    for (const fields of [{ code: CODE }, { codeAt: CODE }, { notes: `the code is ${CODE}` }, { covers: 'ABC123DEF456' }, { name: CODE }]) {
      const res = await create('vouchers', { ...VOUCHER, ...fields });
      expect(res.status).toBe(400);
      expect(JSON.stringify([res, store.audits, context.error.mock.calls])).not.toContain(CODE);
    }
    expect(store.docs.size).toBe(0);
  });

  it('is said to be somewhere: a mail folder, a portal or its page', async () => {
    for (const codeAt of ['Work mail, the Vouchers folder', 'https://portal.example.com/vouchers/2027-certification-1', 'Search the mail for AZ-700']) {
      expect((await create('vouchers', { ...VOUCHER, codeAt })).item).toMatchObject({ codeAt, used: false });
    }
  });
});

describe('saving', () => {
  it('stores an exam as it was written, with Central when no zone was named', async () => {
    const made = await create('exams', { ...EXAM, timeZone: '' });
    expect(made.item).toMatchObject({ ...EXAM, status: 'booked', voucherId: '', certificationId: '' });
    expect(store.docs.get(made.item.id)).toMatchObject({ docType: 'cert_exam', configScope: expect.any(String), createdAt: NOW.toISOString() });
  });

  it.each([
    ['exams', { ...EXAM, name: ' ' }, /name is needed/],
    ['exams', { ...EXAM, date: '' }, /date is needed/],
    ['exams', { ...EXAM, date: '2027-02-30' }, /real date/],
    ['exams', { ...EXAM, endTime: '08:00' }, /after the start/],
    ['exams', { ...EXAM, status: 'aced' }, /status must be/],
    ['exams', { ...EXAM, voucherId: 'cert_voucher_00000000-0000-4000-8000-00000000dead' }, /no longer there/],
    ['exams', { ...EXAM, surprise: 1 }, /does not know/],
    ['vouchers', { ...VOUCHER, used: 'yes' }, /true or false/],
    ['vouchers', { ...VOUCHER, codeAt: 'x '.repeat(200) }, /at most 300/],
    ['vouchers', { ...VOUCHER, codeAt: CODE }, /where to find it/],
    ['vouchers', null, /must be an object/],
  ])('refuses %s %j', async (type, fields, sentence) => {
    const res = await create(type, fields);
    expect(res.status).toBe(400);
    expect(res.error).toMatch(sentence);
    expect(res.error).not.toContain(CODE);
    expect(store.docs.size).toBe(0);
  });

  it('refuses a save or a delete made from an older version, and one that names no version', async () => {
    const { item } = await create('exams', EXAM);
    expect((await update('exams', item.id, { ...EXAM, place: 'A test center' }, item.etag)).status).toBe(200);
    expect((await update('exams', item.id, EXAM, item.etag)).status).toBe(409);
    expect((await update('exams', item.id, EXAM, undefined)).status).toBe(400);
    const remove = (etag) => handlers.remove(request({ type: 'exams', id: item.id }, { etag }), context);
    expect((await remove(item.etag)).status).toBe(409);
    expect((await remove(store.docs.get(item.id)._etag)).status).toBe(200);
    expect(store.docs.size).toBe(0);
  });

  it('never reaches another document of the same container', async () => {
    store.docs.set('attend_1', { id: 'attend_1', docType: 'other', _etag: '"9"' });
    for (const id of ['attend_1', 'cert_exam_1', '', '../x']) {
      expect((await update('exams', id, EXAM, '"9"')).status).toBe(404);
    }
    expect((await create('toString', EXAM)).status).toBe(404);
    const { item } = await create('vouchers', VOUCHER);
    expect((await update('exams', item.id, EXAM, item.etag)).status).toBe(404);
  });
});

describe('on the Calendar', () => {
  const window = { from: new Date('2027-02-01T00:00:00.000Z'), to: new Date('2027-03-01T00:00:00.000Z') };

  it('puts a timed exam at its hour, one with no time on the whole day, and a voucher on its last day', async () => {
    await create('vouchers', VOUCHER);
    const { item } = await create('exams', EXAM);
    await create('exams', { name: 'No time yet', date: '2027-02-20' });
    const items = await collectCertPlans({ store, ...window });
    expect(items.map(({ kind, title, start, end, allDay, status }) => [kind, title, start, end, allDay, status])).toEqual([
      ['exam', 'Example exam', '2027-02-11T15:00:00.000Z', '2027-02-11T17:00:00.000Z', false, 'booked'],
      ['exam', 'No time yet', '2027-02-20T00:00:00.000Z', null, true, 'booked'],
      ['voucher', 'Conference voucher runs out', '2027-02-28T00:00:00.000Z', null, true, 'deadline'],
    ]);
    expect(items[0].href).toBe(`/admin/certifications?tab=dates&plan=${item.id}`);
  });

  it('leaves out a used voucher, a cancelled exam and anything outside the window', async () => {
    await create('vouchers', { ...VOUCHER, used: true });
    await create('exams', { ...EXAM, status: 'cancelled' });
    await create('exams', { ...EXAM, date: '2027-04-01' });
    expect(await collectCertPlans({ store, ...window })).toEqual([]);
  });
});

/** Every file outside this folder that names the documents or imports it, with why. */
const ALLOWED = Object.freeze({
  'functions/cert-plans-http.js': 'registers the owner-only routes',
  'lib/calendar.js': 'runs the Calendar source for the owner only (OWNER_ONLY_SOURCES)',
  'lib/cert-tracker/carry-over.js': 'moves a booked exam into the owner-only tracker, and changes nothing here (#2436)',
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
