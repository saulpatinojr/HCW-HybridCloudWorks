/**
 * **Move it here** (#2436): an exam or a voucher goes from the old list into
 * the tracker with everything it has, once, and the old copy is not touched.
 * Placeholder data only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCertTrackerHandlers } from './handlers.js';
import { memoryStore } from './memory-store.test-helper.js';

const NOW = new Date('2027-01-10T15:00:00Z');
const planId = (n) => `cert_exam_00000000-0000-4000-8000-00000000000${n}`;
const plan = (over = {}) => ({
  id: planId(1),
  docType: 'cert_exam',
  certificationId: '',
  name: 'Example Cloud Associate',
  date: '2027-02-11',
  startTime: '09:00',
  endTime: '11:00',
  timeZone: 'America/New_York',
  place: 'Example Test Center',
  voucherId: '',
  status: 'booked',
  notes: 'Bring two forms of ID.',
  _etag: '"plan"',
  ...over,
});
const context = () => ({ log: vi.fn(), error: vi.fn(), warn: vi.fn() });
const request = (body) => ({
  params: {},
  query: new URLSearchParams(),
  headers: new Headers({ 'content-type': 'application/json' }),
  text: async () => JSON.stringify(body ?? {}),
  json: async () => body,
});
const parse = (res) => ({ status: res.status, ...JSON.parse(res.body) });

let store;
let h;
let n;
function start(plans) {
  n = 0;
  store = memoryStore({ plans });
  h = createCertTrackerHandlers({
    guard: { requireRole: vi.fn(async () => ({ user: { oid: 'owner' } })) },
    store,
    now: () => NOW,
    uuid: () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`,
  });
}
beforeEach(() => start([plan()]));

const create = async (fields = {}) => parse(await h.create(request({ fields: { name: 'Example Cloud Associate', ...fields } }), context())).item;
const waiting = async () => parse(await h.examsToMove(request(), context())).items;
const move = async (body) => parse(await h.moveExam(request({ planId: planId(1), ...body }), context()));
const into = ({ id, etag }) => move({ recordId: id, etag });

describe('the exams still to move', () => {
  it('are the booked ones, soonest first, with where each could go', async () => {
    start([plan({ id: planId(2), name: 'Later', date: '2027-03-01' }), plan(), plan({ id: planId(3), status: 'passed' }), plan({ id: planId(4), status: 'cancelled' })]);
    const same = await create();
    await create({ name: 'Another', dates: { examDate: '2027-06-01' } });
    const items = await waiting();
    expect(items.map(({ name }) => name)).toEqual(['Example Cloud Associate', 'Later']);
    expect(items[0]).toMatchObject({ startTime: '09:00', timeZone: 'America/New_York', place: 'Example Test Center', suggestedId: same.id });
    expect(items[0].records.map(({ id }) => id)).toEqual([same.id]);
    // The notes stay on the server: the box does not show them.
    expect(JSON.stringify(items)).not.toContain('forms of ID');
  });

  it('suggests none when two records are as likely', async () => {
    await create();
    await create();
    expect((await waiting())[0]).toMatchObject({ suggestedId: null });
  });
});

describe('moving one', () => {
  it('fills a record that has no exam yet, and leaves the Dates tab as it is', async () => {
    const record = await create({ status: 'studying', notes: 'Read chapter 4.' });
    const { status, item } = await into(record);
    expect(status).toBe(200);
    expect(item).toMatchObject({
      status: 'scheduled',
      dates: { examDate: '2027-02-11' },
      exam: { startTime: '09:00', endTime: '11:00', timeZone: 'America/New_York', place: 'Example Test Center', onOutlook: true, planId: planId(1) },
      notes: 'Read chapter 4.\n\nBring two forms of ID.',
    });
    expect(store.plans).toEqual([plan()]);
    expect(await waiting()).toEqual([]);
  });

  it('never writes over hours or a place already on the record', async () => {
    const record = await create({ dates: { examDate: '2027-02-11' }, exam: { startTime: '10:00', timeZone: 'America/Chicago', place: 'Online' } });
    const { item } = await into(record);
    expect(item.exam).toMatchObject({ startTime: '10:00', endTime: '', timeZone: 'America/Chicago', place: 'Online', planId: planId(1) });
  });

  it('books the retake of a failed exam with the new hours, not the old ones', async () => {
    const record = await create({ status: 'scheduled', dates: { examDate: '2027-01-05' }, exam: { startTime: '15:00', place: 'The old place' } });
    const failed = parse(await h.fail({ ...request({ etag: record.etag, examDate: '2027-01-05' }), params: { id: record.id } }, context())).item;
    const { item } = await into(failed);
    expect(item).toMatchObject({ status: 'scheduled', dates: { examDate: '2027-02-11' }, exam: { startTime: '09:00', place: 'Example Test Center' } });
    expect(item.attempts).toHaveLength(1);
  });

  it('takes a second exam for the retake when the first was moved too, and offers neither again', async () => {
    start([plan({ date: '2027-01-05' }), plan({ id: planId(2) })]);
    const first = (await move()).item;
    const failed = parse(await h.fail({ ...request({ etag: first.etag, examDate: '2027-01-05' }), params: { id: first.id } }, context())).item;
    expect(await waiting()).toMatchObject([{ id: planId(2), suggestedId: failed.id }]);
    const { status, item } = await move({ planId: planId(2), recordId: failed.id, etag: failed.etag });
    expect(status).toBe(200);
    expect(item.exam).toMatchObject({ planId: planId(2), earlierPlanIds: [planId(1)] });
    expect(await waiting()).toEqual([]);
    expect(await move()).toMatchObject({ status: 409, code: 'ALREADY_MOVED' });
  });

  it('fills in a missing end when the start is the same', async () => {
    const record = await create({ dates: { examDate: '2027-02-11' }, exam: { startTime: '09:00', timeZone: 'America/New_York' } });
    expect((await into(record)).item.exam).toMatchObject({ startTime: '09:00', endTime: '11:00' });
  });

  it('leaves out notes shaped like a voucher code, names them, and says when a voucher is moved on its own', async () => {
    start([plan({ notes: 'https://example.com/redeem/AB12CD34EF56', voucherId: 'cert_voucher_00000000-0000-4000-8000-000000000001' })]);
    const record = await create();
    const listed = await waiting();
    expect(listed).toMatchObject([{ hasVoucher: true, leftOut: ['notes'] }]);
    const { status, item } = await into(record);
    expect(status).toBe(200);
    expect(item.notes).toBe('Left out from the Dates tab, because it looked like a voucher code: notes.');
    expect(JSON.stringify([listed, item, store.audits])).not.toContain('AB12CD34EF56');
  });

  it('keeps notes and a place with an ordinary link', async () => {
    const notes = 'Bring two IDs. Rules: https://example.com/rules?lang=en';
    const place = 'https://example.com/meet?room=2#door';
    start([plan({ notes, place })]);
    expect(await waiting()).toMatchObject([{ leftOut: [], place }]);
    expect((await move()).item).toMatchObject({ notes, exam: { place } });
  });

  it('gives an exam whose name is shaped like a code a plain name, and says so', async () => {
    start([plan({ name: 'AB12CD34EF56', notes: '' })]);
    const listed = await waiting();
    expect(listed).toMatchObject([{ name: 'Exam from the Dates tab', leftOut: ['name'] }]);
    const { status, item } = await move();
    expect(status).toBe(200);
    expect(item).toMatchObject({ name: 'Exam from the Dates tab', notes: 'Left out from the Dates tab, because it looked like a voucher code: name.' });
    expect(JSON.stringify([listed, item, store.audits])).not.toContain('AB12CD34EF56');
  });

  it('makes a new record when none is picked: earning it, or renewing the one it names', async () => {
    const { item } = await move();
    expect(item).toMatchObject({ kind: 'earn', name: 'Example Cloud Associate', status: 'scheduled', notes: 'Bring two forms of ID.', exam: { startTime: '09:00', planId: planId(1) } });
    start([plan({ certificationId: 'cert-example', startTime: '', endTime: '', timeZone: '' })]);
    expect((await move()).item).toMatchObject({ kind: 'renewal', certificationId: 'cert-example', exam: { startTime: '', place: 'Example Test Center' } });
  });

  it('happens once: a second press is refused and makes nothing', async () => {
    await move();
    expect(await move()).toMatchObject({ status: 409, code: 'ALREADY_MOVED' });
    expect(store.docs.size).toBe(1);
  });

  it('refuses a record with another exam day, one changed meanwhile, and an exam that is gone or over', async () => {
    const other = await create({ dates: { examDate: '2027-06-01' } });
    expect(await into(other)).toMatchObject({ status: 400, code: 'INVALID' });
    const record = await create();
    expect(await into({ ...record, etag: '"old"' })).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(await move({ planId: planId(9) })).toMatchObject({ status: 404 });
    expect(await move({ planId: 'admin_config' })).toMatchObject({ status: 404 });
    start([plan({ status: 'passed' })]);
    expect(await move()).toMatchObject({ status: 404 });
  });

  it('audits field names only', async () => {
    await into(await create());
    expect([...store.audits.at(-1).details.fields].sort()).toEqual(['dates', 'exam', 'notes', 'status']);
    expect(JSON.stringify(store.audits)).not.toMatch(/Test Center|forms of ID/);
  });
});

describe('a voucher', () => {
  const voucherId = (k) => `cert_voucher_00000000-0000-4000-8000-00000000000${k}`;
  const voucher = (over = {}) => ({
    id: voucherId(1),
    docType: 'cert_voucher',
    certificationId: '',
    name: 'Conference voucher',
    covers: 'The full price',
    expiresOn: '2027-02-28',
    used: false,
    notes: 'One exam only.',
    codeAt: 'Work mail, the Vouchers folder',
    ...over,
  });
  // Made up, and shaped like a code: it must be nowhere but in the old document.
  const CODE = 'ABCD1234EFGH';
  const listed = async () => parse(await h.examsToMove(request(), context())).vouchers;
  const moveV = (body = {}) => move({ planId: voucherId(1), ...body });
  const intoV = ({ id, etag }, k = 1) => moveV({ planId: voucherId(k), recordId: id, etag });

  it('is listed with where it could go, used and run-out ones too, and without its notes', async () => {
    start([voucher(), voucher({ id: voucherId(2), name: 'Old one', expiresOn: '2026-05-01' }), voucher({ id: voucherId(3), name: 'Spent', expiresOn: '', used: true })]);
    const record = await create();
    const all = await listed();
    expect(all.map(({ name, used }) => [name, used])).toEqual([['Old one', false], ['Conference voucher', false], ['Spent', true]]);
    expect(all[1]).toMatchObject({ covers: 'The full price', expiresOn: '2027-02-28', leftOut: [], suggestedId: null, records: [{ id: record.id }] });
    expect(JSON.stringify(all)).not.toMatch(/One exam only|Vouchers folder/);
  });

  it('goes into the record picked, once, and the old list stays as it is', async () => {
    start([voucher()]);
    const record = await create({ notes: 'Read chapter 4.' });
    const { status, item } = await intoV(record);
    expect(status).toBe(200);
    expect(item.vouchers).toMatchObject([
      { label: 'Conference voucher', obtainedVia: 'voucher', source: { hint: 'Work mail, the Vouchers folder' }, expires: '2027-02-28', status: 'live' },
    ]);
    expect(item.notes).toBe('Read chapter 4.\n\nFrom the Dates tab, Conference voucher:\nWhat it pays for: The full price\nOne exam only.');
    expect(item).not.toHaveProperty('voucherPlanIds');
    expect(item).not.toHaveProperty('carriedVoucherIds');
    expect(store.plans).toEqual([voucher()]);
    expect(await listed()).toEqual([]);
    // A second press, into the record or a new one, changes nothing.
    expect(await intoV(item)).toMatchObject({ status: 409, code: 'ALREADY_MOVED' });
    expect(await moveV()).toMatchObject({ status: 409, code: 'ALREADY_MOVED' });
    expect(store.docs.size).toBe(1);
    expect(store.docs.get(record.id).vouchers).toHaveLength(1);
  });

  it('makes one new record when none is picked, however often it is pressed', async () => {
    start([voucher({ certificationId: 'cert-example' })]);
    const both = await Promise.all([moveV(), moveV()]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(store.docs.size).toBe(1);
    expect(both.find(({ status }) => status === 200).item).toMatchObject({ kind: 'renewal', certificationId: 'cert-example', name: 'Conference voucher', vouchers: [{ expires: '2027-02-28' }] });
  });

  it('can be carried on after a run that stopped half-way: what was moved is not offered, the rest is', async () => {
    start([voucher(), voucher({ id: voucherId(2), name: 'Retake voucher', expiresOn: '2027-03-31' })]);
    const record = await create();
    const { item } = await intoV(record);
    // The second press used the record as it was before the first: refused, and nothing is written.
    expect(await intoV(record, 2)).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(await listed()).toMatchObject([{ id: voucherId(2) }]);
    expect((await intoV(item, 2)).item.vouchers.map(({ label }) => label)).toEqual(['Conference voucher', 'Retake voucher']);
    expect(await listed()).toEqual([]);
  });

  it('never carries text shaped like a code, and says which box it was in without showing it', async () => {
    start([voucher({ codeAt: CODE, notes: `use ${CODE}` })]);
    const before = await listed();
    expect(before[0].leftOut).toEqual(['where its code is', 'notes']);
    const { status, item } = await intoV(await create());
    expect(status).toBe(200);
    expect(item.vouchers[0].source.hint ?? '').toBe('');
    expect(item.notes).toContain('Left out, because it looked like a voucher code: where its code is, notes.');
    expect(JSON.stringify([before, item, [...store.docs.values()], store.audits])).not.toContain(CODE);
    // The old document still has it, so the owner can look.
    expect(store.plans[0].codeAt).toBe(CODE);
  });

  it('is linked, not added again, when the record has it by name and last day', async () => {
    start([voucher(), voucher({ id: voucherId(2), expiresOn: '2027-06-30' })]);
    const mine = { label: 'conference voucher', obtainedVia: 'voucher', source: { kind: 'other', hint: 'My portal' }, expires: '2027-02-28', status: 'live' };
    const record = await create({ vouchers: [mine] });
    expect((await listed())[0].suggestedId).toBe(record.id);
    const { item } = await intoV(record);
    expect(item.vouchers).toMatchObject([{ label: 'conference voucher', source: { hint: 'My portal' } }]);
    expect(item.vouchers).toHaveLength(1);
    expect(item.notes).toContain('Where its code is: Work mail, the Vouchers folder');
    // Another day is another voucher, whatever it is called.
    expect((await intoV(item, 2)).item.vouchers).toHaveLength(2);
  });

  it.each([
    ['a used one and a live one', true, ['used', 'live']],
    ['two live ones', false, ['live', 'live']],
  ])('is never lost to its twin: %s with one name and last day', async (_what, used, statuses) => {
    start([voucher({ used }), voucher({ id: voucherId(2) })]);
    const { item } = await intoV(await create());
    const both = (await intoV(item, 2)).item;
    expect(both.vouchers.map(({ status }) => status)).toEqual(statuses);
    expect(await listed()).toEqual([]);
  });

  it('joins the one typed by hand once only, and never a live one to a used one', async () => {
    start([voucher(), voucher({ id: voucherId(2) })]);
    const typed = (status) => ({ label: 'Conference voucher', obtainedVia: 'voucher', source: { kind: 'other' }, expires: '2027-02-28', status });
    const first = (await intoV(await create({ vouchers: [typed('live')] }))).item;
    expect(first.vouchers).toHaveLength(1);
    expect((await intoV(first, 2)).item.vouchers).toHaveLength(2);
    start([voucher()]);
    const beside = (await intoV(await create({ vouchers: [typed('used')] }))).item;
    expect(beside.vouchers.map(({ status }) => status)).toEqual(['used', 'live']);
  });

  it('keeps ordinary links in what it pays for and its notes', async () => {
    const link = 'See https://example.com/rules?lang=en';
    start([voucher({ covers: link, notes: link })]);
    expect((await listed())[0].leftOut).toEqual([]);
    expect((await moveV()).item.notes).toContain(`What it pays for: ${link}\n${link}`);
  });

  it('is suggested for the record that took over the exam it pays for', async () => {
    start([plan({ voucherId: voucherId(1) }), voucher()]);
    await create({ name: 'Another' });
    const { item } = await move();
    expect(await listed()).toMatchObject([{ suggestedId: item.id }]);
    expect((await intoV(item)).status).toBe(200);
  });

  it('comes over as used, as run out, or with a day to look again when it has no last day', async () => {
    start([voucher({ used: true }), voucher({ id: voucherId(2), expiresOn: '2026-05-01' }), voucher({ id: voucherId(3), expiresOn: '' })]);
    const moved = async (k) => (await moveV({ planId: voucherId(k) })).item.vouchers[0];
    expect(await moved(1)).toMatchObject({ status: 'used' });
    expect(await moved(2)).toMatchObject({ status: 'expired', expires: '2026-05-01' });
    expect(await moved(3)).toMatchObject({ status: 'live', expires: null, portalCheckDate: '2027-01-24' });
  });

  it('is not offered again once the owner takes it off the record', async () => {
    start([voucher()]);
    const { item } = await intoV(await create());
    const { name, kind, status, notes, dates } = item;
    const saved = parse(await h.update({ ...request({ etag: item.etag, fields: { name, kind, status, notes, dates, vouchers: [] } }), params: { id: item.id } }, context()));
    expect(saved).toMatchObject({ status: 200, item: { vouchers: [] } });
    expect(await listed()).toEqual([]);
  });

  it('is refused by a full record, by a finished one, and when it is gone', async () => {
    start([voucher()]);
    const full = await create({ vouchers: Array.from({ length: 20 }, (_, i) => ({ label: `Number ${i}`, obtainedVia: 'voucher', source: { kind: 'other' }, expires: '2027-02-28', status: 'live' })) });
    expect((await listed())[0].records).toEqual([]);
    expect(await intoV(full)).toMatchObject({ status: 400, code: 'INVALID' });
    store.docs.set(full.id, { ...store.docs.get(full.id), vouchers: [], status: 'passed' });
    expect(await intoV(full)).toMatchObject({ status: 400, code: 'INVALID' });
    expect(await moveV({ planId: voucherId(9) })).toMatchObject({ status: 404 });
  });

  it('audits field names only', async () => {
    start([voucher()]);
    await intoV(await create());
    expect([...store.audits.at(-1).details.fields].sort()).toEqual(['carriedVoucherIds', 'notes', 'voucherPlanIds', 'vouchers']);
    expect(JSON.stringify(store.audits)).not.toMatch(/Conference|Vouchers folder/);
  });
});
