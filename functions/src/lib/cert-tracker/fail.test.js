/** **Record a fail** (#2436, T4a). Every value here is a placeholder. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCertTrackerHandlers } from './handlers.js';
import { memoryStore } from './memory-store.test-helper.js';

const NOW = new Date('2027-01-20T18:00:00Z');
const ID = 'cert_tracker_00000000-0000-4000-8000-0000000000aa';
const V1 = 'v_00000000-0000-4000-8000-0000000000b1';

let n;
let store;
let h;

const request = (body) => ({ params: { id: ID }, headers: new Headers(), text: async () => JSON.stringify(body), json: async () => body });
const context = () => ({ log: vi.fn(), error: vi.fn(), warn: vi.fn() });
const saved = () => store.docs.get(ID);
const parse = (res) => JSON.parse(res.body);
const press = (body = {}) => h.fail(request({ etag: saved()._etag, examDate: '2027-01-19', voucherId: V1, retakeFrom: '2027-02-02', ...body }), context());

beforeEach(() => {
  n = 0;
  store = memoryStore();
  store.docs.set(ID, {
    id: ID,
    kind: 'earn',
    name: 'Example Cloud Associate',
    vendor: 'Example Vendor',
    examCode: 'EX-100',
    status: 'scheduled',
    vouchers: [{ id: V1, label: 'Example', obtainedVia: 'voucher', source: { kind: 'mailbox', folder: 'Example' }, expires: '2027-03-01', status: 'live' }],
    dates: { courseAccessExpiry: '2027-04-01', examDate: '2027-01-20' },
    attempts: [],
    version: 1,
    changeLog: [],
    _etag: '"start"',
  });
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  h = createCertTrackerHandlers({ guard: { requireRole: vi.fn(async () => ({ user: { oid: 'owner-oid-1' } })) }, store, now: () => NOW, uuid });
});

describe('Record a fail', () => {
  it('adds the attempt with its first retake day, marks its voucher used and sets failed', async () => {
    const res = await press();
    expect(res.status).toBe(200);
    expect(saved()).toMatchObject({
      status: 'failed',
      attempts: [{ examDate: '2027-01-19', result: 'failed', retakeFrom: '2027-02-02', voucherId: V1 }],
      vouchers: [{ id: V1, status: 'used' }],
      // The day the exam was sat, not the day it was booked for.
      dates: { courseAccessExpiry: '2027-04-01', examDate: '2027-01-19' },
    });
    expect(store.certs.size).toBe(0);
    expect(store.audits).toHaveLength(1);
    expect(store.audits[0]).toMatchObject({ action: 'cert_tracker_failed', details: { fields: ['vouchers', 'dates', 'status', 'attempts'] } });
  });

  it('keeps the failed attempt when the retake is passed', async () => {
    await press({ voucherId: null, retakeFrom: '' });
    // The owner books the retake with an ordinary save.
    store.docs.set(ID, { ...saved(), status: 'scheduled' });
    const res = await h.pass(request({ etag: saved()._etag, examDate: '2027-01-20', voucherId: V1 }), context());
    expect(res.status).toBe(200);
    expect(saved().attempts.map(({ result, voucherId }) => [result, voucherId])).toEqual([['failed', null], ['passed', V1]]);
  });

  it.each([
    ['a retake day before the exam', { retakeFrom: '2027-01-01' }, 400, /first retake day/],
    ['an exam day after today', { examDate: '2027-01-21' }, 400, /cannot be after today/],
    ['a field it does not know', { status: 'passed' }, 400, /does not know/],
    ['a page that is behind', { etag: '"older"' }, 409, /changed somewhere else/],
  ])('refuses %s and writes nothing', async (_what, body, status, sentence) => {
    const res = await press(body);
    expect(res.status).toBe(status);
    expect(parse(res).error).toMatch(sentence);
    expect(saved()._etag).toBe('"start"');
  });

  it('refuses a second press, and a record that is not scheduled', async () => {
    await press();
    expect((await press()).status).toBe(409);
    expect(saved().attempts).toHaveLength(1);
    store.docs.set(ID, { ...saved(), status: 'studying' });
    expect((await press()).status).toBe(400);
  });

  it('refuses an eleventh attempt', async () => {
    store.docs.set(ID, { ...saved(), attempts: Array.from({ length: 10 }, (_, i) => ({ id: `a_${i}`, result: 'failed' })) });
    expect(parse(await press()).error).toMatch(/already holds 10 attempts/);
  });
});
