/**
 * `cleanupUnusedMirrorImages` (#1977): the talk and older-blog pictures the
 * image mirror downloaded that no record names any more.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_CHECKED,
  MAX_RUN_MS,
  OWNER_QUERY,
  collectNamedBlobs,
  createMirrorImageCleanup,
  isMirrorBlobName,
  mirrorCleanupStorage,
  rotated,
} from './mirror-image-cleanup.js';
import {
  GALLERY_ROW_ANY_HOST_QUERY,
  GALLERY_ROW_QUERY_STRING_QUERY,
  galleryRowNames,
  namedElsewhere,
  storageAccountPathsOf,
} from './mirror-image-names.js';
import { anyDocumentNames } from '../gallery/file-addresses.js';
import { storesNamingFile } from '../gallery/picked-image-stores.js';
import * as blobStorage from '../blob-storage.js';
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
    deleteBlobIfMatch: vi.fn(async () => 'deleted'),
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

  it('finds a mirror name inside a longer text, as often as it appears', () => {
    const names = collectNamedBlobs('blogs', [
      {
        id: 'b1',
        content:
          '<p>Intro</p><img src="https://account.example/blogs/b1/images/cover-0123456789ab.png?v=1"> and ' +
          '(/api/public/media/blogs/b2/images/cover.jpg) then b3/images/cover-aaaaaaaaaaaa.webp.',
      },
    ]);
    expect(names.has('b1/images/cover-0123456789ab.png')).toBe(true);
    expect(names.has('b2/images/cover.jpg')).toBe(true);
    expect(names.has('b3/images/cover-aaaaaaaaaaaa.webp')).toBe(true);
  });
});

describe('the storage the timer is given', () => {
  it('takes the list, the head read, the conditional delete and the address from blob-storage.js', () => {
    const storage = mirrorCleanupStorage(blobStorage);
    for (const name of ['listBlobs', 'headBlobForDelivery', 'deleteBlobIfMatch', 'getBlobUrl']) {
      expect(typeof storage[name], name).toBe('function');
      expect(storage[name], name).toBe(blobStorage[name]);
    }
    expect(storage).not.toHaveProperty('deleteBlob');
  });

  it('is what schedulers.js gives the timer', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../../functions/schedulers.js', import.meta.url), 'utf8');
    expect(source).toMatch(/createMirrorImageCleanup\(\{[^}]*storage: mirrorCleanupStorage\(blobStorage\)/);
  });
});

describe('a gallery row that names the file with a suffix', () => {
  it('asks once per address and path followed by ? or #, and keeps the file when one answers', async () => {
    const asked = [];
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        if (query !== GALLERY_ROW_QUERY_STRING_QUERY) return [];
        asked.push(params[0].value);
        return params[0].value === 'blogs/b1/images/cover.png#' ? [{ id: 'g' }] : [];
      }),
    };
    expect(await galleryRowNames(store, ['/api/public/media/blogs/b1/images/cover.png'], ['blogs/b1/images/cover.png'])).toBe(true);
    expect(asked).toContain('/api/public/media/blogs/b1/images/cover.png?');
    expect(asked).toContain('/api/public/media/blogs/b1/images/cover.png#');
    expect(GALLERY_ROW_QUERY_STRING_QUERY).toContain('STARTSWITH(c.imageUrl, @u)');
    expect(GALLERY_ROW_QUERY_STRING_QUERY).toContain('STARTSWITH(c.storagePath, @u)');
  });

  it('answers "no" only when every question was asked and found nothing', async () => {
    const store = { queryDocs: vi.fn(async () => []) };
    expect(await galleryRowNames(store, ['/a/b1/images/cover.png'], ['blogs/b1/images/cover.png'])).toBe(false);
    store.queryDocs.mockResolvedValue({ rows: [] });
    expect(await galleryRowNames(store, ['/a/b1/images/cover.png'], [])).toBe(true);
  });

  it('keeps the file for a row naming its site path on any host, with nothing after it', async () => {
    const asked = [];
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        if (query !== GALLERY_ROW_ANY_HOST_QUERY) return [];
        asked.push(params[0].value);
        return [{ id: 'g' }];
      }),
    };
    const path = '/api/public/media/blogs/b1/images/cover.png';
    expect(await galleryRowNames(store, [path, 'https://account.example/blogs/b1/images/cover.png'], [])).toBe(true);
    // Only a site path is asked this way; a whole address is asked exactly.
    expect(asked).toEqual([path]);
    expect(GALLERY_ROW_ANY_HOST_QUERY).toContain('ENDSWITH(c.imageUrl, @u)');
  });
});

describe('a storage address on another account', () => {
  it('is asked for by the path such an address has, on any host', async () => {
    expect(storageAccountPathsOf('blogs', 'b1/images/cover.png')).toEqual(['/blogs/b1/images/cover.png']);
    const asked = [];
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        if (query === GALLERY_ROW_ANY_HOST_QUERY) asked.push(params[0].value);
        // A gallery row holding https://otheraccount.blob.core.windows.net/blogs/b1/images/cover.png
        return query === GALLERY_ROW_ANY_HOST_QUERY && params[0].value === '/blogs/b1/images/cover.png'
          ? [{ id: 'g' }]
          : [];
      }),
    };
    const d = { store, storage: { getBlobUrl: (c, n) => `https://account.example/${c}/${n}` }, env: {} };
    expect(await namedElsewhere(d, 'blogs', 'b1/images/cover.png')).toBe(true);
    expect(asked).toContain('/blogs/b1/images/cover.png');
  });
});

describe('the shared "is it still named?" reads fail closed on an answer that is not a list', () => {
  it('counts it as named for pages and older records, and as a use for the Pick stores', async () => {
    const store = { queryDocs: vi.fn(async () => ({ rows: [] })) };
    expect(await anyDocumentNames(store, 'content', 'SELECT 1', ['/a.png'])).toBe(true);
    expect((await storesNamingFile(store, ['/a.png'])).length).toBeGreaterThan(0);
    store.queryDocs.mockResolvedValue(undefined);
    expect(await anyDocumentNames(store, 'content', 'SELECT 1', ['/a.png'])).toBe(true);
    store.queryDocs.mockResolvedValue([]);
    expect(await anyDocumentNames(store, 'content', 'SELECT 1', ['/a.png'])).toBe(false);
    expect(await storesNamingFile(store, ['/a.png'])).toEqual([]);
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
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
    expect(w.storage.listBlobs).toHaveBeenCalledWith('speakerevents', '');
    expect(w.storage.listBlobs).toHaveBeenCalledWith('blogs', '');
  });

  it('deletes only an old, unnamed file of its own pattern when the switch is on', async () => {
    const w = base();
    const result = await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
    expect(result).toMatchObject({ dryRun: false, deleted: 1 });
    expect(w.storage.deleteBlobIfMatch).toHaveBeenCalledTimes(1);
    expect(w.storage.deleteBlobIfMatch).toHaveBeenCalledWith('speakerevents', orphan, `"${orphan}"`);
  });

  it('reads the file’s record again just before the delete and keeps it if the record names it now', async () => {
    const w = base();
    const first = w.store.queryDocs.getMockImplementation();
    w.store.queryDocs.mockImplementation(async (container, query, params) => {
      if (query === OWNER_QUERY) return [{ id: params[0].value, images: [{ ref: orphan }] }];
      return first(container, query, params);
    });
    const result = await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
    expect(result).toMatchObject({ candidates: 1, deleted: 0 });
    expect(w.store.queryDocs).toHaveBeenCalledWith('speakerevents', OWNER_QUERY, [{ name: '@id', value: 's1' }]);
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
  });

  it('keeps the file when its record cannot be read again (fails closed)', async () => {
    for (const answer of [() => Promise.reject(new Error('down')), async () => ({ rows: [] })]) {
      const w = base();
      const first = w.store.queryDocs.getMockImplementation();
      w.store.queryDocs.mockImplementation(async (container, query, params) =>
        query === OWNER_QUERY ? answer() : first(container, query, params)
      );
      expect(await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).toMatchObject({ deleted: 0 });
      expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
    }
  });

  it(`stops checking once the run has taken ${MAX_RUN_MS / 60000} minutes, and leaves the rest for a later run`, async () => {
    const w = base();
    let clock = NOW.getTime();
    const first = w.store.queryDocs.getMockImplementation();
    w.store.queryDocs.mockImplementation(async (container, query, params) => {
      clock += MAX_RUN_MS + 1; // every question takes longer than the whole budget
      return first(container, query, params);
    });
    const result = await createMirrorImageCleanup({ ...w, env: {}, now: () => new Date(clock) }).run();
    expect(result).toMatchObject({ checked: 0, deferred: 1, deleted: 0 });
  });

  it('any other value of the switch is still a dry run', async () => {
    const w = base();
    expect((await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'yes' })).dryRun).toBe(true);
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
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
      expect(w.storage.deleteBlobIfMatch, container).not.toHaveBeenCalled();
    }
  });

  it('keeps a file when another record cannot be asked (fails closed)', async () => {
    const w = base();
    w.store.queryDocs.mockImplementation(async (c, query) => {
      if (query === 'SELECT * FROM c') return [];
      throw new Error('unavailable');
    });
    expect((await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).deleted).toBe(0);
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
  });

  it('deletes nothing when its own records cannot be read', async () => {
    const w = base();
    w.store.queryDocs.mockRejectedValue(new Error('unavailable'));
    await expect(run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).rejects.toThrow();
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
  });

  it('keeps a file that was written again since the list', async () => {
    const w = base();
    w.storage.headBlobForDelivery.mockResolvedValue({ etag: '"rewritten"' });
    expect((await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).deleted).toBe(0);
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
  });

  it(`checks at most ${MAX_CHECKED} files of each container a run and leaves the rest for a later one`, async () => {
    const many = Array.from({ length: MAX_CHECKED + 5 }, (_, i) => blob(`s${i}/images/event-image.png`));
    const w = world({ blobs: { speakerevents: many, blogs: [blob('b1/images/cover.png')] } });
    const result = await run(w);
    // The talks' full budget does not starve the blogs container.
    expect(result.checked).toBe(MAX_CHECKED + 1);
    expect(result.deferred).toBe(5);
    expect(w.store.queryDocs.mock.calls.some(([, , params]) => JSON.stringify(params || []).includes('b1/images'))).toBe(true);
  });

  it('reaches an orphan behind more than a run’s worth of kept files within a few days', async () => {
    const kept = Array.from({ length: MAX_CHECKED + 5 }, (_, i) => `k${String(i).padStart(3, '0')}/images/event-image.png`);
    const orphanName = 'z1/images/event-image.png';
    const blobs = { speakerevents: [...kept.map((name) => blob(name)), blob(orphanName)] };
    // Another record names every kept file, so each check of one uses up the budget.
    const keptElsewhere = (_c, params) => kept.some((name) => JSON.stringify(params || []).includes(name));
    const reached = [];
    for (let day = 0; day < 3; day += 1) {
      const w = world({ blobs, namedElsewhere: keptElsewhere });
      const at = new Date(NOW.getTime() + day * DAY);
      const result = await createMirrorImageCleanup({
        ...w,
        env: { MIRROR_IMAGE_CLEANUP_DELETE: 'true' },
        now: () => at,
      }).run();
      expect(result.checked).toBe(MAX_CHECKED);
      if (result.deleted > 0) {
        expect(w.storage.deleteBlobIfMatch).toHaveBeenCalledWith('speakerevents', orphanName, `"${orphanName}"`);
        reached.push(day);
      }
    }
    expect(reached.length).toBeGreaterThan(0);
  });

  it('starts each day at a different place in the list, wrapping round', () => {
    const list = Array.from({ length: 7 }, (_, i) => i);
    expect(rotated(list, 3, 0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(rotated(list, 3, 1)).toEqual([3, 4, 5, 6, 0, 1, 2]);
    expect(rotated(list, 3, 2)).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(rotated([1, 2], 3, 5)).toEqual([1, 2]);
  });

  it('deletes nothing when the records read back are not a list', async () => {
    const w = base();
    w.store.queryDocs.mockImplementation(async (_c, query) => (query === 'SELECT * FROM c' ? { rows: [] } : []));
    await expect(run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' })).rejects.toThrow(/not a list/);
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalled();
  });

  it('deletes nothing without a head read, a conditional delete or a listed etag (fails closed)', async () => {
    const cases = [
      (w) => delete w.storage.headBlobForDelivery,
      (w) => delete w.storage.deleteBlobIfMatch,
      (w) => w.storage.listBlobs.mockImplementation(async (c) => (c === 'speakerevents' ? [{ ...blob(orphan), etag: '' }] : [])),
      (w) => w.storage.listBlobs.mockImplementation(async (c) => (c === 'speakerevents' ? [{ name: orphan, lastModified: old }] : [])),
    ];
    for (const [index, breakIt] of cases.entries()) {
      const w = base();
      const deleteSpy = w.storage.deleteBlobIfMatch;
      breakIt(w);
      const result = await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
      expect(result.deleted, `case ${index}`).toBe(0);
      expect(deleteSpy, `case ${index}`).not.toHaveBeenCalled();
    }
  });

  it('counts a file the conditional delete kept (changed or gone since) as not deleted', async () => {
    const w = base();
    w.storage.deleteBlobIfMatch.mockResolvedValue('kept');
    const result = await run(w, { MIRROR_IMAGE_CLEANUP_DELETE: 'true' });
    expect(result.deleted).toBe(0);
    expect(w.storage.deleteBlobIfMatch).toHaveBeenCalledWith('speakerevents', orphan, `"${orphan}"`);
    const lines = w.log.log.mock.calls.flat().join(' ');
    expect(lines).toContain('changed or went before the delete');
    expect(lines).not.toContain('event-image');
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
      headBlobForDelivery: vi.fn(async (_c, name) => (uploaded.includes(name) ? { etag: `"${name}"` } : null)),
      deleteBlobIfMatch: vi.fn(async () => 'deleted'),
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
    const olderName = mirrorBlobPath('s1', 'event-image', older, 'png');
    expect(w.storage.deleteBlobIfMatch).toHaveBeenCalledWith('speakerevents', olderName, `"${olderName}"`);
    expect(w.storage.deleteBlobIfMatch).not.toHaveBeenCalledWith(
      'speakerevents',
      mirrorBlobPath('s1', 'event-image', newer, 'png'),
      expect.anything()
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
    const outsideName = mirrorBlobPath('s2', 'event-image', outside, 'png');
    expect(w.storage.deleteBlobIfMatch).toHaveBeenCalledWith('speakerevents', outsideName, `"${outsideName}"`);
  });
});
