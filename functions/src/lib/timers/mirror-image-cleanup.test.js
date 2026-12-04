/**
 * `cleanupUnusedMirrorImages` (#1977): the talk and older-blog pictures the
 * image mirror downloaded that no record names any more.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_CHECKED,
  collectNamedBlobs,
  createMirrorImageCleanup,
  isMirrorBlobName,
} from './mirror-image-cleanup.js';
import { createImageMirror, mirrorBlobPath } from '../triggers/image-mirror.js';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const old = new Date(NOW.getTime() - 8 * DAY);
const recent = new Date(NOW.getTime() - 2 * DAY);
const GALLERY = '/api/public/media/covers/image-gallery/uploads/example-a.png';

const blob = (name, lastModified = old, etag = `"${name}"`) => ({ name, lastModified, etag });

/**
 * A store with the two swept containers' records, and an answer for every
 * other question (pages, older records, Pick stores, gallery rows):
 * `namedElsewhere(container, params)` says whether a record there names it.
 */
function world({ speakerevents = [], blogs = [], blobs = {}, namedElsewhere = () => false } = {}) {
  const docs = { speakerevents, blogs };
  const store = {
    queryDocs: vi.fn(async (container, query, params) => {
      if (query === 'SELECT * FROM c') return docs[container] || [];
      return namedElsewhere(container, params, query) ? [{ id: 'x' }] : [];
    }),
  };
  const storage = {
    listBlobs: vi.fn(async (container) => blobs[container] || []),
    deleteBlob: vi.fn(async () => {}),
    headBlobForDelivery: vi.fn(async (container, name) => {
      const found = (blobs[container] || []).find((b) => b.name === name);
      return found ? { etag: found.etag } : null;
    }),
    getBlobUrl: (container, name) => `https://account.example/${container}/${name}`,
  };
  const log = { log: vi.fn(), error: vi.fn() };
  return { store, storage, log };
}

const run = (w, env = {}) =>
  createMirrorImageCleanup({ ...w, env, now: () => NOW }).run();

describe('which files are the mirror’s own', () => {
  it('matches the fixed and the per-source names, and nothing else', () => {
    expect(isMirrorBlobName('speakerevents', 's1/images/event-image.png')).toBe(true);
    expect(isMirrorBlobName('speakerevents', 's1/images/event-image-0123456789ab.webp')).toBe(true);
    expect(isMirrorBlobName('blogs', 'b1/images/cover-0123456789ab.jpg')).toBe(true);
    expect(isMirrorBlobName('blogs', 'b1/images/generated-cover.svg')).toBe(false);
    expect(isMirrorBlobName('blogs', 'b1/images/inline-1.png')).toBe(false);
    expect(isMirrorBlobName('blogs', 'b1/other/cover.png')).toBe(false);
    expect(isMirrorBlobName('blogs', 'a/b1/images/cover.png')).toBe(false);
    expect(isMirrorBlobName('speakerevents', 's1/images/event-image-XYZ.png')).toBe(false);
    expect(isMirrorBlobName('certifications', 'c1/images/badge-image.png')).toBe(false);
  });

  it('reads every string in a record, at any depth, as a possible name', () => {
    const names = collectNamedBlobs('speakerevents', [
      { id: 's1', images: [{ ref: 's1/images/event-image-aaaaaaaaaaaa.png' }] },
      { id: 's2', deep: { list: ['/api/public/media/speakerevents/s2/images/event-image.png?v=2'] } },
      { id: 's3', note: 'speakerevents/s3/images/event-image.png' },
    ]);
    expect(names.has('s1/images/event-image-aaaaaaaaaaaa.png')).toBe(true);
    expect(names.has('s2/images/event-image.png')).toBe(true);
    expect(names.has('s3/images/event-image.png')).toBe(true);
  });
});

describe('the clean-up run', () => {
  const orphan = 's1/images/event-image-aaaaaaaaaaaa.png';
  const named = 's1/images/event-image-bbbbbbbbbbbb.png';
  const base = () =>
    world({
      speakerevents: [{ id: 's1', images: [{ downloadURL: 'https://cdn.example/b.png', ref: named }] }],
      blobs: {
        speakerevents: [
          blob(orphan),
          blob(named),
          blob('s1/images/event-image-cccccccccccc.png', recent),
          blob('s1/images/notes.txt'),
        ],
      },
    });

  it('is a dry run by default: it counts and deletes nothing', async () => {
    const w = base();
    const result = await run(w);
    expect(result).toMatchObject({ dryRun: true, examined: 3, candidates: 1, deleted: 0, skipped: 2 });
    expect(w.storage.deleteBlob).not.toHaveBeenCalled();
    expect(w.storage.listBlobs).toHaveBeenCalledWith('speakerevents', '');
    expect(w.storage.listBlobs).toHaveBeenCalledWith('blogs', '');
  });

  it('deletes only an old, unnamed file of its own pattern when the switch is on', async () => {
    const w = base();
    const result = await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
    expect(result).toMatchObject({ dryRun: false, deleted: 1 });
    expect(w.storage.deleteBlob).toHaveBeenCalledTimes(1);
    expect(w.storage.deleteBlob).toHaveBeenCalledWith('speakerevents', orphan);
  });

  it('any other value of the switch is still a dry run', async () => {
    const w = base();
    expect((await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'yes' })).dryRun).toBe(true);
    expect(w.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('keeps a file a page, an older record, a Pick store or a gallery row names', async () => {
    for (const container of ['content', 'blogs', 'newsletters', 'generated_content_images']) {
      const w = base();
      w.store.queryDocs.mockImplementation(async (c, query) => {
        if (query === 'SELECT * FROM c') return c === 'speakerevents' ? [] : [];
        return c === container ? [{ id: 'x' }] : [];
      });
      const result = await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
      expect(result.deleted, container).toBe(0);
      expect(result.keptForOtherRecord, container).toBeGreaterThan(0);
      expect(w.storage.deleteBlob, container).not.toHaveBeenCalled();
    }
  });

  it('keeps a file when another record cannot be asked (fails closed)', async () => {
    const w = base();
    w.store.queryDocs.mockImplementation(async (c, query) => {
      if (query === 'SELECT * FROM c') return [];
      throw new Error('unavailable');
    });
    expect((await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).deleted).toBe(0);
    expect(w.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('deletes nothing when its own records cannot be read', async () => {
    const w = base();
    w.store.queryDocs.mockRejectedValue(new Error('unavailable'));
    await expect(run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).rejects.toThrow();
    expect(w.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('keeps a file that was written again since the list', async () => {
    const w = base();
    w.storage.headBlobForDelivery.mockResolvedValue({ etag: '"rewritten"' });
    expect((await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).deleted).toBe(0);
    expect(w.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it(`checks at most ${MAX_CHECKED} files a run and leaves the rest for the next`, async () => {
    const many = Array.from({ length: MAX_CHECKED + 5 }, (_, i) => blob(`s${i}/images/event-image.png`));
    const w = world({ blobs: { speakerevents: many, blogs: [blob('b1/images/cover.png')] } });
    const result = await run(w);
    expect(result.checked).toBe(MAX_CHECKED);
    expect(result.deferred).toBe(6);
  });

  it('writes content-free log lines', async () => {
    const w = base();
    await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
    const lines = w.log.log.mock.calls.flat().join(' ');
    expect(lines).toContain('cleanupUnusedMirrorImages');
    expect(lines).not.toContain('s1');
    expect(lines).not.toContain('event-image');
  });
});

describe('talk pictures the mirror leaves behind are cleaned up (#1977)', () => {
  /** Run the real mirror against an in-memory talk store, then the clean-up over what it left. */
  function mirrorWorld(talks) {
    const data = new Map(talks.map((t) => [t.id, { _etag: 'e1', ...t }]));
    const uploaded = [];
    const store = {
      readDoc: vi.fn(async (_c, id) => data.get(id) || null),
      patchDoc: vi.fn(async (_c, id, updates, options = {}) => {
        const current = data.get(id);
        if (options.ifMatch && current._etag !== options.ifMatch) {
          throw Object.assign(new Error('precondition failed'), { code: 412 });
        }
        data.set(id, { ...current, ...updates, _etag: `${current._etag}+` });
      }),
      queryDocs: vi.fn(async (container, query) =>
        container === 'speakerevents' && query === 'SELECT * FROM c' ? [...data.values()] : []
      ),
    };
    const storage = {
      uploadBlob: vi.fn(async (_c, name) => uploaded.push(name)),
      listBlobs: vi.fn(async (container) =>
        container === 'speakerevents' ? uploaded.map((name) => blob(name)) : []
      ),
      deleteBlob: vi.fn(async () => {}),
    };
    const fetchImage = vi.fn(async () => ({ buffer: Buffer.from('img'), contentType: 'image/png' }));
    const mirror = createImageMirror({ store, storage, fetchImage, env: {} });
    return { data, store, storage, mirror, uploaded };
  }

  it('removes the download a 412 left behind, and keeps the one the talk names', async () => {
    const older = 'https://cdn.example/older.png';
    const newer = 'https://cdn.example/newer.png';
    const w = mirrorWorld([{ id: 's1', eventImageUrl: older }]);
    const olderDelivery = w.data.get('s1');
    w.data.set('s1', { ...olderDelivery, eventImageUrl: newer, _etag: 'e2' });
    await w.mirror.mirror('speakerevents', w.data.get('s1'));
    expect((await w.mirror.mirror('speakerevents', olderDelivery)).reason).toBe('changed_since_read');

    const result = await createMirrorImageCleanup({
      store: w.store,
      storage: w.storage,
      env: { MIRROR_IMAGE_CLEANUP_DELETE: 'true' },
      now: () => NOW,
    }).run();
    expect(result.deleted).toBe(1);
    expect(w.storage.deleteBlob).toHaveBeenCalledWith('speakerevents', mirrorBlobPath('s1', 'event-image', older, 'png'));
    expect(w.storage.deleteBlob).not.toHaveBeenCalledWith(
      'speakerevents',
      mirrorBlobPath('s1', 'event-image', newer, 'png')
    );
  });

  it('removes the old download once a talk switches to a gallery link', async () => {
    const outside = 'https://cdn.example/talk.png';
    const w = mirrorWorld([{ id: 's2', eventImageUrl: outside }]);
    await w.mirror.mirror('speakerevents', w.data.get('s2'));
    w.data.set('s2', { ...w.data.get('s2'), eventImageUrl: GALLERY });
    expect((await w.mirror.mirror('speakerevents', w.data.get('s2'))).reason).toBe('linked_own_media');

    const result = await createMirrorImageCleanup({
      store: w.store,
      storage: w.storage,
      env: { MIRROR_IMAGE_CLEANUP_DELETE: 'true' },
      now: () => NOW,
    }).run();
    expect(result.deleted).toBe(1);
    expect(w.storage.deleteBlob).toHaveBeenCalledWith(
      'speakerevents',
      mirrorBlobPath('s2', 'event-image', outside, 'png')
    );
  });
});
