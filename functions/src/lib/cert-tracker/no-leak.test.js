/**
 * A Cert Tracker record can never appear on the public site (#2436, T2c;
 * design section 5). The tracker is owner-only: what the owner holds, where
 * their vouchers are, their deadlines and study sparks.
 *
 * Three locks, as the Session Catalog's and the Doc Vault's no-leak tests have:
 *
 *   1. NAMING. No module outside the tracker's own files names its container
 *      or its code, so no public read, snapshot or build step can address it.
 *   2. BEHAVIOUR. Every public route is run against a store that answers
 *      EVERY read, from EVERY container, with a tracker record. None of it
 *      reaches a response, and no public route read the tracker container.
 *   3. THE FRONT END. The search index, sitemap and pre-render do not mention it.
 *
 * Every value in the poisoned record is a placeholder sentinel.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// ── the poisoned store ─────────────────────────────────────────────────────

const poison = vi.hoisted(() => {
  const SENTINEL = {
    name: 'TRACKER-NAME-SENTINEL-3a91',
    folder: 'TRACKER-FOLDER-SENTINEL-c72e',
    hint: 'TRACKER-HINT-SENTINEL-51bd',
    portal: 'TRACKER-PORTAL-SENTINEL-08f4',
    notes: 'TRACKER-NOTES-SENTINEL-e6a0',
    spark: 'TRACKER-SPARK-SENTINEL-9d2c',
  };
  const doc = {
    id: 'cert_tracker_00000000-0000-4000-8000-000000000001',
    kind: 'earn',
    name: SENTINEL.name,
    title: SENTINEL.name,
    vendor: 'Example Vendor',
    examCode: 'EX-100',
    status: 'holding',
    display: true,
    vouchers: [
      {
        id: 'v_00000000-0000-4000-8000-000000000002',
        obtainedVia: 'voucher',
        source: { kind: 'mailbox', mailbox: 'work', folder: SENTINEL.folder, portal: SENTINEL.portal, hint: SENTINEL.hint },
        expires: '2027-02-01',
        status: 'live',
      },
    ],
    dates: { courseAccessExpiry: null, examDate: null },
    study: { sparks: [{ id: 's_1', day: '2026-12-29', text: SENTINEL.spark }] },
    notes: SENTINEL.notes,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    changeLog: [],
  };
  return { SENTINEL, doc, containers: new Set(), verbs: new Map() };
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
  /** Note which container a verb addressed, and answer with a tracker record whatever was asked. */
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

describe('lock 1: nothing outside the Cert Tracker names its container or its code', () => {
  /** Everywhere the container's name or the tracker's modules may appear, and why. */
  const ALLOWED = new Set([
    'functions/src/functions/cert-tracker-http.js',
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
    // The API contract and the function inventory name routes.
    'functions/function-inventory.json',
    '.azure/api-surface.json',
    // The exam-date and voucher stopgap on the Certifications page points at
    // the design note in comments only (docs/architecture/cert-tracker.md);
    // it goes once its records have moved, which waits for the owner.
    'functions/src/lib/cert-plans/fields.js',
    'functions/src/lib/cert-plans/store.js',
    // Which exams were moved into the tracker, so its own list and the
    // Calendar show each once. Owner only, both; an id is all they read.
    'functions/src/lib/cert-plans/collector.js',
    'functions/src/lib/cert-plans/handlers.js',
    // The names of the Calendar's sources the owner's own Outlook is sent.
    'functions/src/lib/outlook-calendar/blocks.js',
    'frontend/src/components/admin/cert-plans/PlanDialog.jsx',
    // T3: the owner-only admin Page. Its own folder (pages/admin/certTracker/)
    // is skipped below; these join it to the admin: the lazily loaded route,
    // the nav row (super_admin), its tabs, the `?tracker=` link builder, and
    // the page module itself. All are behind the admin sign-in, and every
    // route they call asks for the owner's role.
    'frontend/src/App.jsx',
    'frontend/src/config/adminNav.js',
    'frontend/src/components/admin/cert-tracker/tabs.js',
    // Asks for an Outlook check after a save; it names the owner-only route.
    'frontend/src/components/admin/calendar/useOutlookNudge.js',
    'frontend/src/lib/itemLinks.js',
    'frontend/src/pages/admin/CertTrackerPage.jsx',
    // T4c: starts a Second Brain note from a record and hands its id back. Admin
    // only; it carries a name, topic tags and one spark, never a voucher.
    'frontend/src/lib/brainCapture.js',
    // T3c: the Dashboard box, drawn for the owner only. It reads the deadlines
    // route, which answers names, labels and days, never where a voucher is.
    'frontend/src/pages/admin/DashboardPage.jsx',
    'frontend/src/components/admin/dashboard/CertTrackerBox.jsx',
    // T4b: the Calendar source, which calendar.js runs for the owner only
    // (OWNER_ONLY_SOURCES), and the Telegram rows on the reminders sheet,
    // which only the owner sees there (ownerOnly). Both carry a name, a label
    // and a day, never where a voucher is.
    'functions/src/lib/calendar.js',
    'functions/src/lib/calendar/collectors.js',
    'functions/src/lib/reminders/providers.js',
    'functions/src/lib/reminders/settings.js',
    'frontend/src/components/admin/platform-settings/RemindersTab.jsx',
    // T4b: the Dashboard's "waiting on you" list. The source is the owner's
    // alone (ownerOnly), and carries a name, a label and a day.
    'functions/src/lib/decision-center/sources.js',
    'frontend/src/components/admin/dashboard/decisionCenterModel.js',
    // T4c: the Pipeline hand-off. A draft started from a record names it by
    // its certification's name; no agent key may send or see the reference.
    'functions/src/lib/page-links/origin-pages.js',
    'frontend/src/lib/pageLinks.js',
    'frontend/src/lib/nextSteps.js',
  ]);
  const NEEDLES = [/cert_tracker/, /cert-tracker/, /certTracker/, /CertTracker/];

  const scan = (root, label) =>
    walk(join(REPO, root), (path) => isSource(path) && !isTest(path))
      .map((path) => posix(relative(REPO, path)))
      .filter((path) => !path.startsWith('functions/src/lib/cert-tracker/'))
      .filter((path) => !path.startsWith('frontend/src/pages/admin/certTracker/'))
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
      'a module outside the Cert Tracker names its container or its code; if it must, add it to ALLOWED in this test with the reason'
    ).toEqual([]);
  });

  it('declares the container once', () => {
    const spec = JSON.parse(read(join(REPO, 'infra/cosmos-containers.json')));
    expect(spec.containers.filter((c) => c.name === 'cert_tracker')).toHaveLength(1);
  });
});

// ── 2. behaviour ───────────────────────────────────────────────────────────

describe('lock 2: no public route serves a tracker record, whatever store it reads', () => {
  const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  let responses;

  const PARAMS = {
    slugOrId: 'cert_tracker_00000000-0000-4000-8000-000000000001',
    id: 'cert_tracker_00000000-0000-4000-8000-000000000001',
    contentId: 'cert_tracker_00000000-0000-4000-8000-000000000001',
    container: 'content',
    blobPath: 'placeholder.png',
  };

  const makeRequest = (method) => ({
    method,
    params: { ...PARAMS },
    query: new URLSearchParams('limit=5&provider=azure&section=blog&region=eastus&id=cert_tracker_00000000-0000-4000-8000-000000000001&t=x'),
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

  it('never read the tracker container', () => {
    expect([...poison.containers]).not.toContain('cert_tracker');
  });

  /**
   * The same two routes the Doc Vault's test names: they filter in the query,
   * so a store that ignores the query makes them serve whatever it returns.
   * Neither reads cert_tracker (above), which is what keeps a record out.
   */
  const FILTERS_IN_THE_QUERY = new Set(['public/content-manifest', 'public/podcasts']);

  it('puts none of a record, its source pointer and sparks above all, in any response of a route that checks what it reads', () => {
    const leaks = [];
    for (const { route, method, response } of responses) {
      if (!response || FILTERS_IN_THE_QUERY.has(route)) continue;
      const text = JSON.stringify(response);
      for (const [what, value] of Object.entries(poison.SENTINEL)) {
        if (text.includes(value)) leaks.push(`${method} ${route} served the record's ${what}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('put none of it in a log line either', () => {
    const logged = JSON.stringify([context.log.mock.calls, context.warn.mock.calls, context.error.mock.calls, context.debug.mock.calls]);
    for (const value of Object.values(poison.SENTINEL)) expect(logged).not.toContain(value);
  });

  it('registers the tracker routes under cms/ only, none under public/', () => {
    const routes = [...httpRegistrations.values()].map((o) => o.route).filter((r) => r.includes('cert-tracker'));
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every((r) => r.startsWith('cms/cert-tracker'))).toBe(true);
  });
});

// ── 3. the front end ───────────────────────────────────────────────────────

describe('lock 3: the public site does not carry the tracker or a way to it', () => {
  it('has no public route to it', () => {
    const app = read(join(REPO, 'frontend/src/App.jsx'));
    const adminBlock = app.slice(app.indexOf('{/* --- Admin CMS --- */}'), app.indexOf('{/* Catch-All */}'));
    const outside = app.replace(adminBlock, '');
    expect(outside.match(/path="[^"]*cert-tracker[^"]*"/g) ?? []).toEqual([]);
  });

  it('is absent from the search index, the pre-render and the public data build', () => {
    expect(read(join(REPO, 'frontend/public/robots.txt'))).toMatch(/^Disallow: \/admin\s*$/m);
    expect(read(join(REPO, 'frontend/src/data/searchIndex.js'))).not.toMatch(/cert.?tracker/i);
    for (const part of ['prerender', 'prerender-html', 'prerender-routes']) {
      expect(read(join(REPO, `frontend/scripts/${part}.mjs`))).not.toMatch(/cert.?tracker/i);
    }
    expect(read(join(REPO, 'frontend/scripts/generate-public-data.cjs'))).not.toMatch(/cert.?tracker/i);
  });
});
