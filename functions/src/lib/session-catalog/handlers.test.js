/**
 * The Session Catalog routes (#2161): create, read, update with a version and
 * a change-log line, delete, and the refusals. Every value here is a
 * placeholder; no real talk, person or address.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createSessionCatalogHandlers, ENTRY_QUERY, LIST_QUERY } from './handlers.js';
import { CONTAINER, INTERNAL_FIELDS, MAX_CHANGE_LOG } from './model.js';

const USER = { oid: 'admin-oid-1', sub: 'admin-sub-1' };

const PLACEHOLDER = Object.freeze({
  title: 'Placeholder Session Title',
  status: 'primary',
  sessionFormat: 'session',
  durations: [45, 60],
  level: 300,
  tracks: ['Architecture', 'Networking'],
  suggestedTrack: 'Architecture',
  shortDescription: 'A placeholder short description.',
  shortDescription750: 'A placeholder description of at most 750 characters.',
  abstract: 'A placeholder abstract.',
  learningObjectives: ['Placeholder objective one', 'Placeholder objective two'],
  labRepoUrl: 'https://example.com/placeholder-lab',
  gistUrls: ['https://example.com/gist-1'],
  slidesUrl: 'https://example.com/slides',
  speaker: { name: 'Placeholder Speaker', displayEmail: 'speaker@example.com', titleCompany: 'Example Co', bio: 'A placeholder bio.' },
  coSpeakers: [{ name: 'Placeholder Co-speaker', displayEmail: 'cospeaker@example.com' }],
  titleRationale: 'INTERNAL-RATIONALE-SENTINEL',
  acceptanceScore: 72,
  reviewerNotes: 'INTERNAL-REVIEWER-SENTINEL',
  bestProgramFit: 'Example Conference',
});

/** An in-memory store with Cosmos's etag and create-only behaviour. */
function memoryStore() {
  const docs = new Map();
  const audits = [];
  let n = 0;
  const stamp = (doc) => ({ ...doc, _etag: `"etag-${++n}"` });
  const err = (code) => Object.assign(new Error(`code ${code}`), { code });
  return {
    docs,
    audits,
    // A query naming @id answers that one entry (the routes' single-entry read); any other is the list.
    queryDocs: vi.fn(async (c, query, params = []) => {
      const id = params.find((p) => p.name === '@id')?.value;
      if (id !== undefined) return c === CONTAINER && docs.has(id) ? [structuredClone(docs.get(id))] : [];
      return [...docs.values()].map((d) => structuredClone(d));
    }),
    createDoc: vi.fn(async (c, doc) => {
      if (docs.has(doc.id)) throw err(409);
      docs.set(doc.id, stamp(doc));
      return structuredClone(docs.get(doc.id));
    }),
    replaceDocIfMatch: vi.fn(async (c, doc) => {
      const cur = docs.get(doc.id);
      if (!cur) throw err(404);
      if (cur._etag !== doc._etag) throw err(412);
      docs.set(doc.id, stamp(doc));
      return structuredClone(docs.get(doc.id));
    }),
    deleteDocIfMatch: vi.fn(async (c, id, etag) => {
      const cur = docs.get(id);
      if (!cur) throw err(404);
      if (cur._etag !== etag) throw err(412);
      docs.delete(id);
    }),
    upsertDoc: vi.fn(async (c, doc) => {
      audits.push(doc);
      return doc;
    }),
  };
}

const allow = { requireRole: vi.fn(async () => ({ user: USER })) };
const deny = { requireRole: vi.fn(async () => ({ error: { status: 403, headers: {}, body: '{"error":"Forbidden"}' } })) };

const context = () => ({ log: vi.fn(), error: vi.fn(), warn: vi.fn() });
const req = ({ id, body } = {}) => ({
  params: id === undefined ? {} : { id },
  headers: { get: () => null },
  json: async () => body ?? {},
});
const parse = (response) => JSON.parse(response.body);

let store;
let h;
let clock;
beforeEach(() => {
  store = memoryStore();
  clock = new Date('2026-12-09T10:00:00.000Z');
  h = createSessionCatalogHandlers({ guard: allow, store, now: () => clock });
});

async function createPlaceholder(fields = PLACEHOLDER, catalogId = 'placeholder-session') {
  return h.create(req({ body: { catalogId, fields } }), context());
}

describe('create', () => {
  it('stores a new entry at version 1 under its slug, with one change-log line and an audit row', async () => {
    const res = await createPlaceholder();
    expect(res.status).toBe(201);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    const { item } = parse(res);
    expect(item).toMatchObject({ catalogId: 'placeholder-session', title: 'Placeholder Session Title', version: 1 });
    expect(item.changeLog).toEqual([{ version: 1, at: clock.toISOString(), by: USER.oid, fields: ['created'] }]);
    expect(item.shortDescriptionChars).toBe(PLACEHOLDER.shortDescription.length);
    expect(item.shortDescription750Chars).toBe(PLACEHOLDER.shortDescription750.length);
    expect(store.docs.get('placeholder-session').id).toBe('placeholder-session');
    expect(store.audits).toHaveLength(1);
    expect(store.audits[0]).toMatchObject({ action: 'session_catalog_created', resource: `${CONTAINER}:placeholder-session` });
  });

  it('keeps only the known fields; an extra key in the request is not stored', async () => {
    await createPlaceholder({ ...PLACEHOLDER, Live: true, contentStatus: 'published', slug: 'x', __extra: 1 });
    const stored = store.docs.get('placeholder-session');
    for (const key of ['Live', 'contentStatus', 'slug', '__extra']) expect(stored).not.toHaveProperty(key);
  });

  it('refuses a score or a level that is a boolean or an array rather than a number', async () => {
    for (const bad of [{ acceptanceScore: true }, { acceptanceScore: [50] }, { level: [100] }, { level: true }]) {
      const res = await createPlaceholder({ ...PLACEHOLDER, ...bad });
      expect(res.status).toBe(400);
    }
    expect(store.docs.size).toBe(0);
  });

  it('refuses a duration that is a boolean rather than a number of minutes', async () => {
    const res = await createPlaceholder({ ...PLACEHOLDER, durations: [true] });
    expect(res.status).toBe(400);
    expect(store.docs.size).toBe(0);
  });

  it('refuses a catalog id already in use with 409, and leaves the first alone', async () => {
    await createPlaceholder();
    const res = await createPlaceholder({ ...PLACEHOLDER, title: 'Another Placeholder' });
    expect(res.status).toBe(409);
    expect(parse(res).code).toBe('DUPLICATE');
    expect(store.docs.get('placeholder-session').title).toBe('Placeholder Session Title');
  });

  it.each([
    ['a bad slug', { catalogId: 'Not A Slug', fields: PLACEHOLDER }],
    ['no title', { catalogId: 'p', fields: { ...PLACEHOLDER, title: '' } }],
    ['a level outside 100-400', { catalogId: 'p', fields: { ...PLACEHOLDER, level: 500 } }],
    ['a status not in the list', { catalogId: 'p', fields: { ...PLACEHOLDER, status: 'draft' } }],
    ['a track not in the canonical list', { catalogId: 'p', fields: { ...PLACEHOLDER, tracks: ['Made Up'] } }],
    ['a suggested track not among the tracks', { catalogId: 'p', fields: { ...PLACEHOLDER, suggestedTrack: 'Developer' } }],
    ['a 750 version longer than 750', { catalogId: 'p', fields: { ...PLACEHOLDER, shortDescription750: 'x'.repeat(751) } }],
    ['a link that is not http(s)', { catalogId: 'p', fields: { ...PLACEHOLDER, labRepoUrl: 'javascript:alert(1)' } }],
    ['a score above 100', { catalogId: 'p', fields: { ...PLACEHOLDER, acceptanceScore: 101 } }],
    ['a score that is not a number', { catalogId: 'p', fields: { ...PLACEHOLDER, acceptanceScore: 'abc' } }],
    ['a speaker email that is not one', { catalogId: 'p', fields: { ...PLACEHOLDER, speaker: { displayEmail: 'not-an-email' } } }],
  ])('refuses %s with 400 INVALID and writes nothing', async (_, body) => {
    const res = await h.create(req({ body }), context());
    expect(res.status).toBe(400);
    expect(parse(res).code).toBe('INVALID');
    expect(store.docs.size).toBe(0);
    expect(store.audits).toHaveLength(0);
  });
});

describe('read', () => {
  it('lists entries without their long text or internal fields', async () => {
    await createPlaceholder();
    const res = await h.list(req(), context());
    expect(res.status).toBe(200);
    const { items, total } = parse(res);
    expect(total).toBe(1);
    expect(items[0]).toMatchObject({ catalogId: 'placeholder-session', title: 'Placeholder Session Title', version: 1 });
    for (const field of [...INTERNAL_FIELDS, 'abstract', 'speaker']) expect(items[0]).not.toHaveProperty(field);
    expect(LIST_QUERY).not.toMatch(/SELECT\s+(TOP\s+\d+\s+)?\*/);
    for (const field of INTERNAL_FIELDS) expect(LIST_QUERY).not.toContain(field);
  });

  it('asks the store for the newest entries first, so TOP keeps the newest', () => {
    // Without ORDER BY, Cosmos may return any 500 entries once there are more.
    expect(LIST_QUERY).toMatch(/^SELECT TOP \d+ .* FROM c ORDER BY c\.updatedAt DESC$/);
  });

  it('reads one entry with every field, the change log and the etag', async () => {
    await createPlaceholder();
    const res = await h.get(req({ id: 'placeholder-session' }), context());
    expect(res.status).toBe(200);
    const { item } = parse(res);
    expect(item.etag).toBeTruthy();
    expect(item.abstract).toBe(PLACEHOLDER.abstract);
    expect(item.acceptanceScore).toBe(72);
    expect(item.gistUrls).toEqual(['https://example.com/gist-1']);
  });

  it('answers 404 for an entry that is not there and 400 for an id that is not a slug', async () => {
    expect((await h.get(req({ id: 'missing' }), context())).status).toBe(404);
    expect((await h.get(req({ id: '../x' }), context())).status).toBe(400);
  });
});

describe('update', () => {
  async function openEntry() {
    await createPlaceholder();
    return parse(await h.get(req({ id: 'placeholder-session' }), context())).item;
  }

  it('adds one to the version and logs the names of the fields that changed', async () => {
    const opened = await openEntry();
    clock = new Date('2026-12-10T08:00:00.000Z');
    const fields = { ...PLACEHOLDER, title: 'Placeholder Session Title, Revised', level: 200, gistUrls: [] };
    const res = await h.update(req({ id: 'placeholder-session', body: { fields, etag: opened.etag } }), context());
    expect(res.status).toBe(200);
    const { item, unchanged } = parse(res);
    expect(unchanged).toBe(false);
    expect(item.version).toBe(2);
    expect(item.updatedAt).toBe('2026-12-10T08:00:00.000Z');
    expect(item.createdAt).toBe('2026-12-09T10:00:00.000Z');
    expect(item.changeLog.at(-1)).toEqual({
      version: 2,
      at: '2026-12-10T08:00:00.000Z',
      by: USER.oid,
      fields: ['title', 'level', 'gistUrls'],
    });
    const audit = store.audits.at(-1);
    expect(audit.action).toBe('session_catalog_updated');
    expect(audit.details).toEqual({ catalogId: 'placeholder-session', version: 2, fields: ['title', 'level', 'gistUrls'] });
  });

  it('counts each save: three saves that change something make version 4', async () => {
    let item = await openEntry();
    for (const title of ['Placeholder A', 'Placeholder B', 'Placeholder C']) {
      item = parse(await h.update(req({ id: item.catalogId, body: { fields: { ...PLACEHOLDER, title }, etag: item.etag } }), context())).item;
    }
    expect(item.version).toBe(4);
    expect(item.changeLog.map((l) => l.version)).toEqual([1, 2, 3, 4]);
  });

  it('writes nothing and keeps the version when nothing changed', async () => {
    const opened = await openEntry();
    const res = await h.update(req({ id: 'placeholder-session', body: { fields: PLACEHOLDER, etag: opened.etag } }), context());
    expect(parse(res)).toMatchObject({ ok: true, unchanged: true, item: { version: 1 } });
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    expect(store.audits).toHaveLength(1);
  });

  it('refuses a save from a page that opened an older version with 412, and writes nothing', async () => {
    const opened = await openEntry();
    await h.update(req({ id: 'placeholder-session', body: { fields: { ...PLACEHOLDER, title: 'Placeholder Other Tab' }, etag: opened.etag } }), context());
    const res = await h.update(req({ id: 'placeholder-session', body: { fields: { ...PLACEHOLDER, title: 'Placeholder Late' }, etag: opened.etag } }), context());
    expect(res.status).toBe(412);
    expect(parse(res).code).toBe('CONFLICT');
    expect(store.docs.get('placeholder-session').title).toBe('Placeholder Other Tab');
  });

  it('refuses a save without an etag', async () => {
    await openEntry();
    const res = await h.update(req({ id: 'placeholder-session', body: { fields: PLACEHOLDER } }), context());
    expect(res.status).toBe(400);
    expect(parse(res).code).toBe('ETAG_REQUIRED');
  });

  it('keeps only the newest change-log lines', async () => {
    await openEntry();
    const stored = store.docs.get('placeholder-session');
    stored.changeLog = Array.from({ length: MAX_CHANGE_LOG }, (_, i) => ({ version: i + 1, at: 'x', by: null, fields: ['title'] }));
    stored.version = MAX_CHANGE_LOG;
    const res = await h.update(req({ id: 'placeholder-session', body: { fields: { ...PLACEHOLDER, title: 'Placeholder Newest' }, etag: stored._etag } }), context());
    const { item } = parse(res);
    expect(item.changeLog).toHaveLength(MAX_CHANGE_LOG);
    expect(item.changeLog.at(-1).version).toBe(MAX_CHANGE_LOG + 1);
    expect(item.changeLog[0].version).toBe(2);
  });
});

describe('delete', () => {
  it('removes the entry under its etag and writes an audit row', async () => {
    await createPlaceholder();
    const etag = store.docs.get('placeholder-session')._etag;
    const res = await h.remove(req({ id: 'placeholder-session', body: { etag } }), context());
    expect(res.status).toBe(200);
    expect(store.docs.size).toBe(0);
    expect(store.audits.at(-1).action).toBe('session_catalog_deleted');
  });

  it('refuses a delete from an older version with 412', async () => {
    await createPlaceholder();
    const res = await h.remove(req({ id: 'placeholder-session', body: { etag: '"old"' } }), context());
    expect(res.status).toBe(412);
    expect(store.docs.size).toBe(1);
  });
});

describe('who may call it', () => {
  it('asks for the super_admin role on every route and answers the guard refusal, marked no-store', async () => {
    await createPlaceholder();
    const closed = createSessionCatalogHandlers({ guard: deny, store });
    const calls = [
      closed.list(req(), context()),
      closed.get(req({ id: 'placeholder-session' }), context()),
      closed.create(req({ body: { catalogId: 'x', fields: PLACEHOLDER } }), context()),
      closed.update(req({ id: 'placeholder-session', body: { fields: PLACEHOLDER, etag: 'e' } }), context()),
      closed.remove(req({ id: 'placeholder-session', body: { etag: 'e' } }), context()),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(403);
      expect(res.headers['Cache-Control']).toBe('private, no-store');
      expect(res.body).not.toContain('SENTINEL');
    }
    expect(deny.requireRole.mock.calls.every(([, role]) => role === 'super_admin')).toBe(true);
    expect(store.docs.size).toBe(1);
  });
});

describe('what never leaves an entry', () => {
  it('puts no field value in an audit row, a refusal or a log line', async () => {
    const ctx = context();
    await h.create(req({ body: { catalogId: 'placeholder-session', fields: PLACEHOLDER } }), ctx);
    const opened = parse(await h.get(req({ id: 'placeholder-session' }), ctx)).item;
    await h.update(req({ id: 'placeholder-session', body: { fields: { ...PLACEHOLDER, reviewerNotes: 'INTERNAL-REVIEWER-SENTINEL-2' }, etag: opened.etag } }), ctx);
    const bad = await h.create(req({ body: { catalogId: 'p2', fields: { ...PLACEHOLDER, labRepoUrl: 'ftp://INTERNAL-SENTINEL' } } }), ctx);
    const text = JSON.stringify([store.audits, bad.body, ctx.log.mock.calls, ctx.warn.mock.calls, ctx.error.mock.calls]);
    expect(text).not.toContain('SENTINEL');
    expect(text).not.toContain('Placeholder Session Title');
    expect(text).not.toContain('speaker@example.com');
  });

  it('answers a missing container with 503 NOT_PROVISIONED', async () => {
    store.queryDocs.mockRejectedValueOnce(Object.assign(new Error('Resource Not Found'), { code: 404 }));
    const res = await h.list(req(), context());
    expect(res.status).toBe(503);
    expect(parse(res).code).toBe('NOT_PROVISIONED');
  });

  it.each([
    ['get', (h) => h.get(req({ id: 'placeholder-session' }), context())],
    ['update', (h) => h.update(req({ id: 'placeholder-session', body: { fields: PLACEHOLDER, etag: 'e' } }), context())],
    ['remove', (h) => h.remove(req({ id: 'placeholder-session', body: { etag: 'e' } }), context())],
  ])('answers %s with 503 NOT_PROVISIONED, not 404, when the container is missing', async (_name, call) => {
    // What Cosmos throws when the container itself does not exist.
    store.queryDocs.mockRejectedValueOnce(
      Object.assign(new Error('Owner resource does not exist'), { code: 404 })
    );
    const res = await call(h);
    expect(res.status).toBe(503);
    expect(parse(res).code).toBe('NOT_PROVISIONED');
  });

  it('still answers 404 NOT_FOUND for an id the store does not have', async () => {
    const res = await h.get(req({ id: 'no-such-entry' }), context());
    expect(res.status).toBe(404);
    expect(parse(res).code).toBe('NOT_FOUND');
  });

  it('reads one entry from its own partition only', async () => {
    await h.create(req({ body: { catalogId: 'placeholder-session', fields: PLACEHOLDER } }), context());
    await h.get(req({ id: 'placeholder-session' }), context());
    const [, query, params, options] = store.queryDocs.mock.calls.at(-1);
    expect(query).toBe(ENTRY_QUERY);
    expect(params).toEqual([{ name: '@id', value: 'placeholder-session' }]);
    expect(options).toEqual({ partitionKey: 'placeholder-session' });
  });

  it('answers an unexpected failure with a fixed sentence', async () => {
    store.queryDocs.mockRejectedValueOnce(new Error('INTERNAL-SENTINEL database said something'));
    const res = await h.get(req({ id: 'placeholder-session' }), context());
    expect(res.status).toBe(500);
    expect(res.body).not.toContain('SENTINEL');
  });
});
