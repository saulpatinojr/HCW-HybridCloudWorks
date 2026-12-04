/**
 * One piece of work is recorded once (#1983): an import recognises a row
 * entered by hand for the same work, brings back an imported row that was
 * deleted instead of answering "already recorded", and an application's
 * attached list cannot be saved over a newer copy from another tab or cut
 * at its limit without saying so.
 *
 * The store here keeps a version stamp (`_etag`) on every row and refuses a
 * guarded write whose stamp is old with a 412, as the database does, so the
 * races below are the real ones. Programs are made up (`program-example`).
 */
import { describe, it, expect, vi } from 'vitest';
import { createAmbassadorHandlers, importedEvidenceId } from '../ambassador.js';
import { AGENT_USER, defaultCapabilities } from '../agent-content/keys.js';
import { CSV_READERS } from './import-readers.js';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const context = { log: vi.fn(), error: vi.fn() };
const [CLASS_READER] = Object.keys(CSV_READERS);
let counter = 0;
const fixed = { now: () => NOW, uuid: () => `id-${++counter}`, log: { error: vi.fn() } };

const guardAs = (role) => ({
  requireRole: vi.fn(async (_request, required) => {
    const level = { viewer: 1, editor: 2, publisher: 3, super_admin: 4 };
    return level[role] >= level[required]
      ? { user: { oid: 'u1', email: 'owner@example.test' }, role, error: null }
      : { user: null, role: null, error: { status: 403, body: '{}' } };
  }),
});

const makeRequest = ({ params = {}, body, headers = {} } = {}) => ({
  query: { get: () => null },
  params,
  headers: {
    get: (name) => {
      const key = String(name).toLowerCase();
      if (key in headers) return headers[key];
      return key === 'user-agent' ? 'vitest' : null;
    },
  },
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});

const parse = (res) => JSON.parse(res.body);

/** An in-memory store whose rows carry `_etag`, and whose guarded writes are refused with a 412 when it is old. */
function versionedStore(seed = {}) {
  let version = 0;
  const stampOf = (row) => ({ ...row, _etag: `"v${++version}"` });
  const data = new Map(
    Object.entries(seed).map(([name, rows]) => [
      name,
      new Map(rows.map((r) => [r.id, stampOf(r)])),
    ])
  );
  const table = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  const stale = () => Object.assign(new Error('Precondition failed'), { code: 412 });
  return {
    data,
    rows: (name) => [...table(name).values()],
    queryDocs: vi.fn(async (name, _query, params) => {
      const param = (key) => params?.find((p) => p.name === key)?.value;
      const docType = param('@docType');
      const rows = [...table(name).values()].map((r) => ({ ...r }));
      // The import's look for a deleted row recorded from the same record (record-once.js deletedFrom).
      if (param('@sourceModule') !== undefined) {
        return rows
          .filter(
            (r) =>
              r.docType === param('@evidence') &&
              r.sourceModule === param('@sourceModule') &&
              r.sourceId === param('@sourceId') &&
              r.softDeletedAt
          )
          .slice(0, 1);
      }
      return docType ? rows.filter((r) => r.docType === docType && !r.softDeletedAt) : rows;
    }),
    readDoc: vi.fn(async (name, id) => {
      const row = table(name).get(id);
      return row ? { ...row } : null;
    }),
    createDoc: vi.fn(async (name, doc) => {
      if (table(name).has(doc.id)) throw Object.assign(new Error('Conflict'), { code: 409 });
      const row = stampOf(doc);
      table(name).set(doc.id, row);
      return { ...row };
    }),
    upsertDoc: vi.fn(async (name, doc) => {
      const row = stampOf(doc);
      table(name).set(doc.id, row);
      return { ...row };
    }),
    patchDoc: vi.fn(async (name, id, updates, options = {}) => {
      const current = table(name).get(id);
      if (options.ifMatch && current?._etag !== options.ifMatch) throw stale();
      const row = stampOf({ ...current, ...updates });
      table(name).set(id, row);
      return { ...row };
    }),
  };
}

const handlers = (store, role = 'editor') =>
  createAmbassadorHandlers({ guard: guardAs(role), store, ...fixed });

const importFrom = async (h, sourceModule, ids, programIds = []) =>
  parse(
    await h.importEvidence(makeRequest({ body: { sourceModule, ids, programIds } }), context)
  );

/** Every live evidence row for one record, however it was made. */
const rowsFor = (store, predicate) =>
  store.rows('ambassador').filter((r) => r.docType === 'evidence' && !r.softDeletedAt && predicate(r));

const TALK = { id: 'talk-1', eventName: 'Example Conference', date: '2026-08-14T00:00:00.000Z' };
const handMadeTalk = (extra = {}) => ({
  id: 'evidence-hand-1',
  docType: 'evidence',
  title: '  example   conference ',
  date: '2026-08-14',
  sourceModule: 'speaking',
  sourceId: null,
  snapshot: null,
  notes: 'Written by hand before the talk was on its Page',
  programIds: ['program-example'],
  createdAt: '2026-08-15T00:00:00.000Z',
  ...extra,
});

describe('a row entered by hand is recognised by an import of the same work (#1983, line 1)', () => {
  it('links the hand-made row to its source instead of recording a second row', async () => {
    const store = versionedStore({ speakerevents: [TALK], ambassador: [handMadeTalk()] });
    const h = handlers(store);

    const first = await importFrom(h, 'speaking', ['talk-1'], ['program-example']);
    expect(first.created).toEqual([]);
    expect(first.existing).toEqual(['evidence-hand-1']);
    expect(first.linked).toEqual(['evidence-hand-1']);
    expect(store.createDoc).not.toHaveBeenCalled();

    const row = store.data.get('ambassador').get('evidence-hand-1');
    // The link and a snapshot are added; what the owner wrote stays.
    expect(row).toMatchObject({
      sourceId: 'talk-1',
      title: '  example   conference ',
      notes: 'Written by hand before the talk was on its Page',
      snapshot: { title: 'Example Conference', date: '2026-08-14', capturedAt: NOW.toISOString() },
    });

    // From now on it is the talk's row: a second import finds it by its source id.
    const second = await importFrom(h, 'speaking', ['talk-1']);
    expect(second).toMatchObject({ created: [], existing: ['evidence-hand-1'], linked: [] });
    expect(rowsFor(store, (r) => r.date === '2026-08-14')).toHaveLength(1);

    const sources = parse(
      await h.listImportSources(makeRequest({ params: { sourceModule: 'speaking' } }), context)
    );
    expect(sources.items.map((s) => [s.id, s.imported])).toEqual([['talk-1', true]]);
  });

  it('keeps a snapshot the hand-made row already has', async () => {
    const snapshot = { title: 'Typed by hand', date: '2026-08-14', url: null, capturedAt: 'x' };
    const store = versionedStore({ speakerevents: [TALK], ambassador: [handMadeTalk({ snapshot })] });
    await importFrom(handlers(store), 'speaking', ['talk-1']);
    expect(store.data.get('ambassador').get('evidence-hand-1').snapshot).toEqual(snapshot);
  });

  it('does not match a row of another kind, another date, another title, or one already linked', async () => {
    const store = versionedStore({
      speakerevents: [TALK],
      ambassador: [
        handMadeTalk({ id: 'e-manual', sourceModule: 'manual' }),
        handMadeTalk({ id: 'e-other-day', date: '2026-08-15' }),
        handMadeTalk({ id: 'e-other-title', title: 'Example Conference workshop' }),
        handMadeTalk({ id: 'e-linked', sourceId: 'talk-0' }),
        handMadeTalk({ id: 'e-deleted', softDeletedAt: '2026-09-01T00:00:00.000Z' }),
      ],
    });
    const result = await importFrom(handlers(store), 'speaking', ['talk-1']);
    expect(result.linked).toEqual([]);
    expect(result.created.map((e) => e.id)).toEqual([importedEvidenceId('speaking', 'talk-1')]);
    for (const id of ['e-manual', 'e-other-day', 'e-other-title', 'e-deleted']) {
      expect(store.data.get('ambassador').get(id).sourceId, id).toBeNull();
    }
  });

  it('links the older of two matching hand-made rows, and only one of them', async () => {
    const store = versionedStore({
      speakerevents: [TALK],
      ambassador: [
        handMadeTalk({ id: 'e-newer', createdAt: '2026-09-01T00:00:00.000Z' }),
        handMadeTalk({ id: 'e-older', createdAt: '2026-08-15T00:00:00.000Z' }),
      ],
    });
    const result = await importFrom(handlers(store), 'speaking', ['talk-1']);
    expect(result.linked).toEqual(['e-older']);
    expect(store.data.get('ambassador').get('e-newer').sourceId).toBeNull();
  });

  it('does the same for a row of a pasted file', async () => {
    const store = versionedStore({
      ambassador: [
        handMadeTalk({
          id: 'e-class',
          sourceModule: 'manual',
          title: 'Example Course',
          date: '2026-03-02',
        }),
      ],
    });
    const text = [
      'MTM Class ID,Course,Learning Method,Instructor,Start Date,End Date,Location,Students',
      '1001,Example Course,ILT,J. Doe,2026-03-02,2026-03-02,Remote,9',
    ].join('\n');
    const h = handlers(store);
    const first = parse(
      await h.importEvidence(makeRequest({ body: { reader: CLASS_READER, text } }), context)
    );
    expect(first).toMatchObject({ created: [], existing: ['e-class'], linked: ['e-class'] });
    expect(store.data.get('ambassador').get('e-class').sourceId).toBe('mct-class:1001');
    const again = parse(
      await h.importEvidence(makeRequest({ body: { reader: CLASS_READER, text } }), context)
    );
    expect(again).toMatchObject({ created: [], existing: ['e-class'], linked: [] });
    expect(rowsFor(store, (r) => r.date === '2026-03-02')).toHaveLength(1);
  });

  it('two imports racing for the same hand-made row leave one row, linked once', async () => {
    const store = versionedStore({ speakerevents: [TALK], ambassador: [handMadeTalk()] });
    const h = handlers(store);
    // The second import read the list before the first linked the row: it
    // holds the old version, and its link is refused with a 412.
    const listed = await store.queryDocs('ambassador', '', [{ name: '@docType', value: 'evidence' }]);
    await importFrom(h, 'speaking', ['talk-1']);
    store.queryDocs.mockImplementationOnce(async () => listed);
    const second = await importFrom(h, 'speaking', ['talk-1']);
    expect(second).toMatchObject({ created: [], existing: ['evidence-hand-1'], linked: [] });
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(rowsFor(store, () => true)).toHaveLength(1);
  });

  it('leaves no second row when every link is refused because other writes keep getting in first', async () => {
    const store = versionedStore({ speakerevents: [TALK], ambassador: [handMadeTalk()] });
    const realPatch = store.patchDoc.getMockImplementation();
    store.patchDoc.mockImplementation(async (name, id, updates, options = {}) => {
      if (options.ifMatch) throw Object.assign(new Error('Precondition failed'), { code: 412 });
      return realPatch(name, id, updates, options);
    });
    const result = await importFrom(handlers(store), 'speaking', ['talk-1']);
    expect(result).toMatchObject({ created: [], existing: ['evidence-hand-1'], linked: [] });
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(rowsFor(store, () => true)).toHaveLength(1);
    expect(store.data.get('ambassador').get('evidence-hand-1').sourceId).toBeNull();
  });

  it('records a new row when the hand-made row was deleted while the import ran', async () => {
    const store = versionedStore({ speakerevents: [TALK], ambassador: [handMadeTalk()] });
    const h = handlers(store);
    const listed = await store.queryDocs('ambassador', '', [{ name: '@docType', value: 'evidence' }]);
    const row = store.data.get('ambassador').get('evidence-hand-1');
    store.data.get('ambassador').set(row.id, { ...row, softDeletedAt: 'x', _etag: '"gone"' });
    store.queryDocs.mockImplementationOnce(async () => listed);
    const result = await importFrom(h, 'speaking', ['talk-1']);
    expect(result.linked).toEqual([]);
    expect(result.created.map((e) => e.id)).toEqual([importedEvidenceId('speaking', 'talk-1')]);
    expect(rowsFor(store, () => true)).toHaveLength(1);
  });
});

describe('an imported row that was deleted can be imported again (#1983, line 2)', () => {
  it('brings the row back under its own id, from what the source says now, for a publisher', async () => {
    const store = versionedStore({ speakerevents: [TALK] });
    const h = handlers(store, 'publisher');
    const id = importedEvidenceId('speaking', 'talk-1');
    await importFrom(h, 'speaking', ['talk-1']);
    await h.patchEvidence(
      makeRequest({ params: { id }, body: { notes: 'before the delete', requirementId: 'req-old' } }),
      context
    );
    expect(
      (await handlers(store, 'publisher').deleteEvidence(makeRequest({ params: { id } }), context))
        .status
    ).toBe(200);

    const sources = parse(
      await h.listImportSources(makeRequest({ params: { sourceModule: 'speaking' } }), context)
    );
    expect(sources.items.map((s) => s.imported)).toEqual([false]);

    store.data.get('speakerevents').set('talk-1', { ...TALK, eventName: 'Example Conference 2026' });
    const again = await importFrom(h, 'speaking', ['talk-1'], ['program-example']);
    expect(again.restored).toEqual([id]);
    expect(again.existing).toEqual([]);
    expect(again.created.map((e) => e.id)).toEqual([id]);
    const row = store.data.get('ambassador').get(id);
    expect(row).toMatchObject({
      softDeletedAt: null,
      title: 'Example Conference 2026',
      programIds: ['program-example'],
      notes: '',
      // The requirement it was filed against belonged to its old filing.
      requirementId: null,
      createdAt: NOW.toISOString(),
    });
    expect(rowsFor(store, () => true)).toHaveLength(1);

    const third = await importFrom(h, 'speaking', ['talk-1']);
    expect(third).toMatchObject({ created: [], existing: [id], restored: [] });
  });

  it('two imports racing to bring it back leave one live row', async () => {
    const store = versionedStore({ speakerevents: [TALK] });
    const h = handlers(store, 'publisher');
    const id = importedEvidenceId('speaking', 'talk-1');
    await importFrom(h, 'speaking', ['talk-1']);
    await handlers(store, 'publisher').deleteEvidence(makeRequest({ params: { id } }), context);
    // The other import brings it back between this one's read and its write.
    const realQuery = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (name, query, params) => {
      const found = await realQuery(name, query, params);
      if (params?.some((p) => p.name === '@sourceModule')) {
        const rows = store.data.get('ambassador');
        for (const row of found) {
          rows.set(row.id, { ...rows.get(row.id), softDeletedAt: null, _etag: '"other"' });
        }
      }
      return found;
    });
    const result = await importFrom(h, 'speaking', ['talk-1']);
    expect(result.created).toEqual([]);
    expect(result.restored).toEqual([]);
    expect(result.existing).toEqual([id]);
    expect(rowsFor(store, () => true)).toHaveLength(1);
  });
});

describe('only a caller who may delete a row can bring it back by importing it (#1983 review)', () => {
  const deletedImport = async () => {
    const store = versionedStore({ speakerevents: [TALK] });
    const id = importedEvidenceId('speaking', 'talk-1');
    await importFrom(handlers(store), 'speaking', ['talk-1']);
    await handlers(store, 'publisher').deleteEvidence(makeRequest({ params: { id } }), context);
    store.patchDoc.mockClear();
    return { store, id };
  };

  it('an editor import answers the deleted row as already recorded and writes nothing', async () => {
    const { store, id } = await deletedImport();
    const result = await importFrom(handlers(store, 'editor'), 'speaking', ['talk-1']);
    expect(result).toMatchObject({ created: [], existing: [id], restored: [] });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.data.get('ambassador').get(id).softDeletedAt).toBeTruthy();
  });

  it('an import through a key that is not a person writes nothing, whatever its role', async () => {
    const { store, id } = await deletedImport();
    // Every switch on, so the key may read the source and only the delete rule is left to refuse.
    const allOn = Object.fromEntries(Object.keys(defaultCapabilities()).map((k) => [k, true]));
    store.data.set(
      'admin_config',
      new Map([['agent_content_key:koda', { id: 'agent_content_key:koda', capabilities: allOn }]])
    );
    const guard = { requireRole: vi.fn(async () => ({ user: AGENT_USER, role: 'super_admin', error: null })) };
    const h = createAmbassadorHandlers({ guard, store, ...fixed });
    const result = await importFrom(h, 'speaking', ['talk-1']);
    expect(result).toMatchObject({ created: [], existing: [id], restored: [] });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.data.get('ambassador').get(id).softDeletedAt).toBeTruthy();
  });

  it('a publisher import brings it back', async () => {
    const { store, id } = await deletedImport();
    const result = await importFrom(handlers(store, 'publisher'), 'speaking', ['talk-1']);
    expect(result.restored).toEqual([id]);
    expect(store.data.get('ambassador').get(id).softDeletedAt).toBeNull();
  });
});

describe('a linked hand-made row that was deleted is not recorded a second time (#1983 review)', () => {
  const deletedLinkedRow = async () => {
    const store = versionedStore({ speakerevents: [TALK], ambassador: [handMadeTalk()] });
    await importFrom(handlers(store), 'speaking', ['talk-1'], ['program-example']);
    expect(store.data.get('ambassador').get('evidence-hand-1').sourceId).toBe('talk-1');
    await handlers(store, 'publisher').deleteEvidence(
      makeRequest({ params: { id: 'evidence-hand-1' } }),
      context
    );
    store.patchDoc.mockClear();
    store.createDoc.mockClear();
    return store;
  };

  it('an editor import answers the deleted row as already recorded and writes nothing', async () => {
    const store = await deletedLinkedRow();
    const result = await importFrom(handlers(store, 'editor'), 'speaking', ['talk-1']);
    expect(result).toMatchObject({ created: [], existing: ['evidence-hand-1'], restored: [] });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.data.get('ambassador').get('evidence-hand-1').softDeletedAt).toBeTruthy();
    expect(store.data.get('ambassador').has(importedEvidenceId('speaking', 'talk-1'))).toBe(false);
  });

  it('a publisher import brings back the same row, under its own id', async () => {
    const store = await deletedLinkedRow();
    const result = await importFrom(handlers(store, 'publisher'), 'speaking', ['talk-1']);
    expect(result.restored).toEqual(['evidence-hand-1']);
    expect(result.created.map((e) => e.id)).toEqual(['evidence-hand-1']);
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.data.get('ambassador').get('evidence-hand-1')).toMatchObject({
      softDeletedAt: null,
      requirementId: null,
      sourceId: 'talk-1',
    });
    expect(store.data.get('ambassador').has(importedEvidenceId('speaking', 'talk-1'))).toBe(false);
    expect(rowsFor(store, () => true)).toHaveLength(1);
  });
});

describe('a linked hand-made row is filed under the programs of the import (#1983 review)', () => {
  it('adds them after its own, each once', async () => {
    const store = versionedStore({
      speakerevents: [TALK],
      ambassador: [handMadeTalk({ programIds: ['program-example', 'program-other'] })],
    });
    await importFrom(handlers(store), 'speaking', ['talk-1'], ['program-second', 'program-example']);
    expect(store.data.get('ambassador').get('evidence-hand-1').programIds).toEqual([
      'program-example',
      'program-other',
      'program-second',
    ]);
  });

  it('leaves a row filed under no program as it is, since it already counts for every program', async () => {
    const store = versionedStore({
      speakerevents: [TALK],
      ambassador: [handMadeTalk({ programIds: [] })],
    });
    await importFrom(handlers(store), 'speaking', ['talk-1'], ['program-second']);
    expect(store.data.get('ambassador').get('evidence-hand-1').programIds).toEqual([]);
  });
});

describe("an application's attached list (#1983, line 3)", () => {
  const application = {
    id: 'application-1',
    docType: 'application',
    programId: 'program-example',
    status: 'interested',
    evidenceIds: ['e1'],
    history: [],
  };

  it('refuses a save made from an older copy, and writes nothing', async () => {
    const store = versionedStore({ ambassador: [application] });
    const h = handlers(store);
    const read = store.data.get('ambassador').get('application-1')._etag;
    // Another tab attaches e2.
    const other = await h.patchApplication(
      makeRequest({ params: { id: 'application-1' }, body: { evidenceIds: ['e1', 'e2'] }, headers: { 'if-match': read } }),
      context
    );
    expect(other.status).toBe(200);
    // This tab, still holding the first copy, ticks e3.
    const stale = await h.patchApplication(
      makeRequest({ params: { id: 'application-1' }, body: { evidenceIds: ['e1', 'e3'] }, headers: { 'if-match': read } }),
      context
    );
    expect(stale.status).toBe(409);
    expect(parse(stale)).toEqual({
      error: 'The application changed since it was read; reload and try again',
      code: 'CONFLICT',
    });
    expect(store.data.get('ambassador').get('application-1').evidenceIds).toEqual(['e1', 'e2']);

    // With the copy it reads again, the tick goes through and keeps e2.
    const fresh = store.data.get('ambassador').get('application-1')._etag;
    const retried = await h.patchApplication(
      makeRequest({ params: { id: 'application-1' }, body: { evidenceIds: ['e1', 'e2', 'e3'] }, headers: { 'if-match': fresh } }),
      context
    );
    expect(retried.status).toBe(200);
    expect(parse(retried).item.evidenceIds).toEqual(['e1', 'e2', 'e3']);
  });

  it('a save that names no version, or any version, is written as before', async () => {
    const store = versionedStore({ ambassador: [application] });
    const h = handlers(store);
    for (const headers of [{}, { 'if-match': '*' }]) {
      const res = await h.patchApplication(
        makeRequest({ params: { id: 'application-1' }, body: { notes: 'x' }, headers }),
        context
      );
      expect(res.status).toBe(200);
    }
  });

  it('refuses more than 500 attached rows with a message, instead of cutting the list', async () => {
    const store = versionedStore({ ambassador: [application] });
    const h = handlers(store);
    const ids = Array.from({ length: 501 }, (_, i) => `e${i}`);
    const res = await h.patchApplication(
      makeRequest({ params: { id: 'application-1' }, body: { evidenceIds: ids } }),
      context
    );
    expect(res.status).toBe(400);
    expect(parse(res).error).toBe('evidenceIds must hold at most 500 ids (501 sent)');
    expect(store.data.get('ambassador').get('application-1').evidenceIds).toEqual(['e1']);
    // Blanks and repeats are dropped before counting: 500 ids sent twice are 500.
    const repeated = await h.patchApplication(
      makeRequest({
        params: { id: 'application-1' },
        body: { evidenceIds: [...ids.slice(0, 500), ...ids.slice(0, 500), '', '  '] },
      }),
      context
    );
    expect(repeated.status).toBe(200);
    expect(parse(repeated).item.evidenceIds).toEqual(ids.slice(0, 500));
    const full = await h.patchApplication(
      makeRequest({ params: { id: 'application-1' }, body: { evidenceIds: ids.slice(0, 500) } }),
      context
    );
    expect(full.status).toBe(200);
  });
});
