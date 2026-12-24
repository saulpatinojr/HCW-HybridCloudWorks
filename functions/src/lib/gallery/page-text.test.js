/**
 * A picture that sits in an article's text (the gallery's "Copy Markdown"
 * button puts it there) is a use: the owner is asked first, and the file is
 * kept, because a delete never rewrites an article's text.
 */
import { describe, it, expect, vi } from 'vitest';
import { createGalleryImageHandlers } from '../gallery-images.js';
import { describeFile } from './file-addresses.js';
import { PAGE_HOLDING_QUERY, TEXT_USES_QUERY, articlesNamingInText, textPatternsOf } from './page-text.js';
import { REPLACE_REFERENCES_QUERIES, REPLACE_REFERENCES_QUERY_STRING_QUERY } from './usage.js';
import { pagesNamingFile } from './propagate.js';

const IMAGE = '/api/public/media/covers/a%20b.png';
const ROW = { id: 'row-1', imageUrl: IMAGE, storagePath: 'covers/a b.png' };

function world({ pages = [], older = [], failText = false } = {}) {
  const holds = (doc, value) => new RegExp(value).test(JSON.stringify(doc));
  const store = {
    readDoc: vi.fn(async (container) => (container === 'curated_article_images' ? { ...ROW } : null)),
    queryDocs: vi.fn(async (container, query, params) => {
      const isText = query === TEXT_USES_QUERY || query === PAGE_HOLDING_QUERY;
      if (!isText) return [];
      if (failText) throw Object.assign(new Error('refused'), { code: 400 });
      const docs = container === 'blogs' ? older : pages;
      return docs
        .filter((doc) => holds(doc, params[0].value))
        .filter((doc) => query === PAGE_HOLDING_QUERY || !doc.softDeletedAt);
    }),
    deleteDoc: vi.fn(),
    patchDoc: vi.fn(),
  };
  const storage = { deleteBlob: vi.fn() };
  const guard = { requireRole: async () => ({ user: { oid: 'u1' }, error: null }) };
  const handlers = createGalleryImageHandlers({ guard, store, storage });
  const remove = async (force) => {
    const body = { action: 'delete', force, items: [{ id: 'row-1', galleryCollection: 'curated_article_images' }] };
    const answer = await handlers.bulkGalleryImages(
      { headers: { get: () => '' }, json: async () => body },
      { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    );
    return JSON.parse(answer.body).results[0];
  };
  return { store, storage, remove };
}

describe('deleting a picture that is only in an article’s text', () => {
  const page = { id: 'p1', title: 'Example', postContent: `Text ![A](https://example.com${IMAGE}?v=2) more` };

  it('asks first, and names the article', async () => {
    const { store, remove } = world({ pages: [page] });
    const result = await remove(false);
    expect(result).toMatchObject({ ok: false, inUse: true, usageCount: 1 });
    expect(result.usedBy).toEqual([
      expect.objectContaining({ id: 'page-text/p1', title: 'The text of "Example"', otherRecord: true }),
    ]);
    expect(result.error).toContain('the file will be kept');
    expect(store.deleteDoc).not.toHaveBeenCalled();
  });

  it('keeps the file and leaves the article alone when it is confirmed', async () => {
    const { store, storage, remove } = world({ pages: [page] });
    expect(await remove(true)).toMatchObject({ ok: true, storageDeleted: false, keptForPage: true });
    expect(storage.deleteBlob).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('keeps the file for a page in the trash without asking', async () => {
    const { storage, remove } = world({ pages: [{ ...page, softDeletedAt: '2026-12-01T00:00:00.000Z' }] });
    expect(await remove(false)).toMatchObject({ ok: true, storageDeleted: false, keptForPage: true });
    expect(storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('counts an older record with the picture in its text', async () => {
    const { storage, remove } = world({ older: [{ id: 'b1', body: 'covers/a b.png' }] });
    expect((await remove(false)).usedBy).toEqual([expect.objectContaining({ olderRecord: true })]);
    expect(await remove(true)).toMatchObject({ storageDeleted: false, keptForOlderRecord: true });
    expect(storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('deletes nothing when the text cannot be read, and the file when no text has it', async () => {
    const broken = world({ failText: true });
    expect((await broken.remove(true)).ok).toBe(false);
    expect(broken.store.deleteDoc).not.toHaveBeenCalled();
    const unused = world({ pages: [{ id: 'p2', postContent: 'covers/other.png' }] });
    expect(await unused.remove(false)).toMatchObject({ ok: true, storageDeleted: true });
  });
});

describe('what is searched for', () => {
  const found = (row, text) => textPatternsOf(describeFile(row)).some((p) => new RegExp(p).test(text));
  const old = (path) =>
    `https://firebasestorage.googleapis.com/v0/b/hybridcloudworks-61e8d.appspot.com/o/${path}?alt=media&token=x`;

  it('is the path, however the address writes it', () => {
    for (const text of ['covers/a b.png', '/covers/a%20b.png)', 'covers\\/a b.png', old('covers%2Fa%20b.png')]) {
      expect(found(ROW, text), text).toBe(true);
    }
    for (const text of ['covers/ab.png', 'covers/a b2.png', 'covers/a bxpng', 'other/a b.png']) {
      expect(found(ROW, text), text).toBe(false);
    }
  });

  it('is found by its old Google address when the gallery has the new one, and the other way round', () => {
    const moved = { imageUrl: '/api/public/media/covers/image-gallery/manual/a_b_1_.png' };
    expect(found(moved, old('image-gallery%2Fmanual%2Fa%20b%281%29.png'))).toBe(true);
    expect(found(moved, moved.imageUrl)).toBe(true);
    const database = { imageUrl: '/api/public/media/covers/database/a.png' };
    expect(found(database, old('database%2Fcovers%2Fa.png'))).toBe(true);
    const older = { imageUrl: old('character%2Fa%20(1)%26c.png') };
    for (const name of ['a%20%281%29%26c', 'a (1)&amp;c', 'a__1__c']) {
      expect(found(older, `character/${name}.png`), name).toBe(true);
    }
  });

  it('does not take a longer name for a short one', () => {
    expect(found({ imageUrl: old('character%2F1.png') }, old('character%2F11.png'))).toBe(false);
  });

  it('is nothing for a picture on another site', async () => {
    const outside = describeFile({ imageUrl: 'https://pictures.example/photo.png' });
    expect(textPatternsOf(outside)).toEqual([]);
    const store = { queryDocs: vi.fn() };
    expect(await articlesNamingInText(store, outside)).toEqual([]);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('replacing a picture from another site', () => {
  it('does not wait for a page whose address has a query string, which is never moved', async () => {
    const queryDocs = vi.fn(async (_c, query) =>
      query === REPLACE_REFERENCES_QUERY_STRING_QUERY ? [{ id: 'p1' }] : []
    );
    const outside = describeFile({ imageUrl: 'https://pictures.example/photo.png' });
    expect(await pagesNamingFile({ queryDocs }, REPLACE_REFERENCES_QUERIES, outside.addresses)).toEqual([]);
    expect(await pagesNamingFile({ queryDocs }, REPLACE_REFERENCES_QUERIES, describeFile(ROW).addresses)).toEqual([
      { id: 'p1' },
    ]);
  });
});
