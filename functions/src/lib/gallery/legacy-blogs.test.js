/**
 * The older `blogs` container still holds documents public pages read as a
 * fallback, and the image mirror writes their cover there. A file one of
 * them names must never be deleted, whatever the gallery does with its own
 * row. These tests go through the delete routes; the replace side is in
 * transform-routes.test.js.
 */
import { describe, expect, it, vi } from 'vitest';
import { createGalleryImageHandlers } from '../gallery-images.js';

const URL_A = '/api/public/media/blogs/example-1/images/cover.webp';
const PATH_A = 'blogs/example-1/images/cover.webp';
const KEPT = 'The file was kept because an older record still uses it.';
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const makeRequest = (body) => ({ headers: { get: () => 'vitest' }, json: async () => body });
const upload = (downloadURL) => ({ downloadURL, name: 'cover.webp', type: 'image/webp', size: 9 });

/** The shapes an older record can name the image in. */
const SHAPES = {
  'a list of uploads in Cover Image': { 'Cover Image': [upload(URL_A)] },
  'one upload in Cover Image': { 'Cover Image': upload(URL_A) },
  'a plain address in Cover Image': { 'Cover Image': URL_A },
  'a list of uploads in coverImage': { coverImage: [upload(URL_A)] },
  'contentImageUrl': { contentImageUrl: URL_A },
  'a hero slot': { aiImageUrls: { hero: URL_A } },
  'imageUrl': { imageUrl: URL_A },
};

/** Does this older record name the address? The test's own reading, not the code's. */
function names(doc, url) {
  const inCover = (value) =>
    (Array.isArray(value) ? value : [value]).some(
      (entry) => entry === url || entry?.downloadURL === url
    );
  return (
    inCover(doc['Cover Image']) ||
    inCover(doc.coverImage) ||
    doc.contentImageUrl === url ||
    doc.imageUrl === url ||
    Object.values(doc.aiImageUrls || {}).includes(url)
  );
}

function makeWorld({ blogs = [], blogsFail = false } = {}) {
  const store = {
    readDoc: vi.fn(async (collection) =>
      collection === 'generated_content_images'
        ? { id: 'row-1', imageUrl: URL_A, storagePath: PATH_A, contentId: 'manual-upload' }
        : null
    ),
    queryDocs: vi.fn(async (collection, _query, params = []) => {
      if (collection !== 'blogs') return [];
      if (blogsFail) throw new Error('database unavailable');
      const url = params.find((p) => p.name === '@u')?.value;
      return blogs.filter((doc) => names(doc, url)).map((doc) => ({ id: doc.id }));
    }),
    patchDoc: vi.fn(async () => ({})),
    upsertDoc: vi.fn(async () => ({})),
    deleteDoc: vi.fn(async () => {}),
  };
  const storage = { deleteBlob: vi.fn(async () => {}) };
  return { store, storage, h: createGalleryImageHandlers({ guard, store, storage }) };
}

const writesTo = (store, collection) =>
  [...store.patchDoc.mock.calls, ...store.upsertDoc.mock.calls, ...store.deleteDoc.mock.calls]
    .filter((call) => call[0] === collection).length;

describe('permanent delete while an older record names the file', () => {
  for (const [label, fields] of Object.entries(SHAPES)) {
    it(`is refused first, and a confirmed delete keeps the file: ${label}`, async () => {
      const { store, storage, h } = makeWorld({ blogs: [{ id: 'older-1', ...fields }] });

      const refused = await h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1' }), context);
      expect(refused.status).toBe(409);
      const refusal = JSON.parse(refused.body);
      expect(refusal).toMatchObject({ inUse: true, usageCount: 1 });
      // Named only as an older record: no id and no address of it.
      expect(refusal.usedBy).toEqual([
        expect.objectContaining({ title: 'An older record', olderRecord: true }),
      ]);
      expect(refused.body).not.toContain('older-1');
      expect(store.deleteDoc).not.toHaveBeenCalled();

      const forced = await h.deleteContentGeneratedImage(
        makeRequest({ imageId: 'row-1', force: true }),
        context
      );
      expect(forced.status).toBe(200);
      expect(JSON.parse(forced.body)).toMatchObject({
        storageDeleted: false,
        keptForOlderRecord: true,
        storageNote: KEPT,
      });
      expect(store.deleteDoc).toHaveBeenCalledWith('generated_content_images', 'row-1');
      expect(storage.deleteBlob).not.toHaveBeenCalled();
      expect(writesTo(store, 'blogs')).toBe(0);
    });
  }

  it('keeps the file when the older records cannot be read', async () => {
    const { store, storage, h } = makeWorld({ blogsFail: true });
    const res = await h.deleteContentGeneratedImage(
      makeRequest({ imageId: 'row-1', force: true }),
      context
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForOlderRecord: true });
    expect(store.deleteDoc).toHaveBeenCalledWith('generated_content_images', 'row-1');
    expect(storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('deletes the file as before when no older record names it', async () => {
    const { storage, h } = makeWorld({
      blogs: [{ id: 'older-2', 'Cover Image': [upload('/api/public/media/blogs/other.webp')] }],
    });
    const res = await h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1' }), context);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.storageDeleted).toBe(true);
    expect(body).not.toHaveProperty('keptForOlderRecord');
    expect(storage.deleteBlob).toHaveBeenCalledWith('blogs', 'example-1/images/cover.webp');
  });

  it('asks the database for one row only', async () => {
    const { store, h } = makeWorld();
    await h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1' }), context);
    const queries = store.queryDocs.mock.calls.filter((call) => call[0] === 'blogs');
    expect(queries.length).toBeGreaterThan(0);
    for (const [, query] of queries) expect(query).toMatch(/^SELECT TOP 1 c\.id FROM c WHERE /);
  });
});

describe('bulk delete and the usage read', () => {
  it('a bulk delete says the file was kept for an older record', async () => {
    const { storage, h } = makeWorld({ blogs: [{ id: 'older-1', 'Cover Image': [upload(URL_A)] }] });
    const res = await h.bulkGalleryImages(
      makeRequest({
        action: 'delete',
        force: true,
        items: [{ id: 'row-1', galleryCollection: 'generated_content_images' }],
      }),
      context
    );
    const body = JSON.parse(res.body);
    expect(body.results[0]).toMatchObject({
      id: 'row-1',
      ok: true,
      storageDeleted: false,
      keptForOlderRecord: true,
    });
    expect(storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('the usage read lists the older record, so the dialog can warn before a delete', async () => {
    const { h } = makeWorld({ blogs: [{ id: 'older-1', 'Cover Image': [upload(URL_A)] }] });
    const req = { ...makeRequest({}), params: { id: 'row-1' }, query: { get: () => null } };
    const body = JSON.parse((await h.getImageUsage(req, context)).body);
    expect(body.usageCount).toBe(1);
    expect(body.usedBy).toEqual([
      expect.objectContaining({ title: 'An older record', olderRecord: true }),
    ]);
    expect(JSON.stringify(body)).not.toContain('older-1');
  });
});

describe('the sentence a person reads when a delete is refused', () => {
  it('is plain words, with no API field in it', async () => {
    const { h } = makeWorld({ blogs: [{ id: 'older-1', imageUrl: URL_A }] });
    const refused = await h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1' }), context);
    const { error } = JSON.parse(refused.body);
    expect(error).toBe(
      'An older record still uses this image. Confirm the delete to remove it from the gallery; the file will be kept.'
    );
    expect(error).not.toMatch(/force/i);
  });
});
