/**
 * A sync from the speaker-profile service (`fromSync: true`, #1966): it
 * decides "create" or "fill" from the record as it is stored when it writes,
 * so a talk saved after the Speaking Page loaded keeps its hand-entered
 * fields, and every write is guarded against a save that lands in between.
 */
import { describe, it, expect, vi } from 'vitest';
import { createSpeakerEventHandlers, SYNC_WRITE_ATTEMPTS } from './speaker-events.js';
import { syncFillFor } from './speaker-event-rules.js';

const context = { log: vi.fn(), error: vi.fn() };
const USER = { oid: 'oid-1', email: 'first@hcw.dev', preferred_username: 'first@hcw.dev' };
const guard = { requireRole: vi.fn(async () => ({ user: USER, role: 'editor', error: null })) };
const NOW = '2026-11-30T12:00:00.000Z';

const request = (body, headers = {}) => ({
  method: 'POST',
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => body,
});

function handlersWith(over = {}) {
  const store = {
    readDoc: vi.fn(async () => null),
    upsertDoc: vi.fn(async (_c, d) => d),
    createDoc: vi.fn(async (_c, d) => d),
    patchDoc: vi.fn(async (_c, id, u) => ({ id, ...u })),
    ...over,
  };
  const h = createSpeakerEventHandlers({
    guard,
    store,
    now: () => new Date(NOW),
    uuid: () => 'fixed-uuid',
    actor: () => 'first@hcw.dev',
  });
  return { h, store };
}

/** What the browser sends for an event missing from the list it loaded. */
const SYNC_CREATE = {
  docId: 'event-42',
  merge: false,
  fromSync: true,
  data: {
    eventId: 42,
    sessionizeId: 42,
    eventName: 'Example Conference',
    name: 'Example Conference',
    date: '2026-12-05',
    location: 'Example City',
    eventUrl: 'https://example.com/conf',
    display: true,
    status: 'accepted',
  },
};

/** A talk for the same event, saved by hand in another tab after the page loaded. */
const SAVED_ELSEWHERE = {
  id: 'event-42',
  _etag: '"etag-1"',
  eventId: 42,
  name: 'Example Conference',
  date: '2026-12-05',
  location: '',
  status: 'delivered',
  display: false,
  audience: 'Example audience',
  attendance: 85,
  technologies: ['Azure'],
  evidence: [{ label: 'Slides', url: 'https://example.com/slides' }],
};

const eventWrites = (store) =>
  [
    ...store.upsertDoc.mock.calls.filter(([c]) => c === 'speakerevents'),
    ...store.createDoc.mock.calls.filter(([c]) => c === 'speakerevents'),
  ].map(([, doc]) => doc);

describe('a sync never replaces a stored talk', () => {
  it('keeps the hand-entered fields of a talk saved after the page loaded', async () => {
    const { h, store } = handlersWith({ readDoc: vi.fn(async () => ({ ...SAVED_ELSEWHERE })) });
    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).outcome).toBe('filled');
    // No replace and no create: the record already exists.
    expect(eventWrites(store)).toEqual([]);
    const patches = store.patchDoc.mock.calls.filter(([c]) => c === 'speakerevents');
    expect(patches).toHaveLength(1);
    const [, id, patch, options] = patches[0];
    expect(id).toBe('event-42');
    // Only the empty fields the service owns are filled...
    expect(patch).toEqual({
      sessionizeId: 42,
      eventName: 'Example Conference',
      location: 'Example City',
      eventUrl: 'https://example.com/conf',
      updatedAt: NOW,
      updatedBy: 'first@hcw.dev',
    });
    // ...and not status or display, which are the owner's even when a sync sends them.
    expect(patch).not.toHaveProperty('status');
    expect(patch).not.toHaveProperty('display');
    // Guarded on the version that was read.
    expect(options).toEqual({ ifMatch: '"etag-1"' });
  });

  it('creates the record only when it is missing at the moment of the write, without replacing', async () => {
    const { h, store } = handlersWith();
    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(JSON.parse(res.body).outcome).toBe('created');
    expect(store.upsertDoc.mock.calls.some(([c]) => c === 'speakerevents')).toBe(false);
    expect(store.createDoc).toHaveBeenCalledTimes(1);
    expect(store.createDoc.mock.calls[0][1]).toMatchObject({
      id: 'event-42',
      ...SYNC_CREATE.data,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('fills instead when another save creates the record between the read and the create (409)', async () => {
    const readDoc = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...SAVED_ELSEWHERE });
    const createDoc = vi.fn(async () => {
      throw Object.assign(new Error('Conflict'), { code: 409 });
    });
    const { h, store } = handlersWith({ readDoc, createDoc });
    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(JSON.parse(res.body).outcome).toBe('filled');
    expect(readDoc).toHaveBeenCalledTimes(2);
    const [, , patch] = store.patchDoc.mock.calls[0];
    expect(patch).not.toHaveProperty('status');
    expect(patch).not.toHaveProperty('audience');
  });

  it('reads again when the talk changed since it was read (412), and fills from the newer version', async () => {
    const newer = { ...SAVED_ELSEWHERE, _etag: '"etag-2"', location: 'Typed by hand' };
    const readDoc = vi
      .fn()
      .mockResolvedValueOnce({ ...SAVED_ELSEWHERE })
      .mockResolvedValueOnce(newer);
    const patchDoc = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Precondition Failed'), { code: 412 }))
      .mockImplementation(async (_c, id, u) => ({ id, ...u }));
    const { h } = handlersWith({ readDoc, patchDoc });
    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(res.status).toBe(200);
    expect(patchDoc).toHaveBeenCalledTimes(2);
    const [, , patch, options] = patchDoc.mock.calls[1];
    expect(options).toEqual({ ifMatch: '"etag-2"' });
    // The location typed by hand in between is not overwritten.
    expect(patch).not.toHaveProperty('location');
  });

  it(`answers 409 when the talk keeps changing for ${SYNC_WRITE_ATTEMPTS} tries`, async () => {
    const patchDoc = vi.fn(async () => {
      throw Object.assign(new Error('Precondition Failed'), { code: 412 });
    });
    const { h, store } = handlersWith({
      readDoc: vi.fn(async () => ({ ...SAVED_ELSEWHERE })),
      patchDoc,
    });
    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(res.status).toBe(409);
    expect(patchDoc).toHaveBeenCalledTimes(SYNC_WRITE_ATTEMPTS);
    expect(store.upsertDoc.mock.calls.some(([c]) => c === 'admin_audit_logs')).toBe(false);
  });

  it('writes nothing, and records no change, when there is nothing empty to fill', async () => {
    const complete = {
      ...SAVED_ELSEWHERE,
      sessionizeId: 42,
      eventName: 'Hand-edited name',
      location: 'Somewhere',
      eventUrl: 'https://example.com/other',
    };
    const { h, store } = handlersWith({ readDoc: vi.fn(async () => complete) });
    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(JSON.parse(res.body).outcome).toBe('unchanged');
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('leaves the other writes as they were: a plain merge:false still replaces', async () => {
    const { h, store } = handlersWith({ readDoc: vi.fn(async () => ({ ...SAVED_ELSEWHERE })) });
    await h.upsertSpeakerEvent(request({ ...SYNC_CREATE, fromSync: undefined }), context);
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc.mock.calls.some(([c]) => c === 'speakerevents')).toBe(true);
  });
});

/**
 * A store that keeps what is written, the way the real one does: a create
 * fails when the id is taken (409), a patch sent with `ifMatch` fails when the
 * record has changed since that version (412), and every write gives the
 * record a new version. The mocks above answer what a test tells them to;
 * this one lets a second request meet what the first one really left behind.
 */
function memoryStore(initial = []) {
  const talks = new Map();
  const audits = [];
  let version = 0;
  const keep = (doc) => {
    version += 1;
    talks.set(doc.id, { ...doc, _etag: `"v${version}"` });
    return { ...talks.get(doc.id) };
  };
  const refused = (code) => Object.assign(new Error('refused'), { code });
  initial.forEach(keep);
  return {
    talks,
    audits,
    readDoc: vi.fn(async (_c, id) => (talks.has(id) ? { ...talks.get(id) } : null)),
    createDoc: vi.fn(async (_c, doc) => {
      if (talks.has(doc.id)) throw refused(409);
      return keep(doc);
    }),
    patchDoc: vi.fn(async (_c, id, updates, options = {}) => {
      const current = talks.get(id);
      if (!current) throw refused(404);
      if (options.ifMatch && options.ifMatch !== current._etag) throw refused(412);
      return keep({ ...current, ...updates });
    }),
    upsertDoc: vi.fn(async (container, doc) => {
      if (container !== 'speakerevents') audits.push(doc);
      return container === 'speakerevents' ? keep(doc) : doc;
    }),
    replaceDocIfMatch: vi.fn(async (_c, doc) => {
      const current = talks.get(doc.id);
      if (!current) throw refused(404);
      if (doc._etag !== current._etag) throw refused(412);
      return keep(doc);
    }),
  };
}

/** Handlers over a memory store, with a clock that moves on at every reading. */
function handlersOver(store) {
  let tick = 0;
  return createSpeakerEventHandlers({
    guard,
    store,
    now: () => new Date(Date.parse(NOW) + (tick += 1) * 60000),
    uuid: () => `uuid-${tick}`,
    actor: () => 'first@hcw.dev',
  });
}

const outcomeOf = (res) => JSON.parse(res.body).outcome;

describe('the same sync run again changes nothing', () => {
  it('a second create of the same event leaves the stored talk exactly as the first made it', async () => {
    const store = memoryStore();
    const h = handlersOver(store);

    expect(outcomeOf(await h.upsertSpeakerEvent(request(SYNC_CREATE), context))).toBe('created');
    const afterFirst = { ...store.talks.get('event-42') };
    expect(outcomeOf(await h.upsertSpeakerEvent(request(SYNC_CREATE), context))).toBe('unchanged');

    // Same version, same stamps: the second try wrote nothing at all.
    expect(store.talks.get('event-42')).toEqual(afterFirst);
    expect(store.talks.size).toBe(1);
    expect(store.audits).toHaveLength(1);
  });

  it('a second fill of the same talk writes nothing and records nothing', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const h = handlersOver(store);

    expect(outcomeOf(await h.upsertSpeakerEvent(request(SYNC_CREATE), context))).toBe('filled');
    const afterFirst = { ...store.talks.get('event-42') };
    expect(afterFirst).toMatchObject({ audience: 'Example audience', location: 'Example City' });
    expect(outcomeOf(await h.upsertSpeakerEvent(request(SYNC_CREATE), context))).toBe('unchanged');

    expect(store.talks.get('event-42')).toEqual(afterFirst);
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    expect(store.audits).toHaveLength(1);
  });
});

describe('two writers at the same moment cannot both win', () => {
  it('two syncs creating the same event: one creates, the other finds it and changes nothing', async () => {
    const store = memoryStore();
    // Both syncs read before either has written, so both see "no record".
    const stored = store.readDoc.getMockImplementation();
    let early = 2;
    store.readDoc.mockImplementation(async (...args) => ((early -= 1) >= 0 ? null : stored(...args)));
    const h = handlersOver(store);

    const answers = await Promise.all([
      h.upsertSpeakerEvent(request(SYNC_CREATE), context),
      h.upsertSpeakerEvent(request(SYNC_CREATE), context),
    ]);

    expect(answers.map(outcomeOf).sort()).toEqual(['created', 'unchanged']);
    expect(store.createDoc).toHaveBeenCalledTimes(2);
    expect(store.talks.size).toBe(1);
    expect(store.audits).toHaveLength(1);
  });

  it('a hand save that lands between a sync’s read and its write keeps what was typed', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const h = handlersOver(store);
    // The sync reads the talk (location still empty). Before it writes, the
    // owner saves the form with a location typed by hand.
    const stored = store.readDoc.getMockImplementation();
    let handSaved = false;
    store.readDoc.mockImplementation(async (...args) => {
      const read = await stored(...args);
      if (!handSaved) {
        handSaved = true;
        store.talks.set('event-42', {
          ...store.talks.get('event-42'),
          location: 'Typed by hand',
          _etag: '"hand-save"',
        });
      }
      return read;
    });

    const res = await h.upsertSpeakerEvent(request(SYNC_CREATE), context);

    expect(outcomeOf(res)).toBe('filled');
    // The first write was refused (412) because the talk had changed; the
    // second was decided from the talk as the hand save left it.
    expect(store.patchDoc).toHaveBeenCalledTimes(2);
    expect(store.talks.get('event-42')).toMatchObject({
      location: 'Typed by hand',
      eventUrl: 'https://example.com/conf',
      audience: 'Example audience',
      status: 'delivered',
    });
  });
});

describe('only a sync is told the talk changed under it', () => {
  it('a 409 from the store on an ordinary save is an ordinary failure, not "Run Sync again"', async () => {
    const { h } = handlersWith({
      upsertDoc: vi.fn(async () => {
        throw Object.assign(new Error('Conflict'), { code: 409 });
      }),
    });
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: false, data: SYNC_CREATE.data }),
      context
    );

    expect(res.status).toBe(500);
    expect(JSON.parse(res.body).error).toBe('Failed to save speaker event');
  });
});

describe('syncFillFor', () => {
  it('fills only the empty fields the service owns', () => {
    expect(
      syncFillFor(
        { name: '  ', date: null, location: 'Kept', audience: '' },
        { name: 'New', date: '2026-01-01', location: 'Other', audience: 'Not the service’s' }
      )
    ).toEqual({ name: 'New', date: '2026-01-01' });
  });

  it('never fills a field with an empty value', () => {
    expect(syncFillFor({}, { location: null, eventUrl: '' })).toEqual({});
  });
});

/** What the Sync sends to fill a talk it found in the list it loaded. */
const SYNC_FILL = {
  docId: 'event-42',
  merge: true,
  fromSync: true,
  data: { sessionizeId: 42, eventName: 'Example Conference', location: 'Example City' },
};

describe('a sync that meant to fill a talk deleted since the page loaded (#2016)', () => {
  it('creates nothing and answers unchanged when the talk is gone', async () => {
    const store = memoryStore();
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(request(SYNC_FILL), context);

    expect(res.status).toBe(200);
    expect(outcomeOf(res)).toBe('unchanged');
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.talks.size).toBe(0);
    expect(store.audits).toHaveLength(0);
  });

  it('answers 404 "not found", not 500, when the talk is deleted between the read and the fill', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const stored = store.readDoc.getMockImplementation();
    store.readDoc.mockImplementation(async (...args) => {
      const read = await stored(...args);
      store.talks.delete('event-42');
      return read;
    });
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(request(SYNC_FILL), context);

    expect(res.status).toBe(404);
    expect(JSON.parse(res.body)).toEqual({
      code: 'NOT_FOUND',
      error: 'This talk was deleted while it was being saved, so nothing was saved.',
    });
    expect(store.talks.size).toBe(0);
    expect(store.audits).toHaveLength(0);
  });

  it('answers 404 the same way for an ordinary save of a talk deleted between its read and its write', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const stored = store.readDoc.getMockImplementation();
    store.readDoc.mockImplementation(async (...args) => {
      const read = await stored(...args);
      store.talks.delete('event-42');
      return read;
    });
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, data: { topic: 'Example Topic' } }),
      context
    );

    expect(res.status).toBe(404);
    expect(JSON.parse(res.body).code).toBe('NOT_FOUND');
    expect(store.talks.size).toBe(0);
  });
});

describe('the talk form names the version it opened (#2016)', () => {
  /** The whole form as the owner saves it: empty boxes included. */
  const FORM = { topic: 'Example Topic', audience: null, location: null, status: 'accepted' };
  const CHANGED =
    'This talk was changed or deleted somewhere else since you opened it, so nothing was saved. ' +
    'The page has read it again; check the form and save again.';

  it('saves when the talk is still the version the form opened', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const opened = store.talks.get('event-42')._etag;
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, ifMatch: opened, data: FORM }),
      context
    );

    expect(res.status).toBe(200);
    expect(store.talks.get('event-42')).toMatchObject({ topic: 'Example Topic', audience: null });
    expect(store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: opened });
    expect(store.audits).toHaveLength(1);
  });

  it('refuses with 412, and keeps what was saved elsewhere, when the talk changed since the form opened', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const opened = store.talks.get('event-42')._etag;
    // Another tab saves the audience after this form was opened.
    store.talks.set('event-42', { ...store.talks.get('event-42'), audience: 'Typed elsewhere', _etag: '"other-tab"' });
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, ifMatch: opened, data: FORM }),
      context
    );

    expect(res.status).toBe(412);
    expect(JSON.parse(res.body)).toEqual({ code: 'CONFLICT', error: CHANGED });
    expect(store.talks.get('event-42').audience).toBe('Typed elsewhere');
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.audits).toHaveLength(0);
  });

  it('reads the version from an If-Match header too', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, data: FORM }, { 'if-match': '"older"' }),
      context
    );

    expect(res.status).toBe(412);
    expect(store.talks.get('event-42').audience).toBe('Example audience');
  });

  it('lets a sent If-Match header win over the body, even a wildcard', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, ifMatch: '"older"', data: FORM }, { 'if-match': '*' }),
      context
    );

    expect(res.status).toBe(200);
    expect(store.patchDoc).toHaveBeenCalled();
  });

  it('refuses with 412 when the talk changes between the check and the write', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const opened = store.talks.get('event-42')._etag;
    const stored = store.readDoc.getMockImplementation();
    store.readDoc.mockImplementation(async (...args) => {
      const read = await stored(...args);
      store.talks.set('event-42', { ...store.talks.get('event-42'), audience: 'Typed elsewhere', _etag: '"race"' });
      return read;
    });
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, ifMatch: opened, data: FORM }),
      context
    );

    expect(res.status).toBe(412);
    expect(store.talks.get('event-42').audience).toBe('Typed elsewhere');
    expect(store.audits).toHaveLength(0);
  });

  it('refuses with 412 when the talk the form opened has been deleted since', async () => {
    const store = memoryStore();
    const h = handlersOver(store);
    const res = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, ifMatch: '"v1"', data: FORM }),
      context
    );

    expect(res.status).toBe(412);
    expect(store.talks.size).toBe(0);
  });

  it('a form opened on a talk not stored yet creates it, but never replaces one saved since', async () => {
    const empty = memoryStore();
    const created = await handlersOver(empty).upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, createOnly: true, data: FORM }),
      context
    );
    expect(created.status).toBe(200);
    expect(empty.talks.get('event-42')).toMatchObject({ topic: 'Example Topic', createdBy: 'first@hcw.dev' });

    // A sync (or another tab) stored the talk after this form was opened as new.
    const store = memoryStore([SAVED_ELSEWHERE]);
    const res = await handlersOver(store).upsertSpeakerEvent(
      request({ docId: 'event-42', merge: true, createOnly: true, data: FORM }),
      context
    );
    expect(res.status).toBe(412);
    expect(store.talks.get('event-42').audience).toBe('Example audience');
    expect(store.upsertDoc.mock.calls.some(([c]) => c === 'speakerevents')).toBe(false);
  });

  it('a guarded full replace (merge:false) is conditional too', async () => {
    const store = memoryStore([SAVED_ELSEWHERE]);
    const opened = store.talks.get('event-42')._etag;
    const h = handlersOver(store);
    const ok = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: false, ifMatch: opened, data: FORM }),
      context
    );
    expect(ok.status).toBe(200);
    expect(store.talks.get('event-42')).not.toHaveProperty('audience', 'Example audience');
    const stale = await h.upsertSpeakerEvent(
      request({ docId: 'event-42', merge: false, ifMatch: opened, data: FORM }),
      context
    );
    expect(stale.status).toBe(412);
  });

  it('a save that names no version, any version (*) or no quoted version, writes as before', async () => {
    for (const named of [{}, { ifMatch: '*' }, { ifMatch: 'not-a-version' }]) {
      const store = memoryStore([SAVED_ELSEWHERE]);
      const res = await handlersOver(store).upsertSpeakerEvent(
        request({ docId: 'event-42', merge: true, ...named, data: FORM }),
        context
      );
      expect(res.status).toBe(200);
      expect(store.talks.get('event-42').audience).toBeNull();
      expect(store.patchDoc.mock.calls[0][3]).toBeUndefined();
    }
  });
});
