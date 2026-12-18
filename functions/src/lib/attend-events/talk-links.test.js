/**
 * Events and talks as one system (#2228): the event fields that join them
 * (talks, each with its sessions from the Session Catalog), the event's
 * profile fields (sponsor, map position, colour), the longer status list,
 * and the two hand-offs, an event made from a talk and a talk made from an
 * event, each safe to repeat. Every value here is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAttendEventHandlers } from './handlers.js';
import { LIMITS, parseEventFields, storedEventFields } from './fields.js';
import { EVENT_COLORS, EVENT_STATUSES, EVENT_STATUS_FROM_TALK, TALK_STATUS_FROM_EVENT } from './lists.js';
import { SPEAKER_EVENT_STATUSES } from '../admin-identity/speaker-event-rules.js';
import { itemsOfEvent } from './collector.js';
import {
  CFP_REMINDER,
  TALKS_CONTAINER,
  coordsFromTalk,
  eventIdForTalk,
  talkIdForEvent,
  uuidFromKey,
} from './talk-links.js';
import { CONTAINER, isEventId } from './store.js';

const OWNER = { oid: 'owner-oid-1', sub: 'owner-sub-1' };
const BASE = Object.freeze({ name: 'Example Cloud Summit', startDate: '2031-05-12' });

/** An in-memory store with Cosmos's ETag and create-only behaviour, and the talk query. */
function memoryStore() {
  const docs = new Map();
  let n = 0;
  const stamp = (doc) => ({ ...doc, _etag: `"etag-${++n}"` });
  const err = (code) => Object.assign(new Error(`code ${code}`), { code });
  const key = (c, id) => `${c}/${id}`;
  const all = (c) => [...docs.entries()].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => structuredClone(d));
  const store = {
    docs,
    audits: [],
    queryDocs: vi.fn(async (c, _q, params) => {
      const talk = params.find((p) => p.name === '@talk')?.value;
      return talk ? all(c).filter((d) => (d.talks || []).some((t) => t.id === talk)) : all(c);
    }),
    queryDocsPage: vi.fn(async (c) => ({ resources: all(c), continuationToken: null })),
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
    deleteDocIfMatch: vi.fn(),
    upsertDoc: vi.fn(async (c, doc) => {
      store.audits.push(doc);
      return doc;
    }),
  };
  return store;
}

const guard = (role = 'super_admin') => ({
  requireRole: vi.fn(async (_r, needs) =>
    role === needs
      ? { user: OWNER, role, error: null }
      : { user: null, role: null, error: { status: 403, headers: {}, body: '{"error":"Requires super_admin or higher"}' } }
  ),
});
const request = ({ params = {}, body } = {}) => ({
  params,
  query: new URLSearchParams(),
  headers: { get: () => null },
  json: async () => (body === undefined ? null : body),
});
const context = () => ({ error: vi.fn(), warn: vi.fn(), log: vi.fn() });
const bodyOf = (res) => JSON.parse(res.body);

/** A made-up talk on Speaking, as the talk form stores it. */
const TALK = Object.freeze({
  id: 'event-1700000000000',
  eventName: 'Example Dev Day',
  name: 'Example Dev Day',
  date: '2031-09-20',
  location: 'Exampleville, Example Country',
  location_coords: '12.5, -45.25',
  eventUrl: 'https://example.com/devday',
  status: 'proposed',
  cfpDeadline: '2031-06-01',
  display: true,
  sessions: [{ title: 'Example session', abstract: 'Made up.' }],
});

let store;
let handlers;
let uuids;

beforeEach(() => {
  store = memoryStore();
  uuids = 0;
  handlers = createAttendEventHandlers({
    guard: guard(),
    store,
    now: () => new Date('2030-01-01T12:00:00.000Z'),
    uuid: () => `00000000-0000-4000-8000-00000000000${++uuids}`,
  });
});

const putTalk = (talk = TALK) => store.docs.set(`${TALKS_CONTAINER}/${talk.id}`, { ...talk, _etag: '"t1"' });

describe('the event profile fields', () => {
  it('keeps a sponsor, a map position and a colour', () => {
    const fields = parseEventFields({ ...BASE, sponsor: 'Example Sponsor', locationCoords: ' 12.5 ,-45.25 ', color: 'teal' });
    expect(fields).toMatchObject({ sponsor: 'Example Sponsor', locationCoords: '12.5, -45.25', color: 'teal' });
    expect(parseEventFields(BASE)).toMatchObject({ sponsor: '', locationCoords: '', color: '', talks: [], needsDetails: false });
  });

  it('refuses a map position off the globe, or words, naming the field and not the value', () => {
    for (const bad of ['91, 0', '0, 181', 'Exampleville', '1, 2, 3', 12]) {
      expect(() => parseEventFields({ ...BASE, locationCoords: bad })).toThrow(/^locationCoords must be a latitude/);
    }
  });

  it('takes only the listed colours', () => {
    expect(EVENT_COLORS.length).toBeGreaterThan(4);
    for (const color of EVENT_COLORS) expect(parseEventFields({ ...BASE, color }).color).toBe(color);
    expect(() => parseEventFields({ ...BASE, color: '#ff0000' })).toThrow(/^color must be one of/);
  });

  it('follows an event from considering to submitted, accepted, registered, going and been', () => {
    expect(EVENT_STATUSES).toEqual(['interested', 'submitted', 'accepted', 'registered', 'attending', 'attended', 'declined']);
    for (const status of EVENT_STATUSES) expect(parseEventFields({ ...BASE, status }).status).toBe(status);
  });

  it('holds up to the limit of reminder lines', () => {
    const keyDates = Array.from({ length: LIMITS.keyDates }, (_, i) => ({ label: `Reminder ${i}`, date: '2031-01-01' }));
    expect(parseEventFields({ ...BASE, keyDates }).keyDates).toHaveLength(LIMITS.keyDates);
    expect(() => parseEventFields({ ...BASE, keyDates: [...keyDates, keyDates[0]] })).toThrow(/at most/);
  });
});

describe('the talks an event holds', () => {
  it('lists talks on Speaking, each with its sessions from the Session Catalog', () => {
    const fields = parseEventFields({
      ...BASE,
      talks: [
        { id: 'event-1', sessionIds: ['example-session', 'example-session', 'other-session'] },
        { id: 'attend-00000000-0000-4000-8000-000000000001', needsDetails: true },
      ],
    });
    expect(fields.talks).toEqual([
      { id: 'event-1', sessionIds: ['example-session', 'other-session'], needsDetails: false },
      { id: 'attend-00000000-0000-4000-8000-000000000001', sessionIds: [], needsDetails: true },
    ]);
  });

  it('refuses a talk listed twice, a bad id, a bad session id and unknown keys', () => {
    expect(() => parseEventFields({ ...BASE, talks: [{ id: 'event-1' }, { id: 'event-1' }] })).toThrow(/listed twice/);
    expect(() => parseEventFields({ ...BASE, talks: [{ id: '../x' }] })).toThrow(/not a talk/);
    expect(() => parseEventFields({ ...BASE, talks: [{ id: 'event-1', sessionIds: ['Not A Slug'] }] })).toThrow(/not a session/);
    expect(() => parseEventFields({ ...BASE, talks: [{ id: 'event-1', title: 'x' }] })).toThrow(/does not know: title/);
    expect(() => parseEventFields({ ...BASE, needsDetails: 'yes' })).toThrow(/true or false/);
  });

  it('reads a spoiled stored list back as empty, never refusing the read', () => {
    expect(storedEventFields({ ...BASE, talks: 'nonsense', color: 'chartreuse' })).toMatchObject({ talks: [], color: '' });
  });
});

describe('status across the two pages', () => {
  it('maps every talk status to an event status, and every event status to a talk status', () => {
    for (const status of SPEAKER_EVENT_STATUSES) expect(EVENT_STATUSES).toContain(EVENT_STATUS_FROM_TALK[status]);
    for (const status of EVENT_STATUSES) expect(SPEAKER_EVENT_STATUSES).toContain(TALK_STATUS_FROM_EVENT[status]);
  });
});

describe('an event made from a talk', () => {
  it('carries what the talk holds, leaves the rest empty and asks for the details', async () => {
    putTalk();
    const res = await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context());
    expect(res.status).toBe(201);
    const { event, created } = bodyOf(res);
    expect(created).toBe(true);
    expect(event.id).toBe(eventIdForTalk(TALK.id));
    expect(isEventId(event.id)).toBe(true);
    expect(event).toMatchObject({
      name: 'Example Dev Day',
      startDate: '2031-09-20',
      city: 'Exampleville, Example Country',
      websiteUrl: 'https://example.com/devday',
      locationCoords: '12.5, -45.25',
      status: 'submitted',
      keyDates: [{ label: CFP_REMINDER, date: '2031-06-01' }],
      talks: [{ id: TALK.id, sessionIds: [], needsDetails: false }],
      needsDetails: true,
      costs: { registration: { estimate: null, actual: null, payer: '' } },
      payer: 'undecided',
      sponsor: '',
    });
    expect(store.audits.map((row) => row.action)).toEqual(['attend_event_made_from_talk']);
    expect(store.audits[0].details).toEqual({ eventId: event.id, talkId: TALK.id });
    // The talk itself is not changed.
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('finds the same event on a second press, and lists it for the talk', async () => {
    putTalk();
    const first = bodyOf(await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context()));
    const again = await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context());
    expect(again.status).toBe(200);
    expect(bodyOf(again)).toMatchObject({ created: false, event: { id: first.event.id } });
    expect([...store.docs.keys()].filter((k) => k.startsWith(`${CONTAINER}/`))).toHaveLength(1);
    const listed = bodyOf(await handlers.forTalk(request({ params: { talkId: TALK.id } }), context()));
    expect(listed.events.map((e) => e.id)).toEqual([first.event.id]);
  });

  it('answers the event that already lists the talk, made by hand', async () => {
    putTalk();
    const made = bodyOf(
      await handlers.create(request({ body: { fields: { ...BASE, talks: [{ id: TALK.id }] } } }), context())
    ).event;
    const res = bodyOf(await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context()));
    expect(res).toMatchObject({ created: false, event: { id: made.id } });
  });

  it('links its own event again after the owner unlinked it, rather than make a second', async () => {
    putTalk();
    const first = bodyOf(await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context())).event;
    await handlers.update(
      request({ params: { id: first.id }, body: { etag: first.etag, fields: { ...BASE, talks: [] } } }),
      context()
    );
    const again = bodyOf(await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context()));
    expect(again.event.id).toBe(first.id);
    expect(again.event.talks.map((t) => t.id)).toEqual([TALK.id]);
  });

  it('refuses a talk with no date, a missing talk and a bad id, writing nothing', async () => {
    putTalk({ ...TALK, id: 'event-2', date: null });
    const noDate = await handlers.fromTalk(request({ params: { talkId: 'event-2' } }), context());
    expect(noDate.status).toBe(400);
    expect(bodyOf(noDate).code).toBe('NO_DATE');
    expect((await handlers.fromTalk(request({ params: { talkId: 'event-9' } }), context())).status).toBe(404);
    expect((await handlers.fromTalk(request({ params: { talkId: '../x' } }), context())).status).toBe(400);
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('leaves a carried value empty when the event would refuse it', async () => {
    putTalk({ ...TALK, id: 'event-3', eventUrl: 'ftp://example.com', location_coords: { lat: 1.5, lng: 2.5 } });
    const { event } = bodyOf(await handlers.fromTalk(request({ params: { talkId: 'event-3' } }), context()));
    expect(event).toMatchObject({ name: 'Example Dev Day', websiteUrl: '', locationCoords: '' });
  });

  it('reads a map position in any shape Speaking stores', () => {
    expect(coordsFromTalk({ lat: 1.5, lng: 2.5 })).toBe('1.5, 2.5');
    expect(coordsFromTalk({ latitude: -3, longitude: 4 })).toBe('-3, 4');
    expect(coordsFromTalk({ _lat: 5, _long: 6 })).toBe('5, 6');
    expect(coordsFromTalk('not a place')).toBe('');
    expect(coordsFromTalk(null)).toBe('');
  });
});

describe('a talk made from an event', () => {
  it('is made hidden on Speaking, with what the event holds, and listed as needing its details', async () => {
    const made = bodyOf(
      await handlers.create(
        request({
          body: {
            fields: {
              ...BASE,
              city: 'Exampleville',
              venue: 'Example Hall',
              websiteUrl: 'https://example.com/summit',
              locationCoords: '1.5, 2.5',
              status: 'accepted',
              costs: { registration: { estimate: 99 } },
              notes: 'Made-up private note.',
            },
          },
        }),
        context()
      )
    ).event;
    const res = await handlers.makeTalk(request({ params: { id: made.id } }), context());
    expect(res.status).toBe(201);
    const body = bodyOf(res);
    expect(body.talkId).toBe(talkIdForEvent(made.id));
    expect(body.event.talks).toEqual([{ id: body.talkId, sessionIds: [], needsDetails: true }]);
    const talk = store.docs.get(`${TALKS_CONTAINER}/${body.talkId}`);
    expect(talk).toMatchObject({
      eventName: 'Example Cloud Summit',
      date: '2031-05-12',
      location: 'Example Hall, Exampleville',
      eventUrl: 'https://example.com/summit',
      location_coords: '1.5, 2.5',
      status: 'accepted',
      display: false,
      sessions: [],
    });
    // Nothing private about the event reaches the talk.
    expect(JSON.stringify(talk)).not.toMatch(/Made-up private note|99|costs|payer/);
    expect(store.audits.map((row) => row.action)).toEqual(['attend_event_created', 'attend_event_talk_made']);
  });

  it('is made once: a second press finds it and lists it once', async () => {
    const made = bodyOf(await handlers.create(request({ body: { fields: BASE } }), context())).event;
    await handlers.makeTalk(request({ params: { id: made.id } }), context());
    const again = await handlers.makeTalk(request({ params: { id: made.id } }), context());
    expect(again.status).toBe(200);
    expect(bodyOf(again).event.talks).toHaveLength(1);
    expect(store.createDoc.mock.calls.filter(([c]) => c === TALKS_CONTAINER)).toHaveLength(1);
  });

  it('takes away the talk this press made when listing it on the event fails', async () => {
    const made = bodyOf(await handlers.create(request({ body: { fields: BASE } }), context())).event;
    const talkId = talkIdForEvent(made.id);
    store.replaceDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('code 503'), { code: 503 }));
    store.deleteDocIfMatch.mockImplementation(async (c, id, etag) => {
      expect(etag).toBe(store.docs.get(`${c}/${id}`)._etag);
      store.docs.delete(`${c}/${id}`);
    });
    const res = await handlers.makeTalk(request({ params: { id: made.id } }), context());
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(store.deleteDocIfMatch).toHaveBeenCalledWith(TALKS_CONTAINER, talkId, expect.any(String), talkId);
    expect(store.docs.has(`${TALKS_CONTAINER}/${talkId}`)).toBe(false);
  });

  it('leaves the talk it made when an overlapping press has listed it on the event meanwhile', async () => {
    const made = bodyOf(await handlers.create(request({ body: { fields: BASE } }), context())).event;
    const talkId = talkIdForEvent(made.id);
    // The other press links the talk, then this press's own save of the event fails.
    store.replaceDocIfMatch.mockImplementationOnce(async (c, doc) => {
      const cur = store.docs.get(`${c}/${doc.id}`);
      store.docs.set(`${c}/${doc.id}`, { ...cur, talks: [{ id: talkId, sessionIds: [], needsDetails: true }], _etag: '"etag-other"' });
      throw Object.assign(new Error('code 503'), { code: 503 });
    });
    const res = await handlers.makeTalk(request({ params: { id: made.id } }), context());
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(store.deleteDocIfMatch).not.toHaveBeenCalled();
    expect(store.docs.has(`${TALKS_CONTAINER}/${talkId}`)).toBe(true);
  });

  it('leaves a talk that was already there when listing it on the event fails', async () => {
    const made = bodyOf(await handlers.create(request({ body: { fields: BASE } }), context())).event;
    const talkId = talkIdForEvent(made.id);
    await store.createDoc(TALKS_CONTAINER, { id: talkId, eventName: 'Example Cloud Summit', date: '2031-05-12' });
    store.replaceDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('code 503'), { code: 503 }));
    const res = await handlers.makeTalk(request({ params: { id: made.id } }), context());
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(store.deleteDocIfMatch).not.toHaveBeenCalled();
    expect(store.docs.has(`${TALKS_CONTAINER}/${talkId}`)).toBe(true);
  });

  it('answers 404 for an event that is not there, making no talk', async () => {
    const res = await handlers.makeTalk(request({ params: { id: 'attend_event_00000000-0000-4000-8000-000000000009' } }), context());
    expect(res.status).toBe(404);
    expect(store.createDoc).not.toHaveBeenCalled();
  });
});

describe('the new routes are the owner’s only', () => {
  it('refuses an editor on every one of them, reaching no store', async () => {
    const editorOnly = createAttendEventHandlers({ guard: guard('editor'), store });
    for (const name of ['forTalk', 'fromTalk', 'makeTalk']) {
      const res = await editorOnly[name](request({ params: { id: 'x', talkId: TALK.id } }), context());
      expect(res.status).toBe(403);
    }
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('the event id worked out from a talk', () => {
  it('is the same every time, different per talk, and an id the Events routes accept', () => {
    expect(uuidFromKey('talk:a')).toBe(uuidFromKey('talk:a'));
    expect(uuidFromKey('talk:a')).not.toBe(uuidFromKey('talk:b'));
    expect(isEventId(eventIdForTalk('event-1'))).toBe(true);
  });
});

describe('the colour on the Calendar', () => {
  it('is on the event, its trip items and its reminder lines', () => {
    const doc = {
      id: 'attend_event_00000000-0000-4000-8000-000000000001',
      ...BASE,
      color: 'purple',
      keyDates: [{ label: 'Early price ends', date: '2031-05-01' }],
      tripItems: [{ id: 'trip-1', title: 'Example flight', date: '2031-05-11', type: 'flight' }],
    };
    const window = { from: new Date('2031-04-01T00:00:00Z'), to: new Date('2031-06-01T00:00:00Z') };
    const items = itemsOfEvent(doc, window);
    expect(items.map((i) => [i.kind, i.meta.color])).toEqual([
      ['attend', 'purple'],
      ['attend', 'purple'],
      ['attend-deadline', 'purple'],
    ]);
    expect(itemsOfEvent({ ...doc, color: '' }, window).every((i) => i.meta.color === null)).toBe(true);
  });
});

describe('what the review of the first version found', () => {
  it('reads a stored talks list entry by entry, keeping the good ones', () => {
    const talks = [{ id: 'event-1' }, { id: '../bad' }, { id: 'event-2', sessionIds: ['Not A Slug'] }, { id: 'event-1' }];
    expect(storedEventFields({ ...BASE, talks }).talks).toEqual([
      { id: 'event-1', sessionIds: [], needsDetails: false },
    ]);
  });

  it('writes nothing when a hand-off finds the link already there, so an open form keeps its version', async () => {
    putTalk();
    const first = bodyOf(await handlers.fromTalk(request({ params: { talkId: TALK.id } }), context())).event;
    const made = bodyOf(await handlers.makeTalk(request({ params: { id: first.id } }), context())).event;
    store.replaceDocIfMatch.mockClear();
    const again = bodyOf(await handlers.makeTalk(request({ params: { id: first.id } }), context()));
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    expect(again.event.etag).toBe(made.etag);
  });

  it('refuses to make a talk for an event that already holds the most, before making anything', async () => {
    const talks = Array.from({ length: LIMITS.talks }, (_, i) => ({ id: `event-${i}` }));
    const full = bodyOf(await handlers.create(request({ body: { fields: { ...BASE, talks } } }), context())).event;
    const res = await handlers.makeTalk(request({ params: { id: full.id } }), context());
    expect(res.status).toBe(400);
    expect(store.createDoc.mock.calls.filter(([c]) => c === TALKS_CONTAINER)).toHaveLength(0);
  });

  it('stamps a talk it makes the way Speaking does, by the person’s name, not an id', async () => {
    const made = bodyOf(await handlers.create(request({ body: { fields: BASE } }), context())).event;
    const { talkId } = bodyOf(await handlers.makeTalk(request({ params: { id: made.id } }), context()));
    const talk = store.docs.get(`${TALKS_CONTAINER}/${talkId}`);
    expect(talk.createdBy).toBe(talk.updatedBy);
    expect(typeof talk.createdBy).toBe('string');
  });
});
