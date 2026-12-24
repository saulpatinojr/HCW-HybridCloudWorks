/**
 * One stored file can be named in more than one way: its storage path, the
 * site's own media address, or the storage account's full address. A page
 * or another gallery row that names the file in a different way from the
 * row being changed is still using it (review of #1962). These tests hold
 * that: such a page is found, moved by a replace and cleared by a delete,
 * and the file is not deleted while anything names it in any of those ways.
 *
 * The database below matches a page only on the exact address it is asked
 * for, as the real one does.
 */
import { TEXT_USES_QUERY } from './page-text.js';
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { createGalleryImageHandlers } from '../gallery-images.js';
import { fileAddressesOf, sameFileMatcher } from './file-addresses.js';

const PATH = 'covers/image-gallery/uploads/example-a.webp';
const MEDIA = `/api/public/media/${PATH}`;
const BLOB = `https://examplestore.blob.core.windows.net/${PATH}`;
const blobUrlFor = (container, blobName) =>
  `https://examplestore.blob.core.windows.net/${container}/${blobName}`;

const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const makeRequest = (body, extra = {}) => ({
  headers: { get: () => 'vitest' },
  json: async () => body,
  ...extra,
});

/** Whether a page holds exactly `url` in a field these tests use. */
function pageHolds(doc, url) {
  return (
    doc.heroImageUrl === url ||
    Object.values(doc.aiImageUrls || {}).includes(url) ||
    Object.values(doc.aiImageHistory || {}).some((list) => list.includes(url))
  );
}

function applyPatch(doc, updates) {
  for (const [key, value] of Object.entries(updates)) {
    const [root, leaf] = key.split('.');
    const target = leaf ? (doc[root] ||= {}) : doc;
    if (value === undefined) delete target[leaf || root];
    else target[leaf || root] = structuredClone(value);
  }
}

function makeWorld({ pages = [], rows = [] } = {}) {
  const docs = {
    content: Object.fromEntries(pages.map((p) => [p.id, structuredClone(p)])),
    generated_content_images: Object.fromEntries(rows.map((r) => [r.id, structuredClone(r)])),
    curated_article_images: {},
  };
  const param = (params, name) => params.find((p) => p.name === name)?.value;
  const store = {
    readDoc: vi.fn(async (collection, id) => structuredClone(docs[collection]?.[id]) ?? null),
    queryDocs: vi.fn(async (collection, query, params = []) => {
      if (collection === 'blogs') return [];
      if (query === TEXT_USES_QUERY) return []; // these pages have no text
      if (collection === 'content') {
        const url = param(params, '@u');
        const skipTrash = query.includes('c.softDeletedAt');
        return Object.values(docs.content)
          .filter((doc) => !(skipTrash && doc.softDeletedAt) && pageHolds(doc, url))
          .map((doc) => structuredClone(doc));
      }
      // A container this world does not hold (a newsletter, a book…): none.
      if (!docs[collection]) return [];
      // Gallery rows: one address, or any of a list of addresses and paths.
      const urls = param(params, '@urls') || [param(params, '@url')];
      const paths = param(params, '@paths') || [];
      const exclude = param(params, '@id');
      return Object.values(docs[collection])
        .filter(
          (row) =>
            row.id !== exclude && (urls.includes(row.imageUrl) || paths.includes(row.storagePath))
        )
        .map((row) => ({ id: row.id }));
    }),
    patchDoc: vi.fn(async (collection, id, updates) => {
      applyPatch(docs[collection][id], updates);
      return structuredClone(docs[collection][id]);
    }),
    deleteDoc: vi.fn(async (collection, id) => {
      delete docs[collection][id];
    }),
  };
  const storage = {
    deleteBlob: vi.fn(async () => {}),
    uploadBlob: vi.fn(async () => ({})),
    getBlobUrl: blobUrlFor,
  };
  let n = 0;
  const h = createGalleryImageHandlers({
    guard,
    store,
    storage,
    now: () => new Date('2026-08-07T05:00:00.000Z'),
    uuid: () => `0000000${(n += 1)}-made-up`,
  });
  return {
    docs,
    store,
    storage,
    h,
    remove: (body = {}) =>
      h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1', ...body }), context),
    usage: async () =>
      JSON.parse(
        (
          await h.getImageUsage(
            makeRequest({}, { params: { id: 'row-1' }, query: { get: () => null } }),
            context
          )
        ).body
      ),
  };
}

const row = (over = {}) => ({ id: 'row-1', title: 'Example', imageUrl: MEDIA, storagePath: PATH, ...over });

/** The other ways a page can name the file the row names by its media address. */
const OTHER_FORMS = { 'its storage path': PATH, 'the full storage address': BLOB };

describe('fileAddressesOf and sameFileMatcher', () => {
  it('lists every way the site writes one stored file, once each', () => {
    const addresses = fileAddressesOf({ imageUrl: MEDIA, storagePath: PATH }, { blobUrlFor });
    expect(addresses).toEqual(expect.arrayContaining([MEDIA, PATH, BLOB]));
    expect(new Set(addresses).size).toBe(addresses.length);
    // Starting from any one of them gives the same set.
    for (const start of [PATH, BLOB]) {
      expect(fileAddressesOf({ imageUrl: start }, { blobUrlFor }).sort()).toEqual(
        [...addresses].sort()
      );
    }
  });

  it('includes the encoded and the plain spelling of a name with a space', () => {
    const addresses = fileAddressesOf({ storagePath: 'covers/my file.png' }, { blobUrlFor });
    expect(addresses).toEqual(
      expect.arrayContaining([
        'covers/my file.png',
        '/api/public/media/covers/my file.png',
        '/api/public/media/covers/my%20file.png',
      ])
    );
  });

  it('matches by the file an address names, so a cache-busting query does not hide a use', () => {
    const same = sameFileMatcher({ imageUrl: MEDIA, storagePath: PATH }, { blobUrlFor });
    for (const value of [MEDIA, PATH, BLOB, `${MEDIA}?v=3`, `${BLOB}?v=3`]) {
      expect(same(value), value).toBe(true);
    }
    for (const value of ['', null, 7, `${MEDIA}.bak`, 'covers/other.webp']) {
      expect(same(value), String(value)).toBe(false);
    }
  });

  it('an address the site does not store is only ever itself', () => {
    const external = 'https://images.example.org/pic.png';
    expect(fileAddressesOf({ imageUrl: external }, { blobUrlFor })).toEqual([external]);
    const same = sameFileMatcher({ imageUrl: external }, { blobUrlFor });
    expect(same(external)).toBe(true);
    expect(same(`${external}?v=2`)).toBe(false);
    expect(same('https://images.example.org/other.png')).toBe(false);
  });
});

describe('a page that names the file in another way', () => {
  for (const [label, form] of Object.entries(OTHER_FORMS)) {
    it(`is listed as using the image: ${label}`, async () => {
      const world = makeWorld({
        rows: [row()],
        pages: [{ id: 'page-1', Title: 'Example One', heroImageUrl: form }],
      });
      const usage = await world.usage();
      expect(usage.usageCount).toBe(1);
      expect(usage.usedBy).toEqual([expect.objectContaining({ id: 'page-1', field: 'heroImageUrl' })]);
    });

    it(`blocks a delete, and a confirmed delete clears the address the page held: ${label}`, async () => {
      const world = makeWorld({
        rows: [row()],
        pages: [
          { id: 'page-1', Title: 'Example One', heroImageUrl: form, aiImageUrls: { card: form } },
        ],
      });
      const refused = await world.remove();
      expect(refused.status).toBe(409);
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();

      const forced = await world.remove({ force: true });
      expect(forced.status).toBe(200);
      expect(world.docs.content['page-1']).not.toHaveProperty('heroImageUrl');
      expect(world.docs.content['page-1'].aiImageUrls).toEqual({});
      expect(JSON.parse(forced.body).storageDeleted).toBe(true);
      expect(world.storage.deleteBlob).toHaveBeenCalledTimes(1);
    });

    it(`keeps the file while a page in the trash names it: ${label}`, async () => {
      const world = makeWorld({
        rows: [row()],
        pages: [{ id: 'page-1', heroImageUrl: form, softDeletedAt: '2026-01-01T00:00:00.000Z' }],
      });
      const res = await world.remove();
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForPage: true });
      expect(world.docs.content['page-1'].heroImageUrl).toBe(form);
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    });

    it(`is moved to the new file by a replace, and only then is the old file deleted: ${label}`, async () => {
      const world = makeWorld({
        rows: [row()],
        pages: [
          { id: 'page-1', heroImageUrl: MEDIA },
          { id: 'page-2', heroImageUrl: form, aiImageHistory: { hero: ['older.png', form] } },
        ],
      });
      const png = await sharp({
        create: { width: 20, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } },
      })
        .png()
        .toBuffer();
      const res = await world.h.replaceGalleryImage(
        makeRequest(
          { dataBase64: png.toString('base64'), contentType: 'image/png' },
          { params: { id: 'row-1' } }
        ),
        context
      );
      expect(res.status).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.propagatedCount).toBe(2);
      expect(world.docs.content['page-1'].heroImageUrl).toBe(body.imageUrl);
      expect(world.docs.content['page-2'].heroImageUrl).toBe(body.imageUrl);
      expect(world.docs.content['page-2'].aiImageHistory.hero).toEqual(['older.png', body.imageUrl]);
      expect(world.docs.generated_content_images['row-1'].imageUrl).toBe(body.imageUrl);
      expect(world.storage.deleteBlob).toHaveBeenCalledWith(
        'covers',
        'image-gallery/uploads/example-a.webp'
      );
    });
  }
});

describe('two gallery rows that name one file in different ways', () => {
  const others = {
    'the full storage address, no storage path': { imageUrl: BLOB },
    'another address, the same storage path': {
      imageUrl: 'https://images.example.org/moved.webp',
      storagePath: PATH,
    },
  };
  for (const [label, other] of Object.entries(others)) {
    it(`deleting one keeps the file the other still shows: ${label}`, async () => {
      const world = makeWorld({ rows: [row(), { id: 'row-2', title: 'Twin', ...other }] });
      const res = await world.remove();
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, sharedWith: 1 });
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    });
  }

  it('a row with a different file does not keep it', async () => {
    const world = makeWorld({
      rows: [row(), { id: 'row-2', imageUrl: '/api/public/media/covers/other.webp' }],
    });
    const res = await world.remove();
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: true, sharedWith: 0 });
  });
});

describe('an image the site does not store behaves as before', () => {
  const external = 'https://images.example.org/pic.png';

  it('is matched only by its exact address, and no file is deleted for it', async () => {
    const world = makeWorld({
      rows: [row({ imageUrl: external, storagePath: '' })],
      pages: [
        { id: 'page-1', Title: 'Exact', heroImageUrl: external },
        { id: 'page-2', Title: 'Different', heroImageUrl: `${external}?v=2` },
      ],
    });
    const usage = await world.usage();
    expect(usage.usedBy.map((u) => u.id)).toEqual(['page-1']);

    expect((await world.remove()).status).toBe(409);
    const forced = await world.remove({ force: true });
    expect(forced.status).toBe(200);
    expect(world.docs.content['page-1']).not.toHaveProperty('heroImageUrl');
    expect(world.docs.content['page-2'].heroImageUrl).toBe(`${external}?v=2`);
    expect(JSON.parse(forced.body).storageDeleted).toBe(false);
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });
});
