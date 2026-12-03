/**
 * Follow-ups from the review of the image gallery (#2030): what a delete or a
 * replace does to pages, files and rows in the cases the review named.
 *
 * The in-memory database below reads each query's own text for the parts
 * these tests are about: `TOP n` (how many rows it may answer), and whether
 * it leaves out pages in the trash. Every write is guarded by `_etag` the way
 * the real database guards it, with a 412.
 */
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { createGalleryImageHandlers } from '../gallery-images.js';

const URL_A = '/api/public/media/covers/example-a.webp';
const PATH_A = 'covers/example-a.webp';
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const GALLERY = ['generated_content_images', 'curated_article_images'];
const copy = (value) => (value === undefined ? value : structuredClone(value));

/** Whether a page names `url` in any field these tests store one in. */
function pageNames(doc, url) {
  const cover = doc['Cover Image'];
  const inCover = Array.isArray(cover) && cover.some((entry) => entry.downloadURL === url);
  const inSlot = Object.values(doc.aiImageUrls || {}).includes(url);
  const inHistory = Object.values(doc.aiImageHistory || {}).some((list) => list.includes(url));
  return doc.heroImageUrl === url || inCover || inSlot || inHistory;
}

const inTrash = (doc) => Boolean(doc.softDeletedAt || doc.softDeleteExpiresAt);
const topOf = (query) => Number(/\bTOP (\d+)\b/.exec(query)?.[1] ?? Infinity);
const paramsOf = (params = []) => Object.fromEntries(params.map((p) => [p.name, p.value]));

function galleryRowsNaming(rows, p) {
  return Object.values(rows).filter(
    (r) => (p['@urls'].includes(r.imageUrl) || p['@paths'].includes(r.storagePath)) && r.id !== p['@id']
  );
}

function applyPatch(doc, updates) {
  for (const [key, value] of Object.entries(updates)) {
    const [root, leaf] = key.split('.');
    const target = leaf ? (doc[root] ||= {}) : doc;
    if (value === undefined) delete target[leaf || root];
    else target[leaf || root] = copy(value);
  }
}

export function makeWorld({ pages = [], rows = [] } = {}) {
  const docs = {
    content: Object.fromEntries(pages.map((p) => [p.id, { ...copy(p), _etag: 'e1' }])),
    generated_content_images: Object.fromEntries(rows.map((r) => [r.id, { ...copy(r), _etag: 'e1' }])),
    curated_article_images: {},
    blogs: {},
  };
  let etag = 1;
  const store = {
    readDoc: vi.fn(async (collection, id) => copy(docs[collection]?.[id]) ?? null),
    queryDocs: vi.fn(async (collection, query, params) => {
      const p = paramsOf(params);
      if (GALLERY.includes(collection)) return galleryRowsNaming(docs[collection], p).map(copy);
      if (collection !== 'content') return [];
      const skipTrash = query.includes('c.softDeletedAt');
      return Object.values(docs.content)
        .filter((doc) => pageNames(doc, p['@u']) && !(skipTrash && inTrash(doc)))
        .slice(0, topOf(query))
        .map(copy);
    }),
    patchDoc: vi.fn(async (collection, id, updates, options = {}) => {
      const doc = docs[collection][id];
      if (options.ifMatch && options.ifMatch !== doc._etag) {
        throw Object.assign(new Error('precondition failed'), { code: 412 });
      }
      applyPatch(doc, updates);
      etag += 1;
      doc._etag = `e${etag}`;
      return copy(doc);
    }),
    upsertDoc: vi.fn(async () => ({})),
    deleteDoc: vi.fn(async (collection, id) => {
      delete docs[collection][id];
    }),
  };
  const storage = {
    uploadBlob: vi.fn(async () => ({})),
    deleteBlob: vi.fn(async () => {}),
    readBlobForDelivery: vi.fn(async () => null),
  };
  const handlers = createGalleryImageHandlers({
    guard,
    store,
    storage,
    now: () => new Date('2026-08-07T05:00:00.000Z'),
    uuid: () => '00000001-made-up',
  });
  const remove = (body = {}) =>
    handlers.deleteContentGeneratedImage(
      { headers: { get: () => 'vitest' }, json: async () => ({ imageId: 'row-1', ...body }) },
      context
    );
  const replace = async (body = {}) => {
    const png = await sharp({
      create: { width: 40, height: 20, channels: 3, background: { r: 10, g: 120, b: 200 } },
    })
      .png()
      .toBuffer();
    return handlers.replaceGalleryImage(
      {
        headers: { get: () => 'vitest' },
        params: { id: 'row-1' },
        json: async () => ({ dataBase64: png.toString('base64'), contentType: 'image/png', ...body }),
      },
      context
    );
  };
  return { docs, store, storage, handlers, remove, replace };
}

const rowA = (id = 'row-1', extra = {}) => ({
  id,
  title: 'Example image',
  imageUrl: URL_A,
  storagePath: PATH_A,
  contentId: 'page-1',
  slot: 'hero',
  ...extra,
});

describe('a forced delete of a row whose file another row shares', () => {
  it('leaves the pages as they are, because the file they show is kept', async () => {
    const page = { id: 'page-1', Title: 'Example One', heroImageUrl: URL_A, aiImageUrls: { hero: URL_A } };
    const world = makeWorld({ pages: [page], rows: [rowA('row-1'), rowA('row-2')] });
    const res = await world.remove({ force: true });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, sharedWith: 1 });
    expect(world.docs.content['page-1']).toMatchObject({ heroImageUrl: URL_A, aiImageUrls: { hero: URL_A } });
    expect(world.store.patchDoc).not.toHaveBeenCalled();
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    expect(world.docs.generated_content_images['row-1']).toBeUndefined();
  });

  it('still takes the image off the pages when no other row shares the file', async () => {
    const page = { id: 'page-1', Title: 'Example One', heroImageUrl: URL_A };
    const world = makeWorld({ pages: [page], rows: [rowA('row-1')] });
    const res = await world.remove({ force: true });
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: true });
    expect(world.docs.content['page-1'].heroImageUrl).toBeUndefined();
  });
});
