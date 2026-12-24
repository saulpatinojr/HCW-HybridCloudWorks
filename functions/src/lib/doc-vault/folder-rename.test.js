/**
 * Renaming a folder of the owner's own (folder-rename.js and
 * folder-rename-plan.js), against the in-memory store with the real client's
 * conditional writes (test/doc-vault-store.js).
 *
 * Pinned: the new name follows the rules of a new folder's name; each
 * refusal; the folder keeps its place; every document under the old name,
 * Trash included, ends under the new one with its key, and is otherwise
 * untouched (no new version, the same updatedAt); one request moves a
 * bounded number and says how many are left; a request sent again carries on
 * from wherever the last one stopped, whichever write failed; a document
 * changed during the move is read again; a document that cannot move stays
 * in a folder; earlier versions restore into the folder the document is in
 * now; and no folder name reaches a log line or an audit row.
 *
 * Every name here is made up.
 */
import { describe, it, expect, vi } from 'vitest';
import { vaultBlobs, vaultStore, failure } from '../../../test/doc-vault-store.js';
import { createDocVaultHandlers } from './handlers.js';
import { DOC_VAULT_ROLE, dedupeKeyOf } from './model.js';
import { FOLDERS_DOCUMENT_ID } from './folder-store.js';
import { MAX_FOLDER_REQUEST_BYTES } from './folder-routes.js';
import {
  FOLDER_COUNT_QUERY,
  FOLDER_DOCUMENTS_QUERY,
  KEY_HELD_QUERY,
  RENAME_BUDGET_MS,
  RENAME_MOVES_PER_CALL,
} from './folder-rename.js';
import { finishedRows, planRename, restoredRows } from './folder-rename-plan.js';
import { MAX_OWN_FOLDERS } from './folders.js';

const USER = { oid: 'admin-oid-1', sub: 'sub-1' };
const NOW = new Date('2026-12-24T12:00:00.000Z');
const OLD = 'Zebra Paperwork';
const NEW = 'Quagga Ledger';

const request = ({ id, body } = {}) => ({
  params: id === undefined ? {} : { id },
  query: { get: () => null },
  headers: { get: () => null },
  json: async () => body,
});

function setup({ now = () => NOW } = {}) {
  let ids = 0;
  const store = vaultStore();
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const guard = { requireRole: vi.fn(async () => ({ user: USER, role: 'publisher', error: null })) };
  const handlers = createDocVaultHandlers({
    guard,
    store,
    blobs: vaultBlobs(),
    now,
    uuid: () => `generated-${++ids}`,
    newSalt: () => 's'.repeat(64),
  });
  const call = async (name, req) => {
    const res = await handlers[name](req, context);
    return { status: res.status, body: JSON.parse(res.body) };
  };
  const add = (name) => call('addFolder', request({ body: { name } }));
  const remove = (name) => call('removeFolder', request({ body: { name } }));
  const rename = (name, newName) => call('renameFolder', request({ body: { name, newName } }));
  const paste = async (title, category) =>
    (
      await call(
        'create',
        request({ body: { fields: { title, category, tags: [], body: 'Made-up text.', relatedLink: null } } })
      )
    ).body.document;
  const pasteMany = async (count, category) => {
    for (let n = 1; n <= count; n += 1) await paste(`Paper ${n}`, category);
  };
  const rows = () => store.get(FOLDERS_DOCUMENT_ID)?.folders ?? [];
  const names = () => rows().map((row) => row.name);
  const inFolder = (name) => store.documents().filter((doc) => doc.category === name);
  const logged = () =>
    JSON.stringify([context.log, context.warn, context.error, context.debug].map((fn) => fn.mock.calls));
  return { store, context, guard, call, add, remove, rename, paste, pasteMany, rows, names, inFolder, logged };
}

describe('the plan for the folder record', () => {
  const rows = [{ name: 'Alpha', addedAt: 'a' }, { name: 'Beta', addedAt: 'b' }, { name: 'Gamma' }];
  const code = (run) => {
    try {
      run();
    } catch (error) {
      return JSON.parse(error.response.body).code;
    }
    return null;
  };

  it('puts a new name right after the old one, with a note of what it is moving out of', () => {
    const plan = planRename(rows, 'beta', 'Delta');
    expect(plan.rows.map((row) => row.name)).toEqual(['Alpha', 'Beta', 'Delta', 'Gamma']);
    expect(plan.rows[2]).toEqual({ name: 'Delta', addedAt: 'b', renamedFrom: ['Beta'] });
    expect(plan).toMatchObject({ target: 'Delta', sources: ['Beta'] });
  });

  it('changes the same folder in other capitals where it stands', () => {
    const plan = planRename(rows, 'Beta', 'BETA');
    expect(plan.rows.map((row) => row.name)).toEqual(['Alpha', 'BETA', 'Gamma']);
    expect(plan.rows[1].renamedFrom).toEqual(['Beta']);
  });

  it('hands back the very rows when there is nothing to do, or when it carries on', () => {
    expect(planRename(rows, 'Beta', 'Beta')).toEqual({ rows, target: 'Beta', sources: [] });
    const begun = planRename(rows, 'Beta', 'Delta').rows;
    const again = planRename(begun, 'Beta', 'Delta');
    expect(again.rows).toBe(begun);
    expect(again.sources).toEqual(['Beta']);
    // A respelling that stopped part-way is carried on by naming the folder again.
    const respelled = planRename(rows, 'Beta', 'BETA').rows;
    expect(planRename(respelled, 'BETA', 'BETA')).toMatchObject({ rows: respelled, sources: ['Beta'] });
  });

  it('a folder an unfinished rename is still filling is not renamed to something else', () => {
    const begun = planRename(rows, 'Beta', 'Delta').rows;
    expect(code(() => planRename(begun, 'Delta', 'Epsilon'))).toBe('FOLDER_RENAME_UNFINISHED');
    expect(code(() => planRename(begun, 'Delta', 'DELTA'))).toBe('FOLDER_RENAME_UNFINISHED');
    // Named as it is, it finishes the first rename from the new folder's own row.
    expect(planRename(begun, 'delta', 'Delta')).toMatchObject({ rows: begun, sources: ['Beta'] });
  });

  it('a folder whose own respelling is unfinished takes its earlier spelling along, and no other folder’s', () => {
    const respelled = planRename(rows, 'Beta', 'BETA').rows;
    const plan = planRename(respelled, 'BETA', 'Epsilon');
    expect(plan.sources).toEqual(['BETA', 'Beta']);
    const done = finishedRows(plan.rows, { ...plan, keep: [] });
    expect(done.map((row) => row.name)).toEqual(['Alpha', 'Epsilon', 'Gamma']);
    expect(done.some((row) => 'renamedFrom' in row)).toBe(false);
  });

  it('a name that stops being a source comes off every note, not only the new folder’s', () => {
    // Beta to Delta stops part-way; Beta to Epsilon then finishes.
    const first = planRename(rows, 'Beta', 'Delta').rows;
    const second = planRename(first, 'Beta', 'Epsilon');
    const done = finishedRows(second.rows, { ...second, keep: [] });
    expect(done.map((row) => row.name)).toEqual(['Alpha', 'Epsilon', 'Delta', 'Gamma']);
    expect(done.some((row) => 'renamedFrom' in row)).toBe(false);
  });

  it(`refuses a new name when the vault already holds ${MAX_OWN_FOLDERS} folders, and still lets capitals change`, () => {
    const full = Array.from({ length: MAX_OWN_FOLDERS }, (_unused, n) => ({ name: `Folder ${n}` }));
    expect(code(() => planRename(full, 'Folder 3', 'Delta'))).toBe('FOLDER_LIMIT');
    expect(planRename(full, 'Folder 3', 'FOLDER 3').rows).toHaveLength(MAX_OWN_FOLDERS);
  });

  it('puts a new folder that vanished back where it was, with its note', () => {
    const plan = planRename(rows, 'Beta', 'Delta');
    const without = plan.rows.filter((row) => row.name !== 'Delta');
    const stamp = { addedAt: 'now', addedBy: 'someone' };
    expect(restoredRows(without, plan, stamp)).toEqual(plan.rows);
    // The old folder is gone as well: the new one is added afresh.
    const neither = without.filter((row) => row.name !== 'Beta');
    expect(restoredRows(neither, plan, stamp).at(-1)).toEqual({
      name: 'Delta',
      addedAt: 'now',
      addedBy: 'someone',
      renamedFrom: ['Beta'],
    });
  });

  it('refuses a folder that is not there, a built-in one, and a name that is taken', () => {
    expect(code(() => planRename(rows, 'Nowhere', 'Delta'))).toBe('FOLDER_NOT_FOUND');
    expect(code(() => planRename(rows, 'letter', 'Delta'))).toBe('FOLDER_BUILT_IN');
    expect(code(() => planRename(rows, 'Beta', 'gamma'))).toBe('FOLDER_EXISTS');
    expect(code(() => planRename(rows, 'Beta', 'LETTER'))).toBe('FOLDER_EXISTS');
  });

  it('finishing keeps an old name that still holds documents, and changes nothing twice', () => {
    const plan = planRename(rows, 'Beta', 'Delta');
    const kept = finishedRows(plan.rows, { ...plan, keep: ['Beta'] });
    expect(kept.map((row) => row.name)).toEqual(['Alpha', 'Beta', 'Delta', 'Gamma']);
    // The kept name stays on the note: its documents still wait, and the same rename asked again takes them up.
    expect(kept[2].renamedFrom).toEqual(['Beta']);
    expect(finishedRows(kept, { ...plan, keep: ['Beta'] })).toBe(kept);
  });
});

describe('POST cms/doc-vault/folders/rename', () => {
  it('needs the publisher role, and answers the guard’s refusal as it is', async () => {
    const { guard, rename, add, context, names } = setup();
    await add(OLD);
    await rename(OLD, NEW);
    expect(guard.requireRole).toHaveBeenLastCalledWith(expect.anything(), DOC_VAULT_ROLE);
    expect(DOC_VAULT_ROLE).toBe('publisher');

    const refusal = { status: 403, body: '{"ok":false}' };
    const closed = createDocVaultHandlers({
      guard: { requireRole: vi.fn(async () => ({ error: refusal })) },
      store: vaultStore(),
      blobs: vaultBlobs(),
    });
    expect(await closed.renameFolder(request({ body: { name: NEW, newName: OLD } }), context)).toBe(refusal);
    expect(names()).toEqual([NEW]);
  });

  it('renames an empty folder in one request and keeps its place in the order', async () => {
    const { add, rename, names, rows } = setup();
    await add('First');
    await add(OLD);
    await add('Last');
    const res = await rename('zebra paperwork', `  ${NEW} `);
    expect(res).toMatchObject({
      status: 200,
      body: { ok: true, done: true, moved: 0, remaining: 0, left: 0, folder: { name: NEW, builtIn: false } },
    });
    expect(names()).toEqual(['First', NEW, 'Last']);
    expect(res.body.folders.filter((row) => !row.builtIn).map((row) => row.name)).toEqual(['First', NEW, 'Last']);
    expect(rows()[1]).not.toHaveProperty('renamedFrom');
    expect(rows()[1]).toMatchObject({ addedBy: USER.oid });
  });

  it('refuses a new name that breaks a rule with the rule, and changes nothing', async () => {
    const { add, rename, names } = setup();
    await add(OLD);
    for (const bad of [undefined, 7, '', '   ', 'a'.repeat(41), 'Tax\npapers', 'Tax\u200bpapers', 'Trash', 'all documents']) {
      const res = await rename(OLD, bad);
      expect(res, String(bad)).toMatchObject({ status: 400, body: { ok: false, code: 'INVALID' } });
      expect(res.body.error).not.toContain('Zebra');
    }
    expect(names()).toEqual([OLD]);
  });

  it('never renames a built-in folder', async () => {
    const { rename, store } = setup();
    const res = await rename('letter', NEW);
    expect(res).toMatchObject({ status: 409, body: { code: 'FOLDER_BUILT_IN' } });
    expect(res.body.error).toMatch(/cannot be renamed/);
    expect(store.get(FOLDERS_DOCUMENT_ID)).toBeNull();
  });

  it('answers 404 for a folder that is not there, or a name that is not text', async () => {
    const { add, rename, names } = setup();
    expect(await rename('Nowhere', NEW)).toMatchObject({ status: 404, body: { code: 'FOLDER_NOT_FOUND' } });
    await add(OLD);
    for (const bad of [undefined, null, 7, {}]) {
      expect((await rename(bad, NEW)).body.code).toBe('FOLDER_NOT_FOUND');
    }
    expect(names()).toEqual([OLD]);
  });

  it('refuses the name of another folder, built-in or own, ignoring capitals and spelling', async () => {
    const { add, rename, names } = setup();
    await add(OLD);
    await add('Caf\u00e9 bills');
    for (const taken of ['Letter', 'LETTER', 'caf\u00e9 BILLS', 'Cafe\u0301 bills', 'Ｌｅｔｔｅｒ']) {
      expect(await rename(OLD, taken), taken).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
    }
    expect(names()).toEqual([OLD, 'Caf\u00e9 bills']);
  });

  it('refuses a request over its size cap', async () => {
    const { call, add, names } = setup();
    await add(OLD);
    const text = JSON.stringify({ name: OLD, newName: 'x'.repeat(MAX_FOLDER_REQUEST_BYTES + 1) });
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
    expect(await call('renameFolder', streamed)).toMatchObject({ status: 413, body: { code: 'TOO_LARGE' } });
    expect(names()).toEqual([OLD]);
  });

  it('answers a plain conflict when the folder record changes twice under it, and moves nothing', async () => {
    const { add, rename, paste, store, names, inFolder } = setup();
    await add('First');
    await add(OLD);
    await paste('A paper', OLD);
    store.fail('replaceDocIfMatch', failure(412));
    expect((await rename(OLD, NEW)).body.done).toBe(true);
    expect(names()).toEqual(['First', NEW]);

    store.fail('replaceDocIfMatch', failure(412), { times: 2 });
    const res = await rename(NEW, OLD);
    expect(res).toMatchObject({ status: 412, body: { ok: false, code: 'CONFLICT' } });
    expect(names()).toEqual(['First', NEW]);
    expect(inFolder(NEW)).toHaveLength(1);
  });
});

describe('the documents of a renamed folder', () => {
  it('all end under the new name, the ones in Trash too, and nothing else about them changes', async () => {
    const { add, rename, paste, call, store, inFolder } = setup();
    await add(OLD);
    const kept = await paste('A paper', OLD);
    const binned = await paste('An old paper', OLD);
    const elsewhere = await paste('A letter', 'Letter');
    await call('remove', request({ id: binned.id, body: { etag: binned.etag } }));
    const before = structuredClone(store.documents());

    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: true, moved: 2, remaining: 0, left: 0 });
    expect(inFolder(OLD)).toHaveLength(0);
    expect(inFolder(NEW).map((doc) => doc.id).sort()).toEqual([kept.id, binned.id].sort());
    for (const was of before) {
      const now = store.get(was.id);
      const moved = was.category === OLD;
      expect(now.category).toBe(moved ? NEW : was.category);
      expect(now.dedupeKey).toBe(dedupeKeyOf(now.category, now.title));
      // Not an edit: the same version, time, author and text, in Trash or out of it as before.
      const { category: _c, dedupeKey: _k, _etag: _e, ...rest } = now;
      const { category: _wc, dedupeKey: _wk, _etag: _we, ...wasRest } = was;
      expect(rest).toEqual(wasRest);
    }
    expect(store.versions()).toHaveLength(0);
    expect(store.get(elsewhere.id)._etag).toBe(before.find((doc) => doc.id === elsewhere.id)._etag);
  });

  it('are written under the etag each was read with, their category and key and nothing more', async () => {
    const { add, rename, paste, store } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    store.patchDoc.mockClear();
    await rename(OLD, NEW);
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    const [, , update, options] = store.patchDoc.mock.calls[0];
    expect(update).toEqual({ category: NEW, dedupeKey: dedupeKeyOf(NEW, 'A paper') });
    expect(options.ifMatch).toEqual(expect.any(String));
  });

  it('are found under the new name afterwards: the same title pasted there is the next version, not a copy', async () => {
    const { add, rename, paste, store, call } = setup();
    await add(OLD);
    const first = await paste('A paper', OLD);
    await rename(OLD, NEW);
    const again = await call(
      'create',
      request({ body: { fields: { title: 'A paper', category: NEW, tags: [], body: 'Newer text.', relatedLink: null } } })
    );
    expect(again.body).toMatchObject({ outcome: 'versioned', document: { id: first.id, version: 2, category: NEW } });
    expect(store.documents()).toHaveLength(1);
    // The old name is no folder any more.
    expect((await call('create', request({ body: { fields: { title: 'B', category: OLD, tags: [], body: 'x', relatedLink: null } } }))).status).toBe(400);
  });

  it('the list shows them under the new folder with its count, and the old one is gone', async () => {
    const { add, rename, paste, call } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    await rename(OLD, NEW);
    const list = await call('list', {
      params: {},
      query: { get: (name) => (name === 'category' ? NEW : null) },
      headers: { get: () => null },
    });
    expect(list.body.documents.map((doc) => doc.category)).toEqual([NEW]);
    const own = list.body.folders.filter((row) => !row.builtIn);
    expect(own).toEqual([{ name: NEW, builtIn: false, count: 1 }]);
  });

  it('the same folder in other capitals: the documents take the new spelling and keep their key', async () => {
    const { add, rename, paste, store, names, rows } = setup();
    await add('tax papers');
    const doc = await paste('A return', 'tax papers');
    const key = store.get(doc.id).dedupeKey;
    const res = await rename('tax papers', 'Tax Papers');
    expect(res.body).toMatchObject({ done: true, moved: 1, folder: { name: 'Tax Papers' } });
    expect(names()).toEqual(['Tax Papers']);
    expect(rows()[0]).not.toHaveProperty('renamedFrom');
    expect(store.get(doc.id)).toMatchObject({ category: 'Tax Papers', dedupeKey: key });
    // Asked again with the name it has now: nothing to do, and nothing is written.
    store.replaceDocIfMatch.mockClear();
    store.patchDoc.mockClear();
    expect((await rename('Tax Papers', 'Tax Papers')).body).toMatchObject({ done: true, moved: 0 });
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('an earlier version written under the old name restores into the folder the document is in now', async () => {
    const { add, rename, paste, call } = setup();
    await add(OLD);
    const first = await paste('A paper', OLD);
    const second = (
      await call(
        'update',
        request({
          id: first.id,
          body: {
            etag: first.etag,
            fields: { title: 'A paper', category: OLD, tags: [], body: 'Second text.', relatedLink: null },
          },
        })
      )
    ).body.document;
    await rename(OLD, NEW);
    const opened = (await call('get', request({ id: second.id }))).body;
    expect(opened.document).toMatchObject({ category: NEW, version: 2 });
    // The version keeps the name of its day; it is history, and is not rewritten.
    expect(opened.versions.map((row) => row.category)).toEqual([OLD]);
    const res = await call(
      'restoreVersion',
      request({ id: second.id, body: { etag: opened.document.etag, version: 1 } })
    );
    expect(res.status).toBe(200);
    expect(res.body.categoryKept).toBe(true);
    expect(res.body.document).toMatchObject({ category: NEW, version: 3 });
  });
});

describe('a rename with many documents', () => {
  it(`moves at most ${RENAME_MOVES_PER_CALL} per request, says how many are left, and finishes when asked again`, async () => {
    const { add, rename, pasteMany, names, rows, inFolder, call } = setup();
    await add('First');
    await add(OLD);
    await pasteMany(RENAME_MOVES_PER_CALL + 5, OLD);

    const first = await rename(OLD, NEW);
    expect(first.body).toMatchObject({ ok: true, done: false, moved: RENAME_MOVES_PER_CALL, remaining: 5, left: 0 });
    // Both are folders while documents are in both, so every document is listed under a folder.
    expect(names()).toEqual(['First', OLD, NEW]);
    expect(rows()[2].renamedFrom).toEqual([OLD]);
    expect(inFolder(OLD)).toHaveLength(5);
    const list = await call('list', request());
    const counts = Object.fromEntries(list.body.folders.map((row) => [row.name, row.count]));
    expect(counts[OLD] + counts[NEW]).toBe(RENAME_MOVES_PER_CALL + 5);

    const second = await rename(OLD, NEW);
    expect(second.body).toMatchObject({ done: true, moved: 5, remaining: 0 });
    expect(names()).toEqual(['First', NEW]);
    expect(rows()[1]).not.toHaveProperty('renamedFrom');
    expect(inFolder(OLD)).toHaveLength(0);
    expect(inFolder(NEW)).toHaveLength(RENAME_MOVES_PER_CALL + 5);
  }, 30000);

  it('starts no move once the request has run past its time budget', async () => {
    let at = NOW.getTime();
    // Each look at the clock is 6 seconds after the last.
    const made = setup({ now: () => new Date((at += 6000)) });
    await made.add(OLD);
    await made.pasteMany(8, OLD);
    const res = await made.rename(OLD, NEW);
    expect(res.body.done).toBe(false);
    expect(res.body.moved).toBeGreaterThan(0);
    expect(res.body.moved).toBeLessThan(8);
    expect(res.body.moved + res.body.remaining).toBe(8);
    expect(RENAME_BUDGET_MS).toBeLessThanOrEqual(20000);
  });
});

describe('a rename that is interrupted is finished by asking again', () => {
  it('a store fault while documents move: some are in each folder, both are folders, and the next request finishes', async () => {
    const { add, rename, pasteMany, store, names, inFolder } = setup();
    await add(OLD);
    await pasteMany(3, OLD);
    let writes = 0;
    const real = store.patchDoc.getMockImplementation();
    store.patchDoc.mockImplementation(async (...args) => {
      writes += 1;
      if (writes === 2) throw failure(500);
      return real(...args);
    });
    expect((await rename(OLD, NEW)).status).toBe(500);
    expect(names()).toEqual([OLD, NEW]);
    expect(inFolder(NEW)).toHaveLength(1);
    expect(inFolder(OLD)).toHaveLength(2);

    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: true, moved: 2 });
    expect(names()).toEqual([NEW]);
    expect(inFolder(NEW)).toHaveLength(3);
  });

  it('a fault before any document moved leaves both folders, and the next request does it all', async () => {
    const { add, rename, paste, store, names, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    store.fail('patchDoc', failure(503));
    expect((await rename(OLD, NEW)).status).toBe(500);
    expect(names()).toEqual([OLD, NEW]);
    expect(inFolder(OLD)).toHaveLength(1);
    expect((await rename(OLD, NEW)).body).toMatchObject({ done: true, moved: 1 });
    expect(names()).toEqual([NEW]);
  });

  it('a fault on the last write, after every document moved, leaves an empty old folder that the next request drops', async () => {
    const { add, rename, paste, store, names, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    let replaces = 0;
    const real = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementation(async (...args) => {
      replaces += 1;
      // The first replace adds the new name; the second would drop the old one.
      if (replaces === 2) throw failure(500);
      return real(...args);
    });
    expect((await rename(OLD, NEW)).status).toBe(500);
    expect(names()).toEqual([OLD, NEW]);
    expect(inFolder(NEW)).toHaveLength(1);

    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: true, moved: 0, remaining: 0 });
    expect(names()).toEqual([NEW]);
  });

  it('a second press after it finished finds the old name gone, and changes nothing', async () => {
    const { add, rename, paste, names, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    await rename(OLD, NEW);
    expect(await rename(OLD, NEW)).toMatchObject({ status: 404, body: { code: 'FOLDER_NOT_FOUND' } });
    expect(names()).toEqual([NEW]);
    expect(inFolder(NEW)).toHaveLength(1);
  });

  it('a respelling that stopped part-way is finished by naming the folder again', async () => {
    const { add, rename, pasteMany, store, names, rows, inFolder } = setup();
    await add('tax papers');
    await pasteMany(2, 'tax papers');
    store.fail('patchDoc', failure(500));
    expect((await rename('tax papers', 'Tax Papers')).status).toBe(500);
    expect(names()).toEqual(['Tax Papers']);
    expect(rows()[0].renamedFrom).toEqual(['tax papers']);
    const res = await rename('Tax Papers', 'Tax Papers');
    expect(res.body).toMatchObject({ done: true, moved: 2 });
    expect(rows()[0]).not.toHaveProperty('renamedFrom');
    expect(inFolder('Tax Papers')).toHaveLength(2);
  });

  it('removing the old folder by hand takes it off the note, so a later folder of that name is not swept in', async () => {
    const { add, remove, rename, paste, store, rows, names, inFolder } = setup();
    await add(OLD);
    const doc = await paste('A paper', OLD);
    store.fail('patchDoc', failure(500));
    await rename(OLD, NEW);
    // The owner files the one document elsewhere and removes the old folder.
    await store.patchDoc('doc_vault', doc.id, { category: 'Letter', dedupeKey: dedupeKeyOf('Letter', 'A paper') });
    expect((await remove(OLD)).status).toBe(200);
    expect(rows()).toEqual([expect.not.objectContaining({ renamedFrom: expect.anything() })]);
    await add(OLD);
    await paste('Another paper', OLD);
    expect(await rename(OLD, NEW)).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
    expect(names()).toEqual([NEW, OLD]);
    expect(inFolder(OLD)).toHaveLength(1);
  });
});

describe('a document that changes while its folder is renamed', () => {
  it('is read again and moved when another write got in first', async () => {
    const { add, rename, paste, store, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    store.fail('patchDoc', failure(412));
    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: true, moved: 1 });
    expect(inFolder(NEW)).toHaveLength(1);
  });

  it('is left for the next request when it changes twice in a row', async () => {
    const { add, rename, paste, store, names, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    store.fail('patchDoc', failure(412), { times: 2 });
    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: false, moved: 0, remaining: 1 });
    expect(names()).toEqual([OLD, NEW]);
    expect((await rename(OLD, NEW)).body).toMatchObject({ done: true, moved: 1 });
    expect(inFolder(NEW)).toHaveLength(1);
  });

  it('is left alone when it was filed somewhere else, or deleted, meanwhile', async () => {
    const { add, rename, paste, store, names } = setup();
    await add(OLD);
    const moved = await paste('A paper', OLD);
    const gone = await paste('Another paper', OLD);
    const real = store.patchDoc.getMockImplementation();
    store.patchDoc.mockImplementation(async (container, id, update, options) => {
      if (options?.ifMatch && id === moved.id) {
        await real(container, id, { category: 'Letter', dedupeKey: dedupeKeyOf('Letter', 'A paper') });
        throw failure(412);
      }
      if (options?.ifMatch && id === gone.id) {
        store.docs.delete(id);
        throw failure(404);
      }
      return real(container, id, update, options);
    });
    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: true, moved: 0, remaining: 0, left: 0 });
    expect(store.get(moved.id).category).toBe('Letter');
    expect(names()).toEqual([NEW]);
  });

  it('a document filed under the old name after the move looked keeps the rename open', async () => {
    const { add, rename, paste, store, names, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    const real = store.queryDocs.getMockImplementation();
    let hidden = false;
    store.queryDocs.mockImplementation(async (container, sql, parameters) => {
      // The move's read finds nothing yet; the document arrives right after it.
      if (sql === FOLDER_DOCUMENTS_QUERY && !hidden) {
        hidden = true;
        return [];
      }
      return real(container, sql, parameters);
    });
    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: false, moved: 0, remaining: 1 });
    expect(names()).toEqual([OLD, NEW]);
    expect((await rename(OLD, NEW)).body).toMatchObject({ done: true, moved: 1 });
    expect(inFolder(NEW)).toHaveLength(1);
  });
});

describe('a document that cannot move', () => {
  it('stays in the old folder, which stays a folder, when the new one already has that title', async () => {
    const { add, rename, paste, pasteMany, names, rows, inFolder, store } = setup();
    await add(OLD);
    await pasteMany(RENAME_MOVES_PER_CALL + 2, OLD);
    expect((await rename(OLD, NEW)).body.done).toBe(false);
    // While both are folders, a document with a title still waiting in the old one is filed in the new one.
    const waiting = inFolder(OLD)[0];
    const twin = await paste(waiting.title, NEW);
    expect(twin.id).not.toBe(waiting.id);

    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ done: true, moved: 1, remaining: 0, left: 1 });
    expect(names()).toEqual([OLD, NEW]);
    // The old name stays noted, so the same rename asked again takes the document up once its title is free.
    expect(rows()[1].renamedFrom).toEqual([OLD]);
    expect(inFolder(OLD).map((doc) => doc.id)).toEqual([waiting.id]);
    await store.patchDoc('doc_vault', twin.id, { title: 'Another title', dedupeKey: dedupeKeyOf(NEW, 'Another title') });
    expect((await rename(OLD, NEW)).body).toMatchObject({ done: true, moved: 1, left: 0 });
    expect(names()).toEqual([NEW]);
    expect(rows().some((row) => 'renamedFrom' in row)).toBe(false);
    // One document per key, still.
    const keys = store.documents().map((doc) => doc.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);
  }, 30000);
});

describe('a folder name is private when a folder is renamed', () => {
  it('reaches no log line and no audit row, whether the rename works, is refused or fails', async () => {
    const { add, rename, paste, store, logged } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    await rename(OLD, 'Letter');
    await rename('Nothing here', NEW);
    store.fail('patchDoc', failure(500));
    await rename(OLD, NEW);
    await rename(OLD, NEW);

    const text = JSON.stringify(store.audit);
    for (const word of ['Zebra', 'Quagga', 'zebra', 'quagga']) {
      expect(text).not.toContain(word);
      expect(logged()).not.toContain(word);
    }
    const renamed = store.audit.filter((row) => row.action === 'doc_vault_folder_renamed');
    // The request that failed after the record was written left its own row, marked, with counts only.
    expect(renamed.map((row) => row.details)).toEqual([
      { ownFolders: 2, failed: true, done: false, moved: 0 },
      { ownFolders: 1, done: true, moved: 1, remaining: 0, left: 0 },
    ]);
    // No document id in a log line either (the failed request logged one line).
    for (const doc of store.documents()) expect(logged()).not.toContain(doc.id);
  });
});

describe('a capitals-only rename that stopped part-way', () => {
  /** "tax papers" became "Tax Papers" in the record, and both documents still carry the old spelling. */
  async function stopped() {
    const made = setup();
    await made.add('tax papers');
    await made.pasteMany(2, 'tax papers');
    made.store.fail('patchDoc', failure(500));
    expect((await made.rename('tax papers', 'Tax Papers')).status).toBe(500);
    expect(made.inFolder('tax papers')).toHaveLength(2);
    return made;
  }
  const folderNamed = (res, name) => res.body.folders.find((row) => row.name === name);

  it('cannot be removed while documents sit under the earlier spelling', async () => {
    const { remove, names, inFolder } = await stopped();
    expect(await remove('Tax Papers')).toMatchObject({ status: 409, body: { code: 'FOLDER_NOT_EMPTY' } });
    expect(names()).toEqual(['Tax Papers']);
    expect(inFolder('tax papers')).toHaveLength(2);
  });

  it('counts those documents in the list, marks the folder, and shows them under it', async () => {
    const { call } = await stopped();
    const list = await call('list', request());
    expect(folderNamed(list, 'Tax Papers')).toEqual({
      name: 'Tax Papers',
      builtIn: false,
      count: 2,
      renaming: true,
    });
    const filtered = await call('list', {
      ...request(),
      query: { get: (name) => (name === 'category' ? 'tax papers' : null) },
    });
    expect(filtered.body.documents).toHaveLength(2);
    // The file list marks it too.
    const files = await call('listFiles', request());
    expect(folderNamed(files, 'Tax Papers')).toMatchObject({ renaming: true });
  });

  it('can be removed once it is finished and emptied, and is no longer marked', async () => {
    const { rename, remove, call, store, inFolder } = await stopped();
    const res = await rename('Tax Papers', 'Tax Papers');
    expect(res.body).toMatchObject({ done: true, moved: 2 });
    expect(folderNamed(res, 'Tax Papers')).toEqual({ name: 'Tax Papers', builtIn: false });
    const list = await call('list', request());
    expect(folderNamed(list, 'Tax Papers')).toEqual({ name: 'Tax Papers', builtIn: false, count: 2 });
    for (const doc of inFolder('Tax Papers')) await store.deleteDoc('doc_vault', doc.id, doc.id);
    expect((await remove('Tax Papers')).status).toBe(200);
  });
});

describe('a note never outlives its rename', () => {
  it('scenario A: a second rename of the same folder finishes, and a folder added later under the old name is its own folder', async () => {
    const { add, rename, pasteMany, paste, rows, names, inFolder } = setup();
    await add('Aaa');
    await pasteMany(RENAME_MOVES_PER_CALL + 1, 'Aaa');
    expect((await rename('Aaa', 'Bbb')).body).toMatchObject({ done: false, remaining: 1 });
    expect((await rename('Aaa', 'Ccc')).body).toMatchObject({ done: true, moved: 1 });
    expect(names()).toEqual(['Ccc', 'Bbb']);
    expect(rows().some((row) => 'renamedFrom' in row)).toBe(false);

    await add('Aaa');
    await paste('A later paper', 'Aaa');
    // Not a rename being carried on: the name is simply taken.
    expect(await rename('Aaa', 'Bbb')).toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
    // And renaming the other folder takes nothing out of the new one.
    expect((await rename('Bbb', 'Eee')).body).toMatchObject({ done: true, moved: RENAME_MOVES_PER_CALL });
    expect(names()).toEqual(['Ccc', 'Eee', 'Aaa']);
    expect(inFolder('Aaa')).toHaveLength(1);
  }, 30000);

  it('adding a folder takes its name off every note', async () => {
    const { add, rename, paste, store, rows } = setup();
    await add('Aaa');
    const doc = await paste('A paper', 'Aaa');
    store.fail('patchDoc', failure(500));
    await rename('Aaa', 'Bbb');
    expect(rows()[1].renamedFrom).toEqual(['Aaa']);
    // The record loses the old row some other way (an older build, a hand edit): the note is left behind.
    await store.deleteDoc('doc_vault', doc.id, doc.id);
    const record = store.get(FOLDERS_DOCUMENT_ID);
    await store.replaceDocIfMatch('doc_vault', { ...record, folders: record.folders.slice(1) });
    expect(rows()).toEqual([expect.objectContaining({ name: 'Bbb', renamedFrom: ['Aaa'] })]);

    expect((await add('aaa')).status).toBe(201);
    expect(rows().some((row) => 'renamedFrom' in row)).toBe(false);
  });

  it('scenario B: a folder still being filled is not renamed on, and its source keeps its documents', async () => {
    const { add, rename, pasteMany, names, inFolder } = setup();
    await add('Aaa');
    await pasteMany(RENAME_MOVES_PER_CALL + 3, 'Aaa');
    expect((await rename('Aaa', 'Bbb')).body.done).toBe(false);
    const res = await rename('Bbb', 'Ddd');
    expect(res).toMatchObject({ status: 409, body: { code: 'FOLDER_RENAME_UNFINISHED' } });
    expect(res.body.error).toMatch(/rename the old folder to the same name again/);
    expect(res.body.error).not.toMatch(/Aaa|Bbb|Ddd/);
    expect(names()).toEqual(['Aaa', 'Bbb']);
    expect(inFolder('Aaa')).toHaveLength(3);
    // Finished first, it can then be renamed.
    expect((await rename('Aaa', 'Bbb')).body.done).toBe(true);
    expect((await rename('Bbb', 'Ddd')).body).toMatchObject({ done: false, moved: RENAME_MOVES_PER_CALL, remaining: 3 });
    expect((await rename('Bbb', 'Ddd')).body).toMatchObject({ done: true, moved: 3 });
    expect(names()).toEqual(['Ddd']);
  }, 30000);
});

describe('the new folder removed in another tab while documents move', () => {
  it('is put back, the old folder is kept, and the answer is not done', async () => {
    const { add, remove, rename, pasteMany, store, names, rows, inFolder } = setup();
    await add(OLD);
    await pasteMany(3, OLD);
    // The other tab removes the new, still empty folder just as the first document is about to move.
    const patch = store.patchDoc.getMockImplementation();
    let removed = false;
    store.patchDoc.mockImplementation(async (...args) => {
      if (!removed) {
        removed = true;
        expect((await remove(NEW)).status).toBe(200);
      }
      return patch(...args);
    });
    const res = await rename(OLD, NEW);
    expect(res.body).toMatchObject({ ok: true, done: false, moved: 3 });
    expect(res.body.remaining).toBeGreaterThanOrEqual(1);
    // Every document is under a name that is a folder.
    expect(names()).toEqual([OLD, NEW]);
    expect(rows()[1].renamedFrom).toEqual([OLD]);
    expect(inFolder(NEW)).toHaveLength(3);

    expect((await rename(OLD, NEW)).body).toMatchObject({ done: true, moved: 0, remaining: 0 });
    expect(names()).toEqual([NEW]);
  });
});

describe('the limit on folders of the owner’s own', () => {
  it('refuses a rename to a new name at the limit, with what to do, and writes nothing', async () => {
    const { add, rename, names, store } = setup();
    for (let n = 0; n < MAX_OWN_FOLDERS; n += 1) await add(`Folder ${n}`);
    const writes = store.replaceDocIfMatch.mock.calls.length;
    const res = await rename('Folder 3', NEW);
    expect(res).toMatchObject({ status: 409, body: { code: 'FOLDER_LIMIT' } });
    expect(res.body.error).toMatch(/Remove an empty folder first/);
    expect(store.replaceDocIfMatch.mock.calls.length).toBe(writes);
    expect(names()).toHaveLength(MAX_OWN_FOLDERS);
    // Changing only the capitals needs no room.
    expect((await rename('Folder 3', 'FOLDER 3')).body.done).toBe(true);
    expect(names()).toHaveLength(MAX_OWN_FOLDERS);
  });
});

describe('the audit row of a rename that fails', () => {
  it('is written when the record or a document was written first, with counts and a failed mark', async () => {
    const { add, rename, pasteMany, store } = setup();
    await add(OLD);
    await pasteMany(3, OLD);
    // The second document's write fails: the record and one document were written.
    const patch = store.patchDoc.getMockImplementation();
    let calls = 0;
    store.patchDoc.mockImplementation(async (...args) => {
      calls += 1;
      if (calls === 2) throw failure(500);
      return patch(...args);
    });
    expect((await rename(OLD, NEW)).status).toBe(500);
    const renamed = store.audit.filter((row) => row.action === 'doc_vault_folder_renamed');
    expect(renamed.map((row) => row.details)).toEqual([
      { ownFolders: 2, failed: true, done: false, moved: 1 },
    ]);
  });

  it('is not written when nothing was written', async () => {
    const { add, rename, store } = setup();
    await add(OLD);
    expect((await rename(OLD, 'Letter')).status).toBe(409);
    store.fail('replaceDocIfMatch', failure(500));
    expect((await rename(OLD, NEW)).status).toBe(500);
    expect(store.audit.filter((row) => row.action === 'doc_vault_folder_renamed')).toEqual([]);
  });
});

describe('the record changing under the last write', () => {
  it('answers not done, since the documents have moved, and the next request tidies up', async () => {
    const { add, rename, paste, store, names, inFolder } = setup();
    await add(OLD);
    await paste('A paper', OLD);
    // Step 1 writes once; both tries of the last write lose their race.
    const replace = store.replaceDocIfMatch.getMockImplementation();
    let calls = 0;
    store.replaceDocIfMatch.mockImplementation(async (...args) => {
      calls += 1;
      if (calls > 1) throw failure(412);
      return replace(...args);
    });
    const res = await rename(OLD, NEW);
    expect(res).toMatchObject({ status: 200, body: { done: false, moved: 1, remaining: 1 } });
    store.replaceDocIfMatch.mockImplementation(replace);
    expect((await rename(OLD, NEW)).body).toMatchObject({ done: true, moved: 0 });
    expect(names()).toEqual([NEW]);
    expect(inFolder(NEW)).toHaveLength(1);
  });
});

describe('every query a rename makes is bounded', () => {
  it('reads one more document than a request may move, counts what is left, and looks up one key at a time', () => {
    expect(FOLDER_DOCUMENTS_QUERY).toContain(`SELECT TOP ${RENAME_MOVES_PER_CALL + 1} `);
    expect(FOLDER_COUNT_QUERY).toContain('SELECT VALUE COUNT(1)');
    expect(KEY_HELD_QUERY).toContain('SELECT TOP 1 ');
  });

  it('answers how many are left from a count, however many there are', async () => {
    const { add, rename, pasteMany } = setup();
    await add(OLD);
    await pasteMany(RENAME_MOVES_PER_CALL * 2 + 7, OLD);
    expect((await rename(OLD, NEW)).body).toMatchObject({
      done: false,
      moved: RENAME_MOVES_PER_CALL,
      remaining: RENAME_MOVES_PER_CALL + 7,
    });
  }, 30000);
});
