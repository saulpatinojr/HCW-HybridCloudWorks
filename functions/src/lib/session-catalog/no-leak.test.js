/**
 * A Session Catalog entry can never appear on the public site (#2161: the
 * catalog is owner-only, and its internal fields, the title rationale, the
 * acceptance score and the reviewer notes, are never public).
 *
 * Three locks, as the Doc Vault's no-leak test has:
 *
 *   1. NAMING. No module outside the catalog's own files names its container
 *      or its code, so no public read, snapshot or build step can address it.
 *   2. BEHAVIOUR. Every public route is run against a store that answers
 *      EVERY read, from EVERY container, with a catalog entry. None of it
 *      reaches a response, and no public route read the catalog container.
 *   3. THE FRONT END. The page lives only under the admin routes, and the
 *      search index, sitemap and pre-render do not mention it.
 *
 * Every value in the poisoned entry is a placeholder sentinel.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTERNAL_FIELDS } from './model.js';

// ── the poisoned store ─────────────────────────────────────────────────────

const poison = vi.hoisted(() => {
  const SENTINEL = {
    title: 'CATALOG-TITLE-SENTINEL-5e21',
    titleRationale: 'CATALOG-RATIONALE-SENTINEL-77ab',
    acceptanceScore: 'CATALOG-SCORE-SENTINEL-0c4d',
    reviewerNotes: 'CATALOG-REVIEWER-SENTINEL-9f13',
    abstract: 'CATALOG-ABSTRACT-SENTINEL-41e8',
    email: 'catalog-sentinel-2b7c@example.com',
    // The profile sheet (#2451): its tracker, its checklist and its stored PDF.
    venue: 'CATALOG-VENUE-SENTINEL-3d90',
    checklistLabel: 'CATALOG-CHECKLIST-SENTINEL-a61f',
    sheetName: 'CATALOG-SHEET-SENTINEL-c2e7.pdf',
    sheetPath: 'session-catalog/placeholder-session/CATALOG-BLOB-SENTINEL-18b4.pdf',
  };
  const doc = {
    id: 'placeholder-session',
    catalogId: 'placeholder-session',
    status: 'primary',
    title: SENTINEL.title,
    titleRationale: SENTINEL.titleRationale,
    // A string, so it can be searched for; the real field is a number.
    acceptanceScore: SENTINEL.acceptanceScore,
    reviewerNotes: SENTINEL.reviewerNotes,
    abstract: SENTINEL.abstract,
    shortDescription: SENTINEL.abstract,
    speaker: { name: 'Placeholder Speaker', displayEmail: SENTINEL.email },
    profile: {
      yearCreated: 2026,
      sheetVersion: '1.0',
      basedOn: null,
      checklist: [{ key: 'own-placeholder', label: SENTINEL.checklistLabel, done: false }],
      tracker: [{ venue: SENTINEL.venue, submittedOn: '', status: 'planned' }],
      sheetFile: { name: SENTINEL.sheetName, bytes: 10, sha256: 'x', blobPath: SENTINEL.sheetPath, addedAt: '2026-12-01T00:00:00.000Z' },
    },
    version: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    changeLog: [],
  };
  return { SENTINEL, doc, containers: new Set(), verbs: new Map(), blobReads: [] };
});

vi.mock('@azure/cosmos', () => ({ CosmosClient: class {} }));
vi.mock('@azure/identity', () => ({
  DefaultAzureCredential: class {},
  ManagedIdentityCredential: class {},
}));
vi.mock('@azure/storage-blob', () => ({ BlobServiceClient: class {} }));
vi.mock('@aws-sdk/client-pricing', () => ({ PricingClient: class {}, GetProductsCommand: class {} }));
vi.mock('sharp', () => ({ default: vi.fn() }));
vi.mock('@breezystack/lamejs', () => ({ default: {}, Mp3Encoder: class {} }));
vi.mock('turndown', () => ({ default: class { addRule() {} turndown() { return ''; } } }));
vi.mock('rss-parser', () => ({ default: class {} }));

const httpRegistrations = vi.hoisted(() => new Map());
vi.mock('@azure/functions', () => ({
  app: {
    http: (name, options) => httpRegistrations.set(name, options),
    timer: () => {},
    cosmosDB: () => {},
    storageQueue: () => {},
  },
  output: { storageQueue: (options) => options },
}));
vi.mock('../auth/default-guard.js', () => ({
  getDefaultGuard: () => ({
    requireRole: async () => ({ error: { status: 403, headers: {}, body: '{}' } }),
    requireUser: async () => ({ error: { status: 401, headers: {}, body: '{}' } }),
  }),
  resetDefaultGuard: () => {},
}));
vi.mock('../auth/default-agent-guard.js', () => ({
  getDefaultAgentGuard: () => ({
    requireAgent: async () => ({ agent: null, identity: null, error: { status: 403, headers: {}, body: '{}' } }),
  }),
  resetDefaultAgentGuard: () => {},
}));

vi.mock('../cosmos-client.js', async (importOriginal) => {
  const actual = await importOriginal();
  /** Note which container a verb addressed, and answer with a catalog entry whatever was asked. */
  const answer = (verb, shape) => async (container) => {
    poison.containers.add(container);
    poison.verbs.set(verb, (poison.verbs.get(verb) ?? 0) + 1);
    return shape(structuredClone(poison.doc));
  };
  return {
    ...actual,
    readDoc: answer('readDoc', (doc) => doc),
    queryDocs: answer('queryDocs', (doc) => [doc]),
    queryDocsPage: answer('queryDocsPage', (doc) => ({ resources: [doc], continuationToken: null, hasMoreResults: false })),
    countDocs: answer('countDocs', () => 1),
    upsertDoc: answer('upsertDoc', (doc) => doc),
    createDoc: answer('createDoc', (doc) => doc),
    patchDoc: answer('patchDoc', (doc) => doc),
    replaceDocIfMatch: answer('replaceDocIfMatch', (doc) => doc),
    incrementIf: answer('incrementIf', (doc) => doc),
    deleteDoc: answer('deleteDoc', () => undefined),
    deleteDocIfMatch: answer('deleteDocIfMatch', () => undefined),
  };
});

/** A blob service that has every file asked for, and notes which were (#2451). */
vi.mock('../blob-storage.js', async (importOriginal) => {
  const actual = await importOriginal();
  const read = (shape) => async (container, name) => {
    poison.blobReads.push(`${container}/${name}`);
    return shape(Buffer.from('%PDF-1.7 placeholder', 'latin1'));
  };
  const facts = { contentType: 'application/pdf', etag: '"x"', contentLength: 20 };
  return {
    ...actual,
    readBlobForDelivery: read((body) => ({ body, ...facts })),
    headBlobForDelivery: read(() => ({ ...facts })),
    downloadBlob: read((body) => body),
  };
});

// ── repository files ───────────────────────────────────────────────────────

const REPO = fileURLToPath(new URL('../../../..', import.meta.url));
const posix = (path) => path.split(sep).join('/');

function walk(dir, keep, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'coverage' || entry === '.git') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, keep, out);
    else if (keep(path)) out.push(path);
  }
  return out;
}

const isSource = (path) => /\.(?:js|mjs|cjs|jsx|ts|tsx|json|tf|ya?ml|html|txt|xml)$/.test(path);
const isTest = (path) => /\.test\.[cm]?[jt]sx?$/.test(path) || /[\\/]test[\\/]/.test(path);
const read = (path) => readFileSync(path, 'utf8');

// ── 1. naming ──────────────────────────────────────────────────────────────

describe('lock 1: nothing outside the Session Catalog names its container or its code', () => {
  /** Everywhere the container's name or the catalog's modules may appear, and why. */
  const ALLOWED = new Set([
    'functions/src/functions/session-catalog-http.js',
    // The registration is imported by name, like every other.
    'functions/src/functions/index.js',
    // Backed up with the other authored work (ADR 0028), and kept as it is by
    // the yearly archive (ADR 0046); both name the container, read nothing of it.
    'functions/src/lib/backup/export-classification.js',
    'functions/src/lib/backup/archive-classification.js',
    // The container list and its generated form (Terraform reads the JSON).
    'scripts/lib/migration-manifest.mjs',
    'infra/cosmos-containers.json',
    // The plan check declares the container's one-off create until it applies.
    'scripts/assert-expected-plan.mjs',
    // The route inventory, the API contract and the function inventory name routes.
    'functions/function-inventory.json',
    '.azure/api-surface.json',
    // The list of blob folders no shared route may name (RESERVED_BLOB_PREFIXES)
    // holds `session-catalog/`, where the profile sheet PDFs are kept (#2451),
    // so the editors' upload route and the gallery refuse it. It names the
    // folder only, and reads nothing of the catalog's code, container or files.
    'functions/src/lib/blob-paths.js',
    // The catalog's own admin page and its client calls.
    'frontend/src/config/adminNav.js',
    'frontend/src/App.jsx',
    // How long the browser waits for the sheet PDF route (#2451): a pattern
    // of the route's shape beside the other long waits, and nothing else.
    'frontend/src/lib/api.js',
    // The Events page (#2228), the owner's alone like the catalog: it links to
    // an entry (`?session=`) and reads the catalog's list of titles through
    // the catalog's own owner-only route, to name the sessions an event gives.
    'frontend/src/pages/admin/events/eventsModel.js',
    'frontend/src/pages/admin/events/useLinkChoices.js',
  ]);
  const NEEDLES = [/session_catalog/, /session-catalog/, /sessionCatalog/, /SessionCatalog/];

  const scan = (root, label) =>
    walk(join(REPO, root), (path) => isSource(path) && !isTest(path))
      .map((path) => posix(relative(REPO, path)))
      .filter((path) => !path.startsWith('frontend/src/pages/admin/sessionCatalog/'))
      .filter((path) => path !== 'frontend/src/pages/admin/SessionCatalogPage.jsx')
      .filter((path) => !path.startsWith('functions/src/lib/session-catalog/'))
      .filter((path) => NEEDLES.some((needle) => needle.test(read(join(REPO, path)))))
      .map((path) => `${label}: ${path}`);

  it('is true of the Functions app, the build scripts, the infrastructure and the front end', () => {
    const named = [
      ...scan('functions/src', 'functions'),
      ...scan('functions/test', 'functions'),
      ...scan('scripts', 'scripts'),
      ...scan('infra', 'infra'),
      ...scan('frontend/src', 'frontend'),
      ...scan('frontend/scripts', 'frontend scripts'),
      ...scan('frontend/public', 'frontend public'),
    ].filter((entry) => !ALLOWED.has(entry.split(': ')[1]));
    expect(
      named,
      'a module outside the Session Catalog names its container or its code; if it must, add it to ALLOWED in this test with the reason'
    ).toEqual([]);
  });

  it('declares the container once', () => {
    const spec = JSON.parse(read(join(REPO, 'infra/cosmos-containers.json')));
    expect(spec.containers.filter((c) => c.name === 'session_catalog')).toHaveLength(1);
  });
});

// ── 2. behaviour ───────────────────────────────────────────────────────────

describe('lock 2: no public route serves a catalog entry, whatever store it reads', () => {
  const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  let responses;

  const PARAMS = {
    slugOrId: 'placeholder-session',
    id: 'placeholder-session',
    contentId: 'placeholder-session',
    container: 'content',
    // The sheet's own place, asked for by name of every route that takes a path.
    blobPath: poison.SENTINEL.sheetPath,
  };

  const makeRequest = (method, params = {}) => ({
    method,
    params: { ...PARAMS, ...params },
    query: new URLSearchParams('limit=5&provider=azure&section=blog&region=eastus&id=placeholder-session&t=x'),
    headers: { get: () => null },
    json: async () => ({}),
    text: async () => '',
  });

  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('network disabled in the no-leak test');
    }));
    await import('../../functions/index.js');
    responses = [];
    for (const [name, options] of httpRegistrations) {
      if (!options.route.startsWith('public/') && options.route !== 'health') continue;
      for (const method of options.methods.filter((m) => m !== 'OPTIONS')) {
        let response = null;
        try {
          response = await options.handler(makeRequest(method), context);
        } catch {
          response = null;
        }
        responses.push({ name, method, route: options.route, response });
      }
    }
  }, 60_000);

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('exercised the public routes, and they read from stores', () => {
    const routes = new Set(responses.map((r) => r.route));
    expect(routes.size).toBeGreaterThan(20);
    expect(routes.has('public/content')).toBe(true);
    expect(routes.has('public/snapshots/{id}')).toBe(true);
    expect(poison.containers.size).toBeGreaterThan(3);
    expect(poison.verbs.get('queryDocs')).toBeGreaterThan(0);
    expect(poison.verbs.get('readDoc')).toBeGreaterThan(0);
    expect(responses.filter((r) => r.response && r.response.status < 400).length).toBeGreaterThan(5);
  });

  it('never read the catalog container', () => {
    expect([...poison.containers]).not.toContain('session_catalog');
  });

  /**
   * The same two routes the Doc Vault's test names: they filter in the query,
   * so a store that ignores the query makes them serve whatever it returns.
   * Neither reads session_catalog (above), which is what keeps an entry out.
   */
  const FILTERS_IN_THE_QUERY = new Set(['public/content-manifest', 'public/podcasts']);

  it('puts none of an entry, internal fields above all, in any response of a route that checks what it reads', () => {
    const leaks = [];
    for (const { route, method, response } of responses) {
      if (!response || FILTERS_IN_THE_QUERY.has(route)) continue;
      const text = JSON.stringify(response);
      for (const [what, value] of Object.entries(poison.SENTINEL)) {
        if (text.includes(value)) leaks.push(`${method} ${route} served the entry's ${what}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('never read a sheet PDF, though every blob asked for was there', () => {
    expect(poison.blobReads.filter((name) => name.includes('session-catalog'))).toEqual([]);
  });

  it('refuses the sheet on the anonymous media route, which does serve a public file', async () => {
    const media = [...httpRegistrations.values()].find((o) => o.route === 'public/media/{container}/{*blobPath}');
    const refused = await media.handler(makeRequest('GET'), context);
    expect(refused.status).toBe(404);
    const before = poison.blobReads.length;
    const served = await media.handler(makeRequest('GET', { container: 'covers', blobPath: 'placeholder.png' }), context);
    expect(served.status).toBe(200);
    expect(poison.blobReads.slice(before)).toEqual(['covers/placeholder.png']);
  });

  it('has a sentinel for every internal field, so the check above covers each of them', () => {
    for (const field of INTERNAL_FIELDS) expect(poison.SENTINEL).toHaveProperty(field);
  });

  it('put none of it in a log line either', () => {
    const logged = JSON.stringify([context.log.mock.calls, context.warn.mock.calls, context.error.mock.calls, context.debug.mock.calls]);
    for (const value of Object.values(poison.SENTINEL)) expect(logged).not.toContain(value);
  });

  it('registers the catalog routes under cms/ only, none under public/', () => {
    const catalogRoutes = [...httpRegistrations.values()].filter((o) => o.route.includes('session-catalog'));
    expect(catalogRoutes.map((o) => o.route).sort()).toEqual([
      'cms/session-catalog',
      'cms/session-catalog/{id}',
      'cms/session-catalog/{id}/profile',
      'cms/session-catalog/{id}/sheet',
    ]);
  });
});

// ── 3. the front end ───────────────────────────────────────────────────────

describe('lock 3: the public site does not carry the page, its client or a way to it', () => {
  it('has the page only under the admin routes', () => {
    const app = read(join(REPO, 'frontend/src/App.jsx'));
    const adminBlock = app.slice(app.indexOf('{/* --- Admin CMS --- */}'), app.indexOf('{/* Catch-All */}'));
    expect(adminBlock).toContain('path="session-catalog"');
    const outside = app.replace(adminBlock, '');
    expect(outside.match(/path="[^"]*session-catalog[^"]*"/g) ?? []).toEqual([]);
  });

  it('is absent from the search index, the pre-render and the public data build', () => {
    expect(read(join(REPO, 'frontend/public/robots.txt'))).toMatch(/^Disallow: \/admin\s*$/m);
    expect(read(join(REPO, 'frontend/src/data/searchIndex.js'))).not.toMatch(/session.?catalog/i);
    for (const part of ['prerender', 'prerender-html', 'prerender-routes']) {
      expect(read(join(REPO, `frontend/scripts/${part}.mjs`))).not.toMatch(/session.?catalog/i);
    }
    expect(read(join(REPO, 'frontend/scripts/generate-public-data.cjs'))).not.toMatch(/session.?catalog/i);
  });
});
