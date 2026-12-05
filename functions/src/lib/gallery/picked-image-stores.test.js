/**
 * A gallery file another screen stored through a Pick button must never be
 * deleted while that screen's record still shows it (#2077): a newsletter
 * block (sent ones too), a book cover, a certification, a talk's picture, a
 * blog source's default picture, a default cover. These tests go through the
 * delete and replace routes with a small in-memory database, read each record
 * with the test's own reading (not the code's), and end with the guard that
 * fails when a new screen renders the picker and this list does not know it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { createGalleryImageHandlers } from '../gallery-images.js';
import {
  PICKED_IMAGE_STORES,
  pathOnAnyHost,
  pickedImageQuery,
  storesNamingFile,
} from './picked-image-stores.js';
import { pathOnAnyHost as coverFieldPathOnAnyHost } from './cover-field.js';
import { withQueryStringStart } from './file-addresses.js';

const URL_A = '/api/public/media/covers/image-gallery/uploads/example-a.png';
const PATH_A = 'covers/image-gallery/uploads/example-a.png';
const OTHER = '/api/public/media/covers/image-gallery/uploads/example-other.png';
const KEPT = 'The file was kept because a newsletter, book, certification, talk, badge or setting still uses it.';
const OLD_KEPT =
  'The old file was kept because a newsletter, book, certification, talk, badge or setting still uses it.';
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const guard = {
  requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
};
const copy = (value) => (value === undefined ? value : structuredClone(value));

/** The records, one per kind, that name a file, and the label each is listed under. */
const KINDS = {
  'a newsletter block in a draft issue': {
    container: 'newsletters',
    label: 'A newsletter',
    doc: (url) => ({
      id: 'issue-1',
      status: 'draft',
      sections: [{ id: 'manual', title: 'Example', items: [{ manual: true, title: 'Example', url: 'https://example.com/a', imageUrl: url }] }],
    }),
    // The newsletter stores every image as a whole https address on the site.
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  'a newsletter block in an issue already sent': {
    container: 'newsletters',
    label: 'A newsletter',
    doc: (url) => ({
      id: 'issue-2',
      status: 'sent',
      sentAt: '2026-11-01T09:00:00.000Z',
      sections: [
        { id: 'posts', title: 'Posts', items: [{ title: 'Collected', url: 'https://example.com/b' }] },
        { id: 'manual', title: 'Example', items: [{ manual: true, title: 'Example', url: 'https://example.com/a', imageUrl: url }] },
      ],
    }),
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  'a book cover': {
    container: 'listen_and_learn',
    label: 'A book cover',
    doc: (url) => ({ id: 'book-1', title: 'Example Book', coverImageUrl: url }),
    stored: (url) => url,
  },
  'a certification': {
    container: 'certifications',
    label: 'A certification',
    doc: (url) => ({ id: 'cert-1', title: 'Example Certification', imageUrl: url }),
    stored: (url) => url,
  },
  'a speaking event, the address on the site': {
    container: 'speakerevents',
    label: 'A speaking event',
    doc: (url) => ({ id: 'event-1', name: 'Example Event', eventImageUrl: url }),
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  'a speaking event, the address on the API host': {
    container: 'speakerevents',
    label: 'A speaking event',
    doc: (url) => ({ id: 'event-2', name: 'Example Event', eventImageUrl: url }),
    stored: (url) => `https://api.example.com${url}`,
  },
  'a certification, only in the mirror as one upload object (older spelling)': {
    container: 'certifications',
    label: 'A certification',
    doc: (url) => ({ id: 'cert-2', title: 'Example Certification', image: { downloadUrl: url } }),
    stored: (url) => url,
  },
  'a certification, only in the mirror list': {
    container: 'certifications',
    label: 'A certification',
    doc: (url) => ({ id: 'cert-3', title: 'Example Certification', image: [{ downloadURL: url }] }),
    stored: (url) => url,
  },
  'a speaking event, only in the mirror as one object under src': {
    container: 'speakerevents',
    label: 'A speaking event',
    doc: (url) => ({ id: 'event-4', name: 'Example Event', images: { src: url } }),
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  'a speaking event, only in the mirror list under url': {
    container: 'speakerevents',
    label: 'A speaking event',
    doc: (url) => ({ id: 'event-5', name: 'Example Event', images: [{ url }] }),
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  'a speaking event, only in the mirror list': {
    container: 'speakerevents',
    label: 'A speaking event',
    doc: (url) => ({ id: 'event-3', name: 'Example Event', images: [{ downloadURL: url }] }),
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  "a blog source's default picture": {
    container: 'admin_settings',
    label: 'A blog source',
    doc: (url) => ({ id: 'blog-source-1', settingKind: 'blog_source', fallbackImageUrl: url }),
    stored: (url) => url,
  },
  'an application badge, typed as a site path (#2030)': {
    container: 'ambassador',
    label: 'A badge',
    doc: (url) => ({ id: 'application-1', title: 'Example Program application', badgeImageUrl: url }),
    stored: (url) => url,
  },
  'an application badge, typed as a whole address (#2030)': {
    container: 'ambassador',
    label: 'A badge',
    doc: (url) => ({ id: 'application-2', title: 'Example Program application', badgeImageUrl: url }),
    stored: (url) => `https://hybridcloudworks.com${url}`,
  },
  'the speaker profile headshot (#2030)': {
    container: 'admin_settings',
    label: 'The speaker profile',
    doc: (url) => ({ id: 'integrations', speakerProfile: { name: 'Example Speaker', headshotUrl: url } }),
    stored: (url) => `https://api.example.com${url}`,
  },
  'a default cover': {
    container: 'admin_config',
    label: 'A default cover',
    doc: (url) => ({ id: 'default_heroes', heroes: { Azure: url } }),
    stored: (url) => url,
  },
};

/** A field holding an address, one object or a list of either: every address in it under `keys`. */
function anyShapeValues(value, keys) {
  const entries = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return entries.flatMap((entry) => (typeof entry === 'string' ? [entry] : keys.map((k) => entry?.[k])));
}

/** Every string value a record of this container shows a picture by: the test's own reading. */
function shownValues(container, doc, query = '') {
  switch (container) {
    case 'ambassador':
      return [doc.badgeImageUrl];
    case 'newsletters':
      return (doc.sections || []).flatMap((s) => (s.items || []).map((i) => i.imageUrl));
    case 'listen_and_learn':
      return [doc.coverImageUrl];
    case 'certifications':
      return [doc.imageUrl, ...anyShapeValues(doc.image, ['downloadURL', 'downloadUrl'])];
    case 'speakerevents':
      return [doc.eventImageUrl, ...anyShapeValues(doc.images, ['downloadURL', 'url', 'src'])];
    case 'admin_settings':
      // Two entries read this container; each asks about its own records.
      if (query.includes("c.id = 'integrations'")) {
        return doc.id === 'integrations' ? [doc.speakerProfile?.headshotUrl] : [];
      }
      return doc.settingKind === 'blog_source' ? [doc.fallbackImageUrl] : [];
    case 'admin_config':
      return doc.id === 'default_heroes' ? Object.values(doc.heroes || {}) : [];
    default:
      return [];
  }
}

/** Whether one stored value names the file: exactly, or ending in a media-route address. */
function valueNames(value, params) {
  if (typeof value !== 'string') return false;
  const urls = params.find((p) => p.name === '@urls')?.value || [];
  const suffixes = params.filter((p) => /^@s\d+$/.test(p.name)).map((p) => p.value);
  return urls.includes(value) || suffixes.some((s) => value.endsWith(s));
}

const pageNames = (doc, url) => doc.heroImageUrl === url;

/**
 * A small in-memory database: one gallery row, pages with an `_etag` that
 * changes on every write, and the other screens' records.
 */
function makeWorld({ records = {}, failing = [] } = {}) {
  const docs = {
    content: {},
    generated_content_images: {
      'row-1': { id: 'row-1', title: 'Example image', imageUrl: URL_A, storagePath: PATH_A, contentId: 'manual-upload', _etag: 'e1' },
    },
    curated_article_images: {},
    ...records,
  };
  let etag = 1;
  const store = {
    readDoc: vi.fn(async (collection, id) => copy(docs[collection]?.[id]) ?? null),
    queryDocs: vi.fn(async (collection, query, params = []) => {
      if (failing.includes(collection)) throw new Error('database unavailable');
      if (collection === 'content') {
        const url = params.find((p) => p.name === '@u')?.value;
        return Object.values(docs.content).filter((doc) => pageNames(doc, url)).map(copy);
      }
      if (collection === 'blogs' || collection.endsWith('_images')) return [];
      return Object.values(docs[collection] || {})
        .filter((doc) => shownValues(collection, doc, query).some((v) => valueNames(v, params)))
        .map((doc) => ({ id: doc.id }));
    }),
    patchDoc: vi.fn(async (collection, id, updates, options = {}) => {
      const doc = docs[collection][id];
      if (options.ifMatch && options.ifMatch !== doc._etag) {
        throw Object.assign(new Error('precondition failed'), { code: 412 });
      }
      for (const [key, value] of Object.entries(updates)) {
        if (value === undefined) delete doc[key];
        else doc[key] = copy(value);
      }
      etag += 1;
      doc._etag = `e${etag}`;
      return copy(doc);
    }),
    upsertDoc: vi.fn(async (_c, doc) => doc),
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
    now: () => new Date('2026-12-03T05:00:00.000Z'),
    uuid: () => `0000000${(uuidSeq += 1)}-made-up`,
  });
  return { docs, store, storage, handlers };
}

const recordsOf = (kind, url) => ({
  [kind.container]: { [kind.doc(url).id]: kind.doc(kind.stored(url)) },
});

const deleteRequest = (body) => ({ headers: { get: () => 'vitest' }, json: async () => body });
const replaceRequest = (body) => ({
  headers: { get: () => 'vitest' },
  params: { id: 'row-1' },
  json: async () => body,
});

async function pngBase64() {
  const buffer = await sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 10, g: 120, b: 200 } } })
    .png()
    .toBuffer();
  return buffer.toString('base64');
}

const otherWrites = (store, container) =>
  [...store.patchDoc.mock.calls, ...store.upsertDoc.mock.calls, ...store.deleteDoc.mock.calls].filter(
    (call) => call[0] === container
  ).length;

describe('a file another screen stored a pick of', () => {
  for (const [name, kind] of Object.entries(KINDS)) {
    it(`refuses an unconfirmed delete, then keeps the file and leaves the record alone: ${name}`, async () => {
      const world = makeWorld({ records: recordsOf(kind, URL_A) });
      const before = copy(world.docs[kind.container]);

      const refused = await world.handlers.deleteContentGeneratedImage(deleteRequest({ imageId: 'row-1' }), context);
      expect(refused.status).toBe(409);
      const refusal = JSON.parse(refused.body);
      expect(refusal).toMatchObject({ inUse: true, usageCount: 1 });
      expect(refusal.usedBy).toEqual([expect.objectContaining({ title: kind.label, otherRecord: true })]);
      expect(refusal.error).toBe(
        `${kind.label} still uses this image. Confirm the delete to remove it from the gallery; the file will be kept.`
      );
      // No id and no address of the record in the answer.
      expect(refused.body).not.toContain(Object.keys(before)[0]);
      expect(world.store.deleteDoc).not.toHaveBeenCalled();

      const forced = await world.handlers.deleteContentGeneratedImage(
        deleteRequest({ imageId: 'row-1', force: true }),
        context
      );
      expect(forced.status).toBe(200);
      expect(JSON.parse(forced.body)).toMatchObject({
        storageDeleted: false,
        keptForOtherRecord: true,
        storageNote: KEPT,
      });
      expect(world.store.deleteDoc).toHaveBeenCalledWith('generated_content_images', 'row-1');
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
      expect(otherWrites(world.store, kind.container)).toBe(0);
      expect(world.docs[kind.container]).toEqual(before);
    });

    it(`keeps the old file on a replace, and the record keeps its address: ${name}`, async () => {
      const world = makeWorld({ records: recordsOf(kind, URL_A) });
      const before = copy(world.docs[kind.container]);
      const res = await world.handlers.replaceGalleryImage(
        replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
        context
      );
      expect(res.status).toBe(200);
      const body = JSON.parse(res.body);
      expect(body).toMatchObject({ oldFileKept: true, storageNote: OLD_KEPT });
      expect(world.docs.generated_content_images['row-1'].imageUrl).toBe(body.imageUrl);
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
      expect(otherWrites(world.store, kind.container)).toBe(0);
      expect(world.docs[kind.container]).toEqual(before);
    });
  }

  it('lists each kind once, and a page first, when several use the image', async () => {
    const world = makeWorld({
      records: {
        ...recordsOf(KINDS['a book cover'], URL_A),
        ...recordsOf(KINDS['a certification'], URL_A),
        content: { 'page-1': { id: 'page-1', Title: 'Example Page', heroImageUrl: URL_A, _etag: 'e1' } },
      },
    });
    const refused = await world.handlers.deleteContentGeneratedImage(deleteRequest({ imageId: 'row-1' }), context);
    const refusal = JSON.parse(refused.body);
    expect(refusal.usageCount).toBe(3);
    expect(refusal.usedBy.map((use) => use.title)).toEqual(['Example Page', 'A book cover', 'A certification']);
    expect(refusal.error).toBe(
      'This image is still shown on 1 page. Confirm the delete to take it off that page first. A book cover and a certification also use it, so the file will be kept.'
    );
  });

  it('a bulk delete says the file was kept for another record', async () => {
    const world = makeWorld({ records: recordsOf(KINDS['a book cover'], URL_A) });
    const res = await world.handlers.bulkGalleryImages(
      deleteRequest({
        action: 'delete',
        force: true,
        items: [{ id: 'row-1', galleryCollection: 'generated_content_images' }],
      }),
      context
    );
    expect(JSON.parse(res.body).results[0]).toMatchObject({
      id: 'row-1',
      ok: true,
      storageDeleted: false,
      keptForOtherRecord: true,
    });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it('the usage read lists the kind, so the dialog can warn before a delete', async () => {
    const world = makeWorld({ records: recordsOf(KINDS['a book cover'], URL_A) });
    const req = { headers: { get: () => 'vitest' }, params: { id: 'row-1' }, query: { get: () => null } };
    const body = JSON.parse((await world.handlers.getImageUsage(req, context)).body);
    expect(body.usageCount).toBe(1);
    expect(body.usedBy).toEqual([expect.objectContaining({ title: 'A book cover', otherRecord: true })]);
    expect(JSON.stringify(body)).not.toContain('book-1');
  });

  it("matches a blog source's default picture held as a whole address on the API's host (#2079 review)", async () => {
    const { FILE_STILL_NAMED_QUERY } = await import('./usage.js');
    expect(FILE_STILL_NAMED_QUERY).toContain("(STARTSWITH(@u, '/') AND ENDSWITH(c.blogFallbackImageUrl, @u))");
    const world = makeWorld({
      records: { content: { 'article-2': { id: 'article-2', blogFallbackImageUrl: `https://api.example.com${URL_A}`, _etag: 'e1' } } },
    });
    const realQuery = world.store.queryDocs.getMockImplementation();
    world.store.queryDocs.mockImplementation(async (collection, query, params) => {
      if (collection !== 'content' || !query.includes('ENDSWITH(c.blogFallbackImageUrl, @u)')) return realQuery(collection, query, params);
      const u = params.find((p) => p.name === '@u')?.value;
      return Object.values(world.docs.content)
        .filter((doc) => doc.blogFallbackImageUrl === u || (u.startsWith('/') && String(doc.blogFallbackImageUrl).endsWith(u)))
        .map((doc) => ({ id: doc.id }));
    });
    const res = await world.handlers.deleteContentGeneratedImage(deleteRequest({ imageId: 'row-1', force: true }), context);
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForPage: true });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
  });

  it("keeps the file for an article that holds a blog source's default picture", async () => {
    const world = makeWorld({
      records: { content: { 'article-1': { id: 'article-1', blogFallbackImageUrl: URL_A, _etag: 'e1' } } },
    });
    // The fake's own reading of the pages: the fallback field counts too.
    const realQuery = world.store.queryDocs.getMockImplementation();
    world.store.queryDocs.mockImplementation(async (collection, query, params) =>
      collection === 'content' && query.includes('c.blogFallbackImageUrl = @u')
        ? Object.values(world.docs.content)
            .filter((doc) => doc.blogFallbackImageUrl === params.find((p) => p.name === '@u')?.value)
            .map((doc) => ({ id: doc.id }))
        : realQuery(collection, query, params)
    );
    const res = await world.handlers.deleteContentGeneratedImage(deleteRequest({ imageId: 'row-1', force: true }), context);
    expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForPage: true });
    expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    expect(world.docs.content['article-1'].blogFallbackImageUrl).toBe(URL_A);
  });

  for (const entry of PICKED_IMAGE_STORES) {
    it(`keeps the file when ${entry.container} cannot be read`, async () => {
      const world = makeWorld({ failing: [entry.container] });
      const res = await world.handlers.deleteContentGeneratedImage(
        deleteRequest({ imageId: 'row-1', force: true }),
        context
      );
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toMatchObject({ storageDeleted: false, keptForOtherRecord: true });
      expect(world.storage.deleteBlob).not.toHaveBeenCalled();
    });
  }

  it('deletes the file as before when no record names it', async () => {
    const records = Object.values(KINDS).reduce(
      (all, kind) => ({ ...all, [kind.container]: { ...all[kind.container], ...recordsOf(kind, OTHER)[kind.container] } }),
      {}
    );
    const world = makeWorld({ records });
    const res = await world.handlers.deleteContentGeneratedImage(deleteRequest({ imageId: 'row-1' }), context);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.storageDeleted).toBe(true);
    expect(body).not.toHaveProperty('keptForOtherRecord');
    expect(body).not.toHaveProperty('storageNote');
    expect(world.storage.deleteBlob).toHaveBeenCalledWith('covers', 'image-gallery/uploads/example-a.png');
  });

  it('says nothing about a kept file on a replace when no record names it', async () => {
    const world = makeWorld({ records: recordsOf(KINDS['a book cover'], OTHER) });
    const res = await world.handlers.replaceGalleryImage(
      replaceRequest({ dataBase64: await pngBase64(), contentType: 'image/png' }),
      context
    );
    const body = JSON.parse(res.body);
    expect(body).not.toHaveProperty('oldFileKept');
    expect(world.storage.deleteBlob).toHaveBeenCalledTimes(1);
  });
});

describe('the two copies of the shared rules agree (#1977)', () => {
  it('match a path on any host the same way as cover-field.js', () => {
    expect(pathOnAnyHost('x', '@q0')).toBe(coverFieldPathOnAnyHost('x', '@q0'));
  });

  it('ask with the same "?" and "#" starts as file-addresses.js', () => {
    const addresses = [URL_A, PATH_A, `${URL_A}?v=1`, `${URL_A}#x`];
    const starts = pickedImageQuery(PICKED_IMAGE_STORES[0], addresses)
      .parameters.filter((p) => p.name.startsWith('@q'))
      .map((p) => p.value);
    expect(starts).toEqual(withQueryStringStart(addresses));
  });
});

describe('the questions the list asks', () => {
  it('asks each container for one row, with every address and the media-route ones as endings', () => {
    const addresses = [URL_A, PATH_A, 'https://account.example/covers/x.png'];
    for (const entry of PICKED_IMAGE_STORES) {
      const { query, parameters } = pickedImageQuery(entry, addresses);
      expect(query).toMatch(/^SELECT TOP 1 c\.id FROM c (JOIN \w+ IN [\w.]+ )*WHERE /);
      expect(query).toContain('ARRAY_CONTAINS(@urls, ');
      expect(query).toContain('ENDSWITH(');
      expect(query).not.toContain('@s1');
      expect(parameters).toEqual([
        { name: '@urls', value: addresses },
        { name: '@s0', value: URL_A },
        { name: '@q0', value: `${URL_A}?` },
        { name: '@q1', value: `${PATH_A}?` },
        { name: '@q2', value: 'https://account.example/covers/x.png?' },
        { name: '@q3', value: `${URL_A}#` },
        { name: '@q4', value: `${PATH_A}#` },
        { name: '@q5', value: 'https://account.example/covers/x.png#' },
      ]);
      // A media-route address is matched as the path of a whole address on
      // any host, never merely somewhere inside the value (#1977).
      expect(query).toContain("INDEX_OF(");
      expect(query).not.toMatch(/(^|[^_])CONTAINS\(/);
      expect(query).toContain('STARTSWITH(');
    }
  });

  it('reads nested newsletter blocks with JOIN, not an EXISTS inside an EXISTS (#2079 review)', () => {
    const entry = PICKED_IMAGE_STORES.find((e) => e.container === 'newsletters');
    expect(pickedImageQuery(entry, [URL_A]).query).toBe(
      'SELECT TOP 1 c.id FROM c JOIN s IN c.sections JOIN i IN s.items WHERE (ARRAY_CONTAINS(@urls, i.imageUrl) OR ENDSWITH(i.imageUrl, @s0) OR ' +
        `${pathOnAnyHost('i.imageUrl', '@q0')} OR ${pathOnAnyHost('i.imageUrl', '@q1')})`
    );
  });

  it('asks for every shape and key the readers accept (#2079 review)', () => {
    const queryOf = (container) => pickedImageQuery(PICKED_IMAGE_STORES.find((e) => e.container === container), [URL_A]).query;
    for (const key of ['c.image.downloadURL', 'c.image.downloadUrl', 'm.downloadURL', 'm.downloadUrl', 'IN c.image']) {
      expect(queryOf('certifications')).toContain(key);
    }
    for (const key of ['c.images.downloadURL', 'c.images.url', 'c.images.src', 'm.url', 'm.src', 'IN c.images', '(ARRAY_CONTAINS(@urls, m)']) {
      expect(queryOf('speakerevents')).toContain(key);
    }
  });

  it('never nests one EXISTS inside another, a shape the database documents no example of', () => {
    for (const entry of PICKED_IMAGE_STORES) {
      const { query } = pickedImageQuery(entry, [URL_A]);
      expect(query.match(/EXISTS\(/g)?.length ?? 0, entry.key).toBeLessThanOrEqual(1);
    }
  });

  it('finds a certification and a talk that name the file with a query string after it (#2094 review)', async () => {
    /** The stored value against one question's parameters, the way the SQL asks it. */
    const names = (value, parameters) => {
      const p = Object.fromEntries(parameters.map((x) => [x.name, x.value]));
      const qs = Object.entries(p).filter(([k]) => /^@q\d+$/.test(k)).map(([, v]) => v);
      const ss = Object.entries(p).filter(([k]) => /^@s\d+$/.test(k)).map(([, v]) => v);
      return (
        p['@urls'].includes(value) ||
        ss.some((x) => value.endsWith(x)) ||
        qs.some((q) => (q.startsWith('/') ? value.includes(q) : value.startsWith(q)))
      );
    };
    const records = {
      certifications: [{ imageUrl: `${URL_A}?v=2` }],
      speakerevents: [{ eventImageUrl: `https://hybridcloudworks.com${URL_A}?v=3` }],
    };
    const store = {
      queryDocs: vi.fn(async (container, _query, parameters) =>
        (records[container] || [])
          .filter((doc) => Object.values(doc).some((value) => names(value, parameters)))
          .map(() => ({ id: 'found' }))
      ),
    };
    const found = await storesNamingFile(store, [URL_A, PATH_A]);
    expect(found.map((entry) => entry.key)).toEqual(['certification', 'speaking-event']);
    // A different file whose name only starts the same is not matched.
    records.certifications = [{ imageUrl: `${URL_A.replace('.png', '-2.png')}?v=2` }];
    records.speakerevents = [];
    expect(await storesNamingFile(store, [URL_A, PATH_A])).toEqual([]);
  });

  it('asks nothing for a file with no address, and fails closed with no database', async () => {
    expect(await storesNamingFile({ queryDocs: vi.fn() }, [])).toEqual([]);
    expect(await storesNamingFile({}, [URL_A])).toHaveLength(PICKED_IMAGE_STORES.length);
  });
});

// ── the guard: a screen that renders the picker is in this list ────────────

const FRONTEND_SRC = join(import.meta.dirname, '../../../../frontend/src');
// A screen is found by its import of the picker as well as by its tag, so a
// picker imported under another name is not missed (#2079 review).
const PICKER_TAG = /<(PickImageButton|ImageGalleryPicker)\b/;
const PICKER_IMPORT = /from\s+['"][^'"]*\/(PickImageButton|ImageGalleryPicker)(\.jsx?)?['"]/;

/**
 * Every screen that renders the image picker, and where what it picks is
 * stored: a PICKED_IMAGE_STORES key, or a reason the file check reads it
 * elsewhere or has nothing of ours to read.
 */
const SCREENS = Object.freeze({
  'components/admin/newsletter/ManualBlockDialog.jsx': 'newsletter',
  'components/admin/listen-and-learn/BookDialog.jsx': 'book-cover',
  'components/admin/certifications/CertEditor.jsx': 'certification',
  'components/admin/speaking-events/EventForm.jsx': 'speaking-event',
  'pages/admin/BlogsPage.jsx': 'blog-source',
  // These three attach a picture to a page's own image fields (hero,
  // secondary, slots), which the pages check in usage.js already reads.
  'components/admin/blog-review/BlogReviewContent.jsx': 'pages (usage.js)',
  'features/editor/components/MetadataTab.jsx': 'pages (usage.js)',
  'pages/admin/published/PublishRows.jsx': 'pages (usage.js)',
  // Hands the picture's public address to the outside posting service with
  // the post; nothing of ours stores it.
  'components/admin/linkie/PostImageField.jsx': 'not stored here',
  // The shared button itself: each screen that renders it is listed above.
  'components/admin/shared/PickImageButton.jsx': 'the button itself',
});

function screensWithPicker(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '__tests__') screensWithPicker(path, out);
    } else if (/\.(jsx?|tsx?)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      const text = readFileSync(path, 'utf8');
      if (PICKER_TAG.test(text) || PICKER_IMPORT.test(text)) out.push(relative(FRONTEND_SRC, path).split('\\').join('/'));
    }
  }
  return out;
}

describe('every screen that stores a picked gallery picture is known (#2077)', () => {
  const found = screensWithPicker(FRONTEND_SRC);
  const keys = new Set(PICKED_IMAGE_STORES.map((entry) => entry.key));

  it('finds the screens', () => {
    expect(found.length).toBeGreaterThan(3);
  });

  it('names where each one stores what it picks', () => {
    const unknown = found.filter((file) => !(file in SCREENS));
    // A new screen: add its store to PICKED_IMAGE_STORES and its file here.
    expect(unknown).toEqual([]);
  });

  it('maps each screen to an entry the list has, or a stated reason', () => {
    const reasons = new Set(['pages (usage.js)', 'not stored here', 'the button itself']);
    for (const [file, where] of Object.entries(SCREENS)) {
      expect(keys.has(where) || reasons.has(where), `${file} → ${where}`).toBe(true);
    }
  });

  it('lists no screen that no longer renders the picker', () => {
    expect(Object.keys(SCREENS).filter((file) => !found.includes(file))).toEqual([]);
  });
});
