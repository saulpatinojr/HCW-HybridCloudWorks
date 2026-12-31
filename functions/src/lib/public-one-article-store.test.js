/**
 * No anonymous route answers from the older `blogs` store (ADR 0064).
 *
 * That store still holds copies of articles the owner took down. Two checks
 * keep it out of the public site:
 *
 *   1. every public GET route is run, as it is registered, against a store
 *      where `blogs` holds a piece that passes the public rule, and none may
 *      read that store or answer the piece;
 *   2. the code those routes load may not name `blogs`, apart from the files
 *      listed below, each with its reason.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { isPublicDocument } from './public-reads.js';

const h = vi.hoisted(() => ({ routes: [], reads: [], oldCopy: null, piece: null }));

vi.mock('./auth/http-route.js', async (importOriginal) => ({
  ...(await importOriginal()),
  httpRoute: (name, options) => h.routes.push({ name, ...options }),
  httpRouteByMethod: () => {},
}));

vi.mock('./cosmos-client.js', async (importOriginal) => {
  const held = (container) => {
    h.reads.push(container);
    if (container === 'blogs') return h.oldCopy;
    return container === 'content' ? h.piece : null;
  };
  return {
    ...(await importOriginal()),
    readDoc: async (container, id) => {
      const doc = held(container);
      return doc?.id === id ? doc : null;
    },
    queryDocs: async (container) => [held(container)].filter(Boolean),
  };
});

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REGISTRATIONS = path.join(HERE, '..', 'functions');
const PUBLIC_ROUTE = /route:\s*['"]public\//;

const OLD_NAME = 'example-old-copy';
const piece = (fields) => ({
  Live: true,
  contentStatus: 'published',
  type: 'blog',
  cloudProvider: 'Aws',
  publishedAt: '2026-01-01T00:00:00Z',
  ...fields,
});

/** The registration files that hold at least one public route. */
const publicRegistrations = () =>
  readdirSync(REGISTRATIONS)
    .filter((name) => name.endsWith('.js') && !name.includes('.test.'))
    .map((name) => path.join(REGISTRATIONS, name))
    .filter((file) => PUBLIC_ROUTE.test(readFileSync(file, 'utf8')));

const publicReads = () =>
  h.routes.filter((r) => r.route.startsWith('public/') && r.methods.includes('GET'));

const routeNamed = (route) => publicReads().find((r) => r.route === route).handler;

const requestFor = (query = {}, params = {}) => ({
  method: 'GET',
  url: 'https://example.test/api/public',
  headers: new Headers(),
  query: new URLSearchParams(query),
  params,
});
const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), invocationId: 'example' };

const bodyOf = (res) => (res.jsonBody === undefined ? JSON.parse(res.body) : res.jsonBody);

beforeAll(async () => {
  h.oldCopy = piece({ id: OLD_NAME, slug: OLD_NAME, Slug: OLD_NAME, Title: 'Example old copy' });
  h.piece = piece({ id: 'example-current', slug: 'example-current', Title: 'Example current' });
  // No route may reach the network from here.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no network in this test')));
  for (const file of publicRegistrations()) await import(/* @vite-ignore */ file);
}, 120_000);

describe('the public routes as registered, with a public piece left in `blogs`', () => {
  it('tests a piece the public rule would let through, and finds the routes', () => {
    expect(isPublicDocument(h.oldCopy)).toBe(true);
    const routes = publicReads().map((r) => r.route);
    expect(routes).toEqual(
      expect.arrayContaining([
        'public/content',
        'public/content/{slugOrId}',
        'public/content-manifest',
        'public/snapshots/{id}',
        'public/feed',
        'public/preview/{contentId}',
        'public/article-audio/{contentId}/{takeId}',
      ])
    );
  });

  it('no route reads `blogs`, whatever it is asked for', async () => {
    h.reads.length = 0;
    for (const { route, handler } of publicReads()) {
      // Every parameter in the route's address is the old copy's name.
      const names = [...route.matchAll(/\{\*?(\w+)\}/g)].map(([, name]) => name);
      const params = Object.fromEntries(names.map((name) => [name, OLD_NAME]));
      const res = await handler(requestFor({ source: 'blogs', provider: 'aws' }, params), context);
      expect(JSON.stringify(res), route).not.toContain('Example old copy');
    }
    expect(h.reads).toContain('content');
    expect(h.reads).not.toContain('blogs');
  });

  it('the list answers `source=blogs` as an ordinary empty list, for a website built before', async () => {
    const res = await routeNamed('public/content')(requestFor({ source: 'blogs' }), context);
    expect(res.status).toBe(200);
    expect(bodyOf(res)).toEqual({ success: true, items: [], total: 0 });

    const current = await routeNamed('public/content')(requestFor(), context);
    expect(bodyOf(current).items.map((item) => item.id)).toEqual(['example-current']);
  });

  it('one piece is not found by the old copy’s id or slug', async () => {
    h.piece = null;
    const res = await routeNamed('public/content/{slugOrId}')(
      requestFor({}, { slugOrId: OLD_NAME }),
      context
    );
    expect(res.status).toBe(404);
  });

  it('the build’s list leaves it out, and no section counts it', async () => {
    h.piece = null;
    const body = bodyOf(await routeNamed('public/content-manifest')(requestFor(), context));
    expect(body.count).toBe(0);
    expect(body.sections.aws.blog).toBe(0);
  });
});

/**
 * Files a public route loads that may name `blogs`, and why. A public route
 * loads far more than it runs, so most of these are admin code reached
 * through an import. Adding a line here is saying that no visitor can be
 * answered from the store through that file.
 */
const MAY_NAME_BLOGS = Object.freeze({
  'public-read-rules.js': 'the name the list answers as empty',
  'blob-paths.js': 'the picture folder in file storage, not the database',
  'gallery/legacy-storage.js': 'the picture folder in file storage, not the database',
  'gallery/storage-ref.js': 'the picture folder in file storage, not the database',
  'gallery/listing.js': 'the picture folder in file storage, not the database',
  'gallery/legacy-blogs.js': 'admin: is this picture still used',
  'gallery/listing-other-records.js': 'admin: which records use this picture',
  'gallery/page-text.js': 'admin: is this picture still used',
  'gallery/recover-old-files.js': 'admin: bringing old pictures back',
  'backup/export-classification.js': 'the list of what the backup copies',
  'cms/linked-blogs.js': 'admin: archiving a piece archives its older copy',
});

const IMPORTED = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;
const NAMES_BLOGS = /['"`]blogs['"`]|\bFROM\s+blogs\b/i;

const codeOf = (file) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

const importsOf = (file) =>
  [...codeOf(file).matchAll(IMPORTED)]
    .map(([, name]) => path.join(path.dirname(file), name))
    .filter((name) => existsSync(name));

/** Every file of ours the given files load, themselves included. */
function loadedBy(files) {
  const seen = new Set();
  const waiting = [...files];
  while (waiting.length > 0) {
    const file = waiting.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    waiting.push(...importsOf(file));
  }
  return [...seen];
}

describe('the code behind the public routes', () => {
  it('names `blogs` only in the files listed, each with its reason', () => {
    const files = loadedBy(publicRegistrations());
    expect(files.length).toBeGreaterThan(50);
    const naming = files
      .filter((file) => NAMES_BLOGS.test(codeOf(file)))
      .map((file) => path.relative(HERE, file).replaceAll('\\', '/'));
    expect(naming.sort()).toEqual(Object.keys(MAY_NAME_BLOGS).sort());
  });
});
