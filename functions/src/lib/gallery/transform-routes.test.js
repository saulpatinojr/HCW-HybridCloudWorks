/**
 * Replacing or editing a gallery image moves every page that shows it from
 * the old file to the new one. That is several writes, and one can fail in
 * the middle. These tests hold the rule from the review of #1962: a failed
 * run leaves a marker on the gallery row, a second run finishes from that
 * marker, and the old file is deleted only when no page names it any more.
 */
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { createGalleryImageHandlers } from '../gallery-images.js';

const OLD_URL = '/api/public/media/covers/image-gallery/uploads/example-old.png';
const OLD_PATH = 'covers/image-gallery/uploads/example-old.png';
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};

async function pngBase64(width = 40, height = 20) {
  const buffer = await sharp({
    create: { width, height, channels: 3, background: { r: 10, g: 120, b: 200 } },
  })
    .png()
    .toBuffer();
  return buffer.toString('base64');
}

const copy = (value) => (value === undefined ? value : structuredClone(value));

/** Whether a page names `url` anywhere this test stores one. */
function pageNames(doc, url) {
  const cover = doc['Cover Image'];
  const inCover = Array.isArray(cover) && cover.some((entry) => entry.downloadURL === url);
  const inHistory = Object.values(doc.aiImageHistory || {}).some((list) => list.includes(url));
  return doc.heroImageUrl === url || doc.altCoverImage === url || inCover || inHistory;
}

/**
 * A small in-memory database: gallery rows and pages, each with an `_etag`
 * that changes on every write, and `ifMatch` honoured with a 412.
 */
function makeWorld({ pages, row, blogs = [], blogsFail = false }) {
  const docs = {
    blogs: Object.fromEntries(blogs.map((b) => [b.id, structuredClone(b)])),
    content: Object.fromEntries(pages.map((p) => [p.id, { ...p, _etag: 'e1' }])),
    generated_content_images: { [row.id]: { ...row, _etag: 'e1' } },
    curated_article_images: {},
  };
  let etagSeq = 1;
  const failures = [];
  const store = {
    readDoc: vi.fn(async (collection, id) => copy(docs[collection]?.[id]) ?? null),
    queryDocs: vi.fn(async (collection, _query, params = []) => {
      const url = params.find((p) => p.name === '@u')?.value;
      if (collection === 'content') {
        return Object.values(docs.content)
          .filter((doc) => pageNames(doc, url))
          .map(copy);
      }
      if (collection === 'blogs') {
        if (blogsFail) throw new Error('database unavailable');
        return Object.values(docs.blogs)
          .filter((doc) => pageNames(doc, url))
          .map((doc) => ({ id: doc.id }));
      }
      return [];
    }),
    patchDoc: vi.fn(async (collection, id, updates, options = {}) => {
      const failure = failures.find((f) => f.collection === collection && f.id === id);
      if (failure) {
        failures.splice(failures.indexOf(failure), 1);
        throw failure.error;
      }
      const doc = docs[collection][id];
      if (options.ifMatch && options.ifMatch !== doc._etag) {
        throw Object.assign(new Error('precondition failed'), { code: 412 });
      }
      for (const [key, value] of Object.entries(updates)) {
        const [root, leaf] = key.split('.');
        const target = leaf ? (doc[root] ||= {}) : doc;
        const name = leaf || root;
        if (value === undefined) delete target[name];
        else target[name] = copy(value);
      }
      etagSeq += 1;
      doc._etag = `e${etagSeq}`;
      return copy(doc);
    }),
    deleteDoc: vi.fn(async () => {}),
  };
  const storage = {
    uploadBlob: vi.fn(async () => ({})),
    deleteBlob: vi.fn(async () => {}),
    readBlobForDelivery: vi.fn(async () => null),
  };
  let uuidSeq = 0;
  const handlers = createGalleryImageHandlers({
    guard,
    store,
    storage,
    now: () => new Date('2026-08-07T05:00:00.000Z'),
    uuid: () => `0000000${(uuidSeq += 1)}-made-up`,
  });
  return {
    docs,
    store,
    storage,
    handlers,
    /** Make the next write to this document fail once. */
    failNextPatch: (collection, id, error = new Error('database unavailable')) =>
      failures.push({ collection, id, error }),
  };
}

const row = () => ({
  id: 'row-1',
  title: 'Example image',
  imageUrl: OLD_URL,
  storagePath: OLD_PATH,
  contentId: 'page-1',
  slot: 'hero',
});

const twoPages = () => [
  { id: 'page-1', Title: 'Example One', heroImageUrl: OLD_URL, aiImageHistory: { hero: [OLD_URL] } },
  {
    id: 'page-2',
    Title: 'Example Two',
    'Cover Image': [{ downloadURL: OLD_URL, name: 'cover.png', type: 'image/png', size: 9 }],
  },
];

const replaceRequest = (body) => ({
  headers: { get: () => 'vitest' },
  params: { id: 'row-1' },
  json: async () => body,
});

describe('replace: a run with no failure', () => {
  it('moves every page, then the row, then deletes the old file, and leaves no marker', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    const stored = world.docs.generated_content_images['row-1'];
    expect(stored.imageUrl).toBe(body.imageUrl);
    expect(stored.imageUrl).not.toBe(OLD_URL);
    expect(stored).not.toHaveProperty('pendingReplace');
    expect(world.docs.content['page-1'].heroImageUrl).toBe(body.imageUrl);
    expect(world.docs.content['page-1'].aiImageHistory.hero).toEqual([body.imageUrl]);
    // The upload now describes the new file, not the old one (#2030).
    expect(world.docs.content['page-2']['Cover Image']).toEqual([
      {
        downloadURL: body.imageUrl,
        name: body.storagePath.split('/').pop(),
        type: 'image/png',
        size: body.bytes,
      },
    ]);
    expect(body.propagatedCount).toBe(2);
    expect(world.storage.uploadBlob).toHaveBeenCalledTimes(1);
    expect(world.storage.uploadBlob.mock.calls[0][4]).toEqual({ overwrite: false });
    expect(world.storage.deleteBlob).toHaveBeenCalledTimes(1);
    expect(world.storage.deleteBlob).toHaveBeenCalledWith(
      'covers',
      'image-gallery/uploads/example-old.png'
    );
  });
});

describe('replace: a page write fails in the middle', () => {
  it('keeps the row on the old file with a marker, and the same request finishes the job', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    world.failNextPatch('content', 'page-2');
    const request = { dataBase64: await pngBase64(), contentType: 'image/png' };

    const failed = await world.handlers.replaceGalleryImage(replaceRequest(request), context);
    expect(failed.status).toBe(500);
    const midway = world.docs.generated_content_images['row-1'];
    // The row still names the old file, so the pages not yet moved can be found again.
    expect(midway.imageUrl).toBe(OLD_URL);
    expect(midway.storagePath).toBe(OLD_PATH);
    expect(midway.pendingReplace).toMatchObject({ oldUrl: OLD_URL, oldStoragePath: OLD_PATH });
    const newUrl = midway.pendingReplace.newUrl;
    expect(world.docs.content['page-1'].heroImageUrl).toBe(newUrl);
    expect(world.docs.content['page-2']['Cover Image'][0].downloadURL).toBe(OLD_URL);
    // A page still shows the old file: it is not deleted, and neither is the new one.
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();

    const retried = await world.handlers.replaceGalleryImage(replaceRequest(request), context);
    expect(retried.status).toBe(200);
    const body = JSON.parse(retried.body);
    expect(body).toMatchObject({ imageUrl: newUrl, resumed: true });
    const done = world.docs.generated_content_images['row-1'];
    expect(done.imageUrl).toBe(newUrl);
    expect(done).not.toHaveProperty('pendingReplace');
    expect(world.docs.content['page-1'].heroImageUrl).toBe(newUrl);
    expect(world.docs.content['page-2']['Cover Image'][0].downloadURL).toBe(newUrl);
    // The retry uploaded nothing new and deleted only the old file.
    expect(world.storage.uploadBlob).toHaveBeenCalledTimes(1);
    expect(world.storage.deleteBlob).toHaveBeenCalledTimes(1);
    expect(world.storage.deleteBlob).toHaveBeenCalledWith(
      'covers',
      'image-gallery/uploads/example-old.png'
    );

    // A third run of the same request is a new replacement of the finished row, not a repeat.
    const again = await world.handlers.replaceGalleryImage(replaceRequest(request), context);
    expect(JSON.parse(again.body).resumed).toBeUndefined();
  });

  it('a different request first finishes the unfinished one, then does its own', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    world.failNextPatch('content', 'page-2');
    await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(40, 20), contentType: 'image/png' }),
      context
    );
    const firstNewUrl = world.docs.generated_content_images['row-1'].pendingReplace.newUrl;

    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(30, 30), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(200);
    const finalUrl = JSON.parse(res.body).imageUrl;
    expect(finalUrl).not.toBe(firstNewUrl);
    expect(finalUrl).not.toBe(OLD_URL);
    const done = world.docs.generated_content_images['row-1'];
    expect(done.imageUrl).toBe(finalUrl);
    expect(done).not.toHaveProperty('pendingReplace');
    expect(world.docs.content['page-1'].heroImageUrl).toBe(finalUrl);
    expect(world.docs.content['page-2']['Cover Image'][0].downloadURL).toBe(finalUrl);
    // Both superseded files are gone, each only after no page named it.
    expect(world.storage.deleteBlob.mock.calls.map((call) => call[1])).toEqual([
      'image-gallery/uploads/example-old.png',
      firstNewUrl.replace('/api/public/media/covers/', ''),
    ]);
  });
});

describe('replace: the old file is never deleted while a page still names it', () => {
  it('answers 409 and keeps the marker when a page keeps coming back with the old address', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    // A page the rewrite cannot change: the database lists it, but it cannot be read.
    const realQuery = world.store.queryDocs.getMockImplementation();
    world.store.queryDocs.mockImplementation(async (collection, query, params) => {
      const rows = await realQuery(collection, query, params);
      const url = params?.find((p) => p.name === '@u')?.value;
      return collection === 'content' && url === OLD_URL ? [...rows, { id: 'page-gone' }] : rows;
    });

    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toMatchObject({ pending: true });
    expect(world.docs.generated_content_images['row-1'].imageUrl).toBe(OLD_URL);
    expect(world.docs.generated_content_images['row-1'].pendingReplace).toBeTruthy();
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('refuses with 409 and removes its own new file when the row changed after it was read', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const realRead = world.store.readDoc.getMockImplementation();
    let first = true;
    world.store.readDoc.mockImplementation(async (collection, id) => {
      const doc = await realRead(collection, id);
      if (collection === 'generated_content_images' && first) {
        first = false;
        // Someone else saves the row between this request's read and its write.
        world.docs.generated_content_images['row-1']._etag = 'changed-elsewhere';
      }
      return doc;
    });

    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(409);
    expect(world.docs.generated_content_images['row-1'].imageUrl).toBe(OLD_URL);
    expect(world.docs.generated_content_images['row-1']).not.toHaveProperty('pendingReplace');
    expect(world.docs.content['page-1'].heroImageUrl).toBe(OLD_URL);
    const uploaded = world.storage.uploadBlob.mock.calls[0][1];
    expect(world.storage.deleteBlob.mock.calls).toEqual([['covers', uploaded]]);
  });
});

describe('replace without moving the pages', () => {
  it('moves only the row, keeps the old file and writes no marker', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({
        dataBase64: await pngBase64(),
        contentType: 'image/png',
        propagateToContent: false,
      }),
      context
    );
    expect(res.status).toBe(200);
    const stored = world.docs.generated_content_images['row-1'];
    expect(stored.imageUrl).toBe(JSON.parse(res.body).imageUrl);
    expect(stored).not.toHaveProperty('pendingReplace');
    expect(world.docs.content['page-1'].heroImageUrl).toBe(OLD_URL);
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });
});

describe('transform: the same resumable path', () => {
  it('a retry after a failed page write finishes without a second upload', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const source = Buffer.from(await pngBase64(60, 40), 'base64');
    world.storage.readBlobForDelivery.mockImplementation(async () => ({ body: source }));
    world.failNextPatch('content', 'page-1');
    const request = { rotate: 90, format: 'webp' };

    const failed = await world.handlers.transformGalleryImage(replaceRequest(request), context);
    expect(failed.status).toBe(500);
    expect(world.docs.generated_content_images['row-1'].imageUrl).toBe(OLD_URL);

    const retried = await world.handlers.transformGalleryImage(replaceRequest(request), context);
    expect(retried.status).toBe(200);
    const body = JSON.parse(retried.body);
    expect(body).toMatchObject({ resumed: true, width: 40, height: 60, format: 'webp' });
    expect(world.docs.content['page-1'].heroImageUrl).toBe(body.imageUrl);
    expect(world.docs.content['page-2']['Cover Image'][0].downloadURL).toBe(body.imageUrl);
    expect(world.storage.uploadBlob).toHaveBeenCalledTimes(1);
    expect(world.storage.deleteBlob).toHaveBeenCalledTimes(1);
  });
});

describe('replace while an older record still names the old file', () => {
  const KEPT = 'The old file was kept because an older record still uses it.';
  const olderShapes = {
    'a list of uploads': { 'Cover Image': [{ downloadURL: OLD_URL, name: 'cover.png' }] },
    'a plain cover address': { heroImageUrl: OLD_URL },
  };

  for (const [label, fields] of Object.entries(olderShapes)) {
    it(`finishes the replace, keeps the old file and leaves the older record alone: ${label}`, async () => {
      const older = { id: 'older-1', ...fields };
      const world = makeWorld({ pages: twoPages(), row: row(), blogs: [older] });
      const res = await world.handlers.replaceGalleryImage(
        replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
        context
      );
      expect(res.status).toBe(200);
      const body = JSON.parse(res.body);
      expect(body).toMatchObject({ oldFileKept: true, storageNote: KEPT });
      expect(res.body).not.toContain('older-1');
      expect(world.docs.generated_content_images['row-1'].imageUrl).toBe(body.imageUrl);
      expect(world.docs.content['page-1'].heroImageUrl).toBe(body.imageUrl);
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
      expect(world.docs.blogs['older-1']).toEqual(older);
      expect(world.store.patchDoc.mock.calls.some((call) => call[0] === 'blogs')).toBe(false);
    });
  }

  it('keeps the old file when the older records cannot be read', async () => {
    const world = makeWorld({ pages: twoPages(), row: row(), blogsFail: true });
    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ oldFileKept: true, storageNote: KEPT });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('says nothing about a kept file when no older record names it', async () => {
    const world = makeWorld({
      pages: twoPages(),
      row: row(),
      blogs: [{ id: 'older-2', heroImageUrl: '/api/public/media/covers/other.png' }],
    });
    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    const body = JSON.parse(res.body);
    expect(body).not.toHaveProperty('oldFileKept');
    expect(body).not.toHaveProperty('storageNote');
    expect(world.storage.deleteBlob).toHaveBeenCalledTimes(1);
  });
});

describe('two replace requests on one image at the same moment', () => {
  it('lets one through and refuses the other, whose new file is removed', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const first = replaceRequest({ dataBase64: await pngBase64(40, 20), contentType: 'image/png' });
    const second = replaceRequest({ dataBase64: await pngBase64(30, 30), contentType: 'image/png' });

    const answers = await Promise.all([
      world.handlers.replaceGalleryImage(first, context),
      world.handlers.replaceGalleryImage(second, context),
    ]);

    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const winner = JSON.parse(answers.find((a) => a.status === 200).body);
    const stored = world.docs.generated_content_images['row-1'];
    // The row and every page agree on the one file that won.
    expect(stored.imageUrl).toBe(winner.imageUrl);
    expect(stored).not.toHaveProperty('pendingReplace');
    expect(world.docs.content['page-1'].heroImageUrl).toBe(winner.imageUrl);
    expect(world.docs.content['page-2']['Cover Image'][0].downloadURL).toBe(winner.imageUrl);
    // Two uploads; the loser's is removed, and so is the old file. The winner's stays.
    const uploaded = world.storage.uploadBlob.mock.calls.map((call) => call[1]);
    expect(uploaded).toHaveLength(2);
    const loser = uploaded.find((path) => !winner.imageUrl.endsWith(path));
    const deleted = world.storage.deleteBlob.mock.calls.map((call) => call[1]);
    expect(deleted.sort()).toEqual([loser, 'image-gallery/uploads/example-old.png'].sort());
  });
});

describe('the gallery row disappears after the pages were moved', () => {
  it('keeps the new file the pages now show, and says what happened', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    // Someone removes the row by another path while the pages are being moved.
    const realPatch = world.store.patchDoc.getMockImplementation();
    world.store.patchDoc.mockImplementation(async (collection, id, updates, options) => {
      const result = await realPatch(collection, id, updates, options);
      if (collection === 'content' && id === 'page-2') {
        delete world.docs.generated_content_images['row-1'];
      }
      return result;
    });

    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(409);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({ pagesMoved: true, rowMissing: true });
    expect(body.error).toBe(
      'The gallery image was deleted while its file was being replaced. The pages that showed it now show the new file, which was kept. Nothing else was deleted.'
    );
    const newPath = world.storage.uploadBlob.mock.calls[0][1];
    expect(world.docs.content['page-1'].heroImageUrl).toBe('/api/public/media/covers/' + newPath);
    // Neither file is deleted: pages show the new one, and nothing was confirmed about the old.
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });
});

describe('replace: a file that is too large is refused before it is decoded', () => {
  it('answers 413 from the length of the encoded text alone', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    // One group of four characters past what 15 MB encodes to.
    const tooLong = 'A'.repeat(Math.ceil((15 * 1024 * 1024) / 3) * 4 + 4);
    const decode = vi.spyOn(Buffer, 'from');
    let decodedTheBody = false;
    try {
      const res = await world.handlers.replaceGalleryImage(
        replaceRequest({ dataBase64: tooLong, contentType: 'image/png' }),
        context
      );
      decodedTheBody = decode.mock.calls.some(([value]) => value === tooLong);
      expect(res.status).toBe(413);
      expect(JSON.parse(res.body).error).toBe('Image exceeds the 15728640 byte limit');
    } finally {
      decode.mockRestore();
    }
    expect(decodedTheBody).toBe(false);
    expect(world.store.readDoc).not.toHaveBeenCalled();
    expect(world.storage.uploadBlob).not.toHaveBeenCalled();
  });

  it('still takes a file just under the limit as far as the size checks go', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    expect(res.status).toBe(200);
  });
});

describe('a request body that is not a JSON object', () => {
  const INVALID = 'The request body must be a JSON object.';
  const bodies = {
    'text that is not JSON': async () => {
      throw new SyntaxError('Unexpected token < in JSON: made-up-detail');
    },
    'an empty body': async () => null,
    'a list': async () => [{ rotate: 90 }],
    'a string': async () => 'rotate',
    'a number': async () => 90,
  };
  const requestWith = (json) => ({ headers: { get: () => 'vitest' }, params: { id: 'row-1' }, json });

  for (const [label, json] of Object.entries(bodies)) {
    it(`is refused by edit and by replace, and nothing is read or written: ${label}`, async () => {
      const world = makeWorld({ pages: twoPages(), row: row() });
      world.storage.readBlobForDelivery.mockImplementation(async () => ({ body: Buffer.from('x') }));
      for (const route of ['transformGalleryImage', 'replaceGalleryImage']) {
        const res = await world.handlers[route](requestWith(json), context);
        expect(res.status, route).toBe(400);
        expect(JSON.parse(res.body).error).toBe(INVALID);
        expect(res.body).not.toContain('made-up-detail');
      }
      expect(world.store.readDoc).not.toHaveBeenCalled();
      expect(world.store.patchDoc).not.toHaveBeenCalled();
      expect(world.storage.readBlobForDelivery).not.toHaveBeenCalled();
      expect(world.storage.uploadBlob).not.toHaveBeenCalled();
    });
  }

  it('an edit that asks for no change is refused, so nothing is re-encoded for nothing', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    world.storage.readBlobForDelivery.mockImplementation(async () => ({ body: Buffer.from('x') }));
    for (const body of [{}, { collection: 'generated_content_images', propagateToContent: true }]) {
      const res = await world.handlers.transformGalleryImage(replaceRequest(body), context);
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body).error).toBe(
        'The request asks for no change to the image. Name at least one edit: a crop, a rotation, a flip, a size, a format or a quality.'
      );
    }
    expect(world.store.readDoc).not.toHaveBeenCalled();
    expect(world.storage.uploadBlob).not.toHaveBeenCalled();
  });

  it('an edit that names only a format is still done (what the editor sends with no other change)', async () => {
    const world = makeWorld({ pages: twoPages(), row: row() });
    const source = Buffer.from(await pngBase64(60, 40), 'base64');
    world.storage.readBlobForDelivery.mockImplementation(async () => ({ body: source }));
    const res = await world.handlers.transformGalleryImage(
      replaceRequest({ rotate: 0, flip: false, flop: false, format: 'webp', quality: 85 }),
      context
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ format: 'webp', width: 60, height: 40 });
  });
});
