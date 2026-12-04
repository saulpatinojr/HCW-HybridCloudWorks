/**
 * The last follow-ups on the image gallery (#2030) and the "used by" count
 * for the other records (#1977):
 *   - a page that names the file with a query string after the address
 *     (`?v=2`) is found by the details dialog and the delete check, so the
 *     count there agrees with the gallery list's;
 *   - a cover the blog image defaults wrote on the API's own host is found;
 *   - a file name `new URL` encodes differently from `encodeURIComponent` is
 *     still found in a newsletter;
 *   - the list's "Used in" counts every kind of record the details dialog
 *     lists, the same way, and says "at least" when a read was full or failed;
 *   - one replace pass moves one batch of pages, however many spellings.
 *
 * The in-memory database reads each query's own text for what these tests
 * are about: an exact comparison, or STARTSWITH for the query-string one.
 */
import { describe, expect, it, vi } from 'vitest';
import { createGalleryImageHandlers } from '../gallery-images.js';
import { SHOWN_IMAGE_CLAUSE, SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE } from './cover-field.js';
import {
  describeFile,
  fileAddressesOf,
  queryEachSpellingUpTo,
  siteOriginsFrom,
  withQueryStringStart,
} from './file-addresses.js';
import { parseGalleryListParams } from './filters.js';
import { buildGalleryListing } from './listing.js';
import {
  LISTED_OTHER_RECORDS,
  OTHER_RECORD_READ_LIMIT,
  buildOtherRecordIndex,
  otherUsesOfRow,
  readOtherRecords,
} from './listing-other-records.js';
import { OLDER_RECORD_USE } from './legacy-blogs.js';
import { PICKED_IMAGE_STORES, otherRecordUses, storesNamingFile } from './picked-image-stores.js';
import { PROPAGATE_BATCH, propagateImageUrl } from './propagate.js';
import { FILE_STILL_NAMED_QUERY_STRING_QUERY, pageStillNamesFile } from './usage.js';

const URL_A = '/api/public/media/covers/image-gallery/uploads/example-a.png';
const PATH_A = 'covers/image-gallery/uploads/example-a.png';
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const copy = (value) => (value === undefined ? value : structuredClone(value));
const paramsOf = (params = []) => Object.fromEntries(params.map((p) => [p.name, p.value]));

/** One stored value against `@u`, the way the query asks: exactly, or as its start. */
const compares = (query, value, u) =>
  typeof value === 'string' && (query.includes('STARTSWITH(c["heroImageUrl"], @u)') ? value.startsWith(u) : value === u);

/** A small database: one gallery row, some pages, and the other screens' records. */
function makeWorld({ pages = [], records = {} } = {}) {
  const docs = {
    content: Object.fromEntries(pages.map((p) => [p.id, { ...copy(p), _etag: 'e1' }])),
    generated_content_images: {
      'row-1': { id: 'row-1', title: 'Example image', imageUrl: URL_A, storagePath: PATH_A, contentId: 'manual-upload', _etag: 'e1' },
    },
    ...records,
  };
  const store = {
    readDoc: vi.fn(async (collection, id) => copy(docs[collection]?.[id]) ?? null),
    queryDocs: vi.fn(async (collection, query, params) => {
      const p = paramsOf(params);
      if (collection === 'content') {
        return Object.values(docs.content)
          .filter((doc) => compares(query, doc.heroImageUrl, p['@u']))
          .map(copy);
      }
      if (collection === 'certifications' && p['@urls']) {
        return Object.values(docs.certifications || {})
          .filter((doc) => p['@urls'].includes(doc.imageUrl) || Object.entries(p).some(([k, v]) => /^@s\d+$/.test(k) && String(doc.imageUrl).endsWith(v)))
          .map((doc) => ({ id: doc.id }));
      }
      return [];
    }),
    patchDoc: vi.fn(async () => ({})),
    upsertDoc: vi.fn(async (_c, doc) => doc),
    deleteDoc: vi.fn(async () => {}),
  };
  const storage = { deleteBlob: vi.fn(async () => {}), uploadBlob: vi.fn(async () => ({})) };
  const handlers = createGalleryImageHandlers({ guard, store, storage });
  return { docs, store, storage, handlers };
}

const usageRequest = { headers: { get: () => 'vitest' }, params: { id: 'row-1' }, query: new URLSearchParams() };
const deleteRequest = (body) => ({ headers: { get: () => 'vitest' }, json: async () => body });
const listParams = (extra = '') => parseGalleryListParams((key) => new URLSearchParams(`usage=1${extra}`).get(key));
const listedRow = (listing) => listing.items.find((item) => item.id === 'row-1');

describe('a page that names the file with a query string after it (#2030)', () => {
  const page = { id: 'page-1', title: 'Example page', heroImageUrl: `${URL_A}?v=2` };

  it('is listed by the details dialog, and the count agrees with the gallery list', async () => {
    const world = makeWorld({ pages: [page] });
    const body = JSON.parse((await world.handlers.getImageUsage(usageRequest, context)).body);
    expect(body.usageCount).toBe(1);
    expect(body.usedBy).toEqual([expect.objectContaining({ id: 'page-1', field: 'heroImageUrl' })]);

    const listing = buildGalleryListing(
      { generated: Object.values(world.docs.generated_content_images), content: [page] },
      listParams()
    );
    expect(listedRow(listing).usageCount).toBe(body.usageCount);
  });

  it('makes an unconfirmed delete refuse and name the page', async () => {
    const world = makeWorld({ pages: [page] });
    const refused = await world.handlers.deleteContentGeneratedImage(deleteRequest({ imageId: 'row-1' }), context);
    expect(refused.status).toBe(409);
    expect(JSON.parse(refused.body)).toMatchObject({ inUse: true, usageCount: 1, usedBy: [{ id: 'page-1' }] });
  });

  it('is found by the last check before a file is deleted, in the trash too', async () => {
    const trashed = { ...page, softDeletedAt: '2026-12-01T00:00:00.000Z' };
    const world = makeWorld({ pages: [trashed] });
    expect(await pageStillNamesFile(world.store, [URL_A])).toBe(true);
    expect(FILE_STILL_NAMED_QUERY_STRING_QUERY).not.toContain('softDeletedAt');
  });

  it('asks with each address followed by "?", and never for one that already has a query string', () => {
    expect(withQueryStringStart([URL_A, `${URL_A}?x=1`, ''])).toEqual([`${URL_A}?`]);
  });

  it('reads the same fields as the exact question, without an EXISTS inside another', () => {
    for (const field of ['heroImageUrl', 'altCoverImage', 'contentImageUrl', 'coverImage', 'Cover Image']) {
      expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain(`STARTSWITH(c["${field}"], @u)`);
      expect(SHOWN_IMAGE_CLAUSE).toContain(`c["${field}"] = @u`);
    }
    expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain('OBJECTTOARRAY(c.aiImageUrls)');
    expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain('IN c.secondaryImageUrls');
    expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).not.toMatch(/EXISTS\([^)]*EXISTS\(/);
  });

  it('proves "more than" from either question, and joins the pages once each', async () => {
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        const u = paramsOf(params)['@u'];
        if (query === 'exact') return [{ id: 'p1' }, { id: 'p2' }];
        return u.endsWith('?') ? [{ id: 'p2' }, { id: 'p3' }] : [];
      }),
    };
    const answer = await queryEachSpellingUpTo(
      store,
      'content',
      { exactQuery: 'exact', queryStringQuery: 'withQuery' },
      [URL_A],
      2
    );
    expect(answer).toEqual({ rows: [{ id: 'p1' }, { id: 'p2' }], more: true });
  });
});

describe("a cover written on the API's own host by the blog image defaults (#2030)", () => {
  const env = { PUBLIC_API_ORIGIN: 'https://api.example.com' };

  it('is one of the addresses asked for', () => {
    const file = describeFile({ imageUrl: URL_A, storagePath: PATH_A }, undefined, { env });
    expect(file.addresses).toContain(`https://api.example.com${URL_A}`);
    expect(file.matches(`https://api.example.com${URL_A}`)).toBe(true);
  });

  it('keeps the file while such a page names it', async () => {
    const world = makeWorld({ pages: [{ id: 'page-2', heroImageUrl: `https://api.example.com${URL_A}` }] });
    const file = describeFile({ imageUrl: URL_A, storagePath: PATH_A }, undefined, { env });
    expect(await pageStillNamesFile(world.store, file.addresses)).toBe(true);
  });

  it('reads only an https origin, and none when it is not set', () => {
    expect(siteOriginsFrom(env)).toEqual(['https://api.example.com']);
    expect(siteOriginsFrom({ PUBLIC_API_ORIGIN: 'http://api.example.com' })).toEqual([]);
    expect(siteOriginsFrom({})).toEqual([]);
  });
});

describe('a file name `new URL` encodes differently from `encodeURIComponent` (#2030)', () => {
  const path = 'covers/image-gallery/uploads/a b&c.png';

  it('is listed in both encodings', () => {
    const addresses = fileAddressesOf({ storagePath: path });
    expect(addresses).toContain('/api/public/media/covers/image-gallery/uploads/a%20b%26c.png');
    expect(addresses).toContain('/api/public/media/covers/image-gallery/uploads/a%20b&c.png');
  });

  it('is still found in a newsletter block, which stores the address `new URL` writes', async () => {
    const stored = new URL('/api/public/media/covers/image-gallery/uploads/a b&c.png', 'https://hybridcloudworks.com').href;
    expect(stored).toBe('https://hybridcloudworks.com/api/public/media/covers/image-gallery/uploads/a%20b&c.png');
    const store = {
      queryDocs: vi.fn(async (container, _query, params) => {
        if (container !== 'newsletters') return [];
        const suffixes = params.filter((p) => /^@s\d+$/.test(p.name)).map((p) => p.value);
        return suffixes.some((s) => stored.endsWith(s)) ? [{ id: 'issue-1' }] : [];
      }),
    };
    const found = await storesNamingFile(store, fileAddressesOf({ storagePath: path }));
    expect(found.map((entry) => entry.key)).toEqual(['newsletter']);
  });
});

describe("the gallery list's \"Used in\" counts every other kind of record (#1977)", () => {
  const row = { id: 'row-1', title: 'Example image', imageUrl: URL_A, storagePath: PATH_A };
  const readings = [
    { key: 'speaking-event', docs: [{ eventImageUrl: `https://hybridcloudworks.com${URL_A}` }] },
    { key: 'certification', docs: [{ imageUrl: 'https://cdn.example.com/badge.png', image: [{ downloadURL: URL_A }] }] },
  ];

  it('counts one use per kind of record, after the pages, and agrees with the details dialog', async () => {
    const listing = buildGalleryListing(
      {
        generated: [row],
        content: [{ id: 'page-1', title: 'Example page', heroImageUrl: URL_A }],
        otherRecords: readings,
      },
      listParams()
    );
    const item = listedRow(listing);
    expect(item.usageCount).toBe(3);
    // The kinds in the file check's own order, as the details dialog lists them.
    expect(item.usedBy.map((use) => use.title)).toEqual(['Example page', 'A certification', 'A speaking event']);
    expect(item.usedBy.slice(1).every((use) => use.otherRecord)).toBe(true);

    // The details dialog lists the same kinds for a certification that names the file.
    const world = makeWorld({ records: { certifications: { 'cert-1': { id: 'cert-1', imageUrl: URL_A } } } });
    const body = JSON.parse((await world.handlers.getImageUsage(usageRequest, context)).body);
    const listed = buildGalleryListing(
      { generated: [row], otherRecords: [{ key: 'certification', docs: [{ imageUrl: URL_A }] }] },
      listParams()
    );
    expect(listedRow(listed).usageCount).toBe(body.usageCount);
    expect(listedRow(listed).usedBy).toEqual(body.usedBy);
  });

  it('counts nothing for a record that names another file', () => {
    const index = buildOtherRecordIndex([{ key: 'certification', docs: [{ imageUrl: '/api/public/media/covers/other.png' }] }]);
    expect(otherUsesOfRow(index, row)).toEqual([]);
    expect(otherUsesOfRow(new Map(), row)).toEqual([]);
  });

  it('reads each kind once, and marks one that failed or was full as a minimum', async () => {
    const onError = vi.fn();
    const full = Array.from({ length: OTHER_RECORD_READ_LIMIT + 1 }, () => URL_A);
    const store = {
      queryDocs: vi.fn(async (container) => {
        if (container === 'certifications') throw new Error('database unavailable');
        if (container === 'listen_and_learn') return full;
        if (container === 'speakerevents') return [{ eventImageUrl: URL_A }];
        return [];
      }),
    };
    const readings = await readOtherRecords(store, onError);
    expect(readings.map((r) => r.key)).toEqual(LISTED_OTHER_RECORDS.map((entry) => entry.key));
    const byKey = Object.fromEntries(readings.map((r) => [r.key, r]));
    expect(byKey['speaking-event']).toEqual({ key: 'speaking-event', docs: [{ eventImageUrl: URL_A }], incomplete: false });
    expect(byKey.certification).toEqual({ key: 'certification', docs: [], incomplete: true });
    expect(byKey['book-cover'].docs).toHaveLength(OTHER_RECORD_READ_LIMIT);
    expect(byKey['book-cover'].incomplete).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(store.queryDocs).toHaveBeenCalledTimes(LISTED_OTHER_RECORDS.length);
  });

  it('lists every kind the details dialog lists, asking one more row than it keeps', () => {
    const listed = LISTED_OTHER_RECORDS.map((entry) => entry.key);
    expect(listed).toEqual(['older-record', ...PICKED_IMAGE_STORES.map((entry) => entry.key)]);
    for (const entry of LISTED_OTHER_RECORDS) {
      expect(entry.query, entry.key).toMatch(new RegExp(`^SELECT TOP ${OTHER_RECORD_READ_LIMIT + 1} `));
    }
  });

  it('counts each other kind of record, in the order the details dialog lists them', () => {
    const own = `https://hybridcloudworks.com${URL_A}`;
    const index = buildOtherRecordIndex([
      { key: 'older-record', docs: [{ heroImageUrl: URL_A }] },
      { key: 'newsletter', docs: [own] },
      { key: 'book-cover', docs: [URL_A] },
      { key: 'ambassador-badge', docs: [URL_A] },
      { key: 'speaker-headshot', docs: [URL_A] },
      { key: 'blog-source', docs: [URL_A] },
      { key: 'default-hero', docs: [{ technology: URL_A }] },
    ]);
    const uses = otherUsesOfRow(index, row);
    expect(uses[0]).toEqual(OLDER_RECORD_USE);
    const expected = PICKED_IMAGE_STORES.filter((entry) => !['certification', 'speaking-event'].includes(entry.key));
    expect(uses.slice(1)).toEqual(otherRecordUses(expected));
  });

  it('marks every count "at least" when a read for it failed or was full', () => {
    const listing = buildGalleryListing({ generated: [row], usageIncomplete: true }, listParams());
    expect(listedRow(listing)).toMatchObject({ usageCount: 0, usageAtLeast: true });
    const exact = buildGalleryListing({ generated: [row] }, listParams());
    expect(listedRow(exact).usageAtLeast).toBeUndefined();
  });
});

describe('one replace pass moves at most one batch of pages (#2030)', () => {
  it('cuts the joined pages of several spellings to one batch', async () => {
    const pagesFor = (prefix) => Array.from({ length: PROPAGATE_BATCH }, (_, i) => ({ id: `${prefix}-${i}` }));
    const store = {
      queryDocs: vi.fn(async (_c, _q, params) => pagesFor(paramsOf(params)['@u'])),
      readDoc: vi.fn(async (_c, id) => ({ id, heroImageUrl: URL_A, _etag: 'e1' })),
      patchDoc: vi.fn(async () => ({})),
    };
    const old = { imageUrl: URL_A, addresses: [URL_A, PATH_A, 'https://account.example/covers/x.png'], matches: (v) => v === URL_A };
    const written = await propagateImageUrl(store, 'q', old, '/api/public/media/covers/new.png', {
      nowIso: '2026-12-04T00:00:00.000Z',
      who: 'editor',
    });
    expect(written).toBe(PROPAGATE_BATCH);
    expect(store.patchDoc).toHaveBeenCalledTimes(PROPAGATE_BATCH);
  });
});
