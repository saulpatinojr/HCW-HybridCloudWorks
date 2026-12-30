/**
 * **Mark as passed** (#2436, T4a): the attempt, the hidden Certifications
 * entry, the renewal record, and that a second press changes nothing.
 * Every value here is a placeholder.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCertTrackerHandlers } from './handlers.js';
import { memoryStore } from './memory-store.test-helper.js';
import { fixedUuid, matchingCertifications } from './pass-certification.js';

const NOW = new Date('2027-01-20T18:00:00Z');
const EXAM = '2027-01-20';
const ID = 'cert_tracker_00000000-0000-4000-8000-0000000000aa';
const V1 = 'v_00000000-0000-4000-8000-0000000000b1';
const V2 = 'v_00000000-0000-4000-8000-0000000000b2';

const voucher = (id, over = {}) => ({ id, label: 'Example', obtainedVia: 'voucher', source: { kind: 'mailbox', folder: 'Example' }, expires: '2027-03-01', status: 'live', ...over });

const RECORD = Object.freeze({
  id: ID,
  kind: 'earn',
  name: 'Example Cloud Associate',
  vendor: 'Example Vendor',
  examCode: 'EX-100',
  status: 'scheduled',
  vouchers: [voucher(V1), voucher(V2)],
  dates: { courseAccessExpiry: null, examDate: EXAM },
  attempts: [],
  transition: null,
  certificationId: null,
  previousId: null,
  version: 3,
  changeLog: [],
});

const context = () => ({ log: vi.fn(), error: vi.fn(), warn: vi.fn() });
const parse = (res) => JSON.parse(res.body);

let n;
let store;
let h;

/** A store holding one tracker record and the given Certifications entries. */
function setup(record = {}, certifications = []) {
  n = 0;
  store = memoryStore({ certifications });
  store.docs.set(ID, { ...structuredClone(RECORD), ...record, _etag: '"start"' });
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'owner-oid-1' } })) };
  h = createCertTrackerHandlers({ guard, store, now: () => NOW, uuid });
}

const press = (body = {}, ctx = context()) => {
  const sent = { etag: store.docs.get(ID)._etag, examDate: EXAM, voucherId: V1, ...body };
  return h.pass({ params: { id: ID }, headers: new Headers(), text: async () => JSON.stringify(sent), json: async () => sent }, ctx);
};
const saved = () => store.docs.get(ID);
const certs = () => [...store.certs.values()];
const renewals = () => [...store.docs.values()].filter((doc) => doc.kind === 'renewal' && doc.id !== ID);

beforeEach(() => setup());

describe('the record', () => {
  it('gets the attempt, its voucher marked used, and passed; the other voucher and earlier attempts stay', async () => {
    const earlier = { id: 'a_1', examDate: '2026-11-01', result: 'failed', retakeFrom: '2026-11-15', voucherId: null };
    setup({ attempts: [earlier] });
    const res = await press();
    expect(res.status).toBe(200);
    const doc = saved();
    expect(doc.status).toBe('passed');
    expect(doc.attempts).toHaveLength(2);
    expect(doc.attempts[0]).toEqual(earlier);
    expect(doc.attempts[1]).toMatchObject({ examDate: EXAM, result: 'passed', voucherId: V1, retakeFrom: null });
    expect(doc.vouchers.map(({ status }) => status)).toEqual(['used', 'live']);
    expect(doc.transition).toMatchObject({ passedAt: NOW.toISOString(), certificationAction: 'created', renewalId: null, notionSuggestedAt: null });
    expect(parse(res).item).toMatchObject({ status: 'passed', certification: { display: false } });
  });

  it('stamps the Notion and Ambassador offers only when the record has them', async () => {
    setup({ notionUrl: 'https://www.notion.so/example', ambassadorProgramId: 'program-example' });
    await press();
    expect(saved().transition).toMatchObject({ notionSuggestedAt: NOW.toISOString(), ambassadorOfferedAt: NOW.toISOString() });
  });

  it.each([
    ['holding', {}],
    ['studying', {}],
    ['failed', {}],
  ])('refuses a record that is %s, and writes nothing', async (status) => {
    setup({ status });
    const res = await press();
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(/scheduled record only/);
    expect(certs()).toEqual([]);
    expect(saved()._etag).toBe('"start"');
  });

  it.each([
    ['an exam day after today', { examDate: '2027-01-21' }, /cannot be after today/],
    ['no exam day', { examDate: '' }, /Exam day is required/],
    ['a voucher that is not on the record', { voucherId: 'v_other' }, /not on this record/],
    ['a renewal day on the exam day', { renewalDate: EXAM }, /must be after the exam day/],
    ['an expiry before the exam day', { expDate: '2027-01-01' }, /on or after the exam day/],
    ['a request to display it', { display: true }, /does not know/],
  ])('refuses %s, before anything is written', async (_what, body, sentence) => {
    const res = await press(body);
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(sentence);
    expect(certs()).toEqual([]);
    expect(saved()._etag).toBe('"start"');
  });
});

describe('the Certifications entry', () => {
  it('is created hidden, from the record, when none matches', async () => {
    await press({ expDate: '2028-01-20', renewalDate: '2027-07-20' });
    expect(certs()).toHaveLength(1);
    expect(certs()[0]).toMatchObject({
      name: 'Example Cloud Associate',
      issuer: 'Example Vendor',
      code: 'EX-100',
      issueDate: EXAM,
      expDate: '2028-01-20',
      renewalDate: '2027-07-20',
      certState: true,
      display: false,
    });
    expect(saved().certificationId).toBe(certs()[0].id);
    expect(store.audits.map(({ action }) => action)).toContain('certification_created');
  });

  it.each([
    ['a list-shaped issuer and `Code`', { issuer: ['Example Vendor'], Code: ' ex-100 ' }],
    ['the same names in other capitals', { issuer: 'EXAMPLE VENDOR', code: 'ex-100' }],
  ])('updates the one that matches with %s, and leaves whether it is displayed alone', async (_what, fields) => {
    for (const display of [true, false, undefined]) {
      setup({}, [{ id: 'cert-example', name: 'Example Cloud Associate', ...fields, ...(display === undefined ? {} : { display }) }]);
      await press();
      expect(certs()).toHaveLength(1);
      expect(certs()[0].issueDate).toBe(EXAM);
      expect(certs()[0].display).toBe(display);
      expect(store.patchDoc.mock.calls[0][2]).not.toHaveProperty('display');
      expect(saved()).toMatchObject({ certificationId: 'cert-example', transition: { certificationAction: 'updated' } });
    }
  });

  it('does not match another vendor’s exam, or anything when the record has no code or no vendor', async () => {
    const other = [{ id: 'cert-other', name: 'Example', issuer: 'Another Vendor', code: 'EX-100' }];
    setup({}, other);
    expect(await matchingCertifications(store, RECORD)).toEqual([]);
    expect(await matchingCertifications(store, { ...RECORD, examCode: '' })).toEqual([]);
    expect(await matchingCertifications(store, { ...RECORD, vendor: '' })).toEqual([]);
  });

  it('asks which one when two match, writing nothing, and takes the owner’s pick', async () => {
    const twin = (id) => ({ id, name: `Example ${id}`, issuer: 'Example Vendor', code: 'EX-100', display: false });
    setup({}, [twin('cert-1'), twin('cert-2')]);
    const res = await press();
    expect(res.status).toBe(409);
    expect(parse(res)).toMatchObject({ code: 'CHOOSE_CERTIFICATION', certifications: [{ id: 'cert-1' }, { id: 'cert-2' }] });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(saved()._etag).toBe('"start"');

    expect((await press({ certificationId: 'cert-3' })).status).toBe(400);
    expect((await press({ certificationId: 'cert-2' })).status).toBe(200);
    expect(certs()).toHaveLength(2);
    expect(store.certs.get('cert-1').issueDate).toBeUndefined();
    expect(saved().certificationId).toBe('cert-2');
  });

  it('is left alone when its box is unticked', async () => {
    const res = await press({ saveCertification: false, renewalDate: '2027-07-20' });
    expect(res.status).toBe(200);
    expect(certs()).toEqual([]);
    expect(renewals()).toEqual([]);
    expect(saved()).toMatchObject({ status: 'passed', certificationId: null, transition: { certificationAction: 'skipped' } });
  });

  it('on a renewal is the one it is linked to: its days move, and Display stays', async () => {
    const linked = { id: 'cert-example', name: 'Example', issuer: 'Example Vendor', code: 'EX-100', issueDate: '2026-02-01', expDate: '2027-02-01', renewalDate: '2027-01-31', display: true };
    setup({ kind: 'renewal', certificationId: 'cert-example' }, [linked, { ...linked, id: 'cert-twin' }]);
    await press({ expDate: '2028-02-01', renewalDate: '2028-01-31' });
    expect(store.certs.get('cert-example')).toMatchObject({ issueDate: EXAM, expDate: '2028-02-01', renewalDate: '2028-01-31', display: true });
    expect(store.certs.get('cert-twin')).toEqual({ ...linked, id: 'cert-twin' });
  });

  it('that ran out before the exam day needs its new expiry day', async () => {
    setup({}, [{ id: 'cert-example', name: 'Example', issuer: 'Example Vendor', code: 'EX-100', issueDate: '2025-01-01', expDate: '2026-12-31' }]);
    const res = await press();
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(/new expiry day/);
    expect((await press({ expDate: '2028-01-01' })).status).toBe(200);
  });

  it('is never displayed by a pass, whatever the pass sends', async () => {
    for (const body of [{}, { renewalDate: '2027-07-20' }, { expDate: '2028-01-20', startRenewal: false }]) {
      setup();
      await press(body);
      expect(certs().every(({ display }) => display === false)).toBe(true);
      expect(JSON.stringify(store.upsertDoc.mock.calls.map(([, doc]) => doc))).not.toContain('"display":true');
    }
  });
});

describe('the renewal record', () => {
  it('starts once the entry has a renewal day: a record of its own, linked both ways, with no vouchers', async () => {
    await press({ renewalDate: '2027-07-20' });
    expect(renewals()).toHaveLength(1);
    const [renewal] = renewals();
    expect(renewal).toMatchObject({
      id: `cert_tracker_${fixedUuid('renewal', ID)}`,
      name: 'Example Cloud Associate',
      vendor: 'Example Vendor',
      examCode: 'EX-100',
      status: 'holding',
      vouchers: [],
      previousId: ID,
      certificationId: saved().certificationId,
    });
    expect(saved()).toMatchObject({ status: 'passed', transition: { renewalId: renewal.id } });
  });

  it('does not start for the day an early renewal has just renewed, and starts for a new one', async () => {
    const linked = { id: 'cert-example', name: 'Example', issuer: 'Example Vendor', code: 'EX-100', renewalDate: '2027-01-31' };
    const renewal = { kind: 'renewal', certificationId: 'cert-example' };
    const started = () => [...store.docs.values()].filter((doc) => doc.previousId === ID);
    setup(renewal, [linked]);
    expect((await press({})).status).toBe(200);
    expect(started()).toEqual([]);
    expect(saved().transition.renewalId).toBeNull();
    setup(renewal, [linked]);
    expect((await press({ renewalDate: '2028-01-31' })).status).toBe(200);
    expect(started()).toHaveLength(1);
  });

  it('starts from the renewal day the entry already has', async () => {
    setup({}, [{ id: 'cert-example', name: 'Example', issuer: 'Example Vendor', code: 'EX-100', renewalDate: '2027-08-01T00:00:00.000Z' }]);
    await press();
    expect(renewals()).toHaveLength(1);
  });

  it.each([
    ['its box is unticked', { startRenewal: false, renewalDate: '2027-07-20' }, []],
    ['no renewal day is known', {}, []],
    ['the only renewal day is the one just renewed', {}, [{ id: 'c', name: 'Example', issuer: 'Example Vendor', code: 'EX-100', renewalDate: '2027-01-15' }]],
  ])('does not start when %s', async (_what, body, certifications) => {
    setup({}, certifications);
    await press(body);
    expect(renewals()).toEqual([]);
    expect(saved().transition.renewalId).toBeNull();
  });
});

describe('pressing twice', () => {
  it('is refused on a record already passed, and changes nothing', async () => {
    await press({ renewalDate: '2027-07-20' });
    const before = structuredClone([saved(), certs(), renewals()]);
    const res = await press({ etag: '"start"', renewalDate: '2027-07-20' });
    expect(res.status).toBe(409);
    expect(parse(res)).toMatchObject({ code: 'ALREADY_RECORDED' });
    expect([saved(), certs(), renewals()]).toEqual(before);
  });

  it('is refused on a page that is behind, before anything is written', async () => {
    const res = await press({ etag: '"older"' });
    expect(res.status).toBe(409);
    expect(parse(res).code).toBe('CONFLICT');
    expect(certs()).toEqual([]);
  });

  it('after a lost race finds the entry and the renewal record of the first try', async () => {
    // No exam code, so only the fixed id can find the entry again.
    setup({ examCode: '' });
    store.raceNext = 1;
    const lost = await press({ renewalDate: '2027-07-20' });
    expect(lost.status).toBe(409);
    expect(parse(lost).error).toMatch(/not marked as passed yet/);
    expect(saved().status).toBe('scheduled');

    expect((await press({ renewalDate: '2027-07-20' })).status).toBe(200);
    expect(certs()).toHaveLength(1);
    expect(renewals()).toHaveLength(1);
    expect(saved().status).toBe('passed');
  });
});

it('puts no name, day or note in the tracker’s own audit rows or a log line', async () => {
  const ctx = context();
  await press({ renewalDate: '2027-07-20' }, ctx);
  const own = store.audits.filter(({ resource }) => resource.startsWith('cert_tracker:'));
  expect(own.map(({ action }) => action)).toEqual(['cert_tracker_created', 'cert_tracker_passed']);
  const written = JSON.stringify([own.map(({ details, before, after }) => ({ details, before, after })), ctx.log.mock.calls, ctx.warn.mock.calls, ctx.error.mock.calls]);
  for (const value of ['Example', EXAM, '2027-07-20', 'EX-100']) expect(written).not.toContain(value);
});
