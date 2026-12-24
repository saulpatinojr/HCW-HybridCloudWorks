/**
 * "Bring back old pictures" (owner-approved 2026-12-24): which files get a
 * public copy, and that running it only ever adds one.
 */
import { describe, expect, it, vi } from 'vitest';
import { createGalleryImageHandlers, parseStorageRef } from '../gallery-images.js';
import { isValidBlobPath, PUBLIC_MEDIA_CONTAINERS } from '../blob-paths.js';
import { legacyFile } from './legacy-storage.js';
import { PAGE_HOLDING_QUERY } from './page-text.js';
import {
  OLD_ROWS_QUERY,
  PUBLIC_PAGES_QUERY,
  RECOVER_BATCH,
  oldAddressesIn,
  pictureType,
} from './recover-old-files.js';

const old = (path, bucket = 'hybridcloudworks-61e8d.appspot.com') =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=example`;
const PNG = Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1');

/** Storage held in a Map, `container/name` to bytes, that refuses to overwrite as Azure does. */
function memoryStorage(files) {
  const held = new Map(Object.entries(files));
  return {
    held,
    headBlobForDelivery: vi.fn(async (c, n) =>
      held.has(`${c}/${n}`) ? { contentLength: held.get(`${c}/${n}`).length } : null
    ),
    readBlobForDelivery: vi.fn(async (c, n) =>
      held.has(`${c}/${n}`) ? { body: held.get(`${c}/${n}`) } : null
    ),
    uploadBlob: vi.fn(async (c, n, body, _type, options) => {
      expect(options).toEqual({ overwrite: false });
      if (held.has(`${c}/${n}`)) throw Object.assign(new Error('exists'), { statusCode: 409 });
      held.set(`${c}/${n}`, body);
    }),
    deleteBlob: vi.fn(),
  };
}

function setUp({ rows = [], pages = [], files = {}, guard } = {}) {
  const storage = memoryStorage(files);
  const store = {
    queryDocs: vi.fn(async (container) => {
      if (container === 'generated_content_images') return rows;
      return container === 'content' ? pages : [];
    }),
    patchDoc: vi.fn(),
    upsertDoc: vi.fn(),
    deleteDoc: vi.fn(),
  };
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const requireRole = vi.fn(async () => guard ?? { user: { oid: 'u1' }, error: null });
  const handlers = createGalleryImageHandlers({ guard: { requireRole }, store, storage });
  const run = async (body = {}) => {
    const answer = await handlers.recoverOldPictures(
      { headers: { get: () => '' }, json: async () => body },
      context
    );
    return { status: answer.status, ...JSON.parse(answer.body) };
  };
  return { run, storage, store, context, requireRole };
}
const row = (id, path) => ({ id, title: `Picture ${id}`, imageUrl: old(path) });

describe('POST cms/images/recover', () => {
  it('copies a private picture to where the media route serves it, and changes nothing else', async () => {
    const t = setUp({
      rows: [row('1', 'image-gallery/manual/a b.png')],
      files: { 'content/image-gallery/manual/a b.png': PNG },
    });
    expect(await t.run()).toMatchObject({ status: 200, total: 1, copied: 1, next: null, notFound: [] });
    expect(t.storage.uploadBlob).toHaveBeenCalledWith(
      'covers', 'image-gallery/manual/a_b.png', PNG, 'image/png', { overwrite: false }
    );
    expect(t.storage.held.has('content/image-gallery/manual/a b.png')).toBe(true);
    for (const write of [t.store.patchDoc, t.store.upsertDoc, t.store.deleteDoc, t.storage.deleteBlob]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('copies nothing the second time', async () => {
    const t = setUp({ rows: [row('1', 'character/a.png')], files: { 'content/character/a.png': PNG } });
    await t.run();
    expect(await t.run()).toMatchObject({ copied: 0, alreadyThere: 1 });
    expect(t.storage.uploadBlob).toHaveBeenCalledTimes(1);
  });

  it('counts a copy another request made in the meantime as there', async () => {
    const t = setUp({ rows: [row('1', 'character/a.png')], files: { 'content/character/a.png': PNG } });
    t.storage.uploadBlob.mockRejectedValue(Object.assign(new Error('exists'), { statusCode: 409 }));
    expect(await t.run()).toMatchObject({ copied: 0, alreadyThere: 1, notCopied: [] });
  });

  it('names the pictures it cannot find, and those it will not copy', async () => {
    const t = setUp({
      rows: [
        row('gone', 'covers/gone.png'),
        row('never copied', 'articles/a.png'),
        row('a page', 'image-gallery/a.png'),
        row('other bucket', 'covers/a.png'),
      ].map((r) => (r.id === 'other bucket' ? { ...r, imageUrl: old('covers/z.png', 'another') } : r)),
      files: { 'content/image-gallery/a.png': Buffer.from('<svg onload="x()"/>') },
    });
    const answer = await t.run();
    expect(answer.notFound.sort()).toEqual(['Picture gone', 'Picture never copied']);
    expect(answer.notCopied).toEqual(['Picture a page']);
    expect(answer.total).toBe(3);
    expect(t.storage.uploadBlob).not.toHaveBeenCalled();
  });

  it('carries on past a storage error on one picture, and logs no name', async () => {
    const t = setUp({
      rows: [row('1', 'character/a.png'), row('2', 'character/b.png')],
      files: { 'content/character/b.png': PNG },
    });
    t.storage.headBlobForDelivery.mockRejectedValueOnce(new Error('character/a.png is busy'));
    expect(await t.run()).toMatchObject({ copied: 1, notCopied: ['Picture 1'] });
    expect(JSON.stringify([t.context.log.mock.calls, t.context.warn.mock.calls])).not.toMatch(/a\.png|Picture 1/);
  });

  it('goes through a long list in batches, each picture once', async () => {
    const rows = Array.from({ length: RECOVER_BATCH + 3 }, (_, i) => row(String(i), `character/${i}.png`));
    const files = Object.fromEntries(rows.map((_, i) => [`content/character/${i}.png`, PNG]));
    const t = setUp({ rows, files });
    const first = await t.run();
    expect(first).toMatchObject({ copied: RECOVER_BATCH, looked: RECOVER_BATCH, total: rows.length });
    expect(await t.run({ after: first.next })).toMatchObject({
      copied: 3, looked: rows.length, next: null,
    });
    expect(t.storage.uploadBlob).toHaveBeenCalledTimes(rows.length);
  });

  it('copies a picture a public page names in its text, not one from its history or a review note', async () => {
    const page = {
      id: 'p1',
      contentStatus: 'published',
      Title: 'A made-up article',
      Content: `<module>{"imageUrl":"${old('image-gallery/manual/shown.png')}"}</module>`,
      aiImageHistory: { hero: [old('image-gallery/manual/before.png')] },
      reviewNotes: old('image-gallery/manual/note.png'),
    };
    expect(oldAddressesIn(page)).toEqual([old('image-gallery/manual/shown.png')]);
    const t = setUp({ pages: [page], files: { 'content/image-gallery/manual/shown.png': PNG } });
    expect(await t.run()).toMatchObject({ total: 1, copied: 1 });
  });

  it('leaves out a page the query lets through that the public site would refuse', async () => {
    const page = { id: 'p1', contentStatus: ['drafting'], imageUrl: old('character/a.png') };
    const t = setUp({ pages: [page], files: { 'content/character/a.png': PNG } });
    expect(await t.run()).toMatchObject({ total: 0, copied: 0 });
  });

  it('reads a name with brackets whole, wherever a page has it', () => {
    const url = old('covers/my photo (1).png');
    for (const Content of [`![A](${url})`, `<img src="${url}">`, `see (${url}) here`]) {
      expect(oldAddressesIn({ Live: true, Content })).toEqual([url]);
    }
    expect(oldAddressesIn({ Live: true, imageUrl: url })).toEqual([url]);
  });

  it('never lets one picture stand in for another whose copy would have the same name', async () => {
    const t = setUp({
      rows: [row('spaced', 'character/a b.png'), row('plain', 'character/a_b.png')],
      files: { 'content/character/a b.png': PNG, 'content/character/a_b.png': PNG },
    });
    expect(await t.run()).toMatchObject({ copied: 1, notCopied: ['Picture spaced'] });
  });

  it('leaves out the trash and pages that are not public', () => {
    expect(OLD_ROWS_QUERY).toContain('softDeletedAt');
    expect(PUBLIC_PAGES_QUERY).toContain('softDeletedAt');
    expect(PUBLIC_PAGES_QUERY).toContain('contentStatus');
  });

  it('needs the publisher role', async () => {
    const t = setUp({ guard: { error: { status: 403, body: '{}' } } });
    expect((await t.run()).status).toBe(403);
    expect(t.requireRole).toHaveBeenCalledWith(expect.anything(), 'publisher');
    expect(t.store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('where an old file is', () => {
  it.each([
    ['blogs/p/a.webp', 'blogs/p/a.webp', 'blogs/p/a.webp'],
    ['published-images/a.png', 'content/published-images/a.png', 'covers/published-images/a.png'],
    ['database/certifications/a.png', 'certifications/database/a.png', 'certifications/database/a.png'],
    ['covers/a (1).png', 'covers/a (1).png', 'covers/a__1_.png'],
  ])('%s', (path, from, to) => {
    const { source, target } = legacyFile(path);
    expect(`${source.container}/${source.blobName}`).toBe(from);
    expect(`${target.container}/${target.blobName}`).toBe(to);
    expect(PUBLIC_MEDIA_CONTAINERS.has(target.container) && isValidBlobPath(target.blobName)).toBe(true);
    expect(parseStorageRef(old(path))).toEqual(target);
  });

  it.each([
    'content/doc-vault/a.pdf',
    'speakerevents/a.png',
    'database/speakerevents/a.png',
    'uploads/a.png',
    'image-gallery/../doc-vault/a.png',
    'image-gallery/..\\doc-vault\\a.png',
    'image-gallery/',
    'image-gallery',
    '',
  ])('answers nothing for %s', (path) => {
    expect(legacyFile(path)).toBeNull();
  });
});

it('reads an old address of another bucket, or of the reserved folder, as none of our copies', () => {
  expect(parseStorageRef(old('image-gallery/a.png', 'another'))).toBeNull();
  expect(parseStorageRef(old('covers/doc-vault/a.png'))).toBeNull();
});

describe('deleting a gallery picture whose public copy a page still draws', () => {
  const remove = async (pageText) => {
    const storage = memoryStorage({ 'covers/character/a b.png': PNG });
    const store = {
      readDoc: vi.fn(async (container) =>
        container === 'curated_article_images' ? row('1', 'character/a b.png') : null
      ),
      queryDocs: vi.fn(async (container, query, params) =>
        query === PAGE_HOLDING_QUERY && container === 'content' && new RegExp(params[0].value).test(pageText)
          ? [{ id: 'p1' }]
          : []
      ),
      deleteDoc: vi.fn(),
      patchDoc: vi.fn(),
    };
    const requireRole = async () => ({ user: { oid: 'u1' }, error: null });
    const handlers = createGalleryImageHandlers({ guard: { requireRole }, store, storage });
    const answer = await handlers.deleteCuratedGeneratedImage(
      { headers: { get: () => '' }, json: async () => ({ articleId: '1' }) },
      { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    );
    return { body: JSON.parse(answer.body), storage };
  };

  it('keeps the file while a page has it in its text, under another token', async () => {
    const { body, storage } = await remove(`![A](${old('character/a b.png')}2)`);
    expect(body).toMatchObject({ storageDeleted: false, keptForPage: true });
    expect(storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('deletes the public copy when no page has it', async () => {
    const { body, storage } = await remove('nothing here');
    expect(body.storageDeleted).toBe(true);
    expect(storage.deleteBlob).toHaveBeenCalledWith('covers', 'character/a_b.png');
  });
});

it('reads the type of a picture from its bytes', () => {
  const webp = Buffer.from('RIFF1234WEBPVP8 ', 'latin1');
  expect(pictureType(PNG)).toBe('image/png');
  expect(pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(pictureType(Buffer.from('GIF89a'))).toBe('image/gif');
  expect(pictureType(webp)).toBe('image/webp');
  expect(pictureType(Buffer.from('1234ftypavif', 'latin1'))).toBe('image/avif');
  expect(pictureType(Buffer.from('<html>'))).toBeNull();
});
