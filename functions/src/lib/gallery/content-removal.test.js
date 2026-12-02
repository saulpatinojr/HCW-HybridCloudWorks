/**
 * Removing a deleted image from a content document: a slot is changed only
 * when the image is really in it (review finding on #1962: a stale gallery
 * row must not erase another image's history).
 */
import { describe, expect, it, vi } from 'vitest';
import { buildContentImageRemovalUpdates } from './content-removal.js';
import { createGalleryImageHandlers } from '../gallery-images.js';

const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const makeRequest = (body) => ({ headers: { get: () => 'vitest' }, json: async () => body ?? {} });

describe('buildContentImageRemovalUpdates leaves a slot alone when the image is not in it', () => {
  it('changes nothing for a stale row whose slot holds other images', () => {
    const data = {
      aiImageHistory: { secondary1: ['kept-a.png', 'kept-b.png'] },
      aiImageUrls: { secondary1: 'kept-b.png' },
    };
    const updates = buildContentImageRemovalUpdates(data, {
      slot: 'secondary1',
      imageUrl: 'stale.png',
    });
    expect(updates).toEqual({});
  });

  it('does not take a cover fallback from a slot the image was never in', () => {
    const data = {
      heroImageUrl: 'stale.png',
      aiImageHistory: { secondary1: ['kept-a.png'] },
    };
    const updates = buildContentImageRemovalUpdates(data, {
      slot: 'secondary1',
      imageUrl: 'stale.png',
    });
    expect(updates).not.toHaveProperty('aiImageHistory.secondary1');
    expect('heroImageUrl' in updates && updates.heroImageUrl === undefined).toBe(true);
  });

  it('still scrubs the slot the image is in', () => {
    const data = {
      aiImageHistory: { secondary1: ['kept-a.png', 'gone.png'] },
      aiImageUrls: { secondary1: 'gone.png' },
    };
    const updates = buildContentImageRemovalUpdates(data, {
      slot: 'secondary1',
      imageUrl: 'gone.png',
    });
    expect(updates['aiImageHistory.secondary1']).toEqual(['kept-a.png']);
    expect(updates['aiImageUrls.secondary1']).toBe('kept-a.png');
  });
});

describe('deleting a stale gallery row', () => {
  it('does not write to the owning document when the image is nowhere on it', async () => {
    const owner = {
      id: 'page-1',
      aiImageHistory: { secondary1: ['kept-a.png', 'kept-b.png'] },
      aiImageUrls: { secondary1: 'kept-b.png' },
    };
    const store = {
      queryDocs: vi.fn(async () => []),
      readDoc: vi.fn(async (collection) =>
        collection === 'content'
          ? owner
          : { id: 'row-1', contentId: 'page-1', slot: 'secondary1', imageUrl: 'stale.png' }
      ),
      patchDoc: vi.fn(async () => ({})),
      deleteDoc: vi.fn(async () => {}),
    };
    const h = createGalleryImageHandlers({
      guard,
      store,
      storage: { deleteBlob: vi.fn(async () => {}) },
    });
    const res = await h.deleteContentGeneratedImage(makeRequest({ imageId: 'row-1' }), context);
    expect(res.status).toBe(200);
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.deleteDoc).toHaveBeenCalledWith('generated_content_images', 'row-1');
  });
});
