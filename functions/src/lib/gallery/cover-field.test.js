/**
 * The legacy cover fields (`Cover Image`, `coverImage`) are not always a
 * plain address: the image mirror and older data store a list of uploads, or
 * one upload, each with its address in `downloadURL`. Every reader in the
 * gallery code must find an image in all of those shapes, or a delete can
 * remove a file a page still shows (review finding on #1962).
 */
import { TEXT_USES_QUERY } from './page-text.js';
import { describe, expect, it, vi } from 'vitest';
import { coverUrlsOf, coverWithUrlRemoved, coverWithUrlReplaced } from './cover-field.js';
import { buildContentUsageIndex } from './listing.js';
import { ALL_REFERENCES_QUERY, USAGE_QUERY } from './usage.js';
import { buildContentImageRemovalUpdates } from './content-removal.js';
import { buildContentImageReplaceUpdates } from './propagate.js';
import { createGalleryImageHandlers } from '../gallery-images.js';

const URL_A = '/api/public/media/covers/example-a.webp';
const URL_B = '/api/public/media/covers/example-b.webp';
const upload = (downloadURL) => ({
  downloadURL,
  name: 'cover.webp',
  type: 'image/webp',
  size: 1200,
  ref: 'example/images/cover.webp',
});
/** An upload after a replace that did not say what the new file is: only its address is left. */
const moved = (downloadURL) => ({ downloadURL });

describe('coverUrlsOf', () => {
  it('reads a plain address, one upload, a list of uploads and a list of addresses', () => {
    expect(coverUrlsOf(URL_A)).toEqual([URL_A]);
    expect(coverUrlsOf(upload(URL_A))).toEqual([URL_A]);
    expect(coverUrlsOf([upload(URL_A), upload(URL_B)])).toEqual([URL_A, URL_B]);
    expect(coverUrlsOf([URL_A, null, {}, 7])).toEqual([URL_A]);
  });

  it('reads nothing from an empty or unknown value', () => {
    for (const value of [undefined, null, '', '   ', 0, true, {}, []]) {
      expect(coverUrlsOf(value)).toEqual([]);
    }
  });
});

describe('coverWithUrlReplaced keeps the shape it was given', () => {
  it('swaps the address and leaves every other entry as it was', () => {
    expect(coverWithUrlReplaced(URL_A, URL_A, URL_B)).toBe(URL_B);
    expect(coverWithUrlReplaced(upload(URL_A), URL_A, URL_B)).toEqual(moved(URL_B));
    expect(coverWithUrlReplaced([upload('other.png'), upload(URL_A)], URL_A, URL_B)).toEqual([
      upload('other.png'),
      moved(URL_B),
    ]);
    expect(coverWithUrlReplaced([URL_A, 'other.png'], URL_A, URL_B)).toEqual([URL_B, 'other.png']);
  });

  it("a replaced upload describes the new file, never the old one's name, type, size or place (#2030)", () => {
    const newFile = { name: 'example-b.webp', type: 'image/webp', size: 345 };
    const withExtra = { ...upload(URL_A), caption: 'kept' };
    expect(coverWithUrlReplaced([withExtra], URL_A, URL_B, newFile)).toEqual([
      { downloadURL: URL_B, caption: 'kept', ...newFile },
    ]);
    // A fact that is not known is left out, not written as blank.
    expect(coverWithUrlReplaced(upload(URL_A), URL_A, URL_B, { name: 'example-b.webp' })).toEqual({
      downloadURL: URL_B,
      name: 'example-b.webp',
    });
  });
});

describe('coverWithUrlRemoved keeps the shape it was given', () => {
  it('drops the matching upload and keeps the others; an emptied field is deleted', () => {
    expect(coverWithUrlRemoved([upload('other.png'), upload(URL_A)], URL_A, '')).toEqual([
      upload('other.png'),
    ]);
    expect(coverWithUrlRemoved([upload(URL_A)], URL_A, 'fallback.png')).toBeUndefined();
    expect(coverWithUrlRemoved(upload(URL_A), URL_A, 'fallback.png')).toBeUndefined();
    expect(coverWithUrlRemoved(URL_A, URL_A, 'fallback.png')).toBe('fallback.png');
    expect(coverWithUrlRemoved(URL_A, URL_A, '')).toBeUndefined();
  });
});

describe('the usage index and the usage queries read every shape', () => {
  it('finds an image held as a list of uploads or as one upload', () => {
    const index = buildContentUsageIndex([
      { id: 'page-1', Title: 'Example One', 'Cover Image': [upload(URL_A)] },
      { id: 'page-2', Title: 'Example Two', 'Cover Image': upload(URL_A) },
      { id: 'page-3', Title: 'Example Three', coverImage: [upload(URL_A)] },
    ]);
    expect((index.get(URL_A) || []).map((u) => [u.id, u.field])).toEqual([
      ['page-1', 'Cover Image'],
      ['page-2', 'Cover Image'],
      ['page-3', 'coverImage'],
    ]);
    expect([...index.keys()]).toEqual([URL_A]);
  });

  it('asks the database for the address inside an upload and inside a list', () => {
    for (const query of [USAGE_QUERY, ALL_REFERENCES_QUERY]) {
      for (const field of ['c["Cover Image"]', 'c["coverImage"]']) {
        expect(query).toContain(`${field} = @u`);
        expect(query).toContain(`${field}.downloadURL = @u`);
        expect(query).toContain(
          `EXISTS(SELECT VALUE e FROM e IN ${field} WHERE e = @u OR e.downloadURL = @u)`
        );
      }
    }
  });
});

describe('the patches that rewrite or clear a cover field', () => {
  it('replace: rewrites the address inside a list of uploads', () => {
    const updates = buildContentImageReplaceUpdates(
      { 'Cover Image': [upload(URL_A)], coverImage: upload(URL_A) },
      URL_A,
      URL_B
    );
    expect(updates).toEqual({ 'Cover Image': [moved(URL_B)], coverImage: moved(URL_B) });
  });

  it('remove: clears a list that held only the deleted image, and keeps the rest of a longer one', () => {
    const emptied = buildContentImageRemovalUpdates(
      { 'Cover Image': [upload(URL_A)] },
      { slot: '', imageUrl: URL_A }
    );
    expect('Cover Image' in emptied && emptied['Cover Image'] === undefined).toBe(true);
    const kept = buildContentImageRemovalUpdates(
      { 'Cover Image': [upload(URL_A), upload('other.png')] },
      { slot: '', imageUrl: URL_A }
    );
    expect(kept['Cover Image']).toEqual([upload('other.png')]);
  });

  it('leaves a cover field alone when the image is not in it', () => {
    const doc = { 'Cover Image': [upload('other.png')], coverImage: 'other.png' };
    expect(buildContentImageRemovalUpdates(doc, { slot: '', imageUrl: URL_A })).toEqual({});
    expect(buildContentImageReplaceUpdates(doc, URL_A, URL_B)).toEqual({});
  });
});

describe('permanent delete with the image held as a list of uploads', () => {
  const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const guard = {
    requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
  };
  const makeRequest = (body) => ({ headers: { get: () => 'vitest' }, json: async () => body });

  it('is refused while a page shows the image, and a forced delete clears the page first', async () => {
    const page = { id: 'page-1', Title: 'Example One', 'Cover Image': [upload(URL_A)] };
    const store = {
      readDoc: vi.fn(async (collection) =>
        collection === 'content'
          ? page
          : { id: 'row-1', imageUrl: URL_A, storagePath: 'covers/example-a.webp' }
      ),
      // The database's answer to the usage query: the page, while it holds the
      // upload. The file is deleted only after a fresh read finds no page.
      queryDocs: vi.fn(async (collection, query) =>
        collection === 'content' && query !== TEXT_USES_QUERY && page['Cover Image'] ? [page] : []
      ),
      patchDoc: vi.fn(async (_collection, _id, updates) => {
        Object.assign(page, updates);
        return {};
      }),
      deleteDoc: vi.fn(async () => {}),
    };
    const storage = { deleteBlob: vi.fn(async () => {}) };
    const h = createGalleryImageHandlers({ guard, store, storage });

    const refused = await h.deleteCuratedGeneratedImage(makeRequest({ articleId: 'row-1' }), context);
    expect(refused.status).toBe(409);
    expect(JSON.parse(refused.body)).toMatchObject({ inUse: true, usageCount: 1 });
    // A sentence for a person: no API field name in it.
    expect(JSON.parse(refused.body).error).toBe(
      'This image is still shown on 1 page. Confirm the delete to take it off that page first.'
    );
    expect(store.deleteDoc).not.toHaveBeenCalled();
    expect(storage.deleteBlob).not.toHaveBeenCalled();

    const forced = await h.deleteCuratedGeneratedImage(
      makeRequest({ articleId: 'row-1', force: true }),
      context
    );
    expect(forced.status).toBe(200);
    expect(store.patchDoc).toHaveBeenCalledWith('content', 'page-1', { 'Cover Image': undefined });
    expect(storage.deleteBlob).toHaveBeenCalledWith('covers', 'example-a.webp');
  });
});
