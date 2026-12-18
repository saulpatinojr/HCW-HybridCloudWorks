/**
 * The owner's Events routes (#2228): who may call them, an event and its trip
 * items made, changed and removed, the cost and who-pays fields, and the
 * refusals. Every value here is made up: no real event, place, date, amount
 * or person.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS, createAttendEventHandlers, presentEvent } from './handlers.js';
import { LIMITS, parseEventFields, parseTripFields } from './fields.js';
import { CONTAINER, EVENT_DOC_TYPE, LIST_PAGE_MAX, WRITE_ATTEMPTS } from './store.js';
import { APPROVAL_STATUSES, EVENTS_ROLE, PAYERS } from './lists.js';

const OWNER = { oid: 'owner-oid-1', sub: 'owner-sub-1' };
const UUIDS = [
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004',
  '00000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-8000-000000000006',
  '00000000-0000-4000-8000-000000000007',
  '00000000-0000-4000-8000-000000000008',
];

/** A made-up event, every field filled. */
const EXAMPLE = Object.freeze({
  name: 'Example Cloud Summit',
  startDate: '2031-05-12',
  endDate: '2031-05-14',
  city: 'Exampleville',
  venue: 'Example Hall',
  venueAddress: '1 Example Street, Exampleville',
  websiteUrl: 'https://example.com/summit',
  registrationUrl: 'https://example.com/summit/register',
  status: 'registered',
  notes: 'Made-up notes.',
  keyDates: [{ label: 'Registration closes', date: '2031-04-30' }],
  currency: 'usd',
  priceWindows: [
    { label: 'Early', amount: 100, endsOn: '2031-02-01' },
    { label: 'Standard', amount: 150, endsOn: '2031-04-01' },
    { label: 'Late', amount: 200 },
  ],
  costs: {
    registration: { estimate: 150, actual: 150, payer: 'employer' },
    travel: { estimate: 400.555, actual: null, payer: '' },
    hotel: { estimate: 600, actual: 640, payer: 'self' },
  },
  payer: 'employer',
  approval: 'asked',
  reimbursementNotes: 'Made-up reimbursement note.',
});

const TRIP = Object.freeze({
  title: 'Example flight out',
  date: '2031-05-11',
  time: '07:30',
  type: 'flight',
  notes: 'Made-up seat note.',
  url: 'https://example.com/booking',
});

/** An in-memory store with Cosmos's ETag and create-only behaviour. */
function memoryStore() {
  const docs = new Map();
  let n = 0;
  const stamp = (doc) => ({ ...doc, _etag: `"etag-${++n}"` });
  const err = (code) => Object.assign(new Error(`code ${code}`), { code });
  const key = (c, id) => `${c}/${id}`;
  const store = {
    docs,
    audits: [],
    queryDocs: vi.fn(async (c) =>
      [...docs.entries()].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => structuredClone(d))
    ),
    // Pages in insertion order; the token is the next offset, as text.
    queryDocsPage: vi.fn(async (c, _q, _p, { maxItemCount, continuationToken } = {}) => {
      if (continuationToken && !/^\d+$/.test(continuationToken)) throw err(400);
      const all = [...docs.entries()].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => structuredClone(d));
      const start = Number(continuationToken || 0);
      const end = start + maxItemCount;
      return { resources: all.slice(start, end), continuationToken: end < all.length ? String(end) : null };
    }),
    readDoc: vi.fn(async (c, id) => (docs.has(key(c, id)) ? structuredClone(docs.get(key(c, id))) : null)),
    createDoc: vi.fn(async (c, doc) => {
      if (docs.has(key(c, doc.id))) throw err(409);
      docs.set(key(c, doc.id), stamp(doc));
      return structuredClone(docs.get(key(c, doc.id)));
    }),
    replaceDocIfMatch: vi.fn(async (c, doc) => {
      const cur = docs.get(key(c, doc.id));
      if (!cur) throw err(404);
      if (cur._etag !== doc._etag) throw err(412);
      docs.set(key(c, doc.id), stamp(doc));
      return structuredClone(docs.get(key(c, doc.id)));
    }),
    deleteDocIfMatch: vi.fn(async (c, id, etag) => {
      const cur = docs.get(key(c, id));
      if (!cur) throw err(404);
      if (cur._etag !== etag) throw err(412);
      docs.delete(key(c, id));
    }),
    upsertDoc: vi.fn(async (c, doc) => {
      store.audits.push(doc);
      return doc;
    }),
  };
  return store;
}

/** A guard that lets the owner in, and refuses with 403 when `refuse` is set. */
function guardFor({ refuse = false } = {}) {
  return {
    requireRole: vi.fn(async () =>
      refuse
        ? { user: null, role: null, error: { status: 403, headers: {}, body: '{"error":"Requires super_admin or higher"}' } }
        : { user: OWNER, role: 'super_admin', error: null }
    ),
  };
}

const request = ({ params = {}, body, query = {} } = {}) => ({
  params,
  query: new URLSearchParams(query),
  headers: { get: () => null },
  json: async () => (body === undefined ? null : body),
});
const context = () => ({ error: vi.fn(), warn: vi.fn(), log: vi.fn() });
const bodyOf = (res) => JSON.parse(res.body);

let store;
let guard;
let handlers;

beforeEach(() => {
  store = memoryStore();
  guard = guardFor();
  let i = 0;
  handlers = createAttendEventHandlers({
    guard,
    store,
    now: () => new Date('2030-01-01T12:00:00.000Z'),
    uuid: () => UUIDS[i++],
  });
});

async function makeEvent(fields = EXAMPLE) {
  const res = await handlers.create(request({ body: { fields } }), context());
  expect(res.status).toBe(201);
  return bodyOf(res).event;
}

describe('who may call the Events routes', () => {
  it('asks for the owner role on every route, reads included', async () => {
    expect(EVENTS_ROLE).toBe('super_admin');
    for (const name of Object.keys(handlers)) {
      guard.requireRole.mockClear();
      await handlers[name](request({ params: { id: 'x', itemId: 'y' }, body: {} }), context());
      expect(guard.requireRole).toHaveBeenCalledTimes(1);
      expect(guard.requireRole.mock.calls[0][1]).toBe('super_admin');
    }
  });

  it('a refusal reaches no store, and no cache may keep it', async () => {
    handlers = createAttendEventHandlers({ guard: guardFor({ refuse: true }), store });
    for (const name of Object.keys(handlers)) {
      const res = await handlers[name](request({ params: { id: 'x' }, body: { fields: EXAMPLE } }), context());
      expect(res.status).toBe(403);
      expect(res.headers['Cache-Control']).toBe('private, no-store');
    }
    for (const fn of ['queryDocs', 'queryDocsPage', 'readDoc', 'createDoc', 'replaceDocIfMatch', 'deleteDocIfMatch', 'upsertDoc']) {
      expect(store[fn]).not.toHaveBeenCalled();
    }
  });
});

describe('an event', () => {
  it('is made with every field checked, kept in admin_config, and listed', async () => {
    const event = await makeEvent();
    expect(event.id).toBe(`attend_event_${UUIDS[0]}`);
    expect(event).toMatchObject({
      name: 'Example Cloud Summit',
      status: 'registered',
      currency: 'USD',
      payer: 'employer',
      approval: 'asked',
      reimbursementNotes: 'Made-up reimbursement note.',
      tripItems: [],
    });
    expect(event.etag).toBeTruthy();
    const stored = store.docs.get(`${CONTAINER}/${event.id}`);
    expect(stored).toMatchObject({ configScope: 'admin_config', docType: EVENT_DOC_TYPE });

    const list = await handlers.list(request(), context());
    expect(list.status).toBe(200);
    expect(list.headers['Cache-Control']).toBe('private, no-store');
    expect(bodyOf(list).events.map((e) => e.id)).toEqual([event.id]);
  });

  it('keeps the costs as numbers, an estimate beside the actual, each with its own payer', async () => {
    const event = await makeEvent();
    expect(event.costs).toEqual({
      registration: { estimate: 150, actual: 150, payer: 'employer' },
      travel: { estimate: 400.56, actual: null, payer: '' },
      hotel: { estimate: 600, actual: 640, payer: 'self' },
    });
    expect(event.priceWindows).toEqual([
      { label: 'Early', amount: 100, endsOn: '2031-02-01' },
      { label: 'Standard', amount: 150, endsOn: '2031-04-01' },
      { label: 'Late', amount: 200, endsOn: '' },
    ]);
  });

  it('fills the who-pays and approval fields with their starting values when left out', async () => {
    const event = await makeEvent({ name: 'Example Meetup', startDate: '2031-06-01' });
    expect(event).toMatchObject({ status: 'interested', payer: 'undecided', approval: 'not_asked', currency: '', endDate: '' });
    expect(event.costs.registration).toEqual({ estimate: null, actual: null, payer: '' });
  });

  it('accepts every generic payer and approval word, and nothing else', () => {
    for (const payer of PAYERS) expect(parseEventFields({ ...EXAMPLE, payer }).payer).toBe(payer);
    for (const approval of APPROVAL_STATUSES) expect(parseEventFields({ ...EXAMPLE, approval }).approval).toBe(approval);
    expect(() => parseEventFields({ ...EXAMPLE, payer: 'Example Corp' })).toThrow(/payer must be one of/);
    expect(() => parseEventFields({ ...EXAMPLE, approval: 'maybe' })).toThrow(/approval must be one of/);
    expect(() =>
      parseEventFields({ ...EXAMPLE, costs: { hotel: { payer: 'someone' } } })
    ).toThrow(/costs.hotel.payer/);
  });

  it('refuses a bad body by field name, never echoing the value', async () => {
    const cases = [
      [{ ...EXAMPLE, name: '' }, /name is required/],
      [{ ...EXAMPLE, startDate: '2031-02-30' }, /startDate must be a date/],
      [{ ...EXAMPLE, endDate: '2031-05-01' }, /endDate cannot be before startDate/],
      [{ ...EXAMPLE, websiteUrl: 'javascript:alert(1)' }, /websiteUrl must be a web address/],
      [{ ...EXAMPLE, costs: { travel: { estimate: -1 } } }, /costs.travel.estimate must be a number/],
      [{ ...EXAMPLE, costs: { food: {} } }, /costs has field/],
      [{ ...EXAMPLE, currency: 'dollars' }, /currency must be a three-letter code/],
      [{ ...EXAMPLE, secretField: 'x' }, /fields has field\(s\) this page does not know: secretField/],
      [{ ...EXAMPLE, keyDates: [{ label: 'X' }] }, /keyDates\[0\].date is required/],
      [{ ...EXAMPLE, priceWindows: Array.from({ length: LIMITS.priceWindows + 1 }, () => ({ label: 'W' })) }, /at most/],
    ];
    for (const [fields, message] of cases) {
      const res = await handlers.create(request({ body: { fields } }), context());
      expect(res.status).toBe(400);
      expect(bodyOf(res).error).toMatch(message);
      expect(res.body).not.toContain('javascript:');
    }
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('is changed under the ETag it was read at, and a stale ETag changes nothing', async () => {
    const event = await makeEvent();
    const res = await handlers.update(
      request({ params: { id: event.id }, body: { etag: event.etag, fields: { ...EXAMPLE, status: 'attending', approval: 'approved' } } }),
      context()
    );
    expect(res.status).toBe(200);
    const saved = bodyOf(res).event;
    expect(saved).toMatchObject({ status: 'attending', approval: 'approved' });
    expect(saved.etag).not.toBe(event.etag);

    const stale = await handlers.update(
      request({ params: { id: event.id }, body: { etag: event.etag, fields: { ...EXAMPLE, status: 'declined' } } }),
      context()
    );
    expect(stale.status).toBe(409);
    expect(bodyOf(stale).code).toBe('CONFLICT');
    expect(bodyOf(await handlers.get(request({ params: { id: event.id } }), context())).event.status).toBe('attending');
  });

  it('needs an ETag to save or delete', async () => {
    const event = await makeEvent();
    const save = await handlers.update(request({ params: { id: event.id }, body: { fields: EXAMPLE } }), context());
    expect(save.status).toBe(400);
    expect(bodyOf(save).code).toBe('ETAG_REQUIRED');
    const del = await handlers.remove(request({ params: { id: event.id }, body: {} }), context());
    expect(del.status).toBe(400);
  });

  it('is deleted with its trip items, and a second delete finds nothing', async () => {
    const event = await makeEvent();
    const withTrip = bodyOf(
      await handlers.addTrip(request({ params: { id: event.id }, body: { fields: TRIP } }), context())
    ).event;
    const res = await handlers.remove(request({ params: { id: event.id }, body: { etag: withTrip.etag } }), context());
    expect(res.status).toBe(200);
    expect(store.docs.size).toBe(0);
    const again = await handlers.remove(request({ params: { id: event.id }, body: { etag: withTrip.etag } }), context());
    expect(again.status).toBe(404);
  });

  it('answers 404 for an id this code did not make, without reading the store', async () => {
    for (const id of ['credential_register', 'attend_event_not-a-uuid', '../x']) {
      const res = await handlers.get(request({ params: { id } }), context());
      expect(res.status).toBe(404);
    }
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('writes an audit row with ids and field names only, never a value', async () => {
    const event = await makeEvent();
    await handlers.update(
      request({ params: { id: event.id }, body: { etag: event.etag, fields: { ...EXAMPLE, notes: 'Changed made-up note.' } } }),
      context()
    );
    const actions = store.audits.map((row) => row.action);
    expect(actions).toEqual([AUDIT_ACTIONS.created, AUDIT_ACTIONS.updated]);
    expect(store.audits[1].details).toEqual({ eventId: event.id, fields: ['notes'] });
    const text = JSON.stringify(store.audits);
    for (const secret of ['Example Cloud Summit', 'Exampleville', 'Made-up', '640', 'employer']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('trip items', () => {
  it('are added, changed and removed under their event, soonest first', async () => {
    const event = await makeEvent();
    const add = await handlers.addTrip(request({ params: { id: event.id }, body: { fields: TRIP } }), context());
    expect(add.status).toBe(201);
    const first = bodyOf(add).tripItem;
    expect(first).toMatchObject({ title: 'Example flight out', type: 'flight', time: '07:30' });

    const dinner = { title: 'Example team dinner', date: '2031-05-10', type: 'dinner' };
    const second = bodyOf(await handlers.addTrip(request({ params: { id: event.id }, body: { fields: dinner } }), context()));
    expect(second.event.tripItems.map((t) => t.title)).toEqual(['Example team dinner', 'Example flight out']);

    const edit = await handlers.updateTrip(
      request({ params: { id: event.id, itemId: first.id }, body: { fields: { ...TRIP, type: 'hotel', title: 'Example hotel' } } }),
      context()
    );
    expect(edit.status).toBe(200);
    expect(bodyOf(edit).tripItem).toMatchObject({ id: first.id, type: 'hotel', title: 'Example hotel' });
    expect(store.audits.at(-1).details).toEqual({ eventId: event.id, tripItemId: first.id, fields: ['title', 'type'] });

    const del = await handlers.removeTrip(request({ params: { id: event.id, itemId: first.id } }), context());
    expect(del.status).toBe(200);
    expect(bodyOf(del).event.tripItems.map((t) => t.title)).toEqual(['Example team dinner']);
    const again = await handlers.removeTrip(request({ params: { id: event.id, itemId: first.id } }), context());
    expect(again.status).toBe(404);
  });

  it('does not need the page to hold the latest ETag: an add after another write still lands', async () => {
    const event = await makeEvent();
    await handlers.update(request({ params: { id: event.id }, body: { etag: event.etag, fields: { ...EXAMPLE, status: 'attending' } } }), context());
    const add = await handlers.addTrip(request({ params: { id: event.id }, body: { fields: TRIP } }), context());
    expect(add.status).toBe(201);
    expect(bodyOf(add).event.status).toBe('attending');
  });

  it('reads again after a lost race and keeps both writes', async () => {
    const event = await makeEvent();
    const realReplace = store.replaceDocIfMatch.getMockImplementation();
    let raced = false;
    store.replaceDocIfMatch.mockImplementation(async (c, doc) => {
      if (!raced) {
        raced = true;
        // Another tab adds its own trip item between this read and this write.
        const key = `${c}/${doc.id}`;
        const cur = store.docs.get(key);
        store.docs.set(key, { ...cur, tripItems: [{ id: 'other-tab', title: 'Other tab', date: '2031-05-13', type: 'tour' }], _etag: '"etag-race"' });
      }
      return realReplace(c, doc);
    });
    const add = await handlers.addTrip(request({ params: { id: event.id }, body: { fields: TRIP } }), context());
    expect(add.status).toBe(201);
    const { tripItem, event: saved } = bodyOf(add);
    expect(saved.tripItems.map((t) => t.id).sort()).toEqual([tripItem.id, 'other-tab'].sort());
  });

  it('gives up with 409 after every attempt loses', async () => {
    const event = await makeEvent();
    store.replaceDocIfMatch.mockImplementation(async () => {
      throw Object.assign(new Error('changed'), { code: 412 });
    });
    const add = await handlers.addTrip(request({ params: { id: event.id }, body: { fields: TRIP } }), context());
    expect(add.status).toBe(409);
    expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(WRITE_ATTEMPTS);
  });

  it('are checked by field, and an event holds at most the limit', async () => {
    expect(() => parseTripFields({ ...TRIP, type: 'boat' })).toThrow(/type must be one of/);
    expect(() => parseTripFields({ ...TRIP, time: '7.30' })).toThrow(/time must be a time/);
    expect(() => parseTripFields({ ...TRIP, title: ' ' })).toThrow(/title is required/);
    expect(parseTripFields({ title: 'Example', date: '2031-05-11' })).toMatchObject({ type: 'other', time: '', url: '' });

    const event = await makeEvent();
    const key = `${CONTAINER}/${event.id}`;
    const full = Array.from({ length: LIMITS.tripItems }, (_, i) => ({ id: `t-${i}`, title: 'T', date: '2031-05-11', type: 'other' }));
    store.docs.set(key, { ...store.docs.get(key), tripItems: full });
    const add = await handlers.addTrip(request({ params: { id: event.id }, body: { fields: TRIP } }), context());
    expect(add.status).toBe(400);
    expect(bodyOf(add).error).toMatch(/at most 60 trip items/);
  });

  it('answer 404 under an event that does not exist', async () => {
    const res = await handlers.addTrip(
      request({ params: { id: `attend_event_${UUIDS[7]}` }, body: { fields: TRIP } }),
      context()
    );
    expect(res.status).toBe(404);
  });
});

describe('presentEvent', () => {
  it('answers a stored document in shape even when a field was spoiled by hand', () => {
    const view = presentEvent({
      id: `attend_event_${UUIDS[0]}`,
      docType: EVENT_DOC_TYPE,
      name: 'Example',
      startDate: 'not a date',
      payer: 'someone',
      costs: 'oops',
      tripItems: [{ id: 'ok-1', title: 'Fine', date: '2031-01-01', type: 'tour' }, { id: 'bad', title: '' }, null],
      _etag: '"e"',
      _rid: 'internal',
    });
    expect(view).toMatchObject({ name: 'Example', startDate: '', payer: 'undecided', etag: '"e"' });
    expect(view.costs.travel).toEqual({ estimate: null, actual: null, payer: '' });
    expect(view.tripItems.map((t) => t.id)).toEqual(['ok-1']);
    expect(view).not.toHaveProperty('_rid');
  });
});

describe('the list, a page at a time', () => {
  it('answers every event across pages, with a token until the last page', async () => {
    const made = [];
    for (let n = 0; n < 3; n += 1) made.push((await makeEvent({ ...EXAMPLE, name: `Example Event ${n}` })).id);
    const seen = [];
    let token = null;
    let pages = 0;
    do {
      const res = await handlers.list(request({ query: { limit: '2', ...(token ? { continuationToken: token } : {}) } }), context());
      expect(res.status).toBe(200);
      const body = bodyOf(res);
      expect(body.events.length).toBeLessThanOrEqual(2);
      seen.push(...body.events.map((e) => e.id));
      token = body.continuationToken;
      pages += 1;
    } while (token);
    expect(pages).toBe(2);
    expect(seen.sort()).toEqual(made.sort());
  });

  it('answers a null token when everything fits on one page', async () => {
    await makeEvent();
    const body = bodyOf(await handlers.list(request(), context()));
    expect(body.events).toHaveLength(1);
    expect(body.continuationToken).toBeNull();
  });

  it('never asks for more than LIST_PAGE_MAX at once, nor fewer than one', async () => {
    await handlers.list(request({ query: { limit: '100000' } }), context());
    expect(store.queryDocsPage.mock.calls.at(-1)[3].maxItemCount).toBe(LIST_PAGE_MAX);
    await handlers.list(request({ query: { limit: '-3' } }), context());
    expect(store.queryDocsPage.mock.calls.at(-1)[3].maxItemCount).toBeGreaterThanOrEqual(1);
  });

  it('a token the store no longer accepts asks for a reload, not a failure', async () => {
    await makeEvent();
    const res = await handlers.list(request({ query: { continuationToken: 'not-a-token' } }), context());
    expect(res.status).toBe(400);
    expect(bodyOf(res).code).toBe('INVALID_CURSOR');
  });
});

describe('the span each event carries for the Calendar', () => {
  it('runs from the earliest to the latest day it holds, and follows trip items', async () => {
    const event = await makeEvent();
    // Earliest: the Early price window (2031-02-01); latest: the last day (2031-05-14).
    expect(store.docs.get(`${CONTAINER}/${event.id}`)).toMatchObject({ spanFirst: '2031-02-01', spanLast: '2031-05-14' });
    await handlers.addTrip(
      request({ params: { id: event.id }, body: { fields: { ...TRIP, date: '2031-06-02' } } }),
      context()
    );
    expect(store.docs.get(`${CONTAINER}/${event.id}`).spanLast).toBe('2031-06-02');
  });
});
