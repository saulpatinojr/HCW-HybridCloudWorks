/**
 * The profile and sheet routes (#2451; design: docs/architecture/session-profiles.md,
 * build steps T2b and T2c): saving a profile, the sheet PDF's upload,
 * download, replace and removal, the order of steps when something fails,
 * and that entries without a profile are answered exactly as before. Every
 * value here is a placeholder; no real talk, venue or person.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSessionCatalogHandlers, LIST_QUERY } from './handlers.js';
import { CONTAINER } from './model.js';

const USER = { oid: 'admin-oid-1', sub: 'admin-sub-1' };
const PDF = Buffer.from('%PDF-1.7\n% placeholder sheet\n%%EOF\n', 'latin1');
const PDF_B64 = PDF.toString('base64');

const FIELDS = Object.freeze({
  title: 'Example Session A',
  status: 'primary',
  shortDescription: 'A placeholder short description.',
  abstract: 'A placeholder abstract.',
  learningObjectives: ['Placeholder one', 'Placeholder two', 'Placeholder three'],
});

function memoryStore() {
  const docs = new Map();
  const audits = [];
  let n = 0;
  const stamp = (doc) => ({ ...doc, _etag: `"etag-${++n}"` });
  const err = (code) => Object.assign(new Error(`code ${code}`), { code });
  return {
    docs,
    audits,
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

function memoryBlobs() {
  const files = new Map();
  const key = (c, p) => `${c}|${p}`;
  return {
    files,
    uploadBlob: vi.fn(async (c, p, bytes, type, options) => {
      if (options?.overwrite === false && files.has(key(c, p))) throw Object.assign(new Error('exists'), { statusCode: 409 });
      files.set(key(c, p), { bytes: Buffer.from(bytes), type });
    }),
    readBlobForDelivery: vi.fn(async (c, p) => {
      const f = files.get(key(c, p));
      return f ? { body: f.bytes, contentType: f.type, etag: 'x', contentLength: f.bytes.length } : null;
    }),
    deleteBlob: vi.fn(async (c, p) => {
      files.delete(key(c, p));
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
let blobs;
let h;
let ids;
beforeEach(() => {
  store = memoryStore();
  blobs = memoryBlobs();
  ids = 0;
  h = createSessionCatalogHandlers({
    guard: allow,
    store,
    blobs,
    now: () => new Date('2026-12-29T10:00:00.000Z'),
    uuid: () => `file-${++ids}`,
  });
});

async function make(catalogId = 'example-session-a', fields = FIELDS) {
  await h.create(req({ body: { catalogId, fields } }), context());
  return store.docs.get(catalogId)._etag;
}
const etagOf = (id = 'example-session-a') => store.docs.get(id)._etag;
const saveProfile = (profile, etag = etagOf(), id = 'example-session-a') =>
  h.saveProfile(req({ id, body: { profile, etag } }), context());
const upload = (body, id = 'example-session-a') =>
  h.uploadSheet(req({ id, body: { name: 'Example Sheet.pdf', contentBase64: PDF_B64, etag: etagOf(id), ...body } }), context());
const sheetBlobs = () => [...blobs.files.keys()].filter((k) => k.startsWith('content|session-catalog/'));

describe('entries without a profile are answered exactly as before', () => {
  it('an entry without a profile is answered exactly as before', async () => {
    await make();
    const { item } = parse(await h.get(req({ id: 'example-session-a' }), context()));
    expect(item).not.toHaveProperty('profile');
    const { items } = parse(await h.list(req(), context()));
    expect(items[0]).not.toHaveProperty('profile');
    expect(Object.keys(items[0]).sort()).toEqual(
      ['catalogId', 'durations', 'level', 'sessionFormat', 'status', 'title', 'tracks', 'updatedAt', 'version'].sort()
    );
  });

  it('reads a list row from the query\'s columns, with no profile when hasProfile is false', async () => {
    store.queryDocs.mockResolvedValueOnce([
      { id: 'example-session-a', title: 'A', hasProfile: false, trackerStatuses: [] },
      { id: 'example-session-b', title: 'B', hasProfile: true, yearCreated: 2026, trackerStatuses: ['approved', 'planned'] },
    ]);
    const { items } = parse(await h.list(req(), context()));
    const byId = Object.fromEntries(items.map((i) => [i.catalogId, i]));
    expect(byId['example-session-a']).not.toHaveProperty('profile');
    expect(byId['example-session-b'].profile).toEqual({
      yearCreated: 2026,
      tracker: { planned: 1, submitted: 0, approved: 1, not_approved: 0 },
    });
  });

  it('the list query names the profile\'s short columns only, never its long text or the sheet', () => {
    expect(LIST_QUERY).toContain('IS_DEFINED(c.profile) AS hasProfile');
    expect(LIST_QUERY).toContain('c.profile.yearCreated AS yearCreated');
    expect(LIST_QUERY).toContain('ARRAY(SELECT VALUE r.status FROM r IN c.profile.tracker) AS trackerStatuses');
    for (const word of ['checklist', 'sheetFile', 'blobPath', 'venue', 'basedOn']) expect(LIST_QUERY).not.toContain(word);
  });
});

describe('PUT cms/session-catalog/{id}/profile', () => {
  it('saves a profile and reads it back, with a new version and a change-log line naming profile only', async () => {
    await make();
    const res = await saveProfile({
      yearCreated: 2026,
      sheetVersion: '1.0',
      tracker: [{ venue: 'Example Event', submittedOn: '2026-12-01', status: 'submitted', extra: 'dropped' }],
    });
    expect(res.status).toBe(200);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    const { item, unchanged } = parse(res);
    expect(unchanged).toBe(false);
    expect(item.version).toBe(2);
    expect(item.changeLog.at(-1).fields).toEqual(['profile']);
    expect(item.profile).toMatchObject({ yearCreated: 2026, sheetVersion: '1.0', basedOn: null, sheet: null });
    expect(item.profile.checklist).toHaveLength(6);
    expect(item.profile.tracker).toEqual([{ venue: 'Example Event', submittedOn: '2026-12-01', status: 'submitted' }]);
    // The title stays the entry's own and is not copied into the profile.
    expect(store.docs.get('example-session-a').profile).not.toHaveProperty('title');
    const audit = store.audits.at(-1);
    expect(audit.action).toBe('session_catalog_profile_updated');
    expect(audit.details).toEqual({ catalogId: 'example-session-a', version: 2, fields: ['profile'] });
  });

  it('a row sent with extra keys is stored and answered with the three keys only', async () => {
    await make();
    const res = await saveProfile({ tracker: [{ venue: 'Example Event', status: 'planned', sessionTitle: 'x', note: 'y' }] });
    expect(parse(res).item.profile.tracker).toEqual([{ venue: 'Example Event', submittedOn: '', status: 'planned' }]);
    expect(store.docs.get('example-session-a').profile.tracker[0]).toEqual({ venue: 'Example Event', submittedOn: '', status: 'planned' });
  });

  it('writes nothing when the profile is the same', async () => {
    await make();
    await saveProfile({ yearCreated: 2026 });
    const calls = store.replaceDocIfMatch.mock.calls.length;
    const res = await saveProfile({ yearCreated: 2026 });
    expect(parse(res).unchanged).toBe(true);
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(calls);
  });

  it('refuses a stale etag with 412 and writes nothing', async () => {
    const old = await make();
    await saveProfile({ yearCreated: 2026 });
    const res = await saveProfile({ yearCreated: 2025 }, old);
    expect(res.status).toBe(412);
    expect(store.docs.get('example-session-a').profile.yearCreated).toBe(2026);
  });

  it('refuses a bad profile with 400 INVALID and writes nothing', async () => {
    await make();
    const res = await saveProfile({ tracker: [{ venue: 'Example Event', status: 'approved' }] });
    expect(res.status).toBe(400);
    expect(parse(res).code).toBe('INVALID');
    expect(store.docs.get('example-session-a')).not.toHaveProperty('profile');
  });

  it('links Based on to an earlier entry with its title, set by the server', async () => {
    await make('example-session-old', { ...FIELDS, title: 'Example Old Session', status: 'retired' });
    await make();
    const res = await saveProfile({ basedOn: { catalogId: 'example-session-old', titleWhenLinked: 'forged' } });
    expect(parse(res).item.profile.basedOn).toEqual({
      catalogId: 'example-session-old',
      titleWhenLinked: 'Example Old Session',
      linkedAt: '2026-12-29T10:00:00.000Z',
    });
  });

  it('refuses a loop in Based on', async () => {
    await make('example-session-b');
    await make();
    await saveProfile({ basedOn: { catalogId: 'example-session-b' } });
    const res = await saveProfile({ basedOn: { catalogId: 'example-session-a' } }, etagOf('example-session-b'), 'example-session-b');
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(/circle/);
  });

  it('keeps the link when the earlier entry is deleted, and the next save keeps it too', async () => {
    await make('example-session-old', { ...FIELDS, title: 'Example Old Session' });
    await make();
    await saveProfile({ basedOn: { catalogId: 'example-session-old' } });
    await h.remove(req({ id: 'example-session-old', body: { etag: etagOf('example-session-old') } }), context());
    const res = await saveProfile({ basedOn: { catalogId: 'example-session-old' }, yearCreated: 2025 });
    expect(res.status).toBe(200);
    expect(parse(res).item.profile.basedOn.titleWhenLinked).toBe('Example Old Session');
  });

  it('the existing PUT keeps a stored profile', async () => {
    await make();
    await saveProfile({ yearCreated: 2027, sheetVersion: '2.0' });
    const before = store.docs.get('example-session-a').profile;
    const res = await h.update(
      req({ id: 'example-session-a', body: { fields: { ...FIELDS, title: 'Example Session A, Revised' }, etag: etagOf() } }),
      context()
    );
    expect(res.status).toBe(200);
    expect(store.docs.get('example-session-a').profile).toEqual(before);
    expect(parse(res).item.changeLog.at(-1).fields).toEqual(['title']);
  });

  it('never takes the sheet\'s details from a request', async () => {
    await make();
    await saveProfile({ sheetFile: { name: 'x.pdf', blobPath: 'session-catalog/example-session-b/x.pdf' } });
    expect(store.docs.get('example-session-a').profile.sheetFile).toBeNull();
  });
});

describe('the sheet PDF', () => {
  it('stores a PDF and downloads it with the right headers', async () => {
    await make();
    const res = await upload();
    expect(res.status).toBe(200);
    const { item } = parse(res);
    expect(item.profile.sheet).toEqual({ name: 'Example Sheet.pdf', bytes: PDF.length, addedAt: '2026-12-29T10:00:00.000Z' });
    expect(res.body).not.toContain('session-catalog/');
    expect(sheetBlobs()).toEqual(['content|session-catalog/example-session-a/file-1.pdf']);
    expect(blobs.uploadBlob.mock.calls[0][3]).toBe('application/pdf');
    expect(blobs.uploadBlob.mock.calls[0][4]).toEqual({ overwrite: false });

    const got = await h.downloadSheet(req({ id: 'example-session-a' }), context());
    expect(got.status).toBe(200);
    expect(got.headers).toMatchObject({
      'Content-Type': 'application/pdf',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    expect(got.headers['Content-Disposition']).toMatch(/^attachment; filename="Example Sheet.pdf"/);
    expect(Buffer.compare(got.body, PDF)).toBe(0);
    expect(store.audits.at(-1)).toMatchObject({ action: 'session_catalog_sheet_read', details: { catalogId: 'example-session-a', bytes: PDF.length } });
  });

  it('starts a profile when the first sheet arrives on an entry without one', async () => {
    await make();
    await upload();
    const stored = store.docs.get('example-session-a').profile;
    expect(stored).toMatchObject({ yearCreated: null, sheetVersion: '', basedOn: null, tracker: [] });
    expect(stored.sheetFile.blobPath).toBe('session-catalog/example-session-a/file-1.pdf');
  });

  it.each([
    ['a renamed non-PDF', { contentBase64: Buffer.from('<html></html>').toString('base64') }, 415, 'NOT_A_PDF'],
    ['a file not named .pdf', { name: 'example.docx' }, 400, 'BAD_FILENAME'],
    ['an empty file', { contentBase64: '' }, 400, 'EMPTY_FILE'],
    ['a bad etag', { etag: '"stale"' }, 412, 'CONFLICT'],
    ['no etag', { etag: '' }, 400, 'ETAG_REQUIRED'],
  ])('refuses %s before any blob is touched', async (_, body, status, code) => {
    await make();
    const res = await upload(body);
    expect(res.status).toBe(status);
    expect(parse(res).code).toBe(code);
    expect(blobs.uploadBlob).not.toHaveBeenCalled();
    expect(store.docs.get('example-session-a')).not.toHaveProperty('profile');
  });

  it('refuses a file over 10 MB with 413', async () => {
    await make();
    const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]).toString('base64');
    const res = await upload({ contentBase64: big });
    expect(res.status).toBe(413);
    expect(blobs.uploadBlob).not.toHaveBeenCalled();
  });

  it('replace removes the old blob only after the entry is saved', async () => {
    await make();
    await upload();
    const order = [];
    const save = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementationOnce(async (...args) => {
      const out = await save(...args);
      order.push('entry saved');
      return out;
    });
    blobs.deleteBlob.mockImplementationOnce(async (c, p) => {
      order.push(`removed ${p}`);
      blobs.files.delete(`${c}|${p}`);
    });
    const res = await upload();
    expect(res.status).toBe(200);
    expect(order).toEqual(['entry saved', 'removed session-catalog/example-session-a/file-1.pdf']);
    expect(sheetBlobs()).toEqual(['content|session-catalog/example-session-a/file-2.pdf']);
    expect(store.audits.at(-1).details).toMatchObject({ replaced: true, bytes: PDF.length });
    expect(store.audits.at(-1).details).not.toHaveProperty('oldSheetLeft');
  });

  it('a replace whose entry save fails removes the new blob again', async () => {
    await make();
    await upload();
    store.replaceDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('lost race'), { code: 412 }));
    const res = await upload();
    expect(res.status).toBe(412);
    expect(sheetBlobs()).toEqual(['content|session-catalog/example-session-a/file-1.pdf']);
    expect(store.docs.get('example-session-a').profile.sheetFile.blobPath).toBe('session-catalog/example-session-a/file-1.pdf');
  });

  it('a save that landed but whose answer was lost keeps the new sheet and removes the old one', async () => {
    await make();
    await upload();
    const save = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementationOnce(async (...args) => {
      await save(...args);
      throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    });
    const res = await upload();
    expect(res.status).toBe(200);
    expect(parse(res).item.etag).toBe(etagOf());
    expect(store.docs.get('example-session-a').profile.sheetFile.blobPath).toBe('session-catalog/example-session-a/file-2.pdf');
    expect(sheetBlobs()).toEqual(['content|session-catalog/example-session-a/file-2.pdf']);
    expect((await h.downloadSheet(req({ id: 'example-session-a' }), context())).status).toBe(200);
  });

  it('a save that failed and did not land removes the new blob and keeps the old one', async () => {
    await make();
    await upload();
    store.replaceDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
    const res = await upload();
    expect(res.status).toBe(500);
    expect(sheetBlobs()).toEqual(['content|session-catalog/example-session-a/file-1.pdf']);
  });

  it('a failed save that cannot be checked deletes neither blob', async () => {
    await make();
    await upload();
    const lost = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    store.replaceDocIfMatch.mockImplementationOnce(async () => {
      store.queryDocs.mockRejectedValueOnce(lost);
      throw lost;
    });
    const res = await upload();
    expect(res.status).toBe(500);
    expect(blobs.deleteBlob).not.toHaveBeenCalled();
    expect(sheetBlobs()).toHaveLength(2);
  });

  it.each([
    ['removeSheet', 'replaceDocIfMatch', 412],
    ['removeSheet', 'replaceDocIfMatch', 404],
    ['remove', 'deleteDocIfMatch', 412],
    ['remove', 'deleteDocIfMatch', 404],
  ])('%s says the PDF was deleted when %s loses the race after it (%i)', async (route, verb, code) => {
    await make();
    await upload();
    store[verb].mockRejectedValueOnce(Object.assign(new Error('lost race'), { code }));
    const res = await h[route](req({ id: 'example-session-a', body: { etag: etagOf() } }), context());
    expect(res.status).toBe(412);
    expect(parse(res).code).toBe('CONFLICT');
    expect(parse(res).error).toMatch(/^The PDF was deleted, but/);
    expect(sheetBlobs()).toEqual([]);
  });

  it('says nothing was saved when an entry with no PDF loses the race', async () => {
    await make();
    store.deleteDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('lost race'), { code: 412 }));
    const res = await h.remove(req({ id: 'example-session-a', body: { etag: etagOf() } }), context());
    expect(res.status).toBe(412);
    expect(parse(res).error).toMatch(/nothing was saved/);
  });

  it('a replace whose removal of the old blob fails keeps the new sheet and says so in the audit row', async () => {
    await make();
    await upload();
    blobs.deleteBlob.mockRejectedValueOnce(new Error('storage unavailable'));
    const res = await upload();
    expect(res.status).toBe(200);
    expect(parse(res).item.profile.sheet.bytes).toBe(PDF.length);
    expect(store.docs.get('example-session-a').profile.sheetFile.blobPath).toBe('session-catalog/example-session-a/file-2.pdf');
    expect(store.audits.at(-1).details.oldSheetLeft).toBe(true);
  });

  it('removes the sheet under the etag: the blob first, then the entry', async () => {
    await make();
    await upload();
    const res = await h.removeSheet(req({ id: 'example-session-a', body: { etag: etagOf() } }), context());
    expect(res.status).toBe(200);
    expect(parse(res).item.profile.sheet).toBeNull();
    expect(sheetBlobs()).toEqual([]);
    expect((await h.downloadSheet(req({ id: 'example-session-a' }), context())).status).toBe(404);
  });

  it('refuses to remove a sheet from a stale tab before touching the blob', async () => {
    const old = await make();
    await upload();
    const res = await h.removeSheet(req({ id: 'example-session-a', body: { etag: old } }), context());
    expect(res.status).toBe(412);
    expect(blobs.deleteBlob).not.toHaveBeenCalled();
    expect(sheetBlobs()).toHaveLength(1);
  });

  it('answers 404 for an entry with no sheet, and for a stored path that is not this entry\'s own', async () => {
    await make();
    expect((await h.downloadSheet(req({ id: 'example-session-a' }), context())).status).toBe(404);
    const doc = store.docs.get('example-session-a');
    doc.profile = { sheetFile: { name: 'x.pdf', blobPath: 'doc-vault/other/x.pdf' } };
    blobs.files.set('content|doc-vault/other/x.pdf', { bytes: PDF, type: 'application/pdf' });
    expect((await h.downloadSheet(req({ id: 'example-session-a' }), context())).status).toBe(404);
    expect(blobs.readBlobForDelivery).not.toHaveBeenCalled();
  });

  it('deleting an entry removes its blob', async () => {
    await make();
    await upload();
    const res = await h.remove(req({ id: 'example-session-a', body: { etag: etagOf() } }), context());
    expect(res.status).toBe(200);
    expect(store.docs.size).toBe(0);
    expect(sheetBlobs()).toEqual([]);
  });

  it('deleting an entry from a stale tab touches no blob', async () => {
    const old = await make();
    await upload();
    const res = await h.remove(req({ id: 'example-session-a', body: { etag: old } }), context());
    expect(res.status).toBe(412);
    expect(blobs.deleteBlob).not.toHaveBeenCalled();
  });

  it('puts neither the file name, its contents nor its place in an audit row or a log line', async () => {
    const ctx = context();
    await make();
    await h.uploadSheet(
      req({ id: 'example-session-a', body: { name: 'SHEET-NAME-SENTINEL.pdf', contentBase64: PDF_B64, etag: etagOf() } }),
      ctx
    );
    await h.downloadSheet(req({ id: 'example-session-a' }), ctx);
    const text = JSON.stringify([store.audits, ctx.log.mock.calls, ctx.warn.mock.calls, ctx.error.mock.calls]);
    expect(text).not.toContain('SHEET-NAME-SENTINEL');
    expect(text).not.toContain('session-catalog/');
    expect(text).not.toContain('placeholder sheet');
  });
});

describe('who may call the profile and sheet routes', () => {
  it('asks for the super_admin role on every one and answers the refusal, marked no-store', async () => {
    await make();
    const closed = createSessionCatalogHandlers({ guard: deny, store, blobs });
    const calls = [
      closed.saveProfile(req({ id: 'example-session-a', body: { profile: {}, etag: 'e' } }), context()),
      closed.uploadSheet(req({ id: 'example-session-a', body: { name: 'a.pdf', contentBase64: PDF_B64, etag: 'e' } }), context()),
      closed.downloadSheet(req({ id: 'example-session-a' }), context()),
      closed.removeSheet(req({ id: 'example-session-a', body: { etag: 'e' } }), context()),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(403);
      expect(res.headers['Cache-Control']).toBe('private, no-store');
    }
    expect(deny.requireRole.mock.calls.every(([, role]) => role === 'super_admin')).toBe(true);
    expect(blobs.uploadBlob).not.toHaveBeenCalled();
    expect(blobs.readBlobForDelivery).not.toHaveBeenCalled();
  });
});
