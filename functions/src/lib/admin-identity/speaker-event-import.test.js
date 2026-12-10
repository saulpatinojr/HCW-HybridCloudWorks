import { describe, expect, it, vi } from 'vitest';
import { createSpeakerEventImportHandlers } from './speaker-event-import.js';
import { icsDocId } from './speaker-event-ics.js';

// Placeholder data only (#2162): no real event, person or address.
const USER = { oid: 'oid-1', email: 'speaker@example.com', preferred_username: 'speaker@example.com' };
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

const ics = (summary, uid = 'example-conference@example.com') =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    'DTSTART;VALUE=DATE:20300914',
    'DTEND;VALUE=DATE:20300916',
    `SUMMARY:${summary}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

/** An in-memory store with the guarded writes the import relies on. */
function memoryStore() {
  const containers = new Map();
  const of = (name) => {
    if (!containers.has(name)) containers.set(name, new Map());
    return containers.get(name);
  };
  let version = 0;
  const err = (code) => Object.assign(new Error('store'), { code, statusCode: code });
  return {
    containers,
    readDoc: vi.fn(async (c, id) => of(c).get(id) ?? null),
    createDoc: vi.fn(async (c, doc) => {
      if (of(c).has(doc.id)) throw err(409);
      of(c).set(doc.id, { ...doc, _etag: `v${(version += 1)}` });
    }),
    upsertDoc: vi.fn(async (c, doc) => of(c).set(doc.id, { ...doc, _etag: `v${(version += 1)}` })),
    patchDoc: vi.fn(async (c, id, patch, options = {}) => {
      const stored = of(c).get(id);
      if (!stored) throw err(404);
      if (options.ifMatch && options.ifMatch !== stored._etag) throw err(412);
      of(c).set(id, { ...stored, ...patch, _etag: `v${(version += 1)}` });
    }),
    queryDocs: vi.fn(async () => []),
  };
}

function handlersFor(store) {
  return createSpeakerEventImportHandlers({
    guard: { requireRole: vi.fn(async () => ({ user: USER, error: null })) },
    store,
    now: () => new Date('2030-08-01T00:00:00.000Z'),
    uuid: () => 'fixed-uuid',
    actor: () => 'Example Editor',
  });
}

const post = (body) => ({
  method: 'POST',
  headers: { get: () => null },
  json: async () => body,
});

const parse = (res) => JSON.parse(res.body);

describe('POST importSpeakerEventsIcs', () => {
  it('creates a pending (idea), hidden talk linked to its UID', async () => {
    const store = memoryStore();
    const res = await handlersFor(store).importSpeakerEventsIcs(post({ ics: ics('Example Conference') }), context);
    expect(res.status).toBe(200);
    expect(parse(res)).toMatchObject({ created: 1, updated: 0, skipped: 0 });
    const docId = icsDocId('example-conference@example.com');
    expect(store.containers.get('speakerevents').get(docId)).toMatchObject({
      id: docId,
      eventName: 'Example Conference',
      date: '2030-09-14',
      endDate: '2030-09-15',
      status: 'idea',
      display: false,
      icsUid: 'example-conference@example.com',
      createdBy: 'Example Editor',
    });
  });

  it('importing the same UID again updates the one record, never a second, and keeps the status', async () => {
    const store = memoryStore();
    const h = handlersFor(store);
    await h.importSpeakerEventsIcs(post({ ics: ics('Example Conference') }), context);
    const docId = icsDocId('example-conference@example.com');
    // The owner accepts the talk in the Speaking page between the two imports.
    await store.patchDoc('speakerevents', docId, { status: 'accepted', display: true });

    const again = await h.importSpeakerEventsIcs(post({ ics: ics('Example Conference 2030') }), context);
    expect(parse(again)).toMatchObject({ created: 0, updated: 1 });
    const talks = store.containers.get('speakerevents');
    expect(talks.size).toBe(1);
    expect(talks.get(docId)).toMatchObject({
      eventName: 'Example Conference 2030',
      status: 'accepted',
      display: true,
      icsUid: 'example-conference@example.com',
    });
    // One audit row per write: the create, then the update.
    const audits = store.upsertDoc.mock.calls.map(([, doc]) => doc.action);
    expect(audits).toEqual(['speaker_event_imported', 'speaker_event_imported']);
  });

  it('a re-import of an event with no title and no end keeps the stored title and last day', async () => {
    const store = memoryStore();
    const h = handlersFor(store);
    await h.importSpeakerEventsIcs(post({ ics: ics('Example Conference') }), context);
    const docId = icsDocId('example-conference@example.com');
    const bare = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:example-conference@example.com',
      'DTSTART;VALUE=DATE:20300914',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const again = await h.importSpeakerEventsIcs(post({ ics: bare }), context);
    expect(parse(again)).toMatchObject({ created: 0, updated: 1 });
    expect(parse(again).events[0].eventName).toBe('Example Conference');
    expect(store.containers.get('speakerevents').get(docId)).toMatchObject({
      eventName: 'Example Conference',
      date: '2030-09-14',
      endDate: '2030-09-15',
    });
  });

  it('a new event with no title is named Untitled event', async () => {
    const store = memoryStore();
    const bare = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:example-untitled@example.com',
      'DTSTART;VALUE=DATE:20300914',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const res = await handlersFor(store).importSpeakerEventsIcs(post({ ics: bare }), context);
    expect(parse(res).events[0].eventName).toBe('Untitled event');
    const docId = icsDocId('example-untitled@example.com');
    expect(store.containers.get('speakerevents').get(docId).eventName).toBe('Untitled event');
  });

  it('a different UID is a second record', async () => {
    const store = memoryStore();
    const h = handlersFor(store);
    await h.importSpeakerEventsIcs(post({ ics: ics('Example Conference') }), context);
    await h.importSpeakerEventsIcs(post({ ics: ics('Example Meetup', 'example-meetup@example.com') }), context);
    expect(store.containers.get('speakerevents').size).toBe(2);
  });

  it('a create that loses a race to another import updates the record it lost to', async () => {
    const store = memoryStore();
    const docId = icsDocId('example-conference@example.com');
    const realRead = store.readDoc.getMockImplementation();
    // The first read sees nothing; meanwhile another import creates the record.
    store.readDoc.mockImplementationOnce(async () => {
      await store.createDoc('speakerevents', { id: docId, eventName: 'Other', status: 'idea' });
      return null;
    });
    store.readDoc.mockImplementation(realRead);
    const res = await handlersFor(store).importSpeakerEventsIcs(post({ ics: ics('Example Conference') }), context);
    expect(parse(res)).toMatchObject({ created: 0, updated: 1 });
    expect(store.containers.get('speakerevents').size).toBe(1);
  });

  it('refuses a body with no calendar file and writes nothing', async () => {
    const store = memoryStore();
    const res = await handlersFor(store).importSpeakerEventsIcs(post({ ics: 'hello' }), context);
    expect(res.status).toBe(400);
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('answers the guard refusal as it is', async () => {
    const refusal = { status: 403, body: '{}' };
    const h = createSpeakerEventImportHandlers({
      guard: { requireRole: vi.fn(async () => ({ error: refusal })) },
      store: memoryStore(),
      now: () => new Date(),
      actor: () => 'x',
    });
    expect(await h.importSpeakerEventsIcs(post({ ics: ics('Example') }), context)).toBe(refusal);
  });
});
