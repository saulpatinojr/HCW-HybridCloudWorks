/**
 * The folders the owner adds to the Doc Vault (folders.js, folder-store.js,
 * folder-routes.js), against the in-memory store with the real client's
 * conditional writes (test/doc-vault-store.js).
 *
 * Pinned: what a name may be; the limit of 30; the two routes and each
 * refusal; a write that loses a race is tried once more and then refused;
 * the one folder record is never listed, counted, searched, opened, trashed
 * or picked as a document; a document can be filed in an own folder by every
 * way a category is accepted; a folder that holds a document cannot be
 * removed; and a folder name reaches no log line and no audit row.
 *
 * Every name here is made up.
 */
import { describe, it, expect, vi } from 'vitest';
import { vaultBlobs, vaultStore, failure } from '../../../test/doc-vault-store.js';
import { createDocVaultHandlers } from './handlers.js';
import { CATEGORIES, DOC_TYPES, DOCUMENT_ID_PATTERN, validateFields } from './model.js';
import {
  MAX_FOLDER_CHARS,
  MAX_OWN_FOLDERS,
  auditCategory,
  cleanFolderName,
  findFolder,
  folderList,
  ownFolderNames,
} from './folders.js';
import { FOLDERS_DOCUMENT_ID } from './folder-store.js';
import { MAX_FOLDER_REQUEST_BYTES } from './folder-routes.js';
import { parseVaultFile } from './markdown.js';

const USER = { oid: 'admin-oid-1', sub: 'sub-1' };
const NOW = new Date('2026-12-24T12:00:00.000Z');
const PRIVATE_NAME = 'Zebra Paperwork';

const request = ({ id, body, query = {} } = {}) => ({
  params: id === undefined ? {} : { id },
  query: { get: (name) => query[name] ?? null },
  headers: { get: () => null },
  json: async () => body,
});

function setup({ seed = [] } = {}) {
  let ids = 0;
  const store = vaultStore(seed);
  const blobs = vaultBlobs();
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const handlers = createDocVaultHandlers({
    guard: { requireRole: vi.fn(async () => ({ user: USER, role: 'publisher', error: null })) },
    store,
    blobs,
    now: () => NOW,
    uuid: () => `generated-${++ids}`,
    newSalt: () => 's'.repeat(64),
  });
  const call = async (name, req) => {
    const res = await handlers[name](req, context);
    return { status: res.status, body: JSON.parse(res.body) };
  };
  const add = (name) => call('addFolder', request({ body: { name } }));
  const remove = (name) => call('removeFolder', request({ body: { name } }));
  const paste = (fields) =>
    call('create', request({ body: { fields: { tags: [], body: 'Made-up text.', relatedLink: null, ...fields } } }));
  const logged = () =>
    JSON.stringify([context.log, context.warn, context.error, context.debug].map((fn) => fn.mock.calls));
  return { store, context, call, add, remove, paste, logged };
}

describe('a folder name', () => {
  it('is trimmed, with runs of spaces made one', () => {
    expect(cleanFolderName('  Tax   papers ')).toBe('Tax papers');
  });

  it('must be text of 1 to 40 characters', () => {
    for (const bad of [undefined, null, 7, {}, [], '', '   ']) {
      expect(() => cleanFolderName(bad), String(bad)).toThrow(/name is required/);
    }
    expect(cleanFolderName('a'.repeat(MAX_FOLDER_CHARS))).toHaveLength(MAX_FOLDER_CHARS);
    expect(() => cleanFolderName('a'.repeat(MAX_FOLDER_CHARS + 1))).toThrow(/at most 40 characters/);
  });

  it('cannot hold a control character, a line break or a tab included', () => {
    for (const bad of ['Tax\u0000papers', 'Tax\npapers', 'Tax\tpapers', 'Tax\u007fpapers']) {
      expect(() => cleanFolderName(bad)).toThrow(/control characters/);
    }
  });

  it('cannot be a name the page already uses, whatever its capitals', () => {
    for (const bad of ['Trash', 'trash', ' TRASH ', 'All documents', 'all  DOCUMENTS']) {
      expect(() => cleanFolderName(bad), bad).toThrow(/already used by the page/);
    }
  });

  it('a refusal names the rule and never repeats the name', () => {
    const name = `${PRIVATE_NAME} ${'x'.repeat(40)}`;
    expect(() => cleanFolderName(name)).toThrow(expect.objectContaining({ message: expect.not.stringContaining('Zebra') }));
  });
});

describe('two names that look the same are one name', () => {
  it('keeps one spelling: full-width letters become plain ones, and a letter typed as two becomes one', () => {
    expect(cleanFolderName('Ｔａｘ　ｐａｐｅｒｓ')).toBe('Tax papers');
    const decomposed = 'Cafe\u0301 bills';
    expect(decomposed).not.toBe('Caf\u00e9 bills');
    expect(cleanFolderName(decomposed)).toBe('Caf\u00e9 bills');
  });

  it.each([
    ['a zero-width space', 'Tax\u200bpapers'],
    ['a zero-width joiner', 'Tax\u200dpapers'],
    ['a right-to-left override', 'Tax \u202esrepap'],
    ['a byte-order mark', '\ufeffTax papers'],
    ['a soft hyphen', 'Tax\u00adpapers'],
  ])('refuses %s, which is not shown on the page', (_label, name) => {
    expect(() => cleanFolderName(name)).toThrow(/invisible characters/);
  });

  it('finds a folder whichever way its letters were typed', () => {
    expect(findFolder('Ｔａｘ ｐａｐｅｒｓ', ['Tax papers'])).toBe('Tax papers');
    expect(findFolder('CAFE\u0301 BILLS', ['Caf\u00e9 bills'])).toBe('Caf\u00e9 bills');
    expect(findFolder('ｌｅｔｔｅｒ')).toBe('Letter');
  });

  it('the add route refuses the look-alike of a folder that exists, and an invisible character', async () => {
    const { add, store } = setup();
    expect((await add('Caf\u00e9 bills')).status).toBe(201);
    expect(await add('Cafe\u0301 bills')).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
    expect(await add('Ｃａｆé ｂｉｌｌｓ')).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
    expect(await add('ｌｅｔｔｅｒ')).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
    expect((await add('Caf\u00e9\u200b bills')).status).toBe(400);
    expect(store.get(FOLDERS_DOCUMENT_ID).folders.map((row) => row.name)).toEqual(['Caf\u00e9 bills']);
  });
});

describe('the folder list', () => {
  it('is the built-in categories first, then the own folders in the order added, each marked', () => {
    const list = folderList(['Zeta', 'Alpha'], new Map([['Letter', 2], ['Alpha', 1]]));
    expect(list.map((row) => row.name)).toEqual([...CATEGORIES, 'Zeta', 'Alpha']);
    expect(list.filter((row) => !row.builtIn).map((row) => row.name)).toEqual(['Zeta', 'Alpha']);
    expect(list.find((row) => row.name === 'Letter')).toEqual({ name: 'Letter', builtIn: true, count: 2 });
    expect(list.find((row) => row.name === 'Alpha')).toEqual({ name: 'Alpha', builtIn: false, count: 1 });
    expect(list.find((row) => row.name === 'Zeta').count).toBe(0);
    expect(folderList(['Zeta'])[0]).toEqual({ name: 'Template', builtIn: true });
    // A folder whose rename has not finished is marked, and counts the documents under its earlier spelling.
    const notes = new Map([['Zeta', ['zeta', 'Alpha']]]);
    const counts = new Map([['Zeta', 1], ['zeta', 2], ['Alpha', 4]]);
    expect(folderList(['Zeta', 'Alpha'], counts, notes).slice(-2)).toEqual([
      { name: 'Zeta', builtIn: false, count: 3, renaming: true },
      { name: 'Alpha', builtIn: false, count: 4 },
    ]);
  });

  it('finds a folder ignoring capitals, in the spelling it is kept in', () => {
    expect(findFolder('letter')).toBe('Letter');
    expect(findFolder('tax PAPERS', ['Tax papers'])).toBe('Tax papers');
    expect(findFolder('Tax papers')).toBeNull();
    expect(findFolder('')).toBeNull();
  });

  it('reads no names from a missing or damaged record', () => {
    expect(ownFolderNames(null)).toEqual([]);
    expect(ownFolderNames({ folders: 'x' })).toEqual([]);
    expect(ownFolderNames({ folders: [{ name: 'A' }, null, { name: 7 }, { name: '' }, { name: 'B' }] })).toEqual(['A', 'B']);
  });

  it('an audit row says "own folder" for a folder the owner named, never its name', () => {
    expect(auditCategory('Letter')).toBe('Letter');
    expect(auditCategory(PRIVATE_NAME)).toBe('own folder');
    expect(auditCategory(undefined)).toBeNull();
  });
});

describe('a category may be an own folder wherever a category is accepted', () => {
  const fields = { title: 'Made-up paper', tags: [], body: 'Made-up text.', relatedLink: null };

  it('validateFields takes an own folder only when it is told about it', () => {
    expect(validateFields({ ...fields, category: 'tax papers' }, { folders: ['Tax papers'] }).category).toBe('Tax papers');
    expect(() => validateFields({ ...fields, category: 'Tax papers' })).toThrow(/or a folder you added/);
  });

  it('an uploaded text file can name one in its front matter, or be given one for the batch', () => {
    const folders = ['Tax papers'];
    const named = parseVaultFile({ filename: 'a.md', text: '---\ncategory: tax papers\n---\nMade-up text.', folders });
    expect(named.fields.category).toBe('Tax papers');
    const batch = parseVaultFile({ filename: 'a.md', text: 'Made-up text.', defaultCategory: 'Tax papers', folders });
    expect(batch.fields.category).toBe('Tax papers');
    const unknown = parseVaultFile({ filename: 'a.md', text: 'Made-up text.', defaultCategory: 'Tax papers' });
    expect(unknown).toMatchObject({ ok: false, status: 400 });
  });
});

describe('POST cms/doc-vault/folders: add a folder', () => {
  it('adds it, answers the whole list, and keeps the names in one record in the order added', async () => {
    const { add, store } = setup();
    const first = await add('  Tax   papers ');
    expect(first.status).toBe(201);
    expect(first.body.folder).toEqual({ name: 'Tax papers', builtIn: false, count: 0 });
    expect(first.body.folders.map((row) => row.name)).toEqual([...CATEGORIES, 'Tax papers']);
    const second = await add('House');
    expect(second.body.folders.filter((row) => !row.builtIn).map((row) => row.name)).toEqual(['Tax papers', 'House']);

    const record = store.get(FOLDERS_DOCUMENT_ID);
    expect(record.docType).toBe(DOC_TYPES.folders);
    expect(record.folders).toEqual([
      { name: 'Tax papers', addedAt: NOW.toISOString(), addedBy: 'admin-oid-1' },
      { name: 'House', addedAt: NOW.toISOString(), addedBy: 'admin-oid-1' },
    ]);
    expect([...store.docs.values()].filter((doc) => doc.docType === DOC_TYPES.folders)).toHaveLength(1);
  });

  it('refuses a name that breaks a rule with the rule, and writes nothing', async () => {
    const { add, store } = setup();
    for (const bad of ['', '   ', 'Trash', 'all documents', 'a'.repeat(41), 'Tax\npapers', 7, null]) {
      const res = await add(bad);
      expect(res.status, String(bad)).toBe(400);
      expect(res.body.code).toBe('INVALID');
    }
    expect(store.get(FOLDERS_DOCUMENT_ID)).toBeNull();
  });

  it('refuses a name that is already a folder, built-in or own, ignoring capitals', async () => {
    const { add } = setup();
    expect((await add('letter')).body.code).toBe('FOLDER_EXISTS');
    expect((await add('OTHER')).status).toBe(409);
    await add('Tax papers');
    const again = await add('tax PAPERS');
    expect(again).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
  });

  it(`stops at ${MAX_OWN_FOLDERS} own folders`, async () => {
    const { add, store } = setup();
    for (let n = 1; n <= MAX_OWN_FOLDERS; n += 1) expect((await add(`Folder ${n}`)).status).toBe(201);
    const over = await add('One too many');
    expect(over).toMatchObject({ status: 409, body: { code: 'FOLDER_LIMIT' } });
    expect(store.get(FOLDERS_DOCUMENT_ID).folders).toHaveLength(MAX_OWN_FOLDERS);
  });

  it('refuses a request over its size cap', async () => {
    const { call, store } = setup();
    // As the Functions host delivers a body: a stream, counted as it is read.
    const text = JSON.stringify({ name: 'x'.repeat(MAX_FOLDER_REQUEST_BYTES + 1) });
    const streamed = {
      params: {},
      query: { get: () => null },
      headers: { get: () => null },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(text));
          controller.close();
        },
      }),
    };
    const res = await call('addFolder', streamed);
    expect(res).toMatchObject({ status: 413, body: { code: 'TOO_LARGE' } });
    expect(store.get(FOLDERS_DOCUMENT_ID)).toBeNull();
  });

  it('writes under the etag it read: a lost race is tried once more, on what is stored then', async () => {
    const { add, store } = setup();
    await add('First');
    store.fail('replaceDocIfMatch', failure(412));
    const res = await add('Second');
    expect(res.status).toBe(201);
    expect(store.get(FOLDERS_DOCUMENT_ID).folders.map((row) => row.name)).toEqual(['First', 'Second']);
    expect(store.replaceDocIfMatch.mock.calls.every(([, doc]) => typeof doc._etag === 'string')).toBe(true);
  });

  it('two first folders at the same moment both land: the create that loses reads again', async () => {
    const { add, store } = setup();
    store.createDoc.mockImplementationOnce(async () => {
      // Another tab made the record first.
      store.docs.set(FOLDERS_DOCUMENT_ID, {
        id: FOLDERS_DOCUMENT_ID,
        docType: DOC_TYPES.folders,
        folders: [{ name: 'Theirs' }],
        _etag: '"other"',
      });
      throw failure(409);
    });
    const res = await add('Mine');
    expect(res.status).toBe(201);
    expect(store.get(FOLDERS_DOCUMENT_ID).folders.map((row) => row.name)).toEqual(['Theirs', 'Mine']);
  });

  it('answers a plain conflict when the write loses twice, and changes nothing', async () => {
    const { add, store } = setup();
    await add('First');
    store.fail('replaceDocIfMatch', failure(412), { times: 2 });
    const res = await add('Second');
    expect(res).toMatchObject({ status: 412, body: { ok: false, code: 'CONFLICT' } });
    expect(res.body.error).toMatch(/try again/);
    expect(store.get(FOLDERS_DOCUMENT_ID).folders.map((row) => row.name)).toEqual(['First']);
  });

  it('a store fault is a 500 with a fixed sentence, not a conflict', async () => {
    const { add, store } = setup();
    store.fail('createDoc', failure(500));
    expect((await add('First')).status).toBe(500);
  });
});

describe('POST cms/doc-vault/folders/remove: remove an empty folder', () => {
  it('removes an own folder that holds nothing, matched ignoring capitals', async () => {
    const { add, remove, store } = setup();
    await add('Tax papers');
    await add('House');
    const res = await remove('tax PAPERS');
    expect(res).toMatchObject({ status: 200, body: { ok: true, removed: true } });
    expect(res.body.folders.filter((row) => !row.builtIn).map((row) => row.name)).toEqual(['House']);
    expect(store.get(FOLDERS_DOCUMENT_ID).folders.map((row) => row.name)).toEqual(['House']);
  });

  it('never removes a built-in folder', async () => {
    const { remove } = setup();
    for (const name of CATEGORIES) {
      expect(await remove(name), name).toMatchObject({ status: 409, body: { code: 'FOLDER_BUILT_IN' } });
    }
  });

  it('answers 404 for a folder that is not there, or a name that is not text', async () => {
    const { add, remove } = setup();
    await add('House');
    for (const name of ['Garden', '', undefined, 7, null]) {
      expect(await remove(name), String(name)).toMatchObject({ status: 404, body: { code: 'FOLDER_NOT_FOUND' } });
    }
  });

  it('refuses while the folder holds a document, and again while that document waits in Trash', async () => {
    const { add, remove, paste, call, store } = setup();
    await add('Tax papers');
    const made = await paste({ title: 'Made-up return', category: 'Tax papers' });
    expect(made.status).toBe(201);
    expect(await remove('Tax papers')).toMatchObject({ status: 409, body: { code: 'FOLDER_NOT_EMPTY' } });

    const { id, etag } = made.body.document;
    expect((await call('remove', request({ id, body: { etag } }))).body.outcome).toBe('trashed');
    expect(await remove('Tax papers')).toMatchObject({ status: 409, body: { code: 'FOLDER_NOT_EMPTY' } });
    expect(store.get(FOLDERS_DOCUMENT_ID).folders).toHaveLength(1);

    const trashed = store.get(id);
    await call('remove', request({ id, body: { etag: trashed._etag, permanent: true } }));
    expect((await remove('Tax papers')).status).toBe(200);
  });

  it('is tried once more when the write loses a race, then answers a plain conflict', async () => {
    const once = setup();
    await once.add('A');
    await once.add('B');
    once.store.fail('replaceDocIfMatch', failure(412));
    expect((await once.remove('A')).status).toBe(200);

    const twice = setup();
    await twice.add('A');
    twice.store.fail('replaceDocIfMatch', failure(412), { times: 2 });
    expect(await twice.remove('A')).toMatchObject({ status: 412, body: { code: 'CONFLICT' } });
    expect(twice.store.get(FOLDERS_DOCUMENT_ID).folders).toHaveLength(1);
  });
});

describe('filing a document in an own folder', () => {
  it('works by paste, edit, text upload and stored file, and is refused for a folder that was never added', async () => {
    const { add, paste, call } = setup();
    expect((await paste({ title: 'Too early', category: 'Tax papers' })).status).toBe(400);
    await add('Tax papers');

    const pasted = await paste({ title: 'Pasted', category: 'tax papers' });
    expect(pasted.body.document.category).toBe('Tax papers');

    const letter = await paste({ title: 'A letter', category: 'Letter' });
    const moved = await call(
      'update',
      request({
        id: letter.body.document.id,
        body: {
          etag: letter.body.document.etag,
          fields: { title: 'A letter', category: 'Tax papers', tags: [], body: 'Made-up text.', relatedLink: null },
        },
      })
    );
    expect(moved.body.document.category).toBe('Tax papers');

    const uploaded = await call(
      'upload',
      request({ body: { filename: 'note.md', text: 'Made-up text.', defaultCategory: 'Tax papers' } })
    );
    expect(uploaded.body.document.category).toBe('Tax papers');

    const file = await call(
      'createFile',
      request({ body: { filename: 'paper.txt', dataBase64: Buffer.from('Made-up file.').toString('base64'), category: 'Tax papers' } })
    );
    expect(file.status).toBe(201);
    expect(file.body.document.category).toBe('Tax papers');
  });

  it('the list answers every folder with its count, filters by an own folder, and keeps the built-in counts as they were', async () => {
    const { add, paste, call } = setup();
    await add('Tax papers');
    await add('House');
    await paste({ title: 'One', category: 'Tax papers' });
    await paste({ title: 'Two', category: 'Tax papers' });
    await paste({ title: 'Three', category: 'Letter' });

    const list = await call('list', request());
    expect(list.body.folders.map((row) => row.name)).toEqual([...CATEGORIES, 'Tax papers', 'House']);
    const by = Object.fromEntries(list.body.folders.map((row) => [row.name, row]));
    expect(by['Tax papers']).toEqual({ name: 'Tax papers', builtIn: false, count: 2 });
    expect(by.House.count).toBe(0);
    expect(by.Letter).toEqual({ name: 'Letter', builtIn: true, count: 1 });
    expect(Object.keys(list.body.counts)).toEqual([...CATEGORIES]);

    const filtered = await call('list', request({ query: { category: 'tax papers' } }));
    expect(filtered.body.documents.map((doc) => doc.title).sort()).toEqual(['One', 'Two']);
    expect((await call('list', request({ query: { category: 'Garden' } }))).status).toBe(400);
  });

  it('the file list answers the folders too, without counts', async () => {
    const { add, call } = setup();
    await add('Tax papers');
    const files = await call('listFiles', request());
    expect(files.body.folders.at(-1)).toEqual({ name: 'Tax papers', builtIn: false });
    expect(files.body.folders).toHaveLength(CATEGORIES.length + 1);
  });

  it('a server with no folder record answers the built-in folders alone', async () => {
    const { call } = setup();
    const list = await call('list', request());
    expect(list.body.folders.map((row) => row.name)).toEqual([...CATEGORIES]);
    expect(list.body.folders.every((row) => row.builtIn && row.count === 0)).toBe(true);
  });
});

describe('a document whose folder is gone', () => {
  const fieldsOf = (doc, changes = {}) => ({
    title: doc.title,
    category: doc.category,
    tags: [],
    body: 'Made-up text, edited.',
    relatedLink: null,
    ...changes,
  });

  /** A document filed in an own folder, whose folder then goes (as a removal racing the filing leaves it). */
  async function orphan() {
    const made = setup();
    await made.add('Tax papers');
    const { document } = (await made.paste({ title: 'A return', category: 'Tax papers' })).body;
    made.store.get(FOLDERS_DOCUMENT_ID).folders = [];
    return { ...made, document };
  }

  it('can still be saved where it is, and then filed somewhere else', async () => {
    const { call, document } = await orphan();
    const kept = await call(
      'update',
      request({ id: document.id, body: { etag: document.etag, fields: fieldsOf(document) } })
    );
    expect(kept).toMatchObject({ status: 200, body: { document: { category: 'Tax papers', version: 2 } } });
    const moved = await call(
      'update',
      request({
        id: document.id,
        body: { etag: kept.body.document.etag, fields: fieldsOf(document, { category: 'Letter', body: 'Moved.' }) },
      })
    );
    expect(moved).toMatchObject({ status: 200, body: { document: { category: 'Letter' } } });
  });

  it('gives nothing else a way into the missing folder: not another document, and not this one once it has left', async () => {
    const { call, paste, document } = await orphan();
    expect((await paste({ title: 'Another', category: 'Tax papers' })).status).toBe(400);
    const other = (await paste({ title: 'A letter', category: 'Letter' })).body.document;
    const sneak = await call(
      'update',
      request({ id: other.id, body: { etag: other.etag, fields: fieldsOf(other, { category: 'Tax papers' }) } })
    );
    expect(sneak.status).toBe(400);
    const moved = await call(
      'update',
      request({ id: document.id, body: { etag: document.etag, fields: fieldsOf(document, { category: 'Letter' }) } })
    );
    const back = await call(
      'update',
      request({
        id: document.id,
        body: { etag: moved.body.document.etag, fields: fieldsOf(document, { body: 'Back again.' }) },
      })
    );
    expect(back.status).toBe(400);
  });
});

describe('restoring an earlier version whose folder was removed since', () => {
  /** Version 1 in an own folder, version 2 in Letter, then the own folder removed. */
  async function movedOut() {
    const made = setup();
    await made.add('Tax papers');
    const first = (await made.paste({ title: 'A return', category: 'Tax papers' })).body.document;
    const second = (
      await made.call(
        'update',
        request({
          id: first.id,
          body: {
            etag: first.etag,
            fields: { title: 'A return', category: 'Letter', tags: [], body: 'Second text.', relatedLink: null },
          },
        })
      )
    ).body.document;
    return { ...made, second };
  }

  it('restores the text and keeps the document in the folder it is in now, and says so', async () => {
    const { call, remove, second } = await movedOut();
    expect((await remove('Tax papers')).status).toBe(200);
    const res = await call('restoreVersion', request({ id: second.id, body: { etag: second.etag, version: 1 } }));
    expect(res.status).toBe(200);
    expect(res.body.categoryKept).toBe(true);
    expect(res.body.document).toMatchObject({ category: 'Letter', version: 3 });
    const opened = await call('get', request({ id: second.id }));
    expect(opened.body.document.body).toBe('Made-up text.');
  });

  it('restores the folder too while it still exists, and then says nothing about it', async () => {
    const { call, second } = await movedOut();
    const res = await call('restoreVersion', request({ id: second.id, body: { etag: second.etag, version: 1 } }));
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('categoryKept');
    expect(res.body.document.category).toBe('Tax papers');
  });
});

describe('the folder record is never a document', () => {
  it('has an id no new document can be given, and a kind of its own', () => {
    // A document's id is 32 hex characters cut to UUID shape, or a UUID.
    expect(FOLDERS_DOCUMENT_ID).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    // It is still an id a request can name, so the routes below are what refuse it.
    expect(DOCUMENT_ID_PATTERN.test(FOLDERS_DOCUMENT_ID)).toBe(true);
    expect(Object.values(DOC_TYPES).filter((type) => type === 'folders')).toHaveLength(1);
  });

  it('is not listed, counted, searched, in Trash, in the file list or among the text documents', async () => {
    const { add, paste, call, store } = setup();
    await add(PRIVATE_NAME);
    await paste({ title: 'Only document', category: 'Letter' });
    expect(store.get(FOLDERS_DOCUMENT_ID)).not.toBeNull();

    const list = await call('list', request());
    expect(list.body.total).toBe(1);
    expect(list.body.documents.map((doc) => doc.id)).not.toContain(FOLDERS_DOCUMENT_ID);
    expect(list.body.folders.reduce((sum, row) => sum + row.count, 0)).toBe(1);

    const searched = await call('list', request({ query: { q: 'zebra' } }));
    expect(searched.body.documents).toEqual([]);
    const trash = await call('list', request({ query: { view: 'trash' } }));
    expect(trash.body.documents).toEqual([]);

    const files = await call('listFiles', request());
    expect(files.body.files).toEqual([]);
    expect(files.body.documents.map((doc) => doc.id)).not.toContain(FOLDERS_DOCUMENT_ID);
  });

  it('cannot be opened, edited, trashed, put back, restored, attached to, scanned or given notes by its id', async () => {
    const { add, call, store } = setup();
    await add(PRIVATE_NAME);
    const record = store.get(FOLDERS_DOCUMENT_ID);
    const id = FOLDERS_DOCUMENT_ID;
    const etag = record._etag;
    const fields = { title: 'x', category: 'Letter', tags: [], body: 'x', relatedLink: null };
    const tries = {
      get: request({ id }),
      update: request({ id, body: { etag, fields } }),
      remove: request({ id, body: { etag } }),
      untrash: request({ id, body: { etag } }),
      restoreVersion: request({ id, body: { etag, version: 1 } }),
      listAttachments: request({ id }),
      uploadAttachment: request({ id, body: { filename: 'a.txt', dataBase64: 'eA==' } }),
      scan: request({ id, body: { target: 'evidence' } }),
      notes: request({ id, body: {} }),
    };
    for (const [name, req] of Object.entries(tries)) {
      const res = await call(name, req);
      expect(res.status, name).toBe(404);
      expect(JSON.stringify(res.body), name).not.toContain('Zebra');
    }
    expect(store.get(id).folders.map((row) => row.name)).toEqual([PRIVATE_NAME]);
  });
});

describe('a folder name is private', () => {
  it('reaches no log line and no audit row, by any route that meets it', async () => {
    const { add, remove, paste, call, store, logged } = setup();
    await add(PRIVATE_NAME);
    const made = await paste({ title: 'Made-up paper', category: PRIVATE_NAME });
    await call('get', request({ id: made.body.document.id }));
    await call(
      'createFile',
      request({ body: { filename: 'paper.txt', dataBase64: Buffer.from('Made-up file.').toString('base64'), category: PRIVATE_NAME } })
    );
    await remove(PRIVATE_NAME);
    await add(PRIVATE_NAME);
    store.fail('replaceDocIfMatch', failure(500));
    await remove('Nothing here');
    await add('Another one');

    expect(store.audit.length).toBeGreaterThan(3);
    expect(JSON.stringify(store.audit)).not.toContain('Zebra');
    expect(logged()).not.toContain('Zebra');
    const actions = store.audit.map((row) => row.action);
    expect(actions).toContain('doc_vault_folder_added');
    const created = store.audit.find((row) => row.action === 'doc_vault_created');
    expect(created.details.category).toBe('own folder');
    const added = store.audit.find((row) => row.action === 'doc_vault_folder_added');
    expect(added.details).toEqual({ ownFolders: 1 });
  });
});
