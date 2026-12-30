/**
 * What a piece covers, through the routes that write and answer it: the
 * save (content-update.js), the create (content-create.js), the admin
 * answer clean-up (page-links/origin-ref.js), the public piece
 * (public-read-content.js) and "which pieces name this record" on the
 * record route (record-sources/handlers.js).
 */
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER } from '../agent-content/keys.js';
import { answerWithoutHiddenOrigins } from '../page-links/origin-ref.js';
import { createPublicReadHandlers } from '../public-reads.js';
import { createRecordSourceHandlers } from '../record-sources/handlers.js';
import { createContentCreateHandler } from './content-create.js';
import { createContentUpdateHandler } from './content-update.js';
import { RELATIONS_MAX } from './relation-rules.js';
import { publicRelationsOf } from './relations-public.js';
import { RELATIONS_CHANGED, RELATION_SOURCE_REFUSED } from './relations-save.js';
import {
  CLOSED_LAB_REF,
  LIVE_PIECE,
  OPEN_LAB_FACTS,
  OPEN_LAB_REF,
  PERSON,
  keyRecord,
  storeOf,
} from './relations.test-helper.js';

const context = () => ({ log: vi.fn(), error: vi.fn(), warn: vi.fn() });
const parse = (response) => JSON.parse(response.body);

const guardFor = (user, role = 'editor') => ({
  requireRole: vi.fn(async () => ({ user, role, error: null })),
});

const post = (body) => ({
  method: 'POST',
  headers: { get: () => null },
  json: async () => body,
});

const CERT = { source: 'certifications', id: 'example-cert' };
const PIPELINE_ONLY = keyRecord({ 'admin.pipeline': true, 'admin.spotlight': false, 'admin.enhanced': false });

/** A store for the save: one stored piece, an optional agent key record, and what was written. */
function saveStore({ stored = {}, record = null } = {}) {
  return {
    readDoc: vi.fn(async (container, id) => {
      if (container === 'admin_config') return record && id === record.id ? record : null;
      return { id: 'piece-1', Title: 'Example piece', contentStatus: 'inspected', _etag: 'etag-1', ...stored };
    }),
    patchDoc: vi.fn(async () => ({})),
    upsertDoc: vi.fn(async (_container, doc) => doc),
    queryDocs: vi.fn(async () => []),
  };
}

const saved = (store) => store.patchDoc.mock.calls[0]?.[2];

describe('a save that names what the piece covers', () => {
  const save = (store, user, relations, auditDenial = null) =>
    createContentUpdateHandler({ guard: guardFor(user), store, auditDenial, env: {} })(
      post({ contentId: 'piece-1', updates: { relations } }),
      context()
    );

  it('stores the references and nothing else that was sent with them', async () => {
    const store = saveStore();
    const sent = [
      { ...OPEN_LAB_REF, title: 'A name the browser knew', url: 'https://example.com/x', found: true },
      { ...OPEN_LAB_REF },
      { source: 'workshops', id: 'example-1' },
      CERT,
    ];
    const response = await save(store, PERSON, sent);
    expect(response.status).toBe(200);
    expect(saved(store).relations).toEqual([OPEN_LAB_REF, CERT]);
    // The version row and the audit row name the field, as for any other.
    const version = store.upsertDoc.mock.calls.find(([container]) => container === 'content_versions')[1];
    expect(version.updatedFields).toEqual(['relations']);
  });

  it('refuses a value that is not a list, and more references than a piece may keep', async () => {
    const tooMany = Array.from({ length: RELATIONS_MAX + 1 }, (_, i) => ({ source: 'labs', id: `example-${i}` }));
    for (const relations of ['labs', { source: 'labs', id: 'x' }, tooMany]) {
      const store = saveStore();
      const response = await save(store, PERSON, relations);
      expect(response.status, JSON.stringify(relations).slice(0, 40)).toBe(400);
      expect(store.patchDoc).not.toHaveBeenCalled();
    }
  });

  it('never lets a piece name itself, and clears the list with null', async () => {
    const store = saveStore();
    await save(store, PERSON, [{ source: 'content', id: 'piece-1' }, OPEN_LAB_REF]);
    expect(saved(store).relations).toEqual([OPEN_LAB_REF]);
    const cleared = saveStore({ stored: { relations: [OPEN_LAB_REF] } });
    await save(cleared, PERSON, null);
    expect(saved(cleared).relations).toEqual([]);
  });

  it('refuses an agent key a source its switches do not open, writes it down and saves nothing', async () => {
    const store = saveStore({ record: PIPELINE_ONLY });
    const auditDenial = vi.fn();
    const response = await save(store, AGENT_USER, [CERT], auditDenial);
    expect(response.status).toBe(403);
    expect(parse(response).error).toBe(RELATION_SOURCE_REFUSED);
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(auditDenial).toHaveBeenCalledTimes(1);
  });

  it('keeps the relations an agent key was never shown when the key saves its own', async () => {
    const store = saveStore({ record: PIPELINE_ONLY, stored: { relations: [CERT] } });
    const design = { source: 'designs', id: 'example:design' };
    const response = await save(store, AGENT_USER, [design]);
    expect(response.status).toBe(200);
    expect(saved(store).relations).toEqual([design, CERT]);
  });

  it('writes the list only if the piece is still as it was read', async () => {
    const store = saveStore();
    await save(store, PERSON, [OPEN_LAB_REF]);
    expect(store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: 'etag-1' });
  });

  it('answers 409 with a fixed sentence when the piece changed in between, and writes nothing', async () => {
    const store = saveStore();
    const changed = Object.assign(new Error('example database text'), { code: 412 });
    store.patchDoc = vi.fn(async () => Promise.reject(changed));
    const response = await save(store, PERSON, [OPEN_LAB_REF]);
    expect(response.status).toBe(409);
    expect(parse(response)).toEqual({ error: RELATIONS_CHANGED, code: 'CONFLICT' });
    // No version row and no audit row for a save that did not land.
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it('does not guard a save that names other fields, and answers its failures as before', async () => {
    const store = saveStore();
    const other = (updates) =>
      createContentUpdateHandler({ guard: guardFor(PERSON), store, env: {} })(
        post({ contentId: 'piece-1', updates }),
        context()
      );
    await other({ Title: 'A new title' });
    expect(store.patchDoc.mock.calls[0]).toHaveLength(3);
    const changed = Object.assign(new Error('example database text'), { code: 412 });
    store.patchDoc = vi.fn(async () => Promise.reject(changed));
    const response = await other({ Title: 'Another title' });
    expect(response.status).toBe(500);
    expect(response.body).not.toContain('example database text');
  });

  it('leaves the stored list alone when the save does not name it', async () => {
    const store = saveStore({ stored: { relations: [CERT] } });
    await createContentUpdateHandler({ guard: guardFor(PERSON), store, env: {} })(
      post({ contentId: 'piece-1', updates: { Title: 'A new title' } }),
      context()
    );
    expect(saved(store)).not.toHaveProperty('relations');
  });
});

describe('a create that names what the piece covers', () => {
  const create = (store, user, relations) =>
    createContentCreateHandler({ guard: guardFor(user), store, env: {}, uuid: () => 'new-piece' })(
      post({ data: { Title: 'Example new piece', relations }, runEditorialCritique: false }),
      context()
    );
  const createStore = (record = null) => ({
    queryDocs: vi.fn(async () => []),
    upsertDoc: vi.fn(async (_container, doc) => doc),
    readDoc: vi.fn(async (container, id) =>
      container === 'admin_config' && record && id === record.id ? record : null
    ),
  });
  const created = (store) => store.upsertDoc.mock.calls.find(([container]) => container === 'content')?.[1];

  it('stores the clean references', async () => {
    const store = createStore();
    const response = await create(store, PERSON, [{ ...OPEN_LAB_REF, title: 'A copied name' }, 'not a reference']);
    expect(response.status).toBe(200);
    expect(created(store).relations).toEqual([OPEN_LAB_REF]);
  });

  it('refuses a value that is not a list, and an agent key a hidden source, and creates nothing', async () => {
    const wrong = createStore();
    expect((await create(wrong, PERSON, 'labs')).status).toBe(400);
    expect(created(wrong)).toBeUndefined();
    const hidden = createStore(PIPELINE_ONLY);
    expect((await create(hidden, AGENT_USER, [CERT])).status).toBe(403);
    expect(created(hidden)).toBeUndefined();
  });
});

describe('an admin answer', () => {
  const answer = { status: 200, headers: {}, body: JSON.stringify({ item: { id: 'piece-1', relations: [OPEN_LAB_REF, CERT] } }) };

  it('names each related record for a person', async () => {
    const out = parse(await answerWithoutHiddenOrigins(storeOf(), PERSON, answer));
    expect(out.item.relations[0]).toEqual({ ...OPEN_LAB_REF, ...OPEN_LAB_FACTS, found: true });
    expect(out.item.relations[1]).toEqual({ ...CERT, found: false });
  });

  it('leaves out the related records an agent key may not read', async () => {
    const out = parse(await answerWithoutHiddenOrigins(storeOf({ record: PIPELINE_ONLY }), AGENT_USER, answer));
    expect(out.item.relations).toEqual([]);
  });
});

describe('the public piece', () => {
  const request = (slugOrId) => ({ method: 'GET', query: { get: () => null }, params: { slugOrId } });
  const piece = (relations) => ({ ...LIVE_PIECE, id: 'piece-1', slug: 'example-piece', relations });
  const handlersOver = (doc) => {
    return createPublicReadHandlers({ store: storeOf({ rows: { content: [doc] } }), publicRelationsOf });
  };

  it('carries only the related records that are themselves public, by name and link', async () => {
    const doc = piece([
      { ...OPEN_LAB_REF, title: 'A stale stored name' },
      CLOSED_LAB_REF,
      { source: 'certifications', id: 'cert-hidden' },
      { source: 'certifications', id: 'cert-shown' },
    ]);
    const body = parse(await handlersOver(doc).getContent(request('piece-1'), context()));
    expect(body.item.relations).toEqual([
      { ...OPEN_LAB_REF, ...OPEN_LAB_FACTS },
      {
        source: 'certifications',
        id: 'cert-shown',
        title: 'Example Certification',
        url: 'https://example.com/verify/shown',
      },
    ]);
    expect(res(body)).not.toContain('cert-hidden');
    expect(res(body)).not.toContain('A stale stored name');
  });

  it('carries no such field when nothing related is public, or nothing is related', async () => {
    for (const relations of [undefined, [], [CLOSED_LAB_REF], [{ source: 'certifications', id: 'cert-hidden' }]]) {
      const body = parse(await handlersOver(piece(relations)).getContent(request('piece-1'), context()));
      expect(body.item, JSON.stringify(relations)).not.toHaveProperty('relations');
    }
  });

  it('works out the same list for a piece found by its slug', async () => {
    const doc = piece([OPEN_LAB_REF]);
    const store = storeOf();
    store.readDoc = vi.fn(async () => null);
    store.queryDocs = vi.fn(async (container, query) =>
      container === 'content' && query.includes('c["slug"] = @slug') ? [doc] : []
    );
    const body = parse(
      await createPublicReadHandlers({ store, publicRelationsOf }).getContent(request('example-piece'), context())
    );
    expect(body.item.relations).toEqual([{ ...OPEN_LAB_REF, ...OPEN_LAB_FACTS }]);
    // The slug lookup asks for the stored list, which the allowlist alone would not select.
    const slugQuery = store.queryDocs.mock.calls.find(([, query]) => query.includes('@slug'))[1];
    expect(slugQuery).toContain('c["relations"]');
  });

  it('answers no relations at all when the route was given no reader of them', async () => {
    const doc = piece([OPEN_LAB_REF]);
    const store = storeOf({ rows: { content: [doc] } });
    const body = parse(await createPublicReadHandlers({ store }).getContent(request('piece-1'), context()));
    // Never the stored list: with no reader, the field is simply absent.
    expect(body.item).not.toHaveProperty('relations');
  });

  it('never lists relations on the public list route', async () => {
    const store = storeOf({ rows: { content: [piece([OPEN_LAB_REF])] } });
    const list = await createPublicReadHandlers({ store }).listContent(
      { method: 'GET', query: { get: () => null }, params: {} },
      context()
    );
    expect(res(parse(list))).not.toContain('relations');
  });
});

/** An answer as text, to look for something that must not be in it. */
function res(body) {
  return JSON.stringify(body);
}

describe('GET cms/records/content?relatedSource=&relatedId=', () => {
  const request = (source, query) => ({
    method: 'GET',
    params: { source },
    query: new URLSearchParams(query),
    headers: { get: () => null },
  });
  const naming = { ...LIVE_PIECE, id: 'piece-names-it', relations: [OPEN_LAB_REF] };
  const rows = { content: [naming, { ...LIVE_PIECE, id: 'piece-does-not' }] };
  const related = { relatedSource: 'labs', relatedId: OPEN_LAB_REF.id };

  it('answers the live pieces that name the record, and says which record it was asked about', async () => {
    const handlers = createRecordSourceHandlers({ guard: guardFor(PERSON), store: storeOf({ rows }) });
    const response = await handlers.listRecords(request('content', related), context());
    expect(response.status).toBe(200);
    const body = parse(response);
    expect(body.rows.map((row) => row.id)).toEqual(['piece-names-it']);
    expect(body.total).toBe(1);
    expect(body.relatedTo).toEqual(OPEN_LAB_REF);
  });

  it('answers an ordinary list, with no such marker, when the two are not given', async () => {
    const handlers = createRecordSourceHandlers({ guard: guardFor(PERSON), store: storeOf({ rows }) });
    const body = parse(await handlers.listRecords(request('content', {}), context()));
    expect(body).not.toHaveProperty('relatedTo');
    expect(body.rows).toHaveLength(2);
  });

  it('refuses two values that name no record', async () => {
    const handlers = createRecordSourceHandlers({ guard: guardFor(PERSON), store: storeOf({ rows }) });
    for (const query of [{ relatedSource: 'labs' }, { relatedId: 'x' }, { relatedSource: 'recordings', relatedId: 'rec-1' }]) {
      const response = await handlers.listRecords(request('content', query), context());
      expect(response.status, JSON.stringify(query)).toBe(400);
      expect(parse(response).code).toBe('INVALID');
    }
  });

  it('means nothing on a source other than the live pieces', async () => {
    const handlers = createRecordSourceHandlers({ guard: guardFor(PERSON), store: storeOf({ rows }) });
    const body = parse(await handlers.listRecords(request('labs', related), context()));
    expect(body).not.toHaveProperty('relatedTo');
  });

  it('asks an agent key for the switch of the record’s own Page as well', async () => {
    const auditDenial = vi.fn();
    const store = storeOf({ rows, record: PIPELINE_ONLY });
    const handlers = createRecordSourceHandlers({ guard: guardFor(AGENT_USER), store, auditDenial });
    const refused = await handlers.listRecords(request('content', related), context());
    expect(refused.status).toBe(403);
    expect(auditDenial.mock.calls[0][0]).toMatchObject({ reason: 'section-off', section: 'admin.enhanced' });
    // With both switches on, the same key is answered.
    const both = storeOf({ rows, record: keyRecord({ 'admin.pipeline': true, 'admin.enhanced': true }) });
    const allowed = createRecordSourceHandlers({ guard: guardFor(AGENT_USER), store: both });
    expect((await allowed.listRecords(request('content', related), context())).status).toBe(200);
  });
});
