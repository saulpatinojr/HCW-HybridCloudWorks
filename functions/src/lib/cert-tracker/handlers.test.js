/**
 * The Cert Tracker routes (#2436, T2c and T2d): every route asks for the
 * owner's role, answers private and no-store, and audits field names only.
 * Every value here is a placeholder.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS, createCertTrackerHandlers } from './handlers.js';
import { LIMITS, TRACKER_ROLE } from './lists.js';
import { memoryStore } from './memory-store.test-helper.js';
import { matchPolicy } from '../agent-content/admin-access.js';

const USER = { oid: 'owner-oid-1', sub: 'owner-sub-1' };
// 15:00 UTC on 29 December 2026 is the 29th in the owner's time zone.
const NOW = new Date('2026-12-29T15:00:00Z');
const TODAY = '2026-12-29';

const SENTINELS = Object.freeze({
  folder: 'Certs/FOLDER-SENTINEL',
  hint: 'search HINT-SENTINEL',
  notes: 'NOTES-SENTINEL',
  spark: 'SPARK-SENTINEL routing recap',
});

const VOUCHER = Object.freeze({
  label: 'first attempt',
  obtainedVia: 'voucher',
  source: { kind: 'mailbox', mailbox: 'work', folder: SENTINELS.folder, hint: SENTINELS.hint },
  bookingDeadline: '2027-01-10',
  expires: '2027-02-01',
  status: 'live',
});

const FIELDS = Object.freeze({
  kind: 'earn',
  name: 'Example Cloud Associate',
  vendor: 'Example Vendor',
  examCode: 'EX-100',
  status: 'holding',
  vouchers: [VOUCHER],
  notes: SENTINELS.notes,
});

const allow = () => ({ requireRole: vi.fn(async () => ({ user: USER })) });
const deny = () => ({
  requireRole: vi.fn(async () => ({ error: { status: 403, headers: {}, body: '{"error":"Forbidden"}' } })),
});
const context = () => ({ log: vi.fn(), error: vi.fn(), warn: vi.fn() });

const req = ({ params = {}, body, query = {} } = {}) => ({
  params,
  query: new URLSearchParams(query),
  headers: new Headers({ 'content-type': 'application/json' }),
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
  json: async () => body,
});

const parse = (res) => JSON.parse(res.body);

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

let store;
let h;
beforeEach(() => {
  n = 0;
  store = memoryStore({
    certifications: [{ id: 'cert-example', name: 'Example Cloud Associate', issuer: 'Example Vendor', renewalDate: '2027-02-10', display: false }],
  });
  h = createCertTrackerHandlers({ guard: allow(), store, now: () => NOW, uuid });
});

async function created(fields = FIELDS) {
  const res = await h.create(req({ body: { fields } }), context());
  expect(res.status).toBe(201);
  return parse(res).item;
}

describe('every route', () => {
  const ID = 'cert_tracker_00000000-0000-4000-8000-000000000001';
  const VOUCHER_ID = 'v_00000000-0000-4000-8000-000000000002';
  const SPARK_ID = 's_00000000-0000-4000-8000-000000000003';
  const routes = [
    ['list', {}],
    ['deadlines', {}],
    ['get', { params: { id: ID } }],
    ['create', { body: { fields: FIELDS } }],
    ['update', { params: { id: ID }, body: { fields: FIELDS, etag: '"x"' } }],
    ['remove', { params: { id: ID }, body: { etag: '"x"' } }],
    ['addSpark', { params: { id: ID }, body: { spark: { text: 'Example' } } }],
    ['removeSpark', { params: { id: ID, sparkId: SPARK_ID } }],
    ['keepSparkNote', { params: { id: ID, sparkId: SPARK_ID }, body: { brainNoteRef: 'note-example' } }],
    ['portalChecked', { params: { id: ID, voucherId: VOUCHER_ID }, body: {} }],
    ['pass', { params: { id: ID }, body: { etag: '"x"', examDate: TODAY } }],
    ['fail', { params: { id: ID }, body: { etag: '"x"', examDate: TODAY } }],
  ];

  it.each(routes)('%s refuses below super_admin, reads and writes nothing, and says no-store', async (name, shape) => {
    const guard = deny();
    const denied = createCertTrackerHandlers({ guard, store, now: () => NOW, uuid });
    const res = await denied[name](req(shape), context());
    expect(res.status).toBe(403);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'super_admin');
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.queryDocsPage).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('gives no agent key a way in: no agent policy row matches any tracker route', () => {
    for (const [name, shape] of routes) {
      const path = ['cms/cert-tracker', shape.params?.id, shape.params?.sparkId ? `sparks/${shape.params.sparkId}` : null,
        shape.params?.voucherId ? `vouchers/${shape.params.voucherId}/checked` : null, ['deadlines', 'pass', 'fail'].includes(name) ? name : null]
        .filter(Boolean)
        .join('/');
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) expect(matchPolicy(method, path), `${method} ${path}`).toBeNull();
    }
  });

  it('asks for the owner role, the one the design names', () => {
    expect(TRACKER_ROLE).toBe('super_admin');
  });

  it.each(routes)('%s says private, no-store on an answer that is not a refusal', async (name, shape) => {
    const res = await h[name](req(shape), context());
    expect(res.headers['Cache-Control']).toBe('private, no-store');
  });

  it('answers 503 NOT_PROVISIONED while the container does not exist', async () => {
    store.queryDocsPage.mockRejectedValueOnce(Object.assign(new Error('Resource Not Found'), { code: 404 }));
    const res = await h.list(req(), context());
    expect(res.status).toBe(503);
    expect(parse(res).code).toBe('NOT_PROVISIONED');
  });
});

describe('create, read, save and delete', () => {
  it('creates a record at version 1 with a server id, and audits field names only', async () => {
    const item = await created();
    expect(item.id).toMatch(/^cert_tracker_[0-9a-f-]{36}$/);
    expect(item.version).toBe(1);
    expect(item.vouchers[0].id).toMatch(/^v_/);
    expect(item.attempts).toEqual([]);
    expect(store.audits.at(-1)).toMatchObject({ action: AUDIT_ACTIONS.created });
  });

  it('reads one record with the live Certifications block when linked', async () => {
    const item = await created({ ...FIELDS, kind: 'renewal', certificationId: 'cert-example' });
    const res = await h.get(req({ params: { id: item.id } }), context());
    expect(parse(res).item.certification).toMatchObject({ id: 'cert-example', renewalDate: '2027-02-10', display: false });
    expect(store.docs.get(item.id).certification).toBeUndefined();
  });

  it('answers 404 for an id it did not make, without reading', async () => {
    const res = await h.get(req({ params: { id: 'something-else' } }), context());
    expect(res.status).toBe(404);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('saves under the version stamp, adds a version and a change-log line of names', async () => {
    const item = await created();
    const res = await h.update(
      req({ params: { id: item.id }, body: { etag: item.etag, fields: { ...FIELDS, status: 'studying', vouchers: item.vouchers } } }),
      context()
    );
    expect(res.status).toBe(200);
    const saved = parse(res).item;
    expect(saved.version).toBe(2);
    expect(saved.changeLog.at(-1).fields).toEqual(['status']);
    expect(store.audits.at(-1).details.fields).toEqual(['status']);
  });

  it('refuses a stale save with 409 and writes nothing', async () => {
    const item = await created();
    await h.update(req({ params: { id: item.id }, body: { etag: item.etag, fields: { ...FIELDS, status: 'studying', vouchers: item.vouchers } } }), context());
    const writes = store.replaceDocIfMatch.mock.calls.length;
    const res = await h.update(req({ params: { id: item.id }, body: { etag: item.etag, fields: { ...FIELDS, vouchers: item.vouchers } } }), context());
    expect(res.status).toBe(409);
    expect(parse(res).code).toBe('CONFLICT');
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(writes);
  });

  it('writes nothing when a save changes nothing', async () => {
    const item = await created();
    const res = await h.update(req({ params: { id: item.id }, body: { etag: item.etag, fields: { ...FIELDS, vouchers: item.vouchers } } }), context());
    expect(parse(res).unchanged).toBe(true);
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it.each([
    ['passed', /Mark as passed/],
    ['failed', /Record a fail/],
  ])('refuses status %s on a save', async (status, sentence) => {
    const item = await created({ ...FIELDS, status: 'scheduled', dates: { examDate: '2027-01-08' } });
    const res = await h.update(req({ params: { id: item.id }, body: { etag: item.etag, fields: { ...FIELDS, status, vouchers: item.vouchers, dates: { examDate: '2027-01-08' } } } }), context());
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(sentence);
  });

  it('refuses a voucher-shaped value and says why, without repeating it', async () => {
    const res = await h.create(req({ body: { fields: { ...FIELDS, vouchers: [{ ...VOUCHER, label: 'ABCD1234EFGH5678' }] } } }), context());
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(/looks like a voucher code/);
    expect(res.body).not.toContain('ABCD1234EFGH5678');
  });

  it('deletes under the version stamp', async () => {
    const item = await created();
    expect((await h.remove(req({ params: { id: item.id }, body: { etag: '"old"' } }), context())).status).toBe(409);
    expect((await h.remove(req({ params: { id: item.id }, body: { etag: item.etag } }), context())).status).toBe(200);
    expect(store.docs.has(item.id)).toBe(false);
    expect(store.audits.at(-1).action).toBe(AUDIT_ACTIONS.deleted);
  });

  it('puts no value in an audit row or a log line', async () => {
    const ctx = context();
    const item = await created();
    await h.update(req({ params: { id: item.id }, body: { etag: item.etag, fields: { ...FIELDS, notes: 'NOTES-SENTINEL-2', vouchers: item.vouchers } } }), ctx);
    await h.addSpark(req({ params: { id: item.id }, body: { spark: { text: SENTINELS.spark } } }), ctx);
    const written = JSON.stringify([store.audits, ctx.log.mock.calls, ctx.warn.mock.calls, ctx.error.mock.calls]);
    for (const value of [...Object.values(SENTINELS), 'NOTES-SENTINEL-2', 'Example Cloud Associate']) {
      expect(written).not.toContain(value);
    }
  });
});

describe('the list', () => {
  it('a passed row carries its entry’s renewal day, read live', async () => {
    const item = await created();
    store.docs.set(item.id, { ...store.docs.get(item.id), status: 'passed', certificationId: 'cert-example' });
    const [row] = parse(await h.list(req({ query: { status: 'passed' } }), context())).items;
    expect(row).toMatchObject({ certificationId: 'cert-example', renewalDate: '2027-02-10', nearestDeadline: null });
  });

  it('rows carry the nearest deadline and none of the sparks or notes, soonest first', async () => {
    const later = await created({ ...FIELDS, name: 'Example Later', vouchers: [{ ...VOUCHER, bookingDeadline: null, expires: '2027-05-01' }] });
    const sooner = await created();
    await h.addSpark(req({ params: { id: sooner.id }, body: { spark: { text: SENTINELS.spark } } }), context());
    const res = await h.list(req(), context());
    const body = parse(res);
    expect(body.items.map((r) => r.id)).toEqual([sooner.id, later.id]);
    expect(body.items[0].nearestDeadline).toMatchObject({ kind: 'bookingDeadline', label: 'Book by', date: '2027-01-10', daysLeft: 12, warning: true });
    expect(res.body).not.toContain(SENTINELS.notes);
    expect(res.body).not.toContain(SENTINELS.spark);
  });

  it('raises no deadline on a closed record, so it never sorts among the open ones', async () => {
    const open = await created({ ...FIELDS, vouchers: [{ ...VOUCHER, bookingDeadline: null, expires: '2027-05-01' }] });
    const closed = await created({ ...FIELDS, name: 'Example Closed' });
    const doc = store.docs.get(closed.id);
    doc.status = 'expired-unused';
    const items = parse(await h.list(req(), context())).items;
    expect(items.map((r) => r.id)).toEqual([open.id, closed.id]);
    expect(items[1]).toMatchObject({ nearestDeadline: null, hasPortalCheck: false });
  });

  it('filters by status and kind from the fixed lists, and refuses any other value', async () => {
    await created();
    expect(parse(await h.list(req({ query: { status: 'holding' } }), context())).items).toHaveLength(1);
    expect(parse(await h.list(req({ query: { status: 'studying' } }), context())).items).toHaveLength(0);
    expect((await h.list(req({ query: { kind: 'other' } }), context())).status).toBe(400);
  });
});

describe('study sparks', () => {
  it('adds one, moves lastStudiedAt forward and never back', async () => {
    const item = await created();
    let res = await h.addSpark(req({ params: { id: item.id }, body: { spark: { text: 'Example recap', day: '2026-12-20' } } }), context());
    expect(res.status).toBe(201);
    expect(parse(res).item.study.lastStudiedAt).toBe('2026-12-20');
    res = await h.addSpark(req({ params: { id: item.id }, body: { spark: { text: 'Example earlier', day: '2026-12-10' } } }), context());
    expect(parse(res).item.study.lastStudiedAt).toBe('2026-12-20');
    expect(parse(res).item.study.sparks).toHaveLength(2);
    expect(store.audits.at(-1)).toMatchObject({ action: AUDIT_ACTIONS.sparkAdded });
  });

  it('keeps the id of the note a spark was written up in, and changes nothing else of it', async () => {
    const item = await created();
    const { spark } = parse(await h.addSpark(req({ params: { id: item.id }, body: { spark: { text: SENTINELS.spark, minutes: 25 } } }), context()));
    const keep = (body, sparkId = spark.id) => h.keepSparkNote(req({ params: { id: item.id, sparkId }, body }), context());
    expect((await keep({ brainNoteRef: 'note-example' })).status).toBe(200);
    expect(store.docs.get(item.id).study.sparks).toEqual([{ ...spark, brainNoteRef: 'note-example' }]);
    expect(store.audits.at(-1)).toMatchObject({ action: AUDIT_ACTIONS.sparkNoteKept, details: { fields: ['study'] } });

    // The same id again writes nothing.
    const writes = store.replaceDocIfMatch.mock.calls.length;
    expect((await keep({ brainNoteRef: 'note-example' })).status).toBe(200);
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(writes);

    expect((await keep({ brainNoteRef: 'note-example', text: 'changed' })).status).toBe(400);
    expect((await keep({ brainNoteRef: 'not an id' })).status).toBe(400);
    expect((await keep({ brainNoteRef: 'note-example' }, 's_00000000-0000-4000-8000-999999999999')).status).toBe(404);
  });

  it('lands two sparks from two tabs even when the writes race', async () => {
    const item = await created();
    store.raceNext = 1;
    await Promise.all([
      h.addSpark(req({ params: { id: item.id }, body: { spark: { text: 'Example one' } } }), context()),
      h.addSpark(req({ params: { id: item.id }, body: { spark: { text: 'Example two' } } }), context()),
    ]);
    const texts = store.docs.get(item.id).study.sparks.map((s) => s.text).sort();
    expect(texts).toEqual(['Example one', 'Example two']);
  });

  it('refuses a spark past the limit rather than dropping the oldest', async () => {
    const item = await created();
    const doc = store.docs.get(item.id);
    doc.study.sparks = Array.from({ length: LIMITS.sparks }, (_, i) => ({ id: `s_${i}`, day: TODAY, text: 'x', minutes: null, brainNoteRef: null }));
    const res = await h.addSpark(req({ params: { id: item.id }, body: { spark: { text: 'Example one more' } } }), context());
    expect(res.status).toBe(400);
    expect(store.docs.get(item.id).study.sparks).toHaveLength(LIMITS.sparks);
  });

  it('removes one, and removing it again writes nothing', async () => {
    const item = await created();
    const { spark } = parse(await h.addSpark(req({ params: { id: item.id }, body: { spark: { text: 'Example' } } }), context()));
    let res = await h.removeSpark(req({ params: { id: item.id, sparkId: spark.id } }), context());
    expect(parse(res)).toMatchObject({ removed: true });
    const writes = store.replaceDocIfMatch.mock.calls.length;
    res = await h.removeSpark(req({ params: { id: item.id, sparkId: spark.id } }), context());
    expect(parse(res)).toMatchObject({ removed: false });
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(writes);
  });
});

describe('Checked today on a portal check', () => {
  const PORTAL_VOUCHER = {
    obtainedVia: 'portal-preapproval',
    source: { kind: 'vendor-portal', portal: 'Example Portal', portalUrl: 'https://portal.example.com/sign-in' },
    portalCheckDate: '2026-12-28',
    status: 'live',
  };

  it('records today and moves the check on by 14 days', async () => {
    const item = await created({ ...FIELDS, vouchers: [PORTAL_VOUCHER] });
    const voucherId = item.vouchers[0].id;
    const res = await h.portalChecked(req({ params: { id: item.id, voucherId }, body: {} }), context());
    expect(res.status).toBe(200);
    expect(parse(res).item.vouchers[0]).toMatchObject({ portalCheckedAt: TODAY, portalCheckDate: '2027-01-12' });
    expect(parse(res).portalChecksDue).toBe(0);
  });

  it('writes and audits nothing when pressed again the same day', async () => {
    const item = await created({ ...FIELDS, vouchers: [PORTAL_VOUCHER] });
    const voucherId = item.vouchers[0].id;
    await h.portalChecked(req({ params: { id: item.id, voucherId }, body: {} }), context());
    const audits = store.audits.length;
    const writes = store.replaceDocIfMatch.mock.calls.length;
    expect((await h.portalChecked(req({ params: { id: item.id, voucherId }, body: {} }), context())).status).toBe(200);
    expect(store.audits.length).toBe(audits);
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(writes);
  });

  it('takes another day after today, and refuses today or earlier', async () => {
    const item = await created({ ...FIELDS, vouchers: [PORTAL_VOUCHER] });
    const voucherId = item.vouchers[0].id;
    expect((await h.portalChecked(req({ params: { id: item.id, voucherId }, body: { nextCheck: TODAY } }), context())).status).toBe(400);
    const res = await h.portalChecked(req({ params: { id: item.id, voucherId }, body: { nextCheck: '2027-01-03' } }), context());
    expect(parse(res).item.vouchers[0].portalCheckDate).toBe('2027-01-03');
  });

  it('refuses a voucher that is not live, or not on the record', async () => {
    const item = await created({ ...FIELDS, vouchers: [{ ...PORTAL_VOUCHER, status: 'used' }] });
    expect((await h.portalChecked(req({ params: { id: item.id, voucherId: item.vouchers[0].id }, body: {} }), context())).status).toBe(400);
    const other = 'v_00000000-0000-4000-8000-0000000000ff';
    expect((await h.portalChecked(req({ params: { id: item.id, voucherId: other }, body: {} }), context())).status).toBe(404);
  });
});

describe('the deadlines answer', () => {
  it('lists the next dated deadlines, counts portal checks apart, and reads renewal days live', async () => {
    await created();
    await created({
      ...FIELDS,
      name: 'Example Portal Grant',
      vouchers: [{ obtainedVia: 'portal-preapproval', source: { kind: 'vendor-portal', portal: 'Example Portal' }, portalCheckDate: '2026-12-29', status: 'live' }],
    });
    await created({ ...FIELDS, name: 'Example Renewal', kind: 'renewal', certificationId: 'cert-example', vouchers: [] });
    const res = await h.deadlines(req(), context());
    const body = parse(res);
    expect(body.today).toBe(TODAY);
    expect(body.portalChecksDue).toBe(1);
    expect(body.deadlines.map((d) => [d.kind, d.date])).toEqual([
      ['bookingDeadline', '2027-01-10'],
      ['eligibilityExpiry', '2027-02-01'],
      ['renewalDue', '2027-02-10'],
    ]);
    expect(res.body).not.toContain(SENTINELS.folder);
    expect(res.body).not.toContain(SENTINELS.hint);
    expect(res.body).not.toContain(SENTINELS.notes);
  });
});
