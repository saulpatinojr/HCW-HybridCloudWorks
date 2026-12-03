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
import { parseGalleryListParams } from './filters.js';
import { buildGalleryListing } from './listing.js';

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
  if (!p['@urls']) return [];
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
  const hooks = { beforeRowWrite: null };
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
      if (collection !== 'content') hooks.beforeRowWrite?.(updates);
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
  return { docs, hooks, store, storage, handlers, remove, replace };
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

describe('the "where is this used" searches have an upper limit', () => {
  const manyPages = (count) =>
    Array.from({ length: count }, (_, i) => ({
      id: `page-${i + 1}`,
      Title: `Example ${i + 1}`,
      heroImageUrl: URL_A,
    }));

  it('reads one page more than 500 for a delete, to prove "more than 500", and 500 a batch for a replace', async () => {
    const { ALL_REFERENCES_QUERY, REPLACE_REFERENCES_QUERY } = await import('./usage.js');
    expect(ALL_REFERENCES_QUERY).toMatch(/^SELECT TOP 501 /);
    expect(REPLACE_REFERENCES_QUERY).toMatch(/^SELECT TOP 500 /);
  });

  it('an image on exactly 500 pages is not "more than 500": a confirmed delete takes it off them (#2076 review)', async () => {
    const world = makeWorld({ pages: manyPages(500), rows: [rowA()] });
    const refused = JSON.parse((await world.remove()).body);
    expect(refused).toMatchObject({ inUse: true, usageCount: 500 });
    expect(refused.moreThan).toBeUndefined();
    const res = await world.remove({ force: true });
    expect(res.status).toBe(200);
    expect(Object.values(world.docs.content).every((page) => page.heroImageUrl !== URL_A)).toBe(true);
  });

  it('counts pages found through two spellings of the address once each, and refuses past 500 in total (#2076 review)', async () => {
    const byPath = Array.from({ length: 300 }, (_, i) => ({ id: `path-${i}`, Title: `Path ${i}`, heroImageUrl: 'covers/example-a.webp' }));
    const world = makeWorld({ pages: [...manyPages(300), ...byPath], rows: [rowA()] });
    const res = await world.remove({ force: true });
    expect(res.status).toBe(409);
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('a delete refused for use says "more than 500 pages" when the list was cut', async () => {
    const world = makeWorld({ pages: manyPages(501), rows: [rowA()] });
    const res = await world.remove();
    expect(res.status).toBe(409);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({ inUse: true, moreThan: 500 });
    expect(body.error).toBe(
      'This image is still shown on more than 500 pages. Confirm the delete to take it off those pages first.'
    );
  });

  it('a confirmed delete of an image on more than 500 pages changes nothing', async () => {
    const world = makeWorld({ pages: manyPages(501), rows: [rowA()] });
    const res = await world.remove({ force: true });
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body).error).toBe(
      'This image is shown on more than 500 pages, too many to take off in one go. Nothing was changed.'
    );
    expect(world.store.patchDoc).not.toHaveBeenCalled();
    expect(world.store.deleteDoc).not.toHaveBeenCalled();
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('the usage list says when it holds only the first 100 pages', async () => {
    const world = makeWorld({ pages: manyPages(101), rows: [rowA()] });
    const res = await world.handlers.getImageUsage(
      { headers: { get: () => 'vitest' }, params: { id: 'row-1' }, query: new URLSearchParams() },
      context
    );
    expect(JSON.parse(res.body)).toMatchObject({ usageCount: 100, usageMoreThan: 100 });
  });

  it('a replace still moves every page when there are more than 500, a batch at a time', async () => {
    const world = makeWorld({ pages: manyPages(501), rows: [rowA()] });
    const res = await world.replace();
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.propagatedCount).toBe(501);
    const pages = Object.values(world.docs.content);
    expect(pages.every((p) => p.heroImageUrl === body.imageUrl)).toBe(true);
    expect(world.storage.deleteBlob).toHaveBeenCalledWith('covers', 'example-a.webp');
  });
});

describe('the gallery list counts a page that names the file another way', () => {
  const params = (sort) => parseGalleryListParams((key) => ({ sort, usage: '1' })[key] ?? null);
  const listing = (sort) =>
    buildGalleryListing(
      {
        generated: [
          { id: 'row-1', imageUrl: URL_A, storagePath: PATH_A, createdAt: '2026-01-02' },
          {
            id: 'row-2',
            imageUrl: '/api/public/media/covers/example-b.webp',
            createdAt: '2026-01-01',
          },
        ],
        content: [
          { id: 'page-1', Title: 'Path', heroImageUrl: PATH_A },
          { id: 'page-2', Title: 'Route', 'Cover Image': [{ downloadURL: URL_A }] },
          {
            id: 'page-3',
            Title: 'Storage',
            heroImageUrl: 'https://example.blob.core.windows.net/covers/example-a.webp',
          },
          { id: 'page-4', Title: 'Query', aiImageUrls: { card: `${URL_A}?v=2` } },
          { id: 'page-5', Title: 'Other', heroImageUrl: '/api/public/media/covers/example-b.webp' },
          { id: 'page-6', Title: 'Other', heroImageUrl: '/api/public/media/covers/example-b.webp' },
        ],
      },
      params(sort)
    ).items;

  it('counts every page whose address names the same stored file, as the details dialog does', () => {
    const row = listing('newest').find((item) => item.id === 'row-1');
    expect(row.usageCount).toBe(4);
    expect(row.usedBy.map((u) => u.id).sort()).toEqual(['page-1', 'page-2', 'page-3', 'page-4']);
  });

  it('sorts by that count under "most used"', () => {
    expect(listing('most-used').map((item) => item.id)).toEqual(['row-1', 'row-2']);
  });
});

describe('a replace that leaves the pages alone always keeps the old file (#2030 review)', () => {
  // A newsletter block, a book cover, a badge or an event picture can show a
  // gallery file without any page naming it, and the file check does not
  // read those, so this path never deletes the old file.
  it('keeps the old file even when no page and no other row names it', async () => {
    const world = makeWorld({ pages: [{ id: 'page-1', Title: 'Other' }], rows: [rowA()] });
    const res = await world.replace({ propagateToContent: false });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).propagatedCount).toBe(0);
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('leaves a page that names the old file as it was', async () => {
    const page = { id: 'page-1', Title: 'Example One', heroImageUrl: URL_A };
    const world = makeWorld({ pages: [page], rows: [rowA()] });
    const res = await world.replace({ propagateToContent: false });
    expect(res.status).toBe(200);
    expect(world.docs.content['page-1'].heroImageUrl).toBe(URL_A);
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });
});

describe('a replace of an image on more pages than one run moves (#2030 review)', () => {
  it('moves a batch, keeps the old image in the gallery, and says to run it again for the next batch', async () => {
    const pages = Array.from({ length: 1600 }, (_, i) => ({ id: `page-${i}`, Title: `Example ${i}`, heroImageUrl: URL_A }));
    const world = makeWorld({ pages, rows: [rowA()] });
    const first = await world.replace();
    expect(first.status).toBe(409);
    expect(JSON.parse(first.body).error).toBe(
      'This image is on more pages than one run moves, so a batch was moved and the gallery still shows the old image. Run the same action again to move the next batch.'
    );
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    const second = await world.replace();
    expect(second.status).toBe(200);
    expect(Object.values(world.docs.content).every((page) => page.heroImageUrl !== URL_A)).toBe(true);
  });
});

describe('a row in the other gallery container with the same id is another row (#2076 review)', () => {
  it('keeps the file, and leaves the pages alone, when a curated row with the same id still names it', async () => {
    const page = { id: 'page-1', Title: 'Example One', heroImageUrl: URL_A };
    const world = makeWorld({ pages: [page], rows: [rowA('row-1')] });
    world.docs.curated_article_images['row-1'] = { ...rowA('row-1'), _etag: 'e1' };
    const res = await world.remove({ force: true });
    expect(res.status).toBe(200);
    expect(world.docs.generated_content_images['row-1']).toBeUndefined();
    expect(world.docs.content['page-1'].heroImageUrl).toBe(URL_A);
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });
});

describe('a replace and the "last edited" stamp', () => {
  it('moves a page in the trash to the new file without changing who edited it last, or when', async () => {
    const stamp = { updatedAt: '2026-01-01T00:00:00.000Z', updatedBy: 'earlier-editor' };
    const pages = [
      { id: 'page-1', Title: 'Live', heroImageUrl: URL_A, ...stamp },
      { id: 'page-2', Title: 'Trashed', heroImageUrl: URL_A, softDeletedAt: '2026-02-01', ...stamp },
      {
        id: 'page-3',
        Title: 'Expiring',
        heroImageUrl: URL_A,
        softDeleteExpiresAt: '2026-03-01',
        ...stamp,
      },
    ];
    const world = makeWorld({ pages, rows: [rowA()] });
    const res = await world.replace();
    expect(res.status).toBe(200);
    const { imageUrl } = JSON.parse(res.body);
    expect(world.docs.content['page-1']).toMatchObject({
      heroImageUrl: imageUrl,
      updatedAt: '2026-08-07T05:00:00.000Z',
      updatedBy: 'u1',
    });
    for (const id of ['page-2', 'page-3']) {
      expect(world.docs.content[id]).toMatchObject({ heroImageUrl: imageUrl, ...stamp });
    }
  });
});
