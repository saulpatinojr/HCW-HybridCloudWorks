/**
 * Review round three on #1962: when a stored file may be deleted, which pages
 * count as using it, and what a row with an unfinished replacement refuses.
 *
 * The store below answers a query by reading its text for the clauses these
 * tests are about (which trash markers it excludes, whether it reads every
 * image slot or only the named ones), so a query that lacks a clause gets
 * the answer the real database would give it.
 */
import { describe, expect, it, vi } from 'vitest';
import { createGalleryImageHandlers } from '../gallery-images.js';
import { buildContentImageRemovalUpdates } from './content-removal.js';
import { buildContentImageReplaceUpdates } from './propagate.js';
import { ALL_REFERENCES_QUERY, REPLACE_REFERENCES_QUERY, USAGE_QUERY } from './usage.js';

const URL_A = '/api/public/media/covers/example-a.webp';
const URL_B = '/api/public/media/covers/example-b.webp';
const PAGE_KEPT =
  'The file was kept because a page still uses it (the page may be in the trash).';
const NOT_FINISHED =
  'A file replacement on this image has not finished. Run the edit or replace again to finish it, then try again.';
const FIXED_SLOTS = ['hero', 'secondary1', 'secondary2', 'secondary3', 'content'];
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const makeRequest = (body) => ({ headers: { get: () => 'vitest' }, json: async () => body });

/** Whether `query` would return `doc` for `url`, read from the query's own text. */
function queryFinds(query, doc, url) {
  const excluded = ['softDeletedAt', 'softDeleteExpiresAt'].filter((m) => query.includes(`c.${m}`));
  if (excluded.some((marker) => doc[marker])) return false;
  const everySlot = query.includes('OBJECTTOARRAY(c.aiImageUrls)');
  const inSlot = Object.entries(doc.aiImageUrls || {}).some(
    ([slot, value]) => value === url && (everySlot || FIXED_SLOTS.includes(slot))
  );
  const everyHistory = query.includes('OBJECTTOARRAY(c.aiImageHistory)');
  const namedHistory = query.includes('c.aiImageHistory.');
  const inHistory = Object.entries(doc.aiImageHistory || {}).some(
    ([slot, list]) =>
      list.includes(url) && (everyHistory || (namedHistory && FIXED_SLOTS.includes(slot)))
  );
  return doc.heroImageUrl === url || inSlot || inHistory;
}

function makeWorld({ pages = [], row = {}, storage = {} } = {}) {
  const docs = {
    content: Object.fromEntries(pages.map((p) => [p.id, structuredClone(p)])),
    row: { id: 'row-1', imageUrl: URL_A, storagePath: 'covers/example-a.webp', ...row },
  };
  const hooks = { afterRowDelete: null, failPageCheck: false };
  const store = {
    readDoc: vi.fn(async (collection, id) => {
      if (collection === 'content') return structuredClone(docs.content[id]) ?? null;
      return docs.row ? structuredClone(docs.row) : null;
    }),
    queryDocs: vi.fn(async (collection, query, params = []) => {
      if (collection !== 'content') return [];
      if (hooks.failPageCheck && query.includes('TOP 1 ')) throw new Error('database unavailable');
      const url = params.find((p) => p.name === '@u')?.value;
      return Object.values(docs.content)
        .filter((doc) => queryFinds(query, doc, url))
        .map((doc) => structuredClone(doc));
    }),
    patchDoc: vi.fn(async (collection, id, updates) => {
      if (collection !== 'content') return {};
      const doc = docs.content[id];
      for (const [key, value] of Object.entries(updates)) {
        const [root, leaf] = key.split('.');
        const target = leaf ? (doc[root] ||= {}) : doc;
        if (value === undefined) delete target[leaf || root];
        else target[leaf || root] = value;
      }
      return {};
    }),
    upsertDoc: vi.fn(async () => ({})),
    deleteDoc: vi.fn(async () => {
      docs.row = null;
      hooks.afterRowDelete?.();
    }),
  };
  const blobs = { deleteBlob: vi.fn(async () => {}), ...storage };
  const h = createGalleryImageHandlers({ guard, store, storage: blobs });
  const remove = (body = {}) =>
    h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1', ...body }), context);
  return { docs, hooks, store, storage: blobs, h, remove };
}

const patchesTo = (store, id) =>
  store.patchDoc.mock.calls.filter((call) => call[0] === 'content' && call[1] === id);

describe('A. the pages are read again just before the file is deleted', () => {
  it('keeps the file when a page starts naming the image while the delete runs', async () => {
    const world = makeWorld({ pages: [{ id: 'page-1', Title: 'Example One' }] });
    world.hooks.afterRowDelete = () => {
      world.docs.content['page-1'].heroImageUrl = URL_A;
    };
    const res = await world.remove();
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({
      storageDeleted: false,
      keptForPage: true,
      storageNote: PAGE_KEPT,
    });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('keeps the file when that last read fails', async () => {
    const world = makeWorld();
    world.hooks.failPageCheck = true;
    const res = await world.remove();
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForPage: true });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('deletes the file when no page names it', async () => {
    const world = makeWorld({ pages: [{ id: 'page-1', heroImageUrl: URL_B }] });
    const res = await world.remove();
    expect(JSON.parse(res.body).storageDeleted).toBe(true);
    expect(world.storage.deleteBlob).toHaveBeenCalledWith('covers', 'example-a.webp');
  });
});

describe('C. an image slot of any name counts', () => {
  it('a page that shows the image only in a slot called card refuses the delete, and a confirmed delete clears that slot', async () => {
    const world = makeWorld({
      pages: [{ id: 'page-1', Title: 'Example One', aiImageUrls: { card: URL_A } }],
    });
    const refused = await world.remove();
    expect(refused.status).toBe(409);
    expect(JSON.parse(refused.body)).toMatchObject({ inUse: true, usageCount: 1 });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();

    const forced = await world.remove({ force: true });
    expect(forced.status).toBe(200);
    expect(world.docs.content['page-1'].aiImageUrls).toEqual({});
    expect(world.storage.deleteBlob).toHaveBeenCalledWith('covers', 'example-a.webp');
  });

  it('every query that decides usage reads all slots, and the replace one all histories', () => {
    for (const query of [USAGE_QUERY, ALL_REFERENCES_QUERY, REPLACE_REFERENCES_QUERY]) {
      expect(query).toContain(
        'EXISTS(SELECT VALUE s FROM s IN (SELECT VALUE OBJECTTOARRAY(c.aiImageUrls)) WHERE s.v = @u)'
      );
    }
    expect(REPLACE_REFERENCES_QUERY).toContain(
      'EXISTS(SELECT VALUE s FROM s IN (SELECT VALUE OBJECTTOARRAY(c.aiImageHistory)) WHERE ARRAY_CONTAINS(s.v, @u))'
    );
  });

  it('a slot whose name holds a dot is rewritten as a whole object, never as a dotted path', () => {
    const doc = {
      aiImageUrls: { 'wide.v2': URL_A, hero: 'kept.png' },
      aiImageHistory: { 'wide.v2': ['older.png', URL_A], hero: ['kept.png'] },
    };
    const replaced = buildContentImageReplaceUpdates(doc, URL_A, URL_B);
    expect(replaced).toEqual({
      aiImageUrls: { 'wide.v2': URL_B, hero: 'kept.png' },
      aiImageHistory: { 'wide.v2': ['older.png', URL_B], hero: ['kept.png'] },
    });
    const removed = buildContentImageRemovalUpdates(doc, { slot: '', imageUrl: URL_A });
    expect(removed).toEqual({
      aiImageUrls: { 'wide.v2': 'older.png', hero: 'kept.png' },
      aiImageHistory: { 'wide.v2': ['older.png'], hero: ['kept.png'] },
    });
    for (const key of [...Object.keys(replaced), ...Object.keys(removed)]) {
      expect(key).not.toContain('.');
    }
  });

  it('a slot with a plain name is still patched on its own', () => {
    expect(
      buildContentImageReplaceUpdates({ aiImageUrls: { card: URL_A } }, URL_A, URL_B)
    ).toEqual({ 'aiImageUrls.card': URL_B });
  });
});

describe('D. a page in the trash', () => {
  const trashed = {
    'softDeletedAt only': { softDeletedAt: '2026-01-01T00:00:00.000Z' },
    'softDeleteExpiresAt only': { softDeleteExpiresAt: '2026-02-01T00:00:00.000Z' },
  };
  for (const [label, markers] of Object.entries(trashed)) {
    it(`is not a live use and is not changed, but its image file is kept: ${label}`, async () => {
      const world = makeWorld({
        pages: [{ id: 'page-1', Title: 'Example One', heroImageUrl: URL_A, ...markers }],
      });
      const res = await world.remove();
      // Not listed as in use, so no 409 and nothing to confirm.
      expect(res.status).toBe(200);
      expect(patchesTo(world.store, 'page-1')).toEqual([]);
      // It can be restored, so the file it shows stays.
      expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForPage: true });
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    });

    it(`is left out of the "used by" list: ${label}`, async () => {
      const world = makeWorld({
        pages: [{ id: 'page-1', Title: 'Example One', heroImageUrl: URL_A, ...markers }],
      });
      const req = { ...makeRequest({}), params: { id: 'row-1' }, query: { get: () => null } };
      const body = JSON.parse((await world.h.getImageUsage(req, context)).body);
      expect(body.usedBy).toEqual([]);
      expect(body.usageCount).toBe(0);
    });
  }
});

describe('E. the storage check', () => {
  const usage = async (headBlobForDelivery) => {
    const world = makeWorld({ storage: { headBlobForDelivery } });
    const req = { ...makeRequest({}), params: { id: 'row-1' }, query: { get: () => null } };
    return JSON.parse((await world.h.getImageUsage(req, context)).body).storageHealth;
  };

  it('says missing only when storage answered that the file is not there', async () => {
    expect(await usage(vi.fn(async () => null))).toMatchObject({ status: 'missing' });
  });

  it('says unknown when storage could not be asked', async () => {
    const failing = vi.fn(async () => {
      throw new Error('storage timed out');
    });
    expect(await usage(failing)).toEqual({ status: 'unknown', bytes: null, contentType: null });
  });
});

describe('F. a row with an unfinished file replacement', () => {
  const pending = {
    pendingReplace: { oldUrl: URL_A, newUrl: URL_B, newStoragePath: 'covers/example-b.webp' },
  };

  it('cannot be deleted permanently', async () => {
    const world = makeWorld({ row: pending });
    const res = await world.remove({ force: true });
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body).error).toBe(NOT_FINISHED);
    expect(world.store.deleteDoc).not.toHaveBeenCalled();
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('cannot be deleted or moved to the trash in bulk, and other bulk edits keep the marker', async () => {
    const world = makeWorld({ row: pending });
    const bulk = async (action, extra = {}) => {
      const res = await world.h.bulkGalleryImages(
        makeRequest({
          action,
          items: [{ id: 'row-1', galleryCollection: 'generated_content_images' }],
          ...extra,
        }),
        context
      );
      return JSON.parse(res.body).results[0];
    };
    for (const action of ['delete', 'trash']) {
      expect(await bulk(action, { force: true })).toMatchObject({
        id: 'row-1',
        ok: false,
        status: 409,
        error: NOT_FINISHED,
      });
    }
    expect(world.store.deleteDoc).not.toHaveBeenCalled();
    expect(world.store.patchDoc).not.toHaveBeenCalled();

    expect(await bulk('move', { folder: 'example' })).toMatchObject({ ok: true });
    const [, , patch] = world.store.patchDoc.mock.calls[0];
    expect(patch).not.toHaveProperty('pendingReplace');
    expect(patch).not.toHaveProperty('imageUrl');
  });

  it('a details save keeps the marker and the file address', async () => {
    const world = makeWorld({ row: pending });
    const res = await world.h.updateGalleryImageMetadata(
      makeRequest({ imageId: 'row-1', title: 'Renamed' }),
      context
    );
    expect(res.status).toBe(200);
    const [, , patch] = world.store.patchDoc.mock.calls[0];
    expect(patch).not.toHaveProperty('pendingReplace');
    expect(patch).not.toHaveProperty('imageUrl');
    expect(patch).not.toHaveProperty('storagePath');
  });
});

describe('the page a generated image was made for is in the trash', () => {
  const trashed = {
    'softDeletedAt only': { softDeletedAt: '2026-01-01T00:00:00.000Z' },
    'softDeleteExpiresAt only': { softDeleteExpiresAt: '2026-02-01T00:00:00.000Z' },
  };
  for (const [label, markers] of Object.entries(trashed)) {
    it(`is not changed by a confirmed delete, and the file it shows is kept: ${label}`, async () => {
      const world = makeWorld({
        row: { contentId: 'page-1', slot: 'hero' },
        pages: [
          {
            id: 'page-1',
            heroImageUrl: URL_A,
            aiImageUrls: { hero: URL_A },
            aiImageHistory: { hero: [URL_A] },
            ...markers,
          },
        ],
      });
      const before = structuredClone(world.docs.content['page-1']);
      const res = await world.remove({ force: true });
      expect(res.status).toBe(200);
      expect(patchesTo(world.store, 'page-1')).toEqual([]);
      expect(world.docs.content['page-1']).toEqual(before);
      expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForPage: true });
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    });
  }

  it('a live owning page is still cleared', async () => {
    const world = makeWorld({
      row: { contentId: 'page-1', slot: 'hero' },
      pages: [{ id: 'page-1', aiImageHistory: { hero: ['older.png', URL_A] } }],
    });
    const res = await world.remove({ force: true });
    expect(res.status).toBe(200);
    expect(world.docs.content['page-1'].aiImageHistory.hero).toEqual(['older.png']);
  });
});
