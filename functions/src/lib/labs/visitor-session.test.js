import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coderId, coderKeyId } from '../../../test/coder-ids.js';
import { runCosmosQuery } from '../../../test/cosmos-predicate.js';
import { memoryStore } from '../../../test/memory-store.js';
import { CODER_BASE, CODER_CONFIG, PLACES, PLACE_TOKENS, fakeCoder } from '../../../test/visitor-coder-fake.js';
import { createClientIdentity } from '../auth/client-identity.js';
import { jsonOfBytes, streamedBody } from '../http/streamed-body.test-helper.js';
import { VISITOR_START_MAX_BODY_BYTES } from './visitor-start.js';
import {
  CLEANUP_LEASE_MS,
  DOOR_CODES,
  VISITOR_DOC_TTL_SECONDS,
  VISITOR_SESSION_SWITCH,
  VALID_LAB_WORKSPACES,
  createVisitorSessionHandlers,
  createVisitorWorkspace,
  getTemplateByName,
  placeConfig,
  readBrokerConfig,
  readVisitorMaxConcurrent,
  reapExpiredVisitorSessions,
  visitorSessionsEnabled,
} from './visitor-session.js';

const NOW = Date.parse('2026-10-17T12:00:00Z');
const SITE = 'https://hybridcloudworks.com';
const TOKEN = 'turnstile-token-sample';

/** What the sweep reports: sessions saved as expired, retries finished, still waiting, and failures (#1388). */
const tally = (counts = {}) => ({ reaped: 0, finished: 0, pending: 0, failed: 0, ...counts });

/**
 * WHO IS CALLING (#1387). These tests give the handlers the real
 * `createClientIdentity()`, built as production builds it (the origin lock on,
 * a salt), and put their callers on requests the way Cloudflare does: with the
 * origin secret and the caller's address. They used to give the handlers a
 * hand-written identity with a `fromRequest` method the real helper has never
 * had, so the code and its stand-in agreed with each other and every visitor
 * was the same person in production.
 */
const ORIGIN_SECRET = 'test-origin-secret';
const IP_SALT = 'test-ip-salt';
const realIdentity = () =>
  createClientIdentity({ originSecret: ORIGIN_SECRET, ipSalt: IP_SALT, allowUnverifiedOrigin: false });

/** Two different visitors, and the headers of a request that reached the Function through our Cloudflare from each. */
const ALICE = '203.0.113.10';
const BOB = '203.0.113.20';
const fromCaller = (ip, extra = {}) =>
  new Headers({ 'x-hcw-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': ip, ...extra });

/** The key the real helper files a caller's sessions and daily quota under. */
const keyOf = (ip) => realIdentity().anonymousKey({ headers: fromCaller(ip) }).key;
const ALICE_KEY = keyOf(ALICE);
const BOB_KEY = keyOf(BOB);

/** The handlers, built on the real identity helper unless a test says otherwise. */
const makeHandlers = (deps) => createVisitorSessionHandlers({ identity: realIdentity(), ...deps });

/**
 * A store that behaves like Cosmos where it matters here (test/memory-store.js):
 * a replace with a stale ETag is a 412, a create over an existing id a 409, and
 * `replaceDocIfMatch` takes the real function's arguments
 * `(containerName, document, options)` and refuses any other (#1383).
 *
 * This file's own store used to take `(container, id, doc, etag)` and accept
 * any ETag, which is the shape the module was written to and the real function
 * does not have. The module and its fake agreed with each other, so the
 * visitor session's two saves were wrong in production and right in every test.
 */
function cosmosLikeStore(sessions = []) {
  return memoryStore(Object.fromEntries(sessions.map((s) => [`lab_jobs/${s.id}`, s])), {
    // The module's own SQL, run against these documents (#1403, item 8).
    query: runCosmosQuery,
  });
}

/** The store most tests use: Cosmos-like, plus the compare-and-increment the daily cap takes. */
function mockStore(initialDocs = []) {
  const store = cosmosLikeStore(initialDocs);
  store.incrementIf = vi.fn(async (container, id, options) => {
    const existing = store.docs.get(`${container}/${id}`);
    if (!existing) throw Object.assign(new Error('NotFound'), { code: 404 });
    // The two conditions the daily cap sends: `c.count < @limit` to take, `c.count > @floor` to give back.
    const { limit, floor } = options?.conditionValues ?? {};
    const count = existing.count || 0;
    if ((typeof limit === 'number' && count >= limit) || (typeof floor === 'number' && count <= floor)) {
      throw Object.assign(new Error('PreconditionFailed'), { code: 412 });
    }
    existing.count = count + (options?.value ?? 1);
    return existing;
  });
  return store;
}

describe('visitorSessionsEnabled and config helpers', () => {
  it('enables visitor sessions only when switch is exactly "true"', () => {
    expect(visitorSessionsEnabled({ [VISITOR_SESSION_SWITCH]: 'true' })).toBe(true);
    expect(visitorSessionsEnabled({ [VISITOR_SESSION_SWITCH]: 'false' })).toBe(false);
    expect(visitorSessionsEnabled({ [VISITOR_SESSION_SWITCH]: '1' })).toBe(false);
    expect(visitorSessionsEnabled({})).toBe(false);
  });

  it('reads max concurrent sessions, with a default of 2, and never more than the places with a token', () => {
    const both = { CODER_BROKER_TOKEN: PLACE_TOKENS[0], CODER_BROKER_TOKEN_2: PLACE_TOKENS[1] };
    expect(readVisitorMaxConcurrent({ ...both, LABS_VISITOR_MAX_CONCURRENT: '1' })).toBe(1);
    expect(readVisitorMaxConcurrent({ ...both, LABS_VISITOR_MAX_CONCURRENT: '3' })).toBe(2);
    expect(readVisitorMaxConcurrent({ ...both, LABS_VISITOR_MAX_CONCURRENT: '0' })).toBe(2);
    expect(readVisitorMaxConcurrent(both)).toBe(2);
    // One account, one visitor at a time, whatever the setting says.
    expect(readVisitorMaxConcurrent({ CODER_BROKER_TOKEN: PLACE_TOKENS[0], LABS_VISITOR_MAX_CONCURRENT: '5' })).toBe(1);
  });

  it('reads the address and the visitor places, and rejects an address that is not https', () => {
    const tokens = { CODER_BROKER_TOKEN: PLACE_TOKENS[0], CODER_BROKER_TOKEN_2: PLACE_TOKENS[1] };
    expect(readBrokerConfig({ CODER_URL: 'http://insecure.local', ...tokens })).toBeNull();
    expect(readBrokerConfig({ CODER_URL: CODER_BASE })).toBeNull();
    expect(readBrokerConfig({ CODER_URL: CODER_BASE, ...tokens })).toEqual(CODER_CONFIG);
  });

  it('works with the first place alone, and never with the second alone: a slot always names the same account', () => {
    expect(readBrokerConfig({ CODER_URL: CODER_BASE, CODER_BROKER_TOKEN: PLACE_TOKENS[0] }).places).toEqual([PLACES[0]]);
    expect(readBrokerConfig({ CODER_URL: CODER_BASE, CODER_BROKER_TOKEN_2: PLACE_TOKENS[1] })).toBeNull();
  });

  it('gives a slot its own account and token, and nothing for a slot that has none', () => {
    expect(placeConfig(CODER_CONFIG, 1)).toMatchObject({ base: CODER_BASE, ...PLACES[1] });
    for (const slot of [2, -1, 0.5, '0', undefined, null]) expect(placeConfig(CODER_CONFIG, slot), String(slot)).toBeNull();
    expect(placeConfig(null, 0)).toBeNull();
  });

  it.each([
    ['no broker token', {}],
    ['an empty broker token', { CODER_BROKER_TOKEN: '' }],
    ['a broker token that is an unresolved Key Vault reference', { CODER_BROKER_TOKEN: '@Microsoft.KeyVault(SecretUri=https://kv.example/secrets/x)' }],
  ])('does not fall back to the read-only status token: with %s the broker is not configured', (_name, broker) => {
    // The status token holds template:read and workspace:read only. A broker built on it
    // would be refused at every create and delete, and each refused clean-up try is spent.
    expect(
      readBrokerConfig({ CODER_URL: 'https://coder.lab.example.com', CODER_STATUS_TOKEN: 'status-token-value', ...broker })
    ).toBeNull();
  });

  it('uses the broker token, and never the status token, when both are set', () => {
    const config = readBrokerConfig({ CODER_URL: CODER_BASE, CODER_STATUS_TOKEN: 'status-token-value', CODER_BROKER_TOKEN: 'broker-token-value' });
    expect(JSON.stringify(config)).toContain('broker-token-value');
    expect(JSON.stringify(config)).not.toContain('status-token-value');
  });
});

describe('Coder API helpers', () => {
  it('throws error when listing templates fails or template is not found', async () => {
    const fetchFail = vi.fn(async () => ({ ok: false, status: 502 }));
    await expect(
      getTemplateByName(fetchFail, { base: 'https://coder.example.com', token: 'tok' })
    ).rejects.toThrow('Failed to list Coder templates: HTTP 502');

    const fetchEmpty = vi.fn(async () => ({ ok: true, json: async () => [] }));
    await expect(
      getTemplateByName(fetchEmpty, { base: 'https://coder.example.com', token: 'tok' })
    ).rejects.toThrow("Coder template 'hcw-lab' not found");
  });

  it('throws error when organization listing fails or returns empty', async () => {
    const fetchFail = vi.fn(async (url) => {
      if (url.endsWith('/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
      return { ok: false, status: 503 };
    });
    await expect(
      createVisitorWorkspace(fetchFail, { base: 'https://coder.example.com', token: 'tok' }, {
        userId: 'u1',
        workspaceName: 'lab-lzb',
        labId: 'landing-zone-builder-output',
      })
    ).rejects.toThrow('Failed to list Coder organizations: HTTP 503');

    const fetchEmpty = vi.fn(async (url) => {
      if (url.endsWith('/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
      return { ok: true, json: async () => [] };
    });
    await expect(
      createVisitorWorkspace(fetchEmpty, { base: 'https://coder.example.com', token: 'tok' }, {
        userId: 'u1',
        workspaceName: 'lab-lzb',
        labId: 'landing-zone-builder-output',
      })
    ).rejects.toThrow('No default Coder organization found');
  });

  it("throws with the status only, not Coder's text, when workspace creation fails (#1403, item 9)", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith('/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
      if (url.endsWith('/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
      return { ok: false, status: 400, text: async () => 'workspace limit reached' };
    });
    await expect(
      createVisitorWorkspace(fetchImpl, { base: 'https://coder.example.com', token: 'tok' }, {
        userId: 'u1',
        workspaceName: 'lab-lzb',
        labId: 'landing-zone-builder-output',
      })
    ).rejects.toThrow(/^Failed to create visitor workspace: HTTP 400$/);
    // Coder's text is not read at all, so it cannot reach a log line.
    await expect(fetchImpl.mock.results.at(-1).value).resolves.toMatchObject({ status: 400 });
  });

  it('creates the workspace for the place’s account and returns the editor’s address', async () => {
    const fetchImpl = fakeCoder();
    const res = await createVisitorWorkspace(fetchImpl, placeConfig(CODER_CONFIG, 1), {
      userId: coderId('u-1'),
      workspaceName: 'lab-lzb',
      labId: 'landing-zone-builder-output',
    });
    expect(res.workspace.id).toBe(coderId('ws-1'));
    expect(res.accessUrl).toBe(
      'https://code-server--lab-lzb--hcw-visitor-2.coder.lab.hybridcloudworks.com/?folder=/tmp/home/lab'
    );
    expect(fetchImpl.calls().at(-1)).toBe(`POST /api/v2/organizations/org-1/members/${coderId('u-1')}/workspaces`);
  });

  it.each([
    ['another account’s workspace', { id: coderId('ws-1'), owner_name: 'someone-else' }],
    ['no id', { owner_name: 'hcw-visitor-1' }],
  ])('does not go on with an answer that is %s: the visitor’s key is limited to that id', async (_name, create) => {
    await expect(
      createVisitorWorkspace(fakeCoder({ script: { create: [create] } }), placeConfig(CODER_CONFIG, 0), {
        userId: coderId('u-1'),
        workspaceName: 'lab-lzb',
        labId: 'landing-zone-builder-output',
      })
    ).rejects.toThrow('not the visitor account’s');
  });

  describe('the lab the visitor chose reaches Coder (LAB-09)', () => {
    /** A Coder that makes any workspace, and the body of the request that asked for it. */
    const askFor = async (visitor) => {
      const fetchImpl = vi.fn(async (url) => {
        if (url.endsWith('/templates')) return { ok: true, json: async () => [{ id: 'tmpl-1', name: 'hcw-lab' }] };
        if (url.endsWith('/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        return { ok: true, json: async () => ({ id: coderId('ws-1'), owner_name: 'hcw-visitor-1' }) };
      });
      await createVisitorWorkspace(fetchImpl, CODER_STAND_IN, {
        userId: coderId('u-1'),
        ...visitor,
      });
      const [url, init] = fetchImpl.mock.calls.at(-1);
      expect(url).toMatch(/\/members\/[^/]+\/workspaces$/);
      return JSON.parse(init.body);
    };
    const CODER_STAND_IN = { base: 'https://coder.example.com', token: 'tok', account: 'hcw-visitor-1' };

    it.each(Object.entries(VALID_LAB_WORKSPACES))('sends %s as the template’s lab parameter', async (labId, workspaceName) => {
      expect(await askFor({ workspaceName, labId })).toEqual({
        template_id: 'tmpl-1',
        name: workspaceName,
        autostart: true,
        rich_parameter_values: [{ name: 'lab', value: labId }],
      });
    });

    it.each([[undefined], [null]])('sends no parameter when no lab was chosen (%s), so the template’s default stays', async (labId) => {
      expect(await askFor({ workspaceName: 'lab-tfv', labId })).not.toHaveProperty('rich_parameter_values');
    });

    it.each([['not-a-lab'], [''], ['constructor'], ['lab-lzb'], [7], [{}]])(
      'refuses a lab that is not on the list (%j) before it asks Coder for anything',
      async (labId) => {
        const fetchImpl = vi.fn();
        await expect(
          createVisitorWorkspace(fetchImpl, CODER_STAND_IN, {
            userId: coderId('u-1'),
            workspaceName: 'lab-lzb',
            labId,
          })
        ).rejects.toThrow(/^Unknown lab for a visitor workspace$/);
        expect(fetchImpl).not.toHaveBeenCalled();
      }
    );
  });
});

describe('createVisitorSessionHandlers: getStatus', () => {
  const env = {
    [VISITOR_SESSION_SWITCH]: 'true',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    CODER_URL: 'https://coder.lab.hybridcloudworks.com',
    CODER_BROKER_TOKEN: 'broker-token',
    CODER_BROKER_TOKEN_2: 'broker-token-2',
  };

  it('reports closed when switch is off', async () => {
    const prev = process.env;
    process.env = { ...env, [VISITOR_SESSION_SWITCH]: 'false' };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    const body = JSON.parse(res.body);
    expect(body.open).toBe(false);
    expect(body.code).toBe(DOOR_CODES.closed);
    process.env = prev;
  });

  it('reports turnstile_unconfigured when secret missing', async () => {
    const prev = process.env;
    process.env = { ...env, TURNSTILE_SECRET_KEY: '' };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    const body = JSON.parse(res.body);
    expect(body.open).toBe(false);
    expect(body.code).toBe(DOOR_CODES.turnstile_unconfigured);
    process.env = prev;
  });

  it('reports open when available', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({
      store: mockStore(),
      clock: () => NOW,
    });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    const body = JSON.parse(res.body);
    expect(body.open).toBe(true);
    expect(body.bounds.maxConcurrent).toBe(2);
    expect(body.bounds.activeCount).toBe(0);
    process.env = prev;
  });

  it('reports active session when client already holds one', async () => {
    const prev = process.env;
    process.env = { ...env };
    const activeDoc = {
      id: 'sess-1',
      type: 'visitor-session',
      status: 'active',
      clientHash: ALICE_KEY,
      labId: 'landing-zone-builder-output',
      accessUrl: 'https://code-server--lab-lzb--v-test.coder.lab.hybridcloudworks.com/?folder=/tmp/home/lab',
      expiresAt: new Date(NOW + 3000000).toISOString(),
    };
    const store = mockStore([activeDoc]);
    const handlers = makeHandlers({ store, clock: () => NOW });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    const body = JSON.parse(res.body);
    expect(body.open).toBe(true);
    expect(body.code).toBe(DOOR_CODES.active_session_exists);
    expect(body.session.id).toBe('sess-1');
    process.env = prev;
  });

  it('reports capacity full when live sessions equal max concurrent', async () => {
    const prev = process.env;
    process.env = { ...env };
    const doc1 = {
      id: 'sess-1',
      type: 'visitor-session',
      status: 'active',
      clientHash: 'client-1',
      expiresAt: new Date(NOW + 3000000).toISOString(),
    };
    const doc2 = {
      id: 'sess-2',
      type: 'visitor-session',
      status: 'active',
      clientHash: 'client-2',
      expiresAt: new Date(NOW + 3000000).toISOString(),
    };
    const store = mockStore([doc1, doc2]);
    const handlers = makeHandlers({ store, clock: () => NOW });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    const body = JSON.parse(res.body);
    expect(body.open).toBe(false);
    expect(body.code).toBe(DOOR_CODES.capacity_full);
    process.env = prev;
  });

  it('reports unconfigured when broker config is missing', async () => {
    const prev = process.env;
    process.env = { ...env, CODER_URL: '' };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    const body = JSON.parse(res.body);
    expect(body.open).toBe(false);
    expect(body.code).toBe(DOOR_CODES.unconfigured);
    process.env = prev;
  });

  it('reports coder_unavailable 503 when queryDocs fails', async () => {
    const prev = process.env;
    process.env = { ...env };
    const failingStore = {
      queryDocs: vi.fn(async () => {
        throw new Error('cosmos query failure');
      }),
    };
    const handlers = makeHandlers({ store: failingStore });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    expect(res.status).toBe(503);
    const body = JSON.parse(res.body);
    expect(body.code).toBe(DOOR_CODES.coder_unavailable);
    process.env = prev;
  });

  it('proactively triggers reap when expired sessions are found during getStatus', async () => {
    const prev = process.env;
    process.env = { ...env };
    const expiredDoc = {
      id: 'sess-reap-check',
      type: 'visitor-session',
      status: 'active',
      expiresAt: new Date(NOW - 5000).toISOString(),
    };
    const store = mockStore([expiredDoc]);
    const fetchImpl = acceptingCoder();
    const handlers = makeHandlers({
      store,
      fetchImpl,
      clock: () => NOW,
    });
    const res = await handlers.getStatus({ headers: fromCaller(ALICE) });
    expect(res.status).toBe(200);
    // The reap runs behind the answer; it must end with the record saved (#1383).
    await vi.waitFor(() => expect(store.get('lab_jobs', 'sess-reap-check').status).toBe('expired'));
    process.env = prev;
  });
});

describe('createVisitorSessionHandlers: startSession', () => {
  const env = {
    [VISITOR_SESSION_SWITCH]: 'true',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    CODER_URL: 'https://coder.lab.hybridcloudworks.com',
    CODER_BROKER_TOKEN: 'broker-token',
    CODER_BROKER_TOKEN_2: 'broker-token-2',
  };

  it('refuses non-site origins', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const req = {
      headers: fromCaller(ALICE, { origin: 'https://evil.com' }),
    };
    const res = await handlers.startSession(req);
    expect(res.status).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('ORIGIN_NOT_ALLOWED');
    process.env = prev;
  });

  it('refuses a start request over the size limit with 413, after the origin check and before any other check or write', async () => {
    const prev = process.env;
    process.env = { ...env };
    const store = mockStore();
    const fetchImpl = vi.fn();
    const handlers = makeHandlers({ store, fetchImpl });
    const stream = streamedBody(
      jsonOfBytes(VISITOR_START_MAX_BODY_BYTES * 8, { labId: 'landing-zone-builder-output', turnstileToken: TOKEN })
    );
    const res = await handlers.startSession({ headers: fromCaller(ALICE, { origin: SITE }), body: stream.body });
    expect(res.status).toBe(413);
    expect(JSON.parse(res.body)).toMatchObject({ ok: false, error: 'The request is too large.' });
    expect(stream.cancelled()).toBe(true);
    expect(stream.taken()).toBeLessThanOrEqual(VISITOR_START_MAX_BODY_BYTES + 1024);
    // No human-verification call, no Coder call, and nothing stored.
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.docs.size).toBe(0);
    process.env = prev;
  });

  it('refuses a non-site origin without reading the body, however large it is', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const stream = streamedBody(jsonOfBytes(VISITOR_START_MAX_BODY_BYTES * 8));
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: 'https://evil.com' }),
      body: stream.body,
    });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).code).toBe('ORIGIN_NOT_ALLOWED');
    expect(stream.taken()).toBe(0);
    process.env = prev;
  });

  it('reads an ordinary start request that arrives as a stream', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const stream = streamedBody(JSON.stringify({ labId: 'unknown-lab', turnstileToken: TOKEN }));
    const res = await handlers.startSession({ headers: fromCaller(ALICE, { origin: SITE }), body: stream.body });
    // Read and parsed: it is the lab id that is refused, not the body.
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.invalid_lab);
    process.env = prev;
  });

  it('answers a body that is not JSON as before', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const stream = streamedBody('{not json');
    const res = await handlers.startSession({ headers: fromCaller(ALICE, { origin: SITE }), body: stream.body });
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ ok: false, error: 'Malformed JSON body' });
    process.env = prev;
  });

  it('refuses invalid lab ID', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const req = {
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'unknown-lab', turnstileToken: TOKEN }),
    };
    const res = await handlers.startSession(req);
    expect(res.status).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe(DOOR_CODES.invalid_lab);
    process.env = prev;
  });

  it('refuses missing Turnstile token', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const req = {
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output' }),
    };
    const res = await handlers.startSession(req);
    expect(res.status).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('TURNSTILE_REQUIRED');
    process.env = prev;
  });

  it('successfully creates visitor session on happy path', async () => {
    const prev = process.env;
    process.env = { ...env };
    const store = mockStore();
    const fetchImpl = fakeCoder();
    const handlers = makeHandlers({
      store,
      fetchImpl,
      clock: () => NOW,
    });
    const req = {
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({
        labId: 'landing-zone-builder-output',
        turnstileToken: TOKEN,
      }),
    };
    const res = await handlers.startSession(req);
    expect(res.status).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.ok).toBe(true);
    expect(body.sessionId).toBeDefined();
    expect(body.accessUrl).toContain('lab-lzb');
    const create = fetchImpl.mock.calls.find(([url]) => String(url).endsWith('/workspaces'));
    expect(JSON.parse(create[1].body).rich_parameter_values).toEqual([{ name: 'lab', value: 'landing-zone-builder-output' }]);

    const saved = await store.readDoc('lab_jobs', body.sessionId);
    expect(saved).not.toBeNull();
    expect(saved.type).toBe('visitor-session');
    expect(saved.status).toBe('active');
    expect(saved.ttl).toBe(VISITOR_DOC_TTL_SECONDS);
    process.env = prev;
  });

  it('fails 503 when visitor sessions switch is off', async () => {
    const prev = process.env;
    process.env = { ...env, [VISITOR_SESSION_SWITCH]: 'false' };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.startSession({ headers: fromCaller(ALICE, { origin: SITE }) });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.closed);
    process.env = prev;
  });

  it('fails 503 when Turnstile is unconfigured', async () => {
    const prev = process.env;
    process.env = { ...env, TURNSTILE_SECRET_KEY: '' };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.startSession({ headers: fromCaller(ALICE, { origin: SITE }) });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.turnstile_unconfigured);
    process.env = prev;
  });

  it('fails 503 when broker config is unconfigured', async () => {
    const prev = process.env;
    process.env = { ...env, CODER_URL: '' };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.startSession({ headers: fromCaller(ALICE, { origin: SITE }) });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.unconfigured);
    process.env = prev;
  });

  it('rejects malformed json body with 400', async () => {
    const prev = process.env;
    process.env = { ...env };
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => {
        throw new Error('invalid json');
      },
    });
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toBe('Malformed JSON body');
    process.env = prev;
  });

  it('rejects failed Turnstile verification with 403 or 503', async () => {
    const prev = process.env;
    process.env = { ...env };
    const failFetch = vi.fn(async (url) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return {
          ok: true,
          json: async () => ({
            success: false,
            'error-codes': ['invalid-input-response'],
          }),
        };
      }
      return { ok: true };
    });
    const handlers = makeHandlers({ store: mockStore(), fetchImpl: failFetch });
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: 'bad-token' }),
    });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).code).toBe('TURNSTILE_FAILED');
    process.env = prev;
  });

  it('enforces client daily rate limit with 429', async () => {
    const prev = process.env;
    process.env = { ...env };
    const store = mockStore();
    await store.createDoc('submission_quota', {
      id: `visitor-quota:${ALICE_KEY}:2026-10-17`,
      kind: 'visitor_session_daily',
      count: 2,
    });
    const fetchImpl = fakeCoder();
    const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
    });
    expect(res.status).toBe(429);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.client_rate_limited);
    process.env = prev;
  });

  it('returns existing active session with 200 without creating new one', async () => {
    const prev = process.env;
    process.env = { ...env };
    const existingSession = {
      id: 'sess-already-active',
      type: 'visitor-session',
      status: 'active',
      clientHash: ALICE_KEY,
      labId: 'landing-zone-builder-output',
      accessUrl: 'https://code-server--lab-lzb--v-existing.coder.lab.hybridcloudworks.com',
      expiresAt: new Date(NOW + 100000).toISOString(),
    };
    const store = mockStore([existingSession]);
    const fetchImpl = fakeCoder();
    const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).sessionId).toBe('sess-already-active');
    process.env = prev;
  });

  it('enforces global max concurrency with 503 capacity full', async () => {
    const prev = process.env;
    process.env = { ...env, LABS_VISITOR_MAX_CONCURRENT: '1' };
    const otherSession = {
      id: 'sess-peer',
      type: 'visitor-session',
      status: 'active',
      clientHash: 'peer-hash',
      labId: 'landing-zone-builder-output',
      expiresAt: new Date(NOW + 100000).toISOString(),
    };
    const store = mockStore([otherSession]);
    const fetchImpl = fakeCoder();
    const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
    });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.capacity_full);
    process.env = prev;
  });

  it('handles Coder provisioning failure with 502', async () => {
    const prev = process.env;
    process.env = { ...env };
    const fetchImpl = fakeCoder({ script: { me: [502] } });
    const handlers = makeHandlers({ store: mockStore(), fetchImpl, clock: () => NOW });
    const context = { error: vi.fn() };
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
    }, context);
    expect(res.status).toBe(502);
    expect(JSON.parse(res.body).code).toBe(DOOR_CODES.coder_unavailable);
    expect(context.error).toHaveBeenCalled();
    process.env = prev;
  });

  it('reaps expired sessions during startSession', async () => {
    const prev = process.env;
    process.env = { ...env };
    const expiredDoc = {
      id: 'sess-exp-start',
      type: 'visitor-session',
      status: 'active',
      clientHash: 'client-expired',
      expiresAt: new Date(NOW - 5000).toISOString(),
    };
    const store = mockStore([expiredDoc]);
    const fetchImpl = fakeCoder();
    const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
    const res = await handlers.startSession({
      headers: fromCaller(ALICE, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
    });
    expect(res.status).toBe(201);
    expect(store.get('lab_jobs', 'sess-exp-start')).toMatchObject({
      status: 'expired',
      endedAt: new Date(NOW).toISOString(),
    });
    process.env = prev;
  });

  it('starts the session anyway, and warns without content, when an expired session cannot be saved', async () => {
    const prev = process.env;
    process.env = { ...env };
    const store = mockStore([
      {
        id: 'sess-exp-fail',
        type: 'visitor-session',
        status: 'active',
        clientHash: 'client-expired',
        expiresAt: new Date(NOW - 5000).toISOString(),
      },
    ]);
    store.fail('lab_jobs', 'sess-exp-fail', 'replaceDocIfMatch', Object.assign(new Error('cosmos is down'), { code: 503 }));
    const fetchImpl = fakeCoder();
    const context = { warn: vi.fn(), error: vi.fn() };
    const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
    const res = await handlers.startSession(
      {
        headers: fromCaller(ALICE, { origin: SITE }),
        json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
      },
      context
    );
    expect(res.status).toBe(201);
    expect(context.warn).toHaveBeenCalledTimes(1);
    expect(context.warn.mock.calls[0][0]).not.toMatch(/sess-exp-fail|cosmos is down/);
    process.env = prev;
  });
});

describe('createVisitorSessionHandlers: stopSession and reaper', () => {
  const env = {
    [VISITOR_SESSION_SWITCH]: 'true',
    CODER_URL: 'https://coder.lab.hybridcloudworks.com',
    CODER_BROKER_TOKEN: 'broker-token',
    CODER_BROKER_TOKEN_2: 'broker-token-2',
  };

  it('stops session and cleans up resources', async () => {
    const prev = process.env;
    process.env = { ...env };
    const doc = {
      id: 'sess-stop',
      type: 'visitor-session',
      status: 'active',
      clientHash: ALICE_KEY,
      slot: 0,
      keyId: coderKeyId('stop'),
      workspaceId: coderId('ws-stop'),
      expiresAt: new Date(NOW + 3600000).toISOString(),
    };
    const store = mockStore([doc]);
    const fetchImpl = acceptingCoder();
    const handlers = makeHandlers({
      store,
      fetchImpl,
      clock: () => NOW,
    });
    const req = {
      url: 'https://api.hybridcloudworks.com/api/public/labs/visitor-session?sessionId=sess-stop',
      headers: fromCaller(ALICE),
    };
    const res = await handlers.stopSession(req);
    expect(res.status).toBe(200);
    const updated = await store.readDoc('lab_jobs', 'sess-stop');
    expect(updated.status).toBe('ended');
    process.env = prev;
  });

  it('refuses stopSession when sessionId parameter is missing', async () => {
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.stopSession({ url: 'https://site.com/api/visitor-session' });
    expect(res.status).toBe(400);
  });

  it('returns 404 when stopping non-existent session', async () => {
    const handlers = makeHandlers({ store: mockStore() });
    const res = await handlers.stopSession({
      url: 'https://site.com/api/visitor-session?sessionId=nonexistent',
      headers: fromCaller(ALICE),
    });
    expect(res.status).toBe(404);
  });

  it('uses upsertDoc when replaceDocIfMatch is not available on stopSession', async () => {
    const doc = {
      id: 'sess-up',
      type: 'visitor-session',
      status: 'active',
      clientHash: ALICE_KEY,
      expiresAt: new Date(NOW + 1000).toISOString(),
    };
    const upsertStore = {
      readDoc: vi.fn(async () => doc),
      upsertDoc: vi.fn(async () => ({})),
    };
    const handlers = makeHandlers({ store: upsertStore, clock: () => NOW });
    const res = await handlers.stopSession({
      url: 'https://site.com/api/visitor-session?sessionId=sess-up',
      headers: fromCaller(ALICE),
    });
    expect(res.status).toBe(200);
    expect(upsertStore.upsertDoc).toHaveBeenCalled();
  });

  it('reaps expired sessions', async () => {
    const expiredDoc = {
      id: 'sess-expired',
      type: 'visitor-session',
      status: 'active',
      slot: 0,
      keyId: coderKeyId('exp'),
      workspaceId: coderId('ws-exp'),
      expiresAt: new Date(NOW - 1000).toISOString(),
    };
    const store = mockStore([expiredDoc]);
    const fetchImpl = acceptingCoder();
    const result = await reapExpiredVisitorSessions(
      store,
      fetchImpl,
      CODER_CONFIG,
      { nowIso: new Date(NOW).toISOString() }
    );
    expect(result.reaped).toBe(1);
    const updated = await store.readDoc('lab_jobs', 'sess-expired');
    expect(updated.status).toBe('expired');
  });

  it('handles reaper errors gracefully when store is missing or query throws', async () => {
    expect(await reapExpiredVisitorSessions(null, vi.fn(), null)).toEqual(tally());
    const brokenStore = {
      queryDocs: vi.fn(async () => {
        throw new Error('db failure');
      }),
    };
    expect(await reapExpiredVisitorSessions(brokenStore, vi.fn(), null)).toEqual(tally());
  });

  it('reaps using upsertDoc when replaceDocIfMatch is omitted', async () => {
    const exp = {
      id: 'sess-upsert-reap',
      type: 'visitor-session',
      status: 'active',
      expiresAt: new Date(NOW - 10000).toISOString(),
    };
    const upsertStore = {
      queryDocs: vi.fn(async (container, sql, parameters) =>
        parameters.find((p) => p.name === '@status')?.value === 'active' ? [exp] : []
      ),
      upsertDoc: vi.fn(async () => ({})),
    };
    const res = await reapExpiredVisitorSessions(upsertStore, vi.fn(), null, {
      nowIso: new Date(NOW).toISOString(),
    });
    expect(res.reaped).toBe(1);
    expect(upsertStore.upsertDoc).toHaveBeenCalled();
  });
});

/**
 * The saves of a stop and of a reap, checked against the store above (#1383):
 * what is in the record afterwards, which arguments the store was sent, and
 * what happens when another writer gets there first.
 */

const activeSession = (id, overrides = {}) => ({
  id,
  type: 'visitor-session',
  status: 'active',
  clientHash: ALICE_KEY,
  labId: 'landing-zone-builder-output',
  slot: 0,
  keyId: coderKeyId(id),
  workspaceId: coderId(`ws-${id}`),
  expiresAt: new Date(NOW + 30 * 60 * 1000).toISOString(),
  ttl: 7200,
  ...overrides,
});

const expiredSession = (id) => activeSession(id, { expiresAt: new Date(NOW - 60 * 1000).toISOString() });

const stopRequest = (id, ip = ALICE) => ({
  url: `https://api.hybridcloudworks.com/api/public/labs/visitor-session?sessionId=${id}`,
  headers: fromCaller(ip),
});

const precondition = () => Object.assign(new Error('precondition'), { code: 412 });

/** A Coder that deletes every key and has already deleted every workspace, so one try finishes a clean-up. */
function acceptingCoder() {
  return fakeCoder({ script: { keyDelete: [204], workspaceRead: [410] } });
}

/** The two calls of such a clean-up, in the order they must come: the key first. */
const cleanUpCalls = (id) => [`DELETE /api/v2/users/me/keys/${coderKeyId(id)}`, `GET /api/v2/workspaces/${coderId(`ws-${id}`)}`];

/** The calls a fetch mock was sent, as "METHOD path" strings. */
const coderCalls = (fetchImpl) =>
  fetchImpl.mock.calls.map(([url, init]) => `${init?.method} ${new URL(url).pathname}`);

/**
 * A Coder that lets another request change the session record while it answers
 * the last call of a clean-up, as a second request or the reaper does in the
 * gap between a stop's read and its write.
 */
function coderThatLetsAnotherWriterIn(store, id, change) {
  return fakeCoder({
    script: { keyDelete: [204], workspaceRead: [410] },
    onCall: async (step) => {
      if (step !== 'workspaceRead') return;
      const current = await store.readDoc('lab_jobs', id);
      await store.replaceDocIfMatch('lab_jobs', { ...current, ...change }, { partitionKey: id });
    },
  });
}

describe('visitor sessions against a store that behaves like Cosmos (#1383)', () => {
  const CODER = CODER_CONFIG;

  beforeEach(() => {
    vi.stubEnv(VISITOR_SESSION_SWITCH, 'true');
    vi.stubEnv('CODER_URL', CODER.base);
    vi.stubEnv('CODER_BROKER_TOKEN', PLACE_TOKENS[0]);
    vi.stubEnv('CODER_BROKER_TOKEN_2', PLACE_TOKENS[1]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('stopSession', () => {
    it('answers success, deletes the key and then the workspace, and saves the record as ended', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = acceptingCoder();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true, status: 'ended', cleanup: 'done' });
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({
        status: 'ended',
        endedAt: new Date(NOW).toISOString(),
        keyId: coderKeyId('sess-1'),
        keyGone: true,
        keyConfirmedBy: 'ok',
        workspaceId: coderId('ws-sess-1'),
        workspaceGone: true,
        workspaceConfirmedBy: 'deleted',
        ttl: 7200,
      });
      expect(coderCalls(fetchImpl)).toEqual(cleanUpCalls('sess-1'));
    });

    it('saves the whole document with the version it read, as replaceDocIfMatch(container, document, options)', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const readWith = store.get('lab_jobs', 'sess-1')._etag;
      const handlers = makeHandlers({ store, fetchImpl: acceptingCoder(), clock: () => NOW });

      await handlers.stopSession(stopRequest('sess-1'));

      // Two writes: the claim, under the version the stop read, then the save, under the claim's.
      expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(2);
      const [claim, save] = store.replaceDocIfMatch.mock.calls;
      expect(claim[0]).toBe('lab_jobs');
      expect(claim[1]).toMatchObject({ id: 'sess-1', status: 'ending', _etag: readWith });
      expect(claim[2]).toEqual({ partitionKey: 'sess-1' });
      const claimedWith = (await store.replaceDocIfMatch.mock.results[0].value)._etag;
      expect(claimedWith).not.toBe(readWith);
      expect(save[0]).toBe('lab_jobs');
      expect(save[1]).toMatchObject({ id: 'sess-1', status: 'ended', _etag: claimedWith });
      expect(save[2]).toEqual({ partitionKey: 'sess-1' });
    });

    it('answers success again, without calling Coder, when the session is already over', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = acceptingCoder();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      await handlers.stopSession(stopRequest('sess-1'));
      fetchImpl.mockClear();

      const again = await handlers.stopSession(stopRequest('sess-1'));

      expect(again.status).toBe(200);
      expect(JSON.parse(again.body)).toEqual({ ok: true, status: 'ended', cleanup: 'done' });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'sess-1').status).toBe('ended');
    });

    it('answers success and leaves "expired" alone when the reaper expired it between the read and the write', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const reapedAt = new Date(NOW - 1000).toISOString();
      const fetchImpl = coderThatLetsAnotherWriterIn(store, 'sess-1', { status: 'expired', endedAt: reapedAt });
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true, status: 'ended', cleanup: 'done' });
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'expired', endedAt: reapedAt });
    });

    it('claims again on the new version when something else changed the record but left it active', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      // Another writer changes the record in the gap between the stop's read and its claim.
      const read = store.readDoc.getMockImplementation();
      store.readDoc.mockImplementationOnce(async (container, id) => {
        const seen = await read(container, id);
        await store.replaceDocIfMatch(container, { ...seen, note: 'written by someone else' }, { partitionKey: id });
        return seen;
      });
      const handlers = makeHandlers({ store, fetchImpl: acceptingCoder(), clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      expect(res.status).toBe(200);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'ended', note: 'written by someone else' });
      // The other writer, the lost claim, the claim on the new version, the save.
      expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(4);
    });

    it('leaves the record to be retried, and answers success, when it changes while Coder is being called', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = coderThatLetsAnotherWriterIn(store, 'sess-1', { note: 'written by someone else' });
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      // The save under the claim's version was refused, so the claim stands: `ending`, with a lease.
      expect(res.status).toBe(200);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({
        status: 'ending',
        note: 'written by someone else',
        retryAt: new Date(NOW + CLEANUP_LEASE_MS).toISOString(),
      });
    });

    it('answers 409 and leaves the record active when it keeps changing underneath the stop', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      store.fail('lab_jobs', 'sess-1', 'replaceDocIfMatch', precondition(), 3);
      const handlers = makeHandlers({ store, fetchImpl: acceptingCoder(), clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      expect(res.status).toBe(409);
      expect(JSON.parse(res.body)).toMatchObject({ ok: false });
      expect(store.get('lab_jobs', 'sess-1').status).toBe('active');
    });

    it('lets a store failure that is not a lost race reach the caller', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      store.fail('lab_jobs', 'sess-1', 'replaceDocIfMatch', Object.assign(new Error('cosmos is down'), { code: 503 }));
      const handlers = makeHandlers({ store, fetchImpl: acceptingCoder(), clock: () => NOW });

      await expect(handlers.stopSession(stopRequest('sess-1'))).rejects.toThrow('cosmos is down');
      expect(store.get('lab_jobs', 'sess-1').status).toBe('active');
    });

    it('answers success to two stop requests made at the same moment, and ends the session once', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = acceptingCoder();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const [first, second] = await Promise.all([
        handlers.stopSession(stopRequest('sess-1')),
        handlers.stopSession(stopRequest('sess-1')),
      ]);

      expect([first.status, second.status]).toEqual([200, 200]);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'ended', endedAt: new Date(NOW).toISOString() });
      // Both really tried to claim it, so one really lost the race; the winner then saved it.
      expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(3);
      // One set of Coder calls, not two (#1388).
      expect(coderCalls(fetchImpl)).toEqual(cleanUpCalls('sess-1'));
    });

    it('answers success when the record has aged out (its ttl) between the read and the write', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      // Real Cosmos answers a replace of a missing document with 404 (the test store says 412).
      store.fail('lab_jobs', 'sess-1', 'replaceDocIfMatch', Object.assign(new Error('NotFound'), { code: 404 }));
      const fetchImpl = fakeCoder({
        script: { keyDelete: [204], workspaceRead: [410] },
        onCall: (step) => step === 'workspaceRead' && store.docs.delete('lab_jobs/sess-1'),
      });
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true, status: 'ended', cleanup: 'pending' });
    });

    it('answers success but does not save the session as ended, and warns without content, when Coder does not accept the clean-up', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = vi.fn(async () => ({ ok: false, status: 500 }));
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'), context);

      expect(res.status).toBe(200);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1 });
      expect(context.warn).toHaveBeenCalledTimes(1);
      expect(context.warn.mock.calls[0][0]).not.toMatch(/sess-1|ws-sess-1/);
    });

    it('does not claim to have ended a session when the store cannot save one', async () => {
      const doc = activeSession('sess-1');
      const store = { readDoc: vi.fn(async () => doc) };
      const handlers = makeHandlers({ store, fetchImpl: acceptingCoder(), clock: () => NOW });

      await expect(handlers.stopSession(stopRequest('sess-1'))).rejects.toThrow(TypeError);
    });

    it('still answers 404 for an id that is not a visitor session', async () => {
      const store = cosmosLikeStore([activeSession('job-1', { type: 'terraform-validate' })]);
      const handlers = makeHandlers({ store, fetchImpl: acceptingCoder(), clock: () => NOW });

      expect((await handlers.stopSession(stopRequest('job-1'))).status).toBe(404);
      expect(store.get('lab_jobs', 'job-1').status).toBe('active');
    });
  });

  describe('reapExpiredVisitorSessions', () => {
    const nowIso = new Date(NOW).toISOString();

    it('saves each expired session as expired, deletes its Coder resources, and leaves live ones alone', async () => {
      const store = cosmosLikeStore([expiredSession('old-1'), expiredSession('old-2'), activeSession('live-1')]);
      const fetchImpl = acceptingCoder();

      const result = await reapExpiredVisitorSessions(store, fetchImpl, CODER, { nowIso });

      expect(result).toEqual(tally({ reaped: 2 }));
      expect(store.get('lab_jobs', 'old-1')).toMatchObject({ status: 'expired', endedAt: nowIso });
      expect(store.get('lab_jobs', 'old-2')).toMatchObject({ status: 'expired', endedAt: nowIso });
      expect(store.get('lab_jobs', 'live-1').status).toBe('active');
      expect(coderCalls(fetchImpl)).toEqual([...cleanUpCalls('old-1'), ...cleanUpCalls('old-2')]);
    });

    it('saves the whole document with the version it read, as replaceDocIfMatch(container, document, options)', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const readWith = store.get('lab_jobs', 'old-1')._etag;

      await reapExpiredVisitorSessions(store, acceptingCoder(), CODER, { nowIso });

      const [claim, save] = store.replaceDocIfMatch.mock.calls;
      expect(claim[0]).toBe('lab_jobs');
      expect(claim[1]).toMatchObject({ id: 'old-1', status: 'ending', endStatus: 'expired', _etag: readWith });
      expect(claim[2]).toEqual({ partitionKey: 'old-1' });
      const claimedWith = (await store.replaceDocIfMatch.mock.results[0].value)._etag;
      expect(save[1]).toMatchObject({ id: 'old-1', status: 'expired', _etag: claimedWith });
      expect(save[2]).toEqual({ partitionKey: 'old-1' });
    });

    it('counts a session once when two reapers meet it at the same moment', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const fetchImpl = acceptingCoder();

      const [first, second] = await Promise.all([
        reapExpiredVisitorSessions(store, fetchImpl, CODER, { nowIso }),
        reapExpiredVisitorSessions(store, fetchImpl, CODER, { nowIso }),
      ]);

      expect(first.reaped + second.reaped).toBe(1);
      expect(first.failed + second.failed).toBe(0);
      expect(store.get('lab_jobs', 'old-1')).toMatchObject({ status: 'expired', endedAt: nowIso });
      // Both really tried to claim it, so one really lost the race; the winner then saved it.
      expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(3);
      // One set of Coder calls, not two (#1388).
      expect(coderCalls(fetchImpl)).toEqual(cleanUpCalls('old-1'));
    });

    it('does not count a session that a stop ended first, and leaves "ended" alone', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const endedAt = new Date(NOW - 5000).toISOString();
      const fetchImpl = coderThatLetsAnotherWriterIn(store, 'old-1', { status: 'ended', endedAt });

      const result = await reapExpiredVisitorSessions(store, fetchImpl, CODER, { nowIso });

      expect(result).toEqual(tally());
      expect(store.get('lab_jobs', 'old-1')).toMatchObject({ status: 'ended', endedAt });
    });

    it('counts and logs a session that keeps changing underneath the reaper, and saves nothing', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      store.fail('lab_jobs', 'old-1', 'replaceDocIfMatch', precondition(), 3);
      const log = vi.fn();

      const result = await reapExpiredVisitorSessions(store, acceptingCoder(), CODER, { nowIso, log });

      expect(result).toEqual(tally({ failed: 1 }));
      expect(store.get('lab_jobs', 'old-1').status).toBe('active');
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).not.toContain('old-1');
    });

    it('counts and logs a store failure that is not a lost race, then carries on with the next session', async () => {
      const store = cosmosLikeStore([expiredSession('old-1'), expiredSession('old-2')]);
      store.fail('lab_jobs', 'old-1', 'replaceDocIfMatch', Object.assign(new Error('cosmos is down'), { code: 503 }));
      const log = vi.fn();

      const result = await reapExpiredVisitorSessions(store, acceptingCoder(), CODER, { nowIso, log });

      expect(result).toEqual(tally({ reaped: 1, failed: 1 }));
      expect(store.get('lab_jobs', 'old-1').status).toBe('active');
      expect(store.get('lab_jobs', 'old-2').status).toBe('expired');
      expect(log).toHaveBeenCalledTimes(1);
      // Content-free: neither the session id nor the error text is in the line.
      expect(log.mock.calls[0][0]).not.toMatch(/old-1|cosmos is down/);
    });

    it('keeps the session to retry, and logs without content, when Coder does not accept the clean-up', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const log = vi.fn();

      const result = await reapExpiredVisitorSessions(store, vi.fn(async () => ({ ok: false, status: 500 })), CODER, {
        nowIso,
        log,
      });

      expect(result).toEqual(tally({ pending: 1 }));
      expect(store.get('lab_jobs', 'old-1')).toMatchObject({ status: 'cleanup_pending', endStatus: 'expired' });
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).not.toMatch(/old-1|ws-old-1/);
    });

    it('logs that the sweep could not run, by kind only, when the expired sessions cannot be listed', async () => {
      const store = {
        queryDocs: vi.fn(async () => {
          throw Object.assign(new Error('the account key is abc123'), { code: 503 });
        }),
      };
      const log = vi.fn();

      expect(await reapExpiredVisitorSessions(store, vi.fn(), CODER, { nowIso, log })).toEqual(tally());
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).toContain('503');
      expect(log.mock.calls[0][0]).not.toContain('abc123');
    });

    it('logs only a code-like kind: an error whose "code" is free text is reported as a plain error', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      store.fail('lab_jobs', 'old-1', 'replaceDocIfMatch', Object.assign(new Error('x'), { code: 'the key is abc123 !' }));
      const log = vi.fn();

      await reapExpiredVisitorSessions(store, acceptingCoder(), CODER, { nowIso, log });

      expect(log.mock.calls[0][0]).toMatch(/\(error\)/);
      expect(log.mock.calls[0][0]).not.toContain('abc123');
    });

    it('counts a failure, and saves nothing, when the store has no way to save a session', async () => {
      const store = {
        queryDocs: vi.fn(async (container, sql, parameters) =>
          parameters.find((p) => p.name === '@status')?.value === 'active' ? [expiredSession('old-1')] : []
        ),
      };

      expect(await reapExpiredVisitorSessions(store, acceptingCoder(), CODER, { nowIso })).toEqual(
        tally({ failed: 1 })
      );
    });
  });
});

/**
 * WHO IS CALLING, against the real client identity helper (#1387).
 *
 * `createClientIdentity()` has `anonymousKey(request)` and
 * `trustedClientIp(request)`; it has never had the `fromRequest` the handlers
 * used to ask for. Every test here builds the real helper (`realIdentity`
 * above) and sends requests the way Cloudflare does, so a call the helper
 * cannot answer fails here instead of in production.
 */
describe('visitor sessions know who is calling (#1387)', () => {
  const CODER = CODER_CONFIG;
  const DAY = '2026-10-17';

  /**
   * Cloudflare's siteverify (recording what it was sent) and a Coder that makes what it is asked to,
   * and whose workspaces are already gone when a clean-up reads them back, so one try finishes it.
   */
  function visitorFetch() {
    const fetchImpl = fakeCoder({ onCall: (step, fake) => step === 'workspaceRead' && fake.finishDeletes(true) });
    return Object.defineProperty(fetchImpl, 'siteverify', {
      get: () =>
        fetchImpl.mock.calls
          .filter(([url]) => String(url).startsWith('https://challenges.cloudflare.com/'))
          .map(([, init]) => new URLSearchParams(init.body)),
    });
  }

  /** The Coder calls that change something (not the reads that start a workspace, and not Turnstile). */
  const coderCallsOf = (fetchImpl) =>
    fetchImpl.mock.calls
      .filter(([url, init]) => String(url).startsWith(CODER.base) && init?.method !== 'GET')
      .map(([url, init]) => `${init.method} ${new URL(url).pathname}`);

  const startAs = (handlers, ip, context) =>
    handlers.startSession(
      {
        headers: fromCaller(ip, { origin: SITE }),
        json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
      },
      context
    );
  const statusAs = (handlers, ip, context) => handlers.getStatus({ headers: fromCaller(ip) }, context);

  /** What the route sent: the status and the parsed body. */
  const parsed = (res) => ({ status: res.status, body: JSON.parse(res.body) });

  beforeEach(() => {
    vi.stubEnv(VISITOR_SESSION_SWITCH, 'true');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'turnstile-secret');
    vi.stubEnv('CODER_URL', CODER.base);
    vi.stubEnv('CODER_BROKER_TOKEN', PLACE_TOKENS[0]);
    vi.stubEnv('CODER_BROKER_TOKEN_2', PLACE_TOKENS[1]);
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '5');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('the identity helper the handlers are given', () => {
    it('is the real one: it answers anonymousKey and trustedClientIp, and has no fromRequest', () => {
      const identity = realIdentity();
      expect(typeof identity.anonymousKey).toBe('function');
      expect(typeof identity.trustedClientIp).toBe('function');
      // The defect, stated directly: the method the handlers used to call.
      expect(identity.fromRequest).toBeUndefined();
    });

    it('refuses, when the handlers are built, a stand-in that has the old fromRequest and nothing else', () => {
      const standIn = { fromRequest: () => ({ anonymousKey: () => 'client-abc' }) };
      expect(() => createVisitorSessionHandlers({ store: mockStore(), identity: standIn })).toThrow(TypeError);
      expect(() => createVisitorSessionHandlers({ store: mockStore(), identity: standIn })).toThrow(
        /anonymousKey or trustedClientIp/
      );
    });

    it('refuses to be built with no identity at all, rather than treating every visitor as one', () => {
      expect(() => createVisitorSessionHandlers({ store: mockStore() })).toThrow(TypeError);
    });

    it('gives two callers on different addresses different keys, and one caller the same key twice', () => {
      expect(ALICE_KEY).toMatch(/^[0-9a-f]{64}$/);
      expect(BOB_KEY).toMatch(/^[0-9a-f]{64}$/);
      expect(ALICE_KEY).not.toBe(BOB_KEY);
      expect(keyOf(ALICE)).toBe(ALICE_KEY);
      expect(ALICE_KEY).not.toBe('unidentified');
    });
  });

  describe('startSession', () => {
    it("files each caller's session and daily quota under that caller's own key, never under 'unidentified'", async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: visitorFetch(), clock: () => NOW });

      const alice = parsed(await startAs(handlers, ALICE));
      const bob = parsed(await startAs(handlers, BOB));

      expect([alice.status, bob.status]).toEqual([201, 201]);
      expect(alice.body.sessionId).not.toBe(bob.body.sessionId);
      expect(store.get('lab_jobs', alice.body.sessionId).clientHash).toBe(ALICE_KEY);
      expect(store.get('lab_jobs', bob.body.sessionId).clientHash).toBe(BOB_KEY);
      // One counter each, named for the hash; nothing shared.
      expect(store.get('submission_quota', `visitor-quota:${ALICE_KEY}:${DAY}`)).toMatchObject({ count: 1 });
      expect(store.get('submission_quota', `visitor-quota:${BOB_KEY}:${DAY}`)).toMatchObject({ count: 1 });
      // The daily counters only (the start lock and the slots live in the same container).
      const quotaIds = [...store.docs.keys()].filter((key) => key.startsWith('submission_quota/visitor-quota:'));
      expect(quotaIds.some((key) => key.includes('unidentified'))).toBe(false);
      expect(quotaIds).toHaveLength(2);
    });

    it('counts a daily quota per caller: one who has used it is refused and the other is not', async () => {
      const store = mockStore();
      await store.createDoc('submission_quota', {
        id: `visitor-quota:${ALICE_KEY}:${DAY}`,
        kind: 'visitor_session_daily',
        count: 2,
      });
      const fetchImpl = visitorFetch();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const alice = parsed(await startAs(handlers, ALICE));
      const bob = parsed(await startAs(handlers, BOB));

      expect(alice.status).toBe(429);
      expect(alice.body.code).toBe(DOOR_CODES.client_rate_limited);
      expect(bob.status).toBe(201);
      // Coder was called for Bob only: a workspace and a key, once.
      expect(coderCallsOf(fetchImpl)).toEqual([expect.stringMatching(/^POST .*workspaces$/), 'POST /api/v2/users/me/keys/tokens']);
    });

    it("uses up a caller's two sessions a day through the route, and still serves the other caller", async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: visitorFetch(), clock: () => NOW });
      const quota = () => store.get('submission_quota', `visitor-quota:${ALICE_KEY}:${DAY}`)?.count;

      const first = parsed(await startAs(handlers, ALICE));
      const again = parsed(await startAs(handlers, ALICE));
      await handlers.stopSession(stopRequest(first.body.sessionId, ALICE));
      const second = parsed(await startAs(handlers, ALICE));
      await handlers.stopSession(stopRequest(second.body.sessionId, ALICE));
      const third = parsed(await startAs(handlers, ALICE));
      const bob = parsed(await startAs(handlers, BOB));

      expect([first.status, again.status, second.status, third.status, bob.status]).toEqual([201, 200, 201, 429, 201]);
      // The repeat was Alice's own session handed back, not a new one, and it cost her nothing (#1400, item 1).
      expect(again.body.sessionId).toBe(first.body.sessionId);
      expect(quota()).toBe(2);
    });

    it("gives Cloudflare's Turnstile the caller's own address, not nothing", async () => {
      const fetchImpl = visitorFetch();
      const handlers = makeHandlers({ store: mockStore(), fetchImpl, clock: () => NOW });

      await startAs(handlers, ALICE);
      await startAs(handlers, BOB);

      expect(fetchImpl.siteverify.map((form) => form.get('remoteip'))).toEqual([ALICE, BOB]);
    });

    it('refuses with 403 before any other work when the request did not come through our Cloudflare', async () => {
      const store = mockStore();
      const fetchImpl = visitorFetch();
      const context = { warn: vi.fn(), error: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      // Reaches the Function directly with an address of its choosing, and without the origin secret.
      const forged = {
        headers: new Headers({ origin: SITE, 'cf-connecting-ip': '198.51.100.99' }),
        json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
      };

      const refused = parsed(await handlers.startSession(forged, context));

      expect(refused.status).toBe(403);
      expect(refused.body).toEqual({ ok: false, code: 'FORBIDDEN', error: 'Forbidden' });
      expect(fetchImpl).not.toHaveBeenCalled(); // no Turnstile, no Coder
      expect(store.docs.size).toBe(0); // no quota counter, no session
      expect(store.queryDocs).not.toHaveBeenCalled();
      expect(context.warn).toHaveBeenCalledTimes(1);
      expect(context.warn.mock.calls[0][0]).not.toMatch(/198\.51\.100\.99|203\.0\.113/);
    });

    it('refuses a request that presents the wrong origin secret', async () => {
      const store = mockStore();
      const fetchImpl = visitorFetch();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      const wrong = {
        headers: fromCaller(ALICE, { origin: SITE, 'x-hcw-origin-secret': 'not-the-secret' }),
        json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
      };

      expect((await handlers.startSession(wrong)).status).toBe(403);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.docs.size).toBe(0);
    });

    it('lets a TypeError from the helper through, rather than answering "Forbidden" for a call that cannot be made', async () => {
      const broken = {
        anonymousKey: () => {
          throw new TypeError('x is not a function');
        },
        trustedClientIp: () => null,
      };
      const handlers = makeHandlers({ identity: broken, store: mockStore(), fetchImpl: visitorFetch(), clock: () => NOW });

      await expect(startAs(handlers, ALICE)).rejects.toThrow(TypeError);
    });
  });

  describe('getStatus', () => {
    it("describes a caller's own session to that caller and to nobody else", async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: visitorFetch(), clock: () => NOW });
      const started = parsed(await startAs(handlers, ALICE)).body;

      const alice = parsed(await statusAs(handlers, ALICE));
      const bob = parsed(await statusAs(handlers, BOB));

      expect(alice.body.code).toBe(DOOR_CODES.active_session_exists);
      expect(alice.body.session).toMatchObject({ id: started.sessionId, accessUrl: started.accessUrl });
      expect(bob.body.session).toBeNull();
      expect(bob.body.code).toBe('OPEN');
      // Nothing of Alice's session is anywhere in what Bob was sent.
      const bobsAnswer = JSON.stringify(bob.body);
      expect(bobsAnswer).not.toContain(started.sessionId);
      expect(bobsAnswer).not.toContain(started.accessUrl);
      // Bob can still be told the lab is busy: a count, not a session.
      expect(bob.body.bounds.activeCount).toBe(1);
    });

    it("does not describe a session filed under 'unidentified' (made before this fix) to anyone", async () => {
      const store = mockStore([
        {
          id: 'sess-legacy',
          type: 'visitor-session',
          status: 'active',
          clientHash: 'unidentified',
          labId: 'landing-zone-builder-output',
          accessUrl: 'https://code-server--lab-lzb--v-legacy.coder.lab.hybridcloudworks.com/',
          expiresAt: new Date(NOW + 30 * 60 * 1000).toISOString(),
        },
      ]);
      const handlers = makeHandlers({ store, clock: () => NOW });

      const answer = parsed(await statusAs(handlers, ALICE));

      expect(answer.body.session).toBeNull();
      expect(JSON.stringify(answer.body)).not.toContain('sess-legacy');
    });

    it('refuses with 403, reading nothing, when the request did not come through our Cloudflare', async () => {
      const store = mockStore([activeSession('sess-1')]);
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ store, clock: () => NOW });

      const answer = parsed(await handlers.getStatus({ headers: new Headers({ 'cf-connecting-ip': ALICE }) }, context));

      expect(answer.status).toBe(403);
      expect(answer.body).toEqual({ ok: false, code: 'FORBIDDEN', error: 'Forbidden' });
      expect(store.queryDocs).not.toHaveBeenCalled();
      expect(JSON.stringify(answer.body)).not.toContain('sess-1');
    });
  });

  describe('stopSession', () => {
    it("does not end another caller's session, even holding its id, and answers as for an id that does not exist", async () => {
      const store = mockStore();
      const fetchImpl = visitorFetch();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      const { sessionId } = parsed(await startAs(handlers, ALICE)).body;
      fetchImpl.mockClear();
      // The start saved the session over its provisioning record; only what the stop does counts here.
      store.replaceDocIfMatch.mockClear();

      const bobTries = await handlers.stopSession(stopRequest(sessionId, BOB));
      const nobody = await handlers.stopSession(stopRequest('an-id-that-never-existed', BOB));

      expect(bobTries.status).toBe(404);
      // Byte for byte the answer for an id that was never a session: no hint that this one is live.
      expect(bobTries.body).toBe(nobody.body);
      expect(fetchImpl).not.toHaveBeenCalled(); // nothing deleted in Coder
      expect(store.get('lab_jobs', sessionId)).toMatchObject({ status: 'active', clientHash: ALICE_KEY });
      expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    });

    it('ends the session for the caller it belongs to, after the other caller was turned away', async () => {
      const store = mockStore();
      const fetchImpl = visitorFetch();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      const { sessionId } = parsed(await startAs(handlers, ALICE)).body;
      await handlers.stopSession(stopRequest(sessionId, BOB));
      fetchImpl.mockClear();

      const alice = parsed(await handlers.stopSession(stopRequest(sessionId, ALICE)));

      expect(alice).toEqual({ status: 200, body: { ok: true, status: 'ended', cleanup: 'done' } });
      expect(store.get('lab_jobs', sessionId).status).toBe('ended');
      expect(coderCallsOf(fetchImpl)).toEqual([
        expect.stringMatching(/^DELETE .*\/users\/me\/keys\/[A-Za-z0-9]{10}$/),
      ]);
    });

    it('keeps two callers apart end to end: each starts, reads and ends only their own session', async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: visitorFetch(), clock: () => NOW });
      const alice = parsed(await startAs(handlers, ALICE)).body;
      const bob = parsed(await startAs(handlers, BOB)).body;

      expect(parsed(await statusAs(handlers, ALICE)).body.session.id).toBe(alice.sessionId);
      expect(parsed(await statusAs(handlers, BOB)).body.session.id).toBe(bob.sessionId);
      expect((await handlers.stopSession(stopRequest(alice.sessionId, BOB))).status).toBe(404);
      expect((await handlers.stopSession(stopRequest(bob.sessionId, ALICE))).status).toBe(404);
      expect((await handlers.stopSession(stopRequest(bob.sessionId, BOB))).status).toBe(200);

      expect(store.get('lab_jobs', alice.sessionId).status).toBe('active');
      expect(store.get('lab_jobs', bob.sessionId).status).toBe('ended');
    });

    it("cannot be used to end a session filed under 'unidentified' (made before this fix)", async () => {
      const store = mockStore([activeSession('sess-legacy', { clientHash: 'unidentified' })]);
      const fetchImpl = visitorFetch();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      expect((await handlers.stopSession(stopRequest('sess-legacy', ALICE))).status).toBe(404);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'sess-legacy').status).toBe('active');
    });

    it('refuses with 403, reading nothing and deleting nothing, when the request did not come through our Cloudflare', async () => {
      const store = mockStore([activeSession('sess-1')]);
      const fetchImpl = visitorFetch();
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      const direct = {
        url: stopRequest('sess-1').url,
        headers: new Headers({ 'cf-connecting-ip': ALICE }),
      };

      const answer = parsed(await handlers.stopSession(direct, context));

      expect(answer.status).toBe(403);
      expect(store.readDoc).not.toHaveBeenCalled();
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'sess-1').status).toBe('active');
      expect(context.warn.mock.calls[0][0]).not.toContain('sess-1');
    });
  });

  describe('a caller that cannot be identified', () => {
    // The request proves it came through our Cloudflare (the origin secret is there) but the client
    // address is missing or is not an address. The helper would hash that into one shared "unknown"
    // bucket, which is fine for a rate limit and wrong for who owns a session.
    const noUsableAddress = [
      ['no CF-Connecting-IP header', { 'x-hcw-origin-secret': ORIGIN_SECRET }],
      ['a CF-Connecting-IP that is not an address', { 'x-hcw-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': 'garbage' }],
      ['a CF-Connecting-IP that is out of range', { 'x-hcw-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': '999.1.1.1' }],
    ];

    it.each(noUsableAddress)('is refused on all three routes, reading nothing, with %s', async (_name, headers) => {
      const store = mockStore([activeSession('sess-1')]);
      const fetchImpl = visitorFetch();
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });
      const send = new Headers({ origin: SITE, ...headers });

      const start = await handlers.startSession(
        { headers: send, json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }) },
        context
      );
      const status = await handlers.getStatus({ headers: send }, context);
      const stop = await handlers.stopSession({ url: stopRequest('sess-1').url, headers: send }, context);

      expect([start.status, status.status, stop.status]).toEqual([403, 403, 403]);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.queryDocs).not.toHaveBeenCalled();
      expect(store.readDoc).not.toHaveBeenCalled();
      expect(store.docs.size).toBe(1); // the session it was given, nothing added
      expect(store.get('lab_jobs', 'sess-1').status).toBe('active');
      // Content-free, on every route.
      expect(context.warn).toHaveBeenCalledTimes(3);
      for (const [line] of context.warn.mock.calls) expect(line).not.toMatch(/sess-1|garbage|999|203\.0\.113/);
    });

    it('does not become one visitor: callers without an address cannot read or end a real caller\'s session', async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: visitorFetch(), clock: () => NOW });
      const { sessionId, accessUrl } = parsed(await startAs(handlers, ALICE)).body;
      const nobody = new Headers({ 'x-hcw-origin-secret': ORIGIN_SECRET });

      const status = await handlers.getStatus({ headers: nobody });
      const stop = await handlers.stopSession({ url: stopRequest(sessionId).url, headers: nobody });

      expect([status.status, stop.status]).toEqual([403, 403]);
      expect(status.body + stop.body).not.toContain(sessionId);
      expect(status.body + stop.body).not.toContain(accessUrl);
      expect(store.get('lab_jobs', sessionId).status).toBe('active');
    });

    // #1400, item 5: the helper lets an unproved origin through whenever NODE_ENV is not
    // "production" (allowUnverifiedOrigin). These routes refuse it anyway, so a Function App or
    // slot that lost NODE_ENV, or never had CF_ORIGIN_SECRET, files nothing under an address the
    // caller chose.
    it.each([
      ['no origin secret configured at all', { ipSalt: IP_SALT, allowUnverifiedOrigin: true }],
      ['the secret configured, and a request that does not carry it', { originSecret: ORIGIN_SECRET, ipSalt: IP_SALT, allowUnverifiedOrigin: true }],
    ])('is refused on all three routes, reading nothing, where the helper allows an unverified origin: %s', async (_name, options) => {
      const store = mockStore([activeSession('sess-1')]);
      const fetchImpl = visitorFetch();
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ identity: createClientIdentity(options), store, fetchImpl, clock: () => NOW });
      // A spoofed address, as anyone reaching the Function App directly could send.
      const send = new Headers({ origin: SITE, 'cf-connecting-ip': ALICE });

      const start = await handlers.startSession(
        { headers: send, json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }) },
        context
      );
      const status = await handlers.getStatus({ headers: send }, context);
      const stop = await handlers.stopSession({ url: stopRequest('sess-1').url, headers: send }, context);

      expect([start.status, status.status, stop.status]).toEqual([403, 403, 403]);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.queryDocs).not.toHaveBeenCalled();
      expect(store.readDoc).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'sess-1').status).toBe('active');
      expect(context.warn).toHaveBeenCalledWith('visitor-session: refused a request whose caller could not be verified');
    });

    it('lets a developer through on their own machine once they set the origin secret and send it', async () => {
      const dev = createClientIdentity({ originSecret: ORIGIN_SECRET, ipSalt: IP_SALT, allowUnverifiedOrigin: true });
      const handlers = makeHandlers({ identity: dev, store: mockStore(), fetchImpl: visitorFetch(), clock: () => NOW });

      expect((await statusAs(handlers, ALICE)).status).toBe(200);
    });

    it('lets an error that is not the helper\'s refusal through, instead of answering "Forbidden"', async () => {
      const failing = {
        anonymousKey: () => {
          throw new RangeError('a bug in the helper');
        },
        trustedClientIp: () => null,
      };
      const handlers = makeHandlers({ identity: failing, store: mockStore(), fetchImpl: visitorFetch(), clock: () => NOW });

      await expect(statusAs(handlers, ALICE)).rejects.toThrow(RangeError);
    });
  });

  describe('the stored record and the id are not trusted', () => {
    it('answers 200 with no session, not an error, for a stored hash of multibyte characters as long as a real one', async () => {
      // Sixty-four characters but more than sixty-four bytes: timingSafeEqual throws on unequal byte lengths.
      const odd = activeSession('sess-odd', { clientHash: 'é'.repeat(64) });
      const store = mockStore([odd]);
      const handlers = makeHandlers({ store, clock: () => NOW });

      const status = parsed(await statusAs(handlers, ALICE));
      const stop = await handlers.stopSession(stopRequest('sess-odd', ALICE));

      expect(status.status).toBe(200);
      expect(status.body.session).toBeNull();
      expect(stop.status).toBe(404);
    });

    it('answers 404 to text that cannot be a session id, with the same body and without reading the store', async () => {
      const store = mockStore([activeSession('sess-1')]);
      const handlers = makeHandlers({ store, clock: () => NOW });
      const unknown = await handlers.stopSession(stopRequest('an-id-that-never-existed'));
      store.readDoc.mockClear();

      for (const odd of ['a%2Fb', 'x'.repeat(65), 'a%20b', '..%2F..']) {
        const res = await handlers.stopSession(stopRequest(odd));
        expect(res.status).toBe(404);
        expect(res.body).toBe(unknown.body);
      }
      expect(store.readDoc).not.toHaveBeenCalled();
    });

    it("tells another caller nothing about a session that is already over: 404, as for an id that never existed", async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: visitorFetch(), clock: () => NOW });
      const { sessionId } = parsed(await startAs(handlers, ALICE)).body;
      await handlers.stopSession(stopRequest(sessionId, ALICE));
      expect(store.get('lab_jobs', sessionId).status).toBe('ended');

      const bob = await handlers.stopSession(stopRequest(sessionId, BOB));
      const nobody = await handlers.stopSession(stopRequest('an-id-that-never-existed', BOB));
      const alice = await handlers.stopSession(stopRequest(sessionId, ALICE));

      expect(bob.status).toBe(404);
      expect(bob.body).toBe(nobody.body);
      // The owner asking again still gets the quiet success a double click needs.
      expect(alice.status).toBe(200);
    });
  });

  describe('whatever the code calls the identity, it only uses what the real helper has', () => {
    /** The real helper, wrapped so that reading anything it does not have throws. */
    function strictIdentity() {
      const real = realIdentity();
      const reads = [];
      const strict = new Proxy(real, {
        get(target, name) {
          reads.push(String(name));
          if (!(name in target)) throw new TypeError(`the real client identity has no ${String(name)}`);
          return target[name];
        },
      });
      return { strict, reads };
    }

    it('runs a start, a status read and a stop on it, reading only methods the real helper has', async () => {
      const { strict, reads } = strictIdentity();
      const handlers = makeHandlers({ identity: strict, store: mockStore(), fetchImpl: visitorFetch(), clock: () => NOW });

      const started = parsed(await startAs(handlers, ALICE));
      const status = parsed(await statusAs(handlers, ALICE));
      const stopped = parsed(await handlers.stopSession(stopRequest(started.body.sessionId, ALICE)));

      expect([started.status, status.status, stopped.status]).toEqual([201, 200, 200]);
      expect(status.body.session.id).toBe(started.body.sessionId);
      expect(new Set(reads)).toEqual(new Set(['anonymousKey', 'trustedClientIp']));
    });

    it('fails on the same wrapper when the code reaches for a method the helper lacks (the old fromRequest)', () => {
      const { strict } = strictIdentity();
      expect(() => strict.fromRequest).toThrow(/has no fromRequest/);
    });
  });
});
