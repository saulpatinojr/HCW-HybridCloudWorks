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
import {
  IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE,
  SHOWN_IMAGE_CLAUSE,
  SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE,
  pathOnAnyHost,
} from './cover-field.js';
import {
  describeFile,
  fileAddressesOf,
  queryEachSpellingUpTo,
  siteOriginsFrom,
  withQueryStringStart,
} from './file-addresses.js';
import { parseGalleryListParams } from './filters.js';
import { parseStorageRef } from './storage-ref.js';
import { buildGalleryListing } from './listing.js';
import {
  LISTED_OTHER_RECORDS,
  USAGE_READ_LIMIT,
  shortReadsOf,
  buildOtherRecordIndex,
  otherUsesOfRow,
  readOtherRecords,
} from './listing-other-records.js';
import { OLDER_RECORD_QUERY_STRING_QUERY, OLDER_RECORD_USE, olderRecordUsesImage } from './legacy-blogs.js';
import { PICKED_IMAGE_STORES, otherRecordUses, storesNamingFile } from './picked-image-stores.js';
import {
  PROPAGATE_BATCH,
  buildContentImageReplaceUpdates,
  newAddressFor,
  pagesNamingFile,
  propagateImageUrl,
} from './propagate.js';
import {
  ALL_REFERENCES_QUERY_STRING_QUERY,
  FILE_STILL_NAMED_QUERY_STRING_QUERY,
  REPLACE_REFERENCES_QUERIES,
  USAGE_QUERY_STRING_QUERY,
  REPLACE_REFERENCES_QUERY_STRING_QUERY,
  pageStillNamesFile,
} from './usage.js';

/**
 * What cover-field.js `pathOnAnyHost` asks the database, in code: `u` starts
 * where the path of the whole address `value` starts (Cosmos INDEX_OF).
 */
function pathStartsWith(value, u) {
  const scheme = value.indexOf('://');
  const at = value.indexOf(u);
  return scheme > 0 && at > scheme && at === value.indexOf('/', scheme + 3);
}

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

  it("keeps the file while a blog source's default picture names it with a query string (#2094 review)", async () => {
    expect(FILE_STILL_NAMED_QUERY_STRING_QUERY).toContain('STARTSWITH(c.blogFallbackImageUrl, @u)');
    expect(FILE_STILL_NAMED_QUERY_STRING_QUERY).toContain(`(STARTSWITH(@u, '/') AND ${pathOnAnyHost('c.blogFallbackImageUrl')})`);
    const stored = [`${URL_A}?v=2`, `https://api.example.com${URL_A}?v=2`];
    for (const value of stored) {
      const store = {
        queryDocs: vi.fn(async (_c, query, params) => {
          const u = paramsOf(params)['@u'];
          if (query !== FILE_STILL_NAMED_QUERY_STRING_QUERY) return [];
          const named = value.startsWith(u) || (u.startsWith('/') && pathStartsWith(value, u));
          return named ? [{ id: 'article-3' }] : [];
        }),
      };
      expect(await pageStillNamesFile(store, [URL_A]), value).toBe(true);
    }
  });

  it('asks with each address followed by "?" and by "#", and never for one that already has either', () => {
    expect(withQueryStringStart([URL_A, `${URL_A}?x=1`, `${URL_A}#x`, ''])).toEqual([`${URL_A}?`, `${URL_A}#`]);
  });

  it('reads the same fields as the exact question, without an EXISTS inside another', () => {
    for (const field of ['heroImageUrl', 'altCoverImage', 'contentImageUrl', 'coverImage', 'Cover Image']) {
      expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain(`STARTSWITH(c["${field}"], @u)`);
      // A site path is also found inside a whole address on any host (#2094 review).
      expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain(`(STARTSWITH(@u, '/') AND ${pathOnAnyHost(`c["${field}"]`)})`);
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

  it('keeps the file while a page names it on a production origin (#2094 review)', async () => {
    for (const origin of ['https://hybridcloudworks.com', 'https://www.hybridcloudworks.com']) {
      const world = makeWorld({ pages: [{ id: 'page-3', heroImageUrl: `${origin}${URL_A}` }] });
      const file = describeFile({ imageUrl: URL_A, storagePath: PATH_A }, undefined, { env: {} });
      expect(file.addresses).toContain(`${origin}${URL_A}`);
      expect(await pageStillNamesFile(world.store, file.addresses)).toBe(true);
    }
  });

  it('reads only an https origin, and none when it is not set', () => {
    const production = ['https://hybridcloudworks.com', 'https://www.hybridcloudworks.com'];
    expect(siteOriginsFrom(env)).toEqual(['https://api.example.com', ...production]);
    expect(siteOriginsFrom({ PUBLIC_API_ORIGIN: 'http://api.example.com' })).toEqual(production);
    expect(siteOriginsFrom({})).toEqual(production);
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
    const full = Array.from({ length: USAGE_READ_LIMIT + 1 }, () => URL_A);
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
    expect(byKey['speaking-event']).toEqual({ key: 'speaking-event', docs: [{ eventImageUrl: URL_A }], incomplete: false, failed: false });
    expect(byKey.certification).toEqual({ key: 'certification', docs: [], incomplete: true, failed: true });
    expect(byKey['book-cover'].docs).toHaveLength(USAGE_READ_LIMIT);
    expect(byKey['book-cover'].incomplete).toBe(true);
    expect(shortReadsOf(readings)).toEqual([
      { kind: 'book covers', reason: 'full' },
      { kind: 'certifications', reason: 'failed' },
    ]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(store.queryDocs).toHaveBeenCalledTimes(LISTED_OTHER_RECORDS.length);
  });

  it('lists every kind the details dialog lists, asking one more row than it keeps', () => {
    const listed = LISTED_OTHER_RECORDS.map((entry) => entry.key);
    expect(listed).toEqual(['older-record', ...PICKED_IMAGE_STORES.map((entry) => entry.key)]);
    for (const entry of LISTED_OTHER_RECORDS) {
      expect(entry.query, entry.key).toMatch(new RegExp(`^SELECT TOP ${USAGE_READ_LIMIT + 1} `));
      expect(shortReadsOf([{ key: entry.key, incomplete: true }])[0].kind, entry.key).not.toBe('other records');
    }
  });

  it('leaves out only the older records that hold none of the fields it reads', () => {
    const [, fields, where] = /^SELECT TOP \d+ (.+) FROM c WHERE (.+)$/.exec(LISTED_OTHER_RECORDS[0].query);
    expect(where.split(' OR ')).toEqual(fields.split(', ').map((field) => `IS_DEFINED(${field})`));
  });

  it('counts ten thousand pages that share one cover, without looking through the list for each', () => {
    const content = Array.from({ length: 10000 }, (_, i) => ({ id: `p${i}`, heroImageUrl: URL_A, coverImage: URL_A }));
    const started = performance.now();
    const listing = buildGalleryListing({ generated: [row], content }, listParams());
    expect(listedRow(listing).usageCount).toBe(10000);
    // About 0.1 s. Looking through the list took about 5 s with one field each.
    expect(performance.now() - started).toBeLessThan(3000);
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
    const listing = buildGalleryListing(
      { generated: [row], usageNotRead: [{ kind: 'pages', reason: 'full' }] },
      listParams()
    );
    expect(listedRow(listing)).toMatchObject({
      usageCount: 0,
      usageAtLeast: true,
      usageNotRead: [{ kind: 'pages', reason: 'full' }],
    });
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

describe('a replace moves a page that names the old file with a query string, and keeps it (#2094 review)', () => {
  const NEW = '/api/public/media/covers/image-gallery/uploads/example-b.png';
  const edit = { nowIso: '2026-12-04T00:00:00.000Z', who: 'editor' };

  it('asks the query-string question too, with the same fields as the usage questions, trash included', () => {
    expect(REPLACE_REFERENCES_QUERIES.queryStringQuery).toBe(REPLACE_REFERENCES_QUERY_STRING_QUERY);
    expect(REPLACE_REFERENCES_QUERY_STRING_QUERY).toContain(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE);
    expect(REPLACE_REFERENCES_QUERY_STRING_QUERY).toMatch(new RegExp(`^SELECT TOP ${PROPAGATE_BATCH} c\\.id FROM c WHERE `));
    expect(REPLACE_REFERENCES_QUERY_STRING_QUERY).not.toContain('softDeletedAt');
  });

  it('replaces only the base address, and keeps the query string', () => {
    expect(newAddressFor(`${URL_A}?v=2`, NEW)).toBe(`${NEW}?v=2`);
    expect(newAddressFor(URL_A, NEW)).toBe(NEW);
    expect(newAddressFor(`${URL_A}?v=2`, `${NEW}?w=1`)).toBe(`${NEW}?w=1`);
    const old = describeFile({ imageUrl: URL_A, storagePath: PATH_A });
    const updates = buildContentImageReplaceUpdates(
      {
        heroImageUrl: `${URL_A}?v=2`,
        secondaryImageUrls: [URL_A, `${URL_A}?v=3`],
        aiImageUrls: { hero: `${URL_A}?v=4` },
        'Cover Image': [{ downloadURL: `${URL_A}?v=5`, name: 'example-a.png' }],
      },
      URL_A,
      NEW,
      old.matches
    );
    expect(updates.heroImageUrl).toBe(`${NEW}?v=2`);
    expect(updates.secondaryImageUrls).toEqual([NEW, `${NEW}?v=3`]);
    expect(updates['aiImageUrls.hero']).toBe(`${NEW}?v=4`);
    expect(updates['Cover Image'][0].downloadURL).toBe(`${NEW}?v=5`);
  });

  it('moves such a page, then counts nothing left, and a second pass writes nothing', async () => {
    const world = makeWorld({ pages: [{ id: 'page-1', title: 'Example page', heroImageUrl: `${URL_A}?v=2` }] });
    world.store.patchDoc = vi.fn(async (_c, id, updates) => {
      world.docs.content[id] = { ...world.docs.content[id], ...updates };
    });
    const old = describeFile({ imageUrl: URL_A, storagePath: PATH_A });

    // The exact question alone misses the page; both questions find it.
    expect(await pagesNamingFile(world.store, REPLACE_REFERENCES_QUERIES.exactQuery, old.addresses)).toEqual([]);
    expect((await pagesNamingFile(world.store, REPLACE_REFERENCES_QUERIES, old.addresses)).map((p) => p.id)).toEqual([
      'page-1',
    ]);

    expect(await propagateImageUrl(world.store, REPLACE_REFERENCES_QUERIES, old, NEW, edit)).toBe(1);
    expect(world.docs.content['page-1'].heroImageUrl).toBe(`${NEW}?v=2`);
    expect(await pagesNamingFile(world.store, REPLACE_REFERENCES_QUERIES, old.addresses)).toEqual([]);
    expect(await propagateImageUrl(world.store, REPLACE_REFERENCES_QUERIES, old, NEW, edit)).toBe(0);
  });
});

describe('an older record that names the file with a query string keeps it (#2094 review)', () => {
  it('asks the shown-image fields and the plain address fields, as the start of the stored value', () => {
    expect(OLDER_RECORD_QUERY_STRING_QUERY).toContain(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE);
    for (const field of ['imageUrl', 'ImageUrl', 'thumbnail', 'coverImageUrl']) {
      expect(OLDER_RECORD_QUERY_STRING_QUERY).toContain(`STARTSWITH(c.${field}, @u)`);
      expect(OLDER_RECORD_QUERY_STRING_QUERY).toContain(pathOnAnyHost(`c.${field}`));
    }
  });

  it('is found, and an older record naming another file is not', async () => {
    const storeWith = (stored) => ({
      queryDocs: vi.fn(async (container, query, params) => {
        const u = paramsOf(params)['@u'];
        if (container !== 'blogs') return [];
        const named = query === OLDER_RECORD_QUERY_STRING_QUERY ? stored.startsWith(u) : stored === u;
        return named ? [{ id: 'blog-1' }] : [];
      }),
    });
    expect(await olderRecordUsesImage(storeWith(`${URL_A}?v=2`), [URL_A])).toBe(true);
    expect(await olderRecordUsesImage(storeWith(URL_A), [URL_A])).toBe(true);
    expect(await olderRecordUsesImage(storeWith('/api/public/media/covers/other.png?v=2'), [URL_A])).toBe(false);
  });
});

describe("a slot's history that names the file with a query string (#2094 review)", () => {
  const NEW = '/api/public/media/covers/image-gallery/uploads/example-b.png';

  it('is read by the replace and the delete questions, and left out of the live "used by" list', () => {
    for (const slot of ['hero', 'secondary1', 'secondary2', 'secondary3', 'content']) {
      expect(IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE).toContain(
        `IN c.aiImageHistory.${slot} WHERE (STARTSWITH(h, @u) OR (STARTSWITH(@u, '/') AND ${pathOnAnyHost('h')}))`
      );
    }
    expect(IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE).not.toMatch(/EXISTS\([^)]*EXISTS\(/);
    expect(REPLACE_REFERENCES_QUERIES.queryStringQuery).toContain(IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE);
    expect(FILE_STILL_NAMED_QUERY_STRING_QUERY).toContain(IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE);
    expect(USAGE_QUERY_STRING_QUERY).not.toContain('aiImageHistory');
    expect(ALL_REFERENCES_QUERY_STRING_QUERY).not.toContain('aiImageHistory');
  });

  it('keeps the file for a page in the trash', async () => {
    const page = { id: 'page-9', softDeletedAt: '2026-12-01T00:00:00.000Z', aiImageHistory: { hero: [`${URL_A}?v=2`] } };
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        const u = paramsOf(params)['@u'];
        if (query !== FILE_STILL_NAMED_QUERY_STRING_QUERY) return [];
        return page.aiImageHistory.hero.some((h) => h.startsWith(u)) ? [{ id: page.id }] : [];
      }),
    };
    expect(await pageStillNamesFile(store, [URL_A])).toBe(true);
  });

  it('is rewritten by a replace, keeping its query string, as the exact path rewrites history', () => {
    const old = describeFile({ imageUrl: URL_A, storagePath: PATH_A });
    const updates = buildContentImageReplaceUpdates(
      { aiImageHistory: { hero: ['/api/public/media/covers/older.png', `${URL_A}?v=2`, URL_A] } },
      URL_A,
      NEW,
      old.matches
    );
    expect(updates['aiImageHistory.hero']).toEqual(['/api/public/media/covers/older.png', `${NEW}?v=2`, NEW]);
  });
});

describe('a page that names the file with a query string on a whole address (#2094 review)', () => {
  it('reads the slots, the secondary images and the history the same way', () => {
    const inside = (value) => `(STARTSWITH(@u, '/') AND ${pathOnAnyHost(value)})`;
    expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain(inside('s.v'));
    expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).toContain(inside('x'));
    expect(IMAGE_HISTORY_WITH_QUERY_STRING_CLAUSE).toContain(inside('h'));
    expect(SHOWN_IMAGE_WITH_QUERY_STRING_CLAUSE).not.toMatch(/EXISTS\([^)]*EXISTS\(/);
  });

  it('keeps the file while a page names it as a whole address with a query string', async () => {
    const stored = `https://hybridcloudworks.com${URL_A}?v=2`;
    const store = {
      queryDocs: vi.fn(async (_c, query, params) => {
        const u = paramsOf(params)['@u'];
        if (query !== FILE_STILL_NAMED_QUERY_STRING_QUERY) return [];
        // The clause as the database reads it, for this one stored value.
        return stored.startsWith(u) || (u.startsWith('/') && pathStartsWith(stored, u)) ? [{ id: 'page-7' }] : [];
      }),
    };
    expect(FILE_STILL_NAMED_QUERY_STRING_QUERY).toContain(`(STARTSWITH(@u, '/') AND ${pathOnAnyHost('c["heroImageUrl"]')})`);
    expect(await pageStillNamesFile(store, [URL_A])).toBe(true);
  });
});

describe('a relative storage path with a query string names the same file (#2094 review)', () => {
  const row = { id: 'row-1', title: 'Example image', imageUrl: URL_A, storagePath: PATH_A };

  it('reads the blob name without the query string or fragment', () => {
    const expected = { container: 'covers', blobName: 'image-gallery/uploads/example-a.png' };
    expect(parseStorageRef(`${PATH_A}?v=2`)).toEqual(expected);
    expect(parseStorageRef(`${PATH_A}#top`)).toEqual(expected);
    expect(parseStorageRef(PATH_A)).toEqual(expected);
  });

  it('is counted by the gallery list as a use of the same file', () => {
    const index = buildOtherRecordIndex([{ key: 'certification', docs: [{ imageUrl: `${PATH_A}?v=2` }] }]);
    expect(otherUsesOfRow(index, row).map((use) => use.title)).toEqual(['A certification']);
  });
});

