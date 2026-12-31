import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coderId, coderUserAnswer, isUserRead } from '../../../test/coder-ids.js';
import { runCosmosQuery } from '../../../test/cosmos-predicate.js';
import { memoryStore } from '../../../test/memory-store.js';
import { createClientIdentity } from '../auth/client-identity.js';
import { jsonOfBytes, streamedBody } from '../http/streamed-body.test-helper.js';
import { VISITOR_START_MAX_BODY_BYTES } from './visitor-start.js';
import {
  CLEANUP_LEASE_MS,
  CLEANUP_REARM_MS,
  CLEANUP_RETRY_BASE_MS,
  CODER_CALL_TIMEOUT_MS,
  CODER_PROVISION_TIMEOUT_MS,
  DOOR_CODES,
  MAX_CLEANUP_ATTEMPTS,
  MAX_CLEANUP_ROUNDS,
  MAX_SWEEP_SESSIONS,
  PROVISION_LEASE_MS,
  RETRY_SWEEP_EVERY_MS,
  VISITOR_DOC_TTL_SECONDS,
  VISITOR_FAILED_DOC_TTL_SECONDS,
  VISITOR_PENDING_DOC_TTL_SECONDS,
  VISITOR_SESSION_SWITCH,
  VALID_LAB_WORKSPACES,
  VISITOR_USERNAME_SHAPE,
  createVisitorCoderUser,
  createVisitorSessionHandlers,
  createVisitorWorkspace,
  deleteVisitorUser,
  deleteVisitorWorkspace,
  errorKind,
  generateVisitorCredentials,
  getTemplateByName,
  isCoderId,
  isLabWorkspaceName,
  isVisitorUsername,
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

/** Starts used on a counter: what it took, less the refund documents written for it (#1464 review, round 2). */
const usedStarts = (store, quotaId) => {
  const refunds = [...store.docs.values()].filter((d) => d.kind === 'visitor_refund' && d.quotaId === quotaId).length;
  return (store.get('submission_quota', quotaId)?.count ?? 0) - refunds;
};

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

  it('reads max concurrent sessions with fallback to default 2', () => {
    expect(readVisitorMaxConcurrent({ LABS_VISITOR_MAX_CONCURRENT: '3' })).toBe(3);
    expect(readVisitorMaxConcurrent({ LABS_VISITOR_MAX_CONCURRENT: '0' })).toBe(2);
    expect(readVisitorMaxConcurrent({})).toBe(2);
  });

  it('reads broker config and rejects invalid URLs', () => {
    expect(readBrokerConfig({ CODER_URL: 'http://insecure.local' })).toBeNull();
    expect(readBrokerConfig({ CODER_URL: 'https://coder.lab.example.com', CODER_BROKER_TOKEN: 'valid-token' })).toEqual({
      base: 'https://coder.lab.example.com',
      token: 'valid-token',
      max: 5,
    });
    expect(readBrokerConfig({ CODER_URL: 'https://coder.lab.example.com' })).toBeNull();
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
    expect(
      readBrokerConfig({
        CODER_URL: 'https://coder.lab.example.com',
        CODER_STATUS_TOKEN: 'status-token-value',
        CODER_BROKER_TOKEN: 'broker-token-value',
      })
    ).toMatchObject({ token: 'broker-token-value' });
  });

  it('generates random visitor credentials with v- prefix', () => {
    const creds = generateVisitorCredentials();
    expect(creds.username).toMatch(/^v-[a-f0-9]{12}$/);
    expect(creds.email).toBe(`${creds.username}@visitor.lab.hybridcloudworks.com`);
    expect(creds.password).toBeDefined();
  });
});

describe('Coder API helpers', () => {
  it('creates visitor user via Coder API', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ id: coderId('u-1'), username: 'v-123456' }),
    }));
    const res = await createVisitorCoderUser(fetchImpl, { base: 'https://coder.example.com', token: 'tok' }, {
      username: 'v-123456',
      email: 'v-123456@visitor.lab.hybridcloudworks.com',
      password: 'pass',
    });
    expect(res.id).toBe(coderId('u-1'));
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://coder.example.com/api/v2/users',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it("throws with the status only, not Coder's text, when user creation fails (#1403, item 9)", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 500,
      text: async () => 'internal error naming v-123456 and the database host',
    }));
    const failure = createVisitorCoderUser(fetchImpl, { base: 'https://coder.example.com', token: 'tok' }, {
      username: 'v-123456',
      email: 'v-123456@visitor.lab.hybridcloudworks.com',
      password: 'pass',
    }).catch((error) => error);
    const error = await failure;
    expect(error.message).toBe('Failed to create Coder user: HTTP 500');
    expect(errorKind(error)).toBe('500');
  });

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
        username: 'v-1',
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
        username: 'v-1',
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
        username: 'v-1',
        workspaceName: 'lab-lzb',
        labId: 'landing-zone-builder-output',
      })
    ).rejects.toThrow(/^Failed to create visitor workspace: HTTP 400$/);
    // Coder's text is not read at all, so it cannot reach a log line.
    await expect(fetchImpl.mock.results.at(-1).value).resolves.toMatchObject({ status: 400 });
  });

  it('creates visitor workspace and returns accessUrl', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith('/api/v2/templates')) {
        return { ok: true, json: async () => [{ id: 'tmpl-1', name: 'hcw-lab' }] };
      }
      if (url.endsWith('/api/v2/organizations')) {
        return { ok: true, json: async () => [{ id: 'org-default' }] };
      }
      return {
        ok: true,
        json: async () => ({ id: coderId('ws-1'), name: 'lab-lzb' }),
      };
    });

    const res = await createVisitorWorkspace(
      fetchImpl,
      { base: 'https://coder.example.com', token: 'tok' },
      { userId: coderId('u-1'), username: 'v-123', workspaceName: 'lab-lzb', labId: 'landing-zone-builder-output' }
    );
    expect(res.workspace.id).toBe(coderId('ws-1'));
    expect(res.accessUrl).toBe(
      'https://code-server--lab-lzb--v-123.coder.lab.hybridcloudworks.com/?folder=/tmp/home/lab'
    );
  });

  describe('the lab the visitor chose reaches Coder (LAB-09)', () => {
    /** A Coder that makes any workspace, and the body of the request that asked for it. */
    const askFor = async (visitor) => {
      const fetchImpl = vi.fn(async (url) => {
        if (url.endsWith('/templates')) return { ok: true, json: async () => [{ id: 'tmpl-1', name: 'hcw-lab' }] };
        if (url.endsWith('/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        return { ok: true, json: async () => ({ id: coderId('ws-1') }) };
      });
      await createVisitorWorkspace(fetchImpl, CODER_STAND_IN, {
        userId: coderId('u-1'),
        username: 'v-0123456789ab',
        ...visitor,
      });
      const [url, init] = fetchImpl.mock.calls.at(-1);
      expect(url).toMatch(/\/members\/[^/]+\/workspaces$/);
      return JSON.parse(init.body);
    };
    const CODER_STAND_IN = { base: 'https://coder.example.com', token: 'tok' };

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
            username: 'v-0123456789ab',
            workspaceName: 'lab-lzb',
            labId,
          })
        ).rejects.toThrow(/^Unknown lab for a visitor workspace$/);
        expect(fetchImpl).not.toHaveBeenCalled();
      }
    );
  });

  it('deletes workspace and user', async () => {
    const fetchImpl = vi.fn(async (url, init) => (isUserRead(url, init) ? coderUserAnswer(url) : { ok: true }));
    const wsDeleted = await deleteVisitorWorkspace(fetchImpl, { base: 'https://coder.example.com', token: 'tok' }, coderId('ws-1'));
    const userDeleted = await deleteVisitorUser(fetchImpl, { base: 'https://coder.example.com', token: 'tok' }, coderId('u-1'));
    expect(wsDeleted).toBe(true);
    expect(userDeleted).toBe(true);
  });

  it('handles network failure gracefully during delete', async () => {
    const throwFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    const wsDeleted = await deleteVisitorWorkspace(throwFetch, { base: 'https://c.com' }, coderId('ws-1'));
    const userDeleted = await deleteVisitorUser(throwFetch, { base: 'https://c.com' }, coderId('u-1'));
    expect(wsDeleted).toBe(false);
    expect(userDeleted).toBe(false);
  });
});

describe('createVisitorSessionHandlers: getStatus', () => {
  const env = {
    [VISITOR_SESSION_SWITCH]: 'true',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    CODER_URL: 'https://coder.lab.hybridcloudworks.com',
    CODER_BROKER_TOKEN: 'broker-token',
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
    const fetchImpl = vi.fn(async (url, init) => (isUserRead(url, init) ? coderUserAnswer(url) : { ok: true }));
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
  };

  const passSiteverify = vi.fn(async () => ({
    ok: true,
    json: async () => ({
      success: true,
      hostname: 'hybridcloudworks.com',
      action: 'visitor-session',
    }),
  }));

  const coderMocks = vi.fn(async (url) => {
    if (url.endsWith('/api/v2/templates')) {
      return { ok: true, json: async () => [{ id: 'tmpl-1', name: 'hcw-lab' }] };
    }
    if (url.endsWith('/api/v2/organizations')) {
      return { ok: true, json: async () => [{ id: 'org-1' }] };
    }
    if (url.endsWith('/api/v2/users')) {
      return { ok: true, json: async () => ({ id: coderId('u-1'), username: 'v-test' }) };
    }
    return { ok: true, json: async () => ({ id: coderId('ws-1'), name: 'lab-lzb' }) };
  });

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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return coderMocks(url, init);
    });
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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return coderMocks(url, init);
    });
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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return coderMocks(url, init);
    });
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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return coderMocks(url, init);
    });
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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return { ok: false, status: 502, text: async () => 'bad gateway' };
    });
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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return coderMocks(url, init);
    });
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
    const fetchImpl = vi.fn(async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://challenges.cloudflare.com/')) {
        return passSiteverify(url, init);
      }
      return coderMocks(url, init);
    });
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
  };

  it('stops session and cleans up resources', async () => {
    const prev = process.env;
    process.env = { ...env };
    const doc = {
      id: 'sess-stop',
      type: 'visitor-session',
      status: 'active',
      clientHash: ALICE_KEY,
      coderUserId: coderId('u-stop'),
      workspaceId: coderId('ws-stop'),
      expiresAt: new Date(NOW + 3600000).toISOString(),
    };
    const store = mockStore([doc]);
    const fetchImpl = vi.fn(async (url, init) => (isUserRead(url, init) ? coderUserAnswer(url) : { ok: true }));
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
      coderUserId: coderId('u-exp'),
      workspaceId: coderId('ws-exp'),
      expiresAt: new Date(NOW - 1000).toISOString(),
    };
    const store = mockStore([expiredDoc]);
    const fetchImpl = vi.fn(async (url, init) => (isUserRead(url, init) ? coderUserAnswer(url) : { ok: true }));
    const result = await reapExpiredVisitorSessions(
      store,
      fetchImpl,
      { base: 'https://coder.example.com', token: 'tok' },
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
  coderUserId: coderId(`u-${id}`),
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

/** A Coder that accepts every delete, and answers the read of a user that comes before the user delete. */
function acceptingCoder() {
  return vi.fn(async (url, init) => (isUserRead(url, init) ? coderUserAnswer(url) : { ok: true }));
}

/** The calls a fetch mock was sent, as "METHOD path" strings. */
const coderCalls = (fetchImpl) =>
  fetchImpl.mock.calls.map(([url, init]) => `${init?.method} ${new URL(url).pathname}`);

/**
 * A Coder whose user delete (the last call of a clean-up) first lets another
 * request change the session record, as a second request or the reaper does
 * in the gap between a stop's read and its write.
 */
function coderThatLetsAnotherWriterIn(store, id, change) {
  return vi.fn(async (url, init) => {
    if (isUserRead(url, init)) return coderUserAnswer(url);
    if (init?.method === 'DELETE') {
      const current = await store.readDoc('lab_jobs', id);
      await store.replaceDocIfMatch('lab_jobs', { ...current, ...change }, { partitionKey: id });
    }
    return { ok: true };
  });
}

describe('visitor sessions against a store that behaves like Cosmos (#1383)', () => {
  const CODER = { base: 'https://coder.lab.hybridcloudworks.com', token: 'broker-token' };

  beforeEach(() => {
    vi.stubEnv(VISITOR_SESSION_SWITCH, 'true');
    vi.stubEnv('CODER_URL', CODER.base);
    vi.stubEnv('CODER_BROKER_TOKEN', CODER.token);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('stopSession', () => {
    it('answers success, deletes the workspace and the user, and saves the record as ended', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = acceptingCoder();
      const handlers = makeHandlers({ store, fetchImpl, clock: () => NOW });

      const res = await handlers.stopSession(stopRequest('sess-1'));

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true, status: 'ended', cleanup: 'done' });
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({
        status: 'ended',
        endedAt: new Date(NOW).toISOString(),
        coderUserId: coderId('u-sess-1'),
        workspaceId: coderId('ws-sess-1'),
        ttl: 7200,
      });
      expect(coderCalls(fetchImpl)).toEqual([
        `POST /api/v2/workspaces/${coderId('ws-sess-1')}/builds`,
        `GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`,
      ]);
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
      expect(coderCalls(fetchImpl)).toEqual([
        `POST /api/v2/workspaces/${coderId('ws-sess-1')}/builds`,
        `GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`,
      ]);
    });

    it('answers success when the record has aged out (its ttl) between the read and the write', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      // Real Cosmos answers a replace of a missing document with 404 (the test store says 412).
      store.fail('lab_jobs', 'sess-1', 'replaceDocIfMatch', Object.assign(new Error('NotFound'), { code: 404 }));
      const fetchImpl = vi.fn(async (url, init) => {
        if (init?.method === 'DELETE') store.docs.delete('lab_jobs/sess-1');
        return { ok: true };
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
      expect(context.warn.mock.calls[0][0]).not.toMatch(/sess-1|ws-sess-1|u-sess-1/);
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
      expect(coderCalls(fetchImpl)).toEqual([
        `POST /api/v2/workspaces/${coderId('ws-old-1')}/builds`,
        `GET /api/v2/users/${coderId('u-old-1')}`, `DELETE /api/v2/users/${coderId('u-old-1')}`,
        `POST /api/v2/workspaces/${coderId('ws-old-2')}/builds`,
        `GET /api/v2/users/${coderId('u-old-2')}`, `DELETE /api/v2/users/${coderId('u-old-2')}`,
      ]);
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
      expect(coderCalls(fetchImpl)).toEqual([
        `POST /api/v2/workspaces/${coderId('ws-old-1')}/builds`,
        `GET /api/v2/users/${coderId('u-old-1')}`, `DELETE /api/v2/users/${coderId('u-old-1')}`,
      ]);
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
      expect(log.mock.calls[0][0]).not.toMatch(/old-1|ws-old-1|u-old-1/);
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
  const CODER = { base: 'https://coder.lab.hybridcloudworks.com', token: 'broker-token' };
  const DAY = '2026-10-17';

  /** Cloudflare's siteverify (recording what it was sent) and a Coder that accepts everything. */
  function visitorFetch() {
    const siteverify = [];
    let users = 0;
    const fetchImpl = vi.fn(async (url, init) => {
      const target = String(url);
      if (target.startsWith('https://challenges.cloudflare.com/')) {
        siteverify.push(new URLSearchParams(init.body));
        return {
          ok: true,
          json: async () => ({ success: true, hostname: 'hybridcloudworks.com', action: 'visitor-session' }),
        };
      }
      if (target.endsWith('/api/v2/templates')) return { ok: true, json: async () => [{ id: 'tmpl-1', name: 'hcw-lab' }] };
      if (target.endsWith('/api/v2/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
      if (target.endsWith('/api/v2/users')) {
        users += 1;
        return { ok: true, json: async () => ({ id: coderId(`u-${users}`), username: `v-00000000000${users}` }) };
      }
      if (/\/members\/[^/]+\/workspaces$/.test(target)) {
        return { ok: true, json: async () => ({ id: coderId(`ws-${users}`), name: 'lab-lzb' }) };
      }
      if (isUserRead(url, init)) return coderUserAnswer(url, `v-00000000000${users}`);
      return { ok: true };
    });
    return Object.assign(fetchImpl, { siteverify });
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
    vi.stubEnv('CODER_BROKER_TOKEN', CODER.token);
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
      // Coder was called for Bob only: a user and a workspace, once.
      expect(coderCallsOf(fetchImpl)).toEqual(['POST /api/v2/users', expect.stringMatching(/^POST .*workspaces$/)]);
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
        expect.stringMatching(/^POST .*\/builds$/),
        expect.stringMatching(/^DELETE .*\/users\//),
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

/**
 * A clean-up Coder has not confirmed is kept and retried (#1388).
 *
 * Before, a session was saved as `ended` or `expired` whether or not Coder
 * accepted the two deletes, and then nothing looked at it again, so a delete
 * Coder refused was never retried. Coder deletes a workspace with a build that
 * finishes later and refuses (HTTP 417) to delete a user who still has
 * workspaces, so the user delete straight after an accepted workspace delete
 * is refused for most sessions: the retry is the normal path.
 */
describe('a clean-up Coder has not confirmed is kept, and retried (#1388)', () => {
  const CODER = { base: 'https://coder.lab.hybridcloudworks.com', token: 'broker-token' };
  const iso = (ms) => new Date(ms).toISOString();
  let now = NOW;
  const clock = () => now;
  const nowIso = () => iso(now);

  /**
   * A Coder whose answers to the two deletes are scripted: a list of HTTP statuses per call,
   * the last repeating (`'timeout'` and `'network'` make the call fail instead).
   */
  function scriptedCoder({ workspace = [202], user = [204] } = {}) {
    const queues = { workspace: [...workspace], user: [...user] };
    return vi.fn(async (url, init) => {
      const target = String(url);
      if (isUserRead(url, init)) return coderUserAnswer(url);
      const which = target.includes('/builds') ? 'workspace' : init?.method === 'DELETE' && target.includes('/api/v2/users/') ? 'user' : null;
      if (!which) return { ok: true };
      const answer = queues[which].length > 1 ? queues[which].shift() : queues[which][0];
      if (answer === 'network') throw new TypeError('fetch failed');
      if (answer === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      return { ok: answer >= 200 && answer < 300, status: answer };
    });
  }

  /** A session record already waiting for its next try. */
  const waiting = (id, overrides = {}) =>
    activeSession(id, {
      status: 'cleanup_pending',
      endStatus: 'ended',
      endedAt: iso(NOW),
      cleanupAttempts: 1,
      cleanupAt: iso(NOW),
      workspaceGone: true,
      userGone: false,
      retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
      ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
      ...overrides,
    });

  const sweep = (store, fetchImpl, { config = CODER, log } = {}) =>
    reapExpiredVisitorSessions(store, fetchImpl, config, { nowIso: nowIso(), log });

  beforeEach(() => {
    now = NOW;
    vi.stubEnv(VISITOR_SESSION_SWITCH, 'true');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'turnstile-secret');
    vi.stubEnv('CODER_URL', CODER.base);
    vi.stubEnv('CODER_BROKER_TOKEN', CODER.token);
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '5');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('when a visitor ends a session', () => {
    it('answers success but keeps the record as waiting, with the first half done, when Coder refuses the user delete (417)', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = scriptedCoder({ workspace: [202], user: [417] });
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock });

      const res = await handlers.stopSession(stopRequest('sess-1'), context);

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true, status: 'ended', cleanup: 'pending' });
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({
        status: 'cleanup_pending',
        endStatus: 'ended',
        endedAt: iso(NOW),
        cleanupAttempts: 1,
        workspaceGone: true,
        userGone: false,
        retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
        ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
        // The ids stay: the retry needs them.
        coderUserId: coderId('u-sess-1'),
        workspaceId: coderId('ws-sess-1'),
      });
      expect(coderCalls(fetchImpl)).toEqual([`POST /api/v2/workspaces/${coderId('ws-sess-1')}/builds`, `GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`]);
      // Logged by kind: the status Coder answered, and nothing that names the session.
      expect(context.warn).toHaveBeenCalledTimes(1);
      expect(context.warn.mock.calls[0][0]).toContain('user HTTP 417');
      expect(context.warn.mock.calls[0][0]).toContain(`try 1 of ${MAX_CLEANUP_ATTEMPTS}`);
      expect(context.warn.mock.calls[0][0]).not.toMatch(/sess-1|ws-sess-1|u-sess-1|203\.0\.113/);
    });

    it('answers success again, without calling Coder, until the next try is due', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = scriptedCoder({ user: [417] });
      const handlers = makeHandlers({ store, fetchImpl, clock });
      await handlers.stopSession(stopRequest('sess-1'));
      fetchImpl.mockClear();

      now = NOW + CLEANUP_RETRY_BASE_MS - 1;
      const again = await handlers.stopSession(stopRequest('sess-1'));

      expect(again.status).toBe(200);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1 });
    });

    it('retries on a later stop, asks Coder only for the half still to do, and saves the session as ended', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = scriptedCoder({ workspace: [202], user: [417, 204] });
      const handlers = makeHandlers({ store, fetchImpl, clock });
      await handlers.stopSession(stopRequest('sess-1'));
      fetchImpl.mockClear();

      now = NOW + CLEANUP_RETRY_BASE_MS + 1000;
      const later = await handlers.stopSession(stopRequest('sess-1'));

      expect(later.status).toBe(200);
      // The workspace delete is not asked for twice: Coder already has one building.
      expect(coderCalls(fetchImpl)).toEqual([`GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`]);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({
        status: 'ended',
        endedAt: iso(NOW), // when the visitor ended it, not when Coder finished
        cleanupAttempts: 2,
        workspaceGone: true,
        userGone: true,
        ttl: VISITOR_DOC_TTL_SECONDS,
      });
      expect(store.get('lab_jobs', 'sess-1').retryAt).toBeUndefined();
    });

    it("counts a 404 or a 410 from Coder as done: what is already gone needs no delete", async () => {
      const store = cosmosLikeStore([activeSession('sess-1'), activeSession('sess-2')]);
      const handlers = makeHandlers({ store, fetchImpl: scriptedCoder({ workspace: [404], user: [404] }), clock });
      const gone = makeHandlers({ store, fetchImpl: scriptedCoder({ workspace: [410], user: [410] }), clock });

      await handlers.stopSession(stopRequest('sess-1'));
      await gone.stopSession(stopRequest('sess-2'));

      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'ended', workspaceGone: true, userGone: true });
      expect(store.get('lab_jobs', 'sess-2')).toMatchObject({ status: 'ended', workspaceGone: true, userGone: true });
    });

    it.each([
      ['a refusal (HTTP 500)', 500, 'workspace HTTP 500, user skipped'],
      ['a timeout', 'timeout', 'workspace timeout, user skipped'],
      ['a network failure', 'network', 'workspace network, user skipped'],
    ])('does not end the session on %s from Coder, and does not ask for the user delete that cannot work yet', async (_name, answer, logged) => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = scriptedCoder({ workspace: [answer] });
      const context = { warn: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock });

      const res = await handlers.stopSession(stopRequest('sess-1'), context);

      expect(res.status).toBe(200);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'cleanup_pending', workspaceGone: false, userGone: false });
      expect(coderCalls(fetchImpl)).toEqual([`POST /api/v2/workspaces/${coderId('ws-sess-1')}/builds`]);
      expect(context.warn.mock.calls[0][0]).toContain(logged);
    });

    it('leaves a session that has something to delete waiting, not ended, when Coder cannot be called at all', async () => {
      vi.stubEnv('CODER_BROKER_TOKEN', '');
      vi.stubEnv('CODER_URL', '');
      const store = cosmosLikeStore([activeSession('sess-1'), activeSession('sess-bare', { workspaceId: undefined, coderUserId: undefined })]);
      const fetchImpl = scriptedCoder();
      const handlers = makeHandlers({ store, fetchImpl, clock });

      await handlers.stopSession(stopRequest('sess-1'));
      await handlers.stopSession(stopRequest('sess-bare'));

      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'sess-1').status).toBe('cleanup_pending');
      // A record with nothing in Coder has nothing to wait for.
      expect(store.get('lab_jobs', 'sess-bare').status).toBe('ended');
    });

    it("tells another caller nothing about a session that is waiting for its clean-up: 404", async () => {
      const store = cosmosLikeStore([waiting('sess-1')]);
      const handlers = makeHandlers({ store, fetchImpl: scriptedCoder(), clock });

      expect((await handlers.stopSession(stopRequest('sess-1', BOB))).status).toBe(404);
      expect(store.get('lab_jobs', 'sess-1').status).toBe('cleanup_pending');
    });

    it('makes one set of Coder calls when two stop requests arrive at the same moment, even when Coder is slow', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const fetchImpl = scriptedCoder({ workspace: [202], user: [417] });
      const handlers = makeHandlers({ store, fetchImpl, clock });

      const [first, second] = await Promise.all([
        handlers.stopSession(stopRequest('sess-1')),
        handlers.stopSession(stopRequest('sess-1')),
      ]);

      expect([first.status, second.status]).toEqual([200, 200]);
      expect(coderCalls(fetchImpl)).toEqual([`POST /api/v2/workspaces/${coderId('ws-sess-1')}/builds`, `GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`]);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1 });
    });

    it('does not count a waiting session as active: the visitor is not shown it, and may start another', async () => {
      const store = mockStore();
      const siteverify = vi.fn(async () => ({
        ok: true,
        json: async () => ({ success: true, hostname: 'hybridcloudworks.com', action: 'visitor-session' }),
      }));
      let users = 0;
      const coder = scriptedCoder({ workspace: [202], user: [417] });
      const fetchImpl = vi.fn(async (url, init) => {
        const target = String(url);
        if (target.startsWith('https://challenges.cloudflare.com/')) return siteverify(url, init);
        if (target.endsWith('/api/v2/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
        if (target.endsWith('/api/v2/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        if (target.endsWith('/api/v2/users')) {
          users += 1;
          return { ok: true, json: async () => ({ id: coderId(`u-${users}`), username: `v-00000000000${users}` }) };
        }
        if (/\/members\/[^/]+\/workspaces$/.test(target)) return { ok: true, json: async () => ({ id: coderId(`ws-${users}`) }) };
        return coder(url, init);
      });
      const handlers = makeHandlers({ store, fetchImpl, clock });
      const start = () =>
        handlers.startSession({
          headers: fromCaller(ALICE, { origin: SITE }),
          json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
        });
      const first = JSON.parse((await start()).body);
      await handlers.stopSession(stopRequest(first.sessionId));
      expect(store.get('lab_jobs', first.sessionId).status).toBe('cleanup_pending');

      const status = JSON.parse((await handlers.getStatus({ headers: fromCaller(ALICE) })).body);
      const second = await start();

      expect(status.session).toBeNull();
      expect(second.status).toBe(201);
      expect(JSON.parse(second.body).sessionId).not.toBe(first.sessionId);
    });
  });

  describe('when the sweep finds one', () => {
    it('retries a waiting session once its time has come, and saves it as it was going to be saved', async () => {
      const store = cosmosLikeStore([waiting('sess-1', { endStatus: 'expired' })]);
      const fetchImpl = scriptedCoder({ user: [204] });

      now = NOW + CLEANUP_RETRY_BASE_MS - 1;
      expect(await sweep(store, fetchImpl)).toEqual(tally());
      expect(fetchImpl).not.toHaveBeenCalled();

      now = NOW + CLEANUP_RETRY_BASE_MS;
      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
      expect(coderCalls(fetchImpl)).toEqual([`GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`]);
      expect(store.get('lab_jobs', 'sess-1')).toMatchObject({ status: 'expired', userGone: true });
    });

    it('keeps an expired session waiting when Coder refuses, backs off more each time, and gives up the round after the last try', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const fetchImpl = scriptedCoder({ workspace: [202], user: [417] });
      const log = vi.fn();

      const retryAts = [];
      for (let attempt = 1; attempt < MAX_CLEANUP_ATTEMPTS; attempt += 1) {
        const result = await sweep(store, fetchImpl, { log });
        expect(result).toEqual(tally({ pending: 1 }));
        const record = store.get('lab_jobs', 'old-1');
        expect(record).toMatchObject({ status: 'cleanup_pending', endStatus: 'expired', cleanupAttempts: attempt });
        // After try n, the next waits n times the base: 2, 4, 6, 8 minutes.
        expect(record.retryAt).toBe(iso(now + CLEANUP_RETRY_BASE_MS * attempt));
        retryAts.push(record.retryAt);
        now = Date.parse(record.retryAt);
      }

      const last = await sweep(store, fetchImpl, { log });

      expect(last).toEqual(tally({ failed: 1 }));
      expect(store.get('lab_jobs', 'old-1')).toMatchObject({
        status: 'cleanup_failed',
        endStatus: 'expired',
        cleanupAttempts: MAX_CLEANUP_ATTEMPTS,
        workspaceGone: true,
        userGone: false,
        ttl: VISITOR_FAILED_DOC_TTL_SECONDS,
        // The ids stay, so a person can finish the clean-up by hand.
        coderUserId: coderId('u-old-1'),
        // Another round, an hour on (#1403, item 3).
        retryAt: iso(now + CLEANUP_REARM_MS),
      });
      expect(log.mock.calls.at(-1)[0]).toContain(`given up after ${MAX_CLEANUP_ATTEMPTS} tries in round 1`);
      for (const [line] of log.mock.calls) expect(line).not.toMatch(/old-1|ws-old-1|u-old-1/);
      // The workspace delete was asked for on the first try, and again after three refusals of the user in a row.
      expect(coderCalls(fetchImpl).filter((call) => call.startsWith('POST'))).toHaveLength(2);
      expect(retryAts).toHaveLength(MAX_CLEANUP_ATTEMPTS - 1);

      // Not looked at again before its next round, by the sweep or a stop.
      fetchImpl.mockClear();
      now += CLEANUP_REARM_MS - 1000;
      expect(await sweep(store, fetchImpl)).toEqual(tally());
      const handlers = makeHandlers({ store, fetchImpl, clock });
      const stop = await handlers.stopSession(stopRequest('old-1'));
      expect(JSON.parse(stop.body)).toEqual({ ok: true, status: 'ended', cleanup: 'failed' });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'old-1').status).toBe('cleanup_failed');
    });

    it('asks for the workspace delete again after three refusals of the user in a row, since the delete build may have failed (#1403, item 3)', async () => {
      const store = cosmosLikeStore([waiting('w-1', { userRefusals: 2 })]);
      // The first delete build failed, so the user is refused; asked again, Coder deletes the workspace.
      const fetchImpl = scriptedCoder({ workspace: [202], user: [417, 204] });
      const log = vi.fn();
      now = NOW + CLEANUP_RETRY_BASE_MS;

      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));
      expect(coderCalls(fetchImpl)).toEqual([`GET /api/v2/users/${coderId('u-w-1')}`, `DELETE /api/v2/users/${coderId('u-w-1')}`]);
      expect(store.get('lab_jobs', 'w-1')).toMatchObject({ status: 'cleanup_pending', workspaceGone: false, userRefusals: 0 });
      expect(store.get('lab_jobs', 'w-1').workspaceConfirmedBy).toBeUndefined();
      expect(log.mock.calls.at(-1)[0]).toContain('the workspace delete will be asked for again');

      fetchImpl.mockClear();
      now = Date.parse(store.get('lab_jobs', 'w-1').retryAt);
      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ finished: 1 }));
      expect(coderCalls(fetchImpl)).toEqual([`POST /api/v2/workspaces/${coderId('ws-w-1')}/builds`, `GET /api/v2/users/${coderId('u-w-1')}`, `DELETE /api/v2/users/${coderId('u-w-1')}`]);
      expect(store.get('lab_jobs', 'w-1')).toMatchObject({ status: 'ended', workspaceConfirmedBy: 'ok', userConfirmedBy: 'ok' });
    });

    it('counts only refusals in a row: a user delete that fails another way starts the count again', async () => {
      const store = cosmosLikeStore([waiting('w-2', { userRefusals: 2 })]);
      const fetchImpl = scriptedCoder({ user: ['timeout'] });
      now = NOW + CLEANUP_RETRY_BASE_MS;

      await sweep(store, fetchImpl);

      expect(store.get('lab_jobs', 'w-2')).toMatchObject({ workspaceGone: true, userRefusals: 0 });
    });

    it('takes a given-up record up again an hour later, as a new round, and finishes it when Coder lets go (#1403, item 3)', async () => {
      const store = cosmosLikeStore([
        waiting('f-1', { status: 'cleanup_failed', cleanupAttempts: MAX_CLEANUP_ATTEMPTS, retryAt: iso(NOW + CLEANUP_REARM_MS) }),
      ]);
      const fetchImpl = scriptedCoder({ user: [417] });

      now = NOW + CLEANUP_REARM_MS;
      expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
      expect(store.get('lab_jobs', 'f-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1, cleanupRounds: 1 });

      fetchImpl.mockImplementation(async (url, init) => (isUserRead(url, init) ? coderUserAnswer(url) : { ok: true, status: 204 }));
      now = Date.parse(store.get('lab_jobs', 'f-1').retryAt);
      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
      expect(store.get('lab_jobs', 'f-1').status).toBe('ended');
    });

    it('leaves a record for a person after the last round: no next round, and nothing calls Coder for it again', async () => {
      const store = cosmosLikeStore([waiting('f-2', { cleanupAttempts: MAX_CLEANUP_ATTEMPTS - 1, cleanupRounds: MAX_CLEANUP_ROUNDS })]);
      const fetchImpl = scriptedCoder({ user: [417] });
      const log = vi.fn();
      now = NOW + CLEANUP_RETRY_BASE_MS;

      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ failed: 1 }));
      const record = store.get('lab_jobs', 'f-2');
      expect(record).toMatchObject({ status: 'cleanup_failed', ttl: VISITOR_FAILED_DOC_TTL_SECONDS });
      expect(record.retryAt).toBeUndefined();
      expect(log.mock.calls.at(-1)[0]).toContain('given up for good');
      expect(log.mock.calls.at(-1)[0]).toContain('no longer counts against the visitor lab limit');

      fetchImpl.mockClear();
      now += 6 * 24 * 60 * 60 * 1000;
      expect(await sweep(store, fetchImpl)).toEqual(tally());
      const handlers = makeHandlers({ store, fetchImpl, clock });
      expect(JSON.parse((await handlers.stopSession(stopRequest('f-2'))).body).cleanup).toBe('failed');
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('takes over a claim whose holder never finished, once its lease has run out and not before', async () => {
      const stuck = activeSession('stuck-1', {
        status: 'ending',
        endStatus: 'ended',
        endedAt: iso(NOW),
        cleanupAttempts: 1,
        retryAt: iso(NOW + CLEANUP_LEASE_MS),
      });
      const store = cosmosLikeStore([stuck]);
      const fetchImpl = scriptedCoder();

      now = NOW + CLEANUP_LEASE_MS - 1;
      expect(await sweep(store, fetchImpl)).toEqual(tally());
      expect(fetchImpl).not.toHaveBeenCalled();

      now = NOW + CLEANUP_LEASE_MS + 1;
      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
      expect(store.get('lab_jobs', 'stuck-1')).toMatchObject({ status: 'ended', cleanupAttempts: 2 });
    });

    it('makes one set of Coder calls when two sweeps meet a waiting session at the same moment', async () => {
      const store = cosmosLikeStore([waiting('sess-1', { retryAt: iso(NOW) })]);
      const fetchImpl = scriptedCoder({ user: [204] });

      const [first, second] = await Promise.all([sweep(store, fetchImpl), sweep(store, fetchImpl)]);

      expect(first.finished + second.finished).toBe(1);
      expect(first.failed + second.failed).toBe(0);
      expect(coderCalls(fetchImpl)).toEqual([`GET /api/v2/users/${coderId('u-sess-1')}`, `DELETE /api/v2/users/${coderId('u-sess-1')}`]);
      expect(store.get('lab_jobs', 'sess-1').status).toBe('ended');
    });

    it('finishes, once Coder can be called, a session it could not clean when Coder could not', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const fetchImpl = scriptedCoder();

      expect(await sweep(store, fetchImpl, { config: null })).toEqual(tally({ pending: 1 }));
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'old-1')).toMatchObject({ status: 'cleanup_pending', workspaceGone: false });

      now += CLEANUP_RETRY_BASE_MS;
      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
      expect(coderCalls(fetchImpl)).toEqual([`POST /api/v2/workspaces/${coderId('ws-old-1')}/builds`, `GET /api/v2/users/${coderId('u-old-1')}`, `DELETE /api/v2/users/${coderId('u-old-1')}`]);
      expect(store.get('lab_jobs', 'old-1').status).toBe('expired');
    });

    it('logs by kind only, and carries on, when the waiting sessions cannot be listed', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const query = store.queryDocs.getMockImplementation();
      store.queryDocs.mockImplementation(async (container, sql, parameters) => {
        if (parameters.some((p) => p.name === '@dueIso')) {
          throw Object.assign(new Error('the account key is abc123'), { code: 503 });
        }
        return query(container, sql, parameters);
      });
      const log = vi.fn();

      const result = await sweep(store, scriptedCoder({ user: [204] }), { log });

      // The expired session was still ended; the failed listing was said once, and said no more than its kind.
      expect(result).toEqual(tally({ reaped: 1 }));
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).toContain('503');
      expect(log.mock.calls[0][0]).not.toContain('abc123');
    });

    it('runs from the status route, behind the answer, at most once in the retry interval', async () => {
      const first = waiting('sess-1', { retryAt: iso(NOW - 1000) });
      const second = waiting('sess-2', { retryAt: iso(NOW - 1000) });
      const store = cosmosLikeStore([first]);
      const fetchImpl = scriptedCoder({ user: [204] });
      const handlers = makeHandlers({ store, fetchImpl, clock });
      const status = () => handlers.getStatus({ headers: fromCaller(BOB) });

      expect((await status()).status).toBe(200);
      await vi.waitFor(() => expect(store.get('lab_jobs', 'sess-1').status).toBe('ended'));

      // Another waiting session appears; a status read inside the interval does not sweep for it.
      store.docs.set('lab_jobs/sess-2', { ...structuredClone(second), _etag: '"seed"' });
      now = NOW + RETRY_SWEEP_EVERY_MS - 1;
      await status();
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(store.get('lab_jobs', 'sess-2').status).toBe('cleanup_pending');

      now = NOW + RETRY_SWEEP_EVERY_MS;
      await status();
      await vi.waitFor(() => expect(store.get('lab_jobs', 'sess-2').status).toBe('ended'));
    });
  });

  describe('Coder calls have a timeout', () => {
    it('gives every call the broker makes, to provision and to delete, a signal that aborts after the timeout', async () => {
      const signals = [];
      const recording = vi.fn(async (url, init) => {
        signals.push(init?.signal);
        const target = String(url);
        if (target.endsWith('/api/v2/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
        if (target.endsWith('/api/v2/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        if (target.endsWith('/api/v2/users')) return { ok: true, json: async () => ({ id: coderId('u-1'), username: 'v-user1' }) };
        return { ok: true, json: async () => ({ id: coderId('ws-1') }), status: 202 };
      });
      await createVisitorCoderUser(recording, CODER, { username: 'v-a', email: 'a@x', password: 'p' });
      await createVisitorWorkspace(recording, CODER, { userId: coderId('u-1'), username: 'v-a', workspaceName: 'lab-lzb', labId: 'landing-zone-builder-output' });
      await deleteVisitorWorkspace(recording, CODER, coderId('ws-1'));
      await deleteVisitorUser(recording, CODER, coderId('u-1'));

      // user, templates, organizations, workspace, workspace delete, user delete
      expect(signals).toHaveLength(6);
      for (const signal of signals) expect(signal).toBeInstanceOf(AbortSignal);
    });

    it('uses ten seconds unless the config says otherwise', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout');
      expect(CODER_CALL_TIMEOUT_MS).toBe(10_000);

      await deleteVisitorUser(acceptingCoder(), CODER, coderId('u-1'));
      await deleteVisitorUser(acceptingCoder(), { ...CODER, timeoutMs: 25 }, coderId('u-1'));

      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([CODER_CALL_TIMEOUT_MS, 25]);
    });

    it('does not hold a sweep open on a Coder that never answers: the call times out and the session waits', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const hanging = vi.fn(
        (url, init) =>
          new Promise((resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(init.signal.reason));
          })
      );
      const log = vi.fn();

      const result = await sweep(store, hanging, { config: { ...CODER, timeoutMs: 25 }, log });

      expect(result).toEqual(tally({ pending: 1 }));
      expect(store.get('lab_jobs', 'old-1').status).toBe('cleanup_pending');
      expect(log.mock.calls[0][0]).toContain('workspace timeout');
    });
  });

  describe('what a claim writes, and who can take over', () => {
    it('writes the claim with a lease and a longer ttl than a finished record, so a retry can still find it', async () => {
      const store = cosmosLikeStore([activeSession('sess-1')]);
      const handlers = makeHandlers({ store, fetchImpl: scriptedCoder({ user: [417] }), clock });

      await handlers.stopSession(stopRequest('sess-1'));

      const [claim] = store.replaceDocIfMatch.mock.calls[0].slice(1);
      expect(claim).toMatchObject({
        status: 'ending',
        endStatus: 'ended',
        cleanupAttempts: 1,
        retryAt: iso(NOW + CLEANUP_LEASE_MS),
        ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
      });
      // A week, because nothing retries until someone visits.
      expect(VISITOR_PENDING_DOC_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
      expect(VISITOR_PENDING_DOC_TTL_SECONDS).toBeGreaterThan(VISITOR_DOC_TTL_SECONDS);
    });

    it('lets a stop take over a claim whose lease has run out, and not before', async () => {
      const stuck = activeSession('stuck-1', {
        status: 'ending',
        endStatus: 'ended',
        endedAt: iso(NOW),
        cleanupAttempts: 1,
        retryAt: iso(NOW + CLEANUP_LEASE_MS),
      });
      const store = cosmosLikeStore([stuck]);
      const fetchImpl = scriptedCoder();
      const handlers = makeHandlers({ store, fetchImpl, clock });

      now = NOW + CLEANUP_LEASE_MS - 1;
      expect((await handlers.stopSession(stopRequest('stuck-1'))).status).toBe(200);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'stuck-1').status).toBe('ending');

      now = NOW + CLEANUP_LEASE_MS;
      expect((await handlers.stopSession(stopRequest('stuck-1'))).status).toBe(200);
      expect(store.get('lab_jobs', 'stuck-1')).toMatchObject({ status: 'ended', cleanupAttempts: 2 });
    });

    it("keeps what a session was going to become when a stop retries it: an expired one finishes as expired, not ended", async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const fetchImpl = scriptedCoder({ workspace: [202], user: [417, 204] });
      expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
      const handlers = makeHandlers({ store, fetchImpl, clock });

      now = NOW + CLEANUP_RETRY_BASE_MS;
      await handlers.stopSession(stopRequest('old-1'));

      expect(store.get('lab_jobs', 'old-1')).toMatchObject({ status: 'expired', endStatus: 'expired' });
    });
  });

  describe('the sweep is bounded', () => {
    it('takes up no more than its limit of sessions, and the next sweep takes the rest', async () => {
      const store = cosmosLikeStore([expiredSession('old-1'), expiredSession('old-2'), expiredSession('old-3')]);
      const fetchImpl = scriptedCoder();

      const first = await reapExpiredVisitorSessions(store, fetchImpl, CODER, { nowIso: nowIso(), limit: 2 });
      expect(first).toEqual(tally({ reaped: 2 }));
      expect(store.get('lab_jobs', 'old-3').status).toBe('active');

      const second = await reapExpiredVisitorSessions(store, fetchImpl, CODER, { nowIso: nowIso(), limit: 2 });
      expect(second).toEqual(tally({ reaped: 1 }));
      expect(store.get('lab_jobs', 'old-3').status).toBe('expired');
      expect(MAX_SWEEP_SESSIONS).toBe(10);
    });

    it('runs from the status route at most once in the interval even when a session is past its hour', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const handlers = makeHandlers({ store, fetchImpl: scriptedCoder(), clock });
      const status = () => handlers.getStatus({ headers: fromCaller(BOB) });

      await status();
      await vi.waitFor(() => expect(store.get('lab_jobs', 'old-1').status).toBe('expired'));
      // The status read's own query, then the sweep's two (past their hour; due again).
      expect(store.queryDocs).toHaveBeenCalledTimes(3);

      store.docs.set('lab_jobs/old-2', { ...structuredClone(expiredSession('old-2')), _etag: '"seed"' });
      now = NOW + RETRY_SWEEP_EVERY_MS - 1;
      await status();
      await new Promise((resolve) => setTimeout(resolve, 30));
      // Only the status read's own query: no second sweep, so old-2 waits.
      expect(store.queryDocs).toHaveBeenCalledTimes(4);
      expect(store.get('lab_jobs', 'old-2').status).toBe('active');
    });

    it('runs from the start route too, behind the answer, when nothing is past its hour', async () => {
      const store = mockStore([waiting('sess-1', { retryAt: iso(NOW - 1000) })]);
      let users = 0;
      const coder = scriptedCoder({ user: [204] });
      const fetchImpl = vi.fn(async (url, init) => {
        const target = String(url);
        if (target.startsWith('https://challenges.cloudflare.com/')) {
          return { ok: true, json: async () => ({ success: true, hostname: 'hybridcloudworks.com', action: 'visitor-session' }) };
        }
        if (target.endsWith('/api/v2/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
        if (target.endsWith('/api/v2/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        if (target.endsWith('/api/v2/users')) {
          users += 1;
          return { ok: true, json: async () => ({ id: `u-new-${users}`, username: `v-new${users}` }) };
        }
        if (/\/members\/[^/]+\/workspaces$/.test(target)) return { ok: true, json: async () => ({ id: `ws-new-${users}` }) };
        return coder(url, init);
      });
      const handlers = makeHandlers({ store, fetchImpl, clock });

      const res = await handlers.startSession({
        headers: fromCaller(BOB, { origin: SITE }),
        json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
      });

      expect(res.status).toBe(201);
      await vi.waitFor(() => expect(store.get('lab_jobs', 'sess-1').status).toBe('ended'));
    });
  });

  describe('Coder paths and timeouts', () => {
    it('gives the calls that provision a session longer than the ones that delete', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout');
      const answering = vi.fn(async (url) =>
        String(url).endsWith('/api/v2/users')
          ? { ok: true, json: async () => ({ id: coderId('u-1'), username: 'v-a' }) }
          : { ok: true }
      );
      expect(CODER_PROVISION_TIMEOUT_MS).toBe(30_000);

      await createVisitorCoderUser(answering, CODER, { username: 'v-a', email: 'a@x', password: 'p' });
      await createVisitorCoderUser(answering, { ...CODER, timeoutMs: 25 }, { username: 'v-a', email: 'a@x', password: 'p' });
      await deleteVisitorUser(answering, CODER, coderId('u-1'));

      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([CODER_PROVISION_TIMEOUT_MS, 25, CODER_CALL_TIMEOUT_MS]);
    });

    it.each([
      ['a path climb', '..'],
      ['a single dot', '.'],
      ['a slash', 'ws/../x'],
      ['a question mark', 'a?b'],
      ['a hash', 'a#b'],
      ['a percent escape', 'a%2Fb'],
      ['a space', 'a b'],
      ['Coder\'s name for the caller\'s own account', 'me'],
      ['that name in capitals', 'ME'],
      ['a number', 42],
    ])('never sends %s as a workspace id or a user id to Coder, and leaves the session waiting', async (_name, unsafe) => {
      const store = cosmosLikeStore([expiredSession('bad-w'), expiredSession('bad-u')]);
      store.docs.set('lab_jobs/bad-w', { ...store.get('lab_jobs', 'bad-w'), workspaceId: unsafe });
      store.docs.set('lab_jobs/bad-u', { ...store.get('lab_jobs', 'bad-u'), coderUserId: unsafe });
      const fetchImpl = scriptedCoder();
      const log = vi.fn();

      const result = await sweep(store, fetchImpl, { log });

      expect(result).toEqual(tally({ pending: 2 }));
      // The only calls are the good half of the second record: its workspace delete, never its user delete.
      expect(fetchImpl.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([`/api/v2/workspaces/${coderId('ws-bad-u')}/builds`]);
      expect(store.get('lab_jobs', 'bad-w')).toMatchObject({ status: 'cleanup_pending' });
      expect(store.get('lab_jobs', 'bad-u')).toMatchObject({ status: 'cleanup_pending', workspaceGone: true, userGone: false });
      const lines = log.mock.calls.map(([line]) => line).join('\n');
      expect(lines).toContain('workspace invalid id, user skipped');
      expect(lines).toContain('workspace ok, user invalid id');
    });

    it('writes a UUID into the path as it is, in either case, and refuses an id that merely looks like one (#1403)', async () => {
      const store = cosmosLikeStore([expiredSession('old-1'), expiredSession('old-2')]);
      store.docs.set('lab_jobs/old-1', {
        ...store.get('lab_jobs', 'old-1'),
        workspaceId: '88888888-7933-4665-AEF2-2393F84A0D05',
        coderUserId: '88888888-7933-4665-aef2-2393f84a0d05',
      });
      // A plausible name is not an id: the old rule (any one path segment) let it through.
      store.docs.set('lab_jobs/old-2', { ...store.get('lab_jobs', 'old-2'), workspaceId: 'ws-1_a.b', coderUserId: 'v-0123456789ab' });
      const fetchImpl = scriptedCoder();
      const log = vi.fn();

      await sweep(store, fetchImpl, { log });

      expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
        `${CODER.base}/api/v2/workspaces/88888888-7933-4665-AEF2-2393F84A0D05/builds`,
        `${CODER.base}/api/v2/users/88888888-7933-4665-aef2-2393f84a0d05`,
        `${CODER.base}/api/v2/users/88888888-7933-4665-aef2-2393f84a0d05`,
      ]);
      expect(store.get('lab_jobs', 'old-1').status).toBe('expired');
      expect(store.get('lab_jobs', 'old-2').status).toBe('cleanup_pending');
      expect(log.mock.calls.map(([line]) => line).join('\n')).toContain('workspace invalid id, user skipped');
    });

    it('reads the user back by its id before the delete, and deletes only the user Coder answers with (#1403)', async () => {
      const answers = [
        ['the id asked for under a visitor name', { id: coderId('u-rb-1'), username: 'v-0123456789ab' }, 'ok', 'expired'],
        ['another id', { id: coderId('u-other'), username: 'v-0123456789ab' }, 'user lookup mismatch', 'cleanup_pending'],
        ['the id under a name that is not a visitor\'s', { id: coderId('u-rb-1'), username: 'admin' }, 'user lookup mismatch', 'cleanup_pending'],
        ['no user at all (404)', 404, 'gone', 'expired'],
        ['a refusal (500)', 500, 'user lookup HTTP 500', 'cleanup_pending'],
      ];
      for (const [name, answer, word, status] of answers) {
        const store = cosmosLikeStore([expiredSession('rb-1')]);
        const fetchImpl = vi.fn(async (url, init) => {
          if (!isUserRead(url, init)) return { ok: true, status: 200 };
          return typeof answer === 'number' ? { ok: false, status: answer } : { ok: true, status: 200, json: async () => answer };
        });
        const log = vi.fn();

        await sweep(store, fetchImpl, { log });

        const deletes = fetchImpl.mock.calls.filter(([, init]) => init?.method === 'DELETE').length;
        expect(deletes, name).toBe(word === 'ok' ? 1 : 0);
        expect(store.get('lab_jobs', 'rb-1').status, name).toBe(status);
        // A clean-up that finished on accepted deletes writes no line; every other outcome names the user's word.
        if (word !== 'ok') expect(log.mock.calls.map(([line]) => line).join('\n'), name).toContain(`user ${word}`);
        else expect(log, name).not.toHaveBeenCalled();
      }
    });

    it('never follows a redirect: every call to Coder is made with redirect "error" (#1403)', async () => {
      const store = cosmosLikeStore([expiredSession('old-1')]);
      const fetchImpl = acceptingCoder();
      await sweep(store, fetchImpl);
      const recording = vi.fn(async (url, init) => {
        const target = String(url);
        if (target.endsWith('/api/v2/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
        if (target.endsWith('/api/v2/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        if (target.endsWith('/api/v2/users')) return { ok: true, json: async () => ({ id: coderId('u-1'), username: 'v-0123456789ab' }) };
        return { ok: true, json: async () => ({ id: coderId('ws-1') }), status: 202 };
      });
      await createVisitorCoderUser(recording, CODER, { username: 'v-0123456789ab', email: 'a@x', password: 'p' });
      await createVisitorWorkspace(recording, CODER, { userId: coderId('u-1'), username: 'v-0123456789ab', workspaceName: 'lab-lzb', labId: 'landing-zone-builder-output' });

      const inits = [...fetchImpl.mock.calls, ...recording.mock.calls].map(([, init]) => init);
      // The sweep's three calls (workspace delete, user read, user delete) and the four that provision.
      expect(inits).toHaveLength(7);
      for (const init of inits) expect(init.redirect).toBe('error');
    });
  });

  describe('what a stored record is trusted to say', () => {
    it('tells an id from something else: a UUID and nothing else, and the two names by their own shapes (#1403)', () => {
      for (const ok of ['88888888-7933-4665-aef2-2393f84a0d05', '88888888-7933-4665-AEF2-2393F84A0D05', coderId('anything')]) {
        expect(isCoderId(ok), ok).toBe(true);
      }
      for (const bad of ['', '.', '..', 'ws-1', 'u-old-1', 'lab-lzb', 'v-aaaaaaaaaaaa', 'a.b_c', 'a/b', 'a b', 'me', '88888888-7933-4665-aef2-2393f84a0d0', '88888888-7933-4665-aef2-2393f84a0d05\n', '88888888793346650aef22393f84a0d05', null, undefined, 7, {}]) {
        expect(isCoderId(bad), String(bad)).toBe(false);
      }
      expect(isVisitorUsername('v-0123456789ab')).toBe(true);
      for (const bad of ['v-0123456789a', 'v-0123456789abc', 'V-0123456789AB', 'admin', 'me', 'v-0123456789ab/x', 7, null]) {
        expect(isVisitorUsername(bad), String(bad)).toBe(false);
      }
      for (const ok of Object.values(VALID_LAB_WORKSPACES)) expect(isLabWorkspaceName(ok), ok).toBe(true);
      for (const bad of ['lab-other', 'lab-lzb/x', '..', 'me', '', 7, null]) expect(isLabWorkspaceName(bad), String(bad)).toBe(false);
    });

    it('takes only ended or expired for what a session becomes, whatever the record says', async () => {
      const store = cosmosLikeStore([
        expiredSession('weird-1'),
        { ...expiredSession('weird-2') },
      ]);
      store.docs.set('lab_jobs/weird-1', { ...store.get('lab_jobs', 'weird-1'), status: 'cleanup_pending', endStatus: 'active', retryAt: iso(NOW - 1000), workspaceGone: true, userGone: true });
      store.docs.set('lab_jobs/weird-2', { ...store.get('lab_jobs', 'weird-2'), status: 'cleanup_pending', endStatus: 'cleanup_failed', retryAt: iso(NOW - 1000), workspaceGone: true, userGone: true });

      await sweep(store, scriptedCoder());

      // Not `active` (which every later sweep would pick up again) and not a made-up status.
      expect(store.get('lab_jobs', 'weird-1').status).toBe('expired');
      expect(store.get('lab_jobs', 'weird-2').status).toBe('expired');
    });

    it('counts a try that is not a count (negative, fractional, text) as the first, so the bound is reached', async () => {
      for (const attempts of [-50, 1.5, '3', null, Number.NaN]) {
        const store = cosmosLikeStore([expiredSession('count-1')]);
        store.docs.set('lab_jobs/count-1', { ...store.get('lab_jobs', 'count-1'), cleanupAttempts: attempts });

        await sweep(store, vi.fn(async () => ({ ok: false, status: 500 })));

        expect(store.get('lab_jobs', 'count-1').cleanupAttempts, String(attempts)).toBe(1);
      }
    });

    it('says only the shape of an error: a status, a system code or a class, never a host name or an id', () => {
      const kind = (code, name) => errorKind(Object.assign(new Error('text'), { code, name }));
      expect(kind(503, 'Error')).toBe('503');
      expect(kind('ECONNRESET', 'Error')).toBe('ECONNRESET');
      expect(kind(undefined, 'TimeoutError')).toBe('TimeoutError');
      expect(errorKind(new TypeError('x'))).toBe('TypeError');
      for (const leaky of [
        'myaccount.documents.azure.com',
        '88888888-7933-4665-aef2-2393f84a0d05',
        'sess-secretid-1',
        'the key is abc123 !',
        'ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH',
        '',
      ]) {
        expect(kind(leaky, 'Error'), leaky).toBe('error');
      }
      expect(errorKind(null)).toBe('error');
      expect(errorKind('a string')).toBe('error');
      expect(errorKind({})).toBe('error');
    });

    it('keeps the lease at least as long as the Coder calls of a full sweep at their timeouts (the database calls are not counted in it: the lease runs from the sweep start, a margin left to #1403)', () => {
      expect(MAX_SWEEP_SESSIONS * 3 * CODER_CALL_TIMEOUT_MS).toBeLessThanOrEqual(CLEANUP_LEASE_MS);
    });
  });

  describe('a start that fails after Coder made the visitor\'s user', () => {
    // Coder can finish a create the client has stopped waiting for, so a start
    // whose workspace call timed out may have left a workspace as well as the
    // user, and the answer that would have named it never came.
    const NEW_USER = { id: coderId('u-new'), username: 'v-newuser1' };

    /** Turnstile, and a Coder that makes the user and then does what the test says to the workspace call. */
    function startFetch({ workspace = 'timeout', user = 'ok' } = {}) {
      return vi.fn(async (url) => {
        const target = String(url);
        if (target.startsWith('https://challenges.cloudflare.com/')) {
          return { ok: true, json: async () => ({ success: true, hostname: 'hybridcloudworks.com', action: 'visitor-session' }) };
        }
        if (target.endsWith('/api/v2/templates')) return { ok: true, json: async () => [{ id: 't1', name: 'hcw-lab' }] };
        if (target.endsWith('/api/v2/organizations')) return { ok: true, json: async () => [{ id: 'org-1' }] };
        if (target.endsWith('/api/v2/users')) {
          if (user === 'refused') return { ok: false, status: 500, text: async () => 'boom' };
          if (user === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
          return { ok: true, json: async () => NEW_USER };
        }
        if (/\/members\/[^/]+\/workspaces$/.test(target)) {
          if (workspace === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
          if (workspace === 'refused') return { ok: false, status: 400, text: async () => 'workspace limit reached' };
        }
        return { ok: true, json: async () => ({ id: coderId('ws-new') }) };
      });
    }

    const startAsAlice = (handlers, context) =>
      handlers.startSession(
        {
          headers: fromCaller(ALICE, { origin: SITE }),
          json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: TOKEN }),
        },
        context
      );
    const jobDocs = (store) =>
      [...store.docs.entries()].filter(([path]) => path.startsWith('lab_jobs/')).map(([, doc]) => doc);

    it('answers 502 and keeps a note for the sweep, with the user and the workspace name and no workspace id, when the workspace call times out', async () => {
      const store = mockStore();
      const context = { error: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl: startFetch({ workspace: 'timeout' }), clock });

      const res = await startAsAlice(handlers, context);

      expect(res.status).toBe(502);
      expect(JSON.parse(res.body).code).toBe(DOOR_CODES.coder_unavailable);
      const [note, ...others] = jobDocs(store);
      expect(others).toEqual([]);
      expect(note).toMatchObject({
        type: 'visitor-session',
        status: 'cleanup_pending',
        endStatus: 'ended',
        startFailed: true,
        labId: 'landing-zone-builder-output',
        coderUserId: NEW_USER.id,
        coderUsername: NEW_USER.username,
        workspaceName: 'lab-lzb',
        cleanupAttempts: 0,
        workspaceGone: false,
        userGone: false,
        // Not at once: a create Coder is still finishing is given time to finish.
        retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
        ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
      });
      // Nothing that would let a visitor reach it, and nothing it does not have.
      expect(note.workspaceId).toBeUndefined();
      expect(note.clientHash).toBeUndefined();
      expect(note.accessUrl).toBeUndefined();
      for (const [line, detail] of context.error.mock.calls) {
        expect(`${line} ${detail ?? ''}`).not.toMatch(/u-new|v-newuser1|ws-new/);
      }
    });

    it('keeps the same note when Coder refuses the workspace outright, so the user is not left behind either', async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: startFetch({ workspace: 'refused' }), clock });

      expect((await startAsAlice(handlers, { error: vi.fn() })).status).toBe(502);

      expect(jobDocs(store)).toHaveLength(1);
      expect(jobDocs(store)[0]).toMatchObject({ status: 'cleanup_pending', coderUserId: NEW_USER.id, startFailed: true });
    });

    it("keeps a note with the user's name when the user create fails, since Coder may have made the user anyway (#1403, item 2)", async () => {
      for (const user of ['refused', 'timeout']) {
        const store = mockStore();
        const fetchImpl = startFetch({ user });
        const handlers = makeHandlers({ store, fetchImpl, clock });

        expect((await startAsAlice(handlers, { error: vi.fn() })).status).toBe(502);

        const [note, ...others] = jobDocs(store);
        expect(others).toEqual([]);
        // No workspace was asked for, so that half is done and the note holds no lab slot.
        expect(note).toMatchObject({ status: 'cleanup_pending', startFailed: true, workspaceName: 'lab-lzb', userGone: false, workspaceGone: true });
        // The name the broker chose and sent to Coder; there is no id, since no answer gave one.
        const sent = JSON.parse(fetchImpl.mock.calls.find(([url]) => String(url).endsWith('/api/v2/users'))[1].body);
        expect(note.coderUsername).toBe(sent.username);
        expect(note.coderUsername).toMatch(VISITOR_USERNAME_SHAPE);
        expect(note.coderUserId).toBeUndefined();
        expect(note.clientHash).toBeUndefined();
      }
    });

    it('writes the record before it asks Coder for anything, so even a call that never answers leaves one (#1403, item 2)', async () => {
      const store = mockStore();
      const seen = [];
      const inner = startFetch({ workspace: 'ok' });
      const fetchImpl = vi.fn(async (url, init) => {
        if (String(url).startsWith(CODER.base)) seen.push(jobDocs(store).map((d) => d.status));
        return inner(url, init);
      });
      const handlers = makeHandlers({ store, fetchImpl, clock });

      expect((await startAsAlice(handlers)).status).toBe(201);

      // Every Coder call found one record, `provisioning`, until the session was saved over it.
      expect(seen.length).toBeGreaterThan(0);
      for (const statuses of seen) expect(statuses).toEqual(['provisioning']);
      const [session, ...others] = jobDocs(store);
      expect(others).toEqual([]);
      expect(session).toMatchObject({ status: 'active', ttl: VISITOR_DOC_TTL_SECONDS });
      expect(session.retryAt).toBeUndefined();
    });

    it.each([
      ['plainly refused (429, too many requests)', 429, 0],
      ['given no clear answer (503, so it may have been written)', 503, 0],
    ])('answers 503, asks Coder for nothing, and gives the start back when the record cannot be written: %s', async (_name, code, count) => {
      const store = mockStore();
      const create = store.createDoc.getMockImplementation();
      store.createDoc.mockImplementation(async (container, doc) => {
        if (container === 'lab_jobs') throw Object.assign(new Error('cosmos is down'), { code });
        return create(container, doc);
      });
      const fetchImpl = startFetch({ workspace: 'ok' });
      const context = { error: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl, clock });

      const res = await startAsAlice(handlers, context);

      expect(res.status).toBe(503);
      expect(coderCallsOf(fetchImpl)).toEqual([]);
      expect(usedStarts(store, `visitor-quota:${ALICE_KEY}:2026-10-17`)).toBe(count);
      expect(context.error.mock.calls.map(([line]) => line)).toEqual([`visitor-session: a start could not be recorded (${code})`]);
    });

    it('still answers 502, and says by kind only that the note was not written, when the store cannot take it; the record stays for the sweep', async () => {
      const store = mockStore();
      const replace = store.replaceDocIfMatch.getMockImplementation();
      store.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
        if (container === 'lab_jobs') throw Object.assign(new Error('cosmos is down for u-new'), { code: 503 });
        return replace(container, doc, options);
      });
      const context = { error: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl: startFetch({ workspace: 'timeout' }), clock });

      const res = await startAsAlice(handlers, context);

      expect(res.status).toBe(502);
      const lines = context.error.mock.calls.map(([line]) => line);
      expect(lines).toEqual([
        'visitor-session: a start failed at the workspace (TimeoutError)',
        'visitor-session: a failed start could not be noted for clean-up (503)',
      ]);
      expect(lines.join(' ')).not.toMatch(/u-new|cosmos is down/);
      // The record written before the first Coder call is still there; the sweep takes it after its lease.
      const [left] = jobDocs(store);
      expect(left).toMatchObject({ status: 'provisioning', retryAt: iso(NOW + PROVISION_LEASE_MS) });
    });

    it('answers 502 and notes both ids when Coder made both and the session could not be saved (#1403, item 2)', async () => {
      const store = mockStore();
      const replace = store.replaceDocIfMatch.getMockImplementation();
      let first = true;
      store.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
        if (container === 'lab_jobs' && first) {
          first = false;
          throw Object.assign(new Error('throttled'), { code: 429 });
        }
        return replace(container, doc, options);
      });
      const context = { error: vi.fn() };
      const handlers = makeHandlers({ store, fetchImpl: startFetch({ workspace: 'ok' }), clock });

      const res = await startAsAlice(handlers, context);

      expect(res.status).toBe(502);
      expect(context.error.mock.calls[0][0]).toBe('visitor-session: a start failed at saving the session (429)');
      const [note] = jobDocs(store);
      expect(note).toMatchObject({
        status: 'cleanup_pending',
        startFailed: true,
        coderUserId: NEW_USER.id,
        workspaceId: coderId('ws-new'),
        workspaceGone: false,
      });
      expect(note.accessUrl).toBeUndefined();
      expect(note.clientHash).toBeUndefined();
      expect(usedStarts(store, `visitor-quota:${ALICE_KEY}:2026-10-17`)).toBe(0);
    });

    it('gives the daily start back when a start fails, so a failed build costs the visitor nothing (#1400, item 1)', async () => {
      const store = mockStore();
      const handlers = makeHandlers({ store, fetchImpl: startFetch({ workspace: 'refused' }), clock });

      for (let i = 0; i < 3; i += 1) expect((await startAsAlice(handlers, { error: vi.fn() })).status).toBe(502);

      expect(usedStarts(store, `visitor-quota:${ALICE_KEY}:2026-10-17`)).toBe(0);
      const working = makeHandlers({ store, fetchImpl: startFetch({ workspace: 'ok' }), clock });
      expect((await startAsAlice(working)).status).toBe(201);
    });

    it('refuses a second start by the same visitor while their first is being set up, without spending a start', async () => {
      const store = mockStore();
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const inner = startFetch({ workspace: 'ok' });
      const fetchImpl = vi.fn(async (url, init) => {
        if (String(url).endsWith('/api/v2/users')) await gate;
        return inner(url, init);
      });
      const handlers = makeHandlers({ store, fetchImpl, clock });

      const first = startAsAlice(handlers);
      await vi.waitFor(() => expect(jobDocs(store)).toHaveLength(1));
      const second = await startAsAlice(handlers);
      release();

      expect(second.status).toBe(409);
      expect(JSON.parse(second.body).code).toBe(DOOR_CODES.start_in_progress);
      expect((await first).status).toBe(201);
      expect(usedStarts(store, `visitor-quota:${ALICE_KEY}:2026-10-17`)).toBe(1);
    });

    it('is not a session anyone can see or end: the status shows none and a stop is a 404 that calls nothing', async () => {
      const store = mockStore();
      const fetchImpl = startFetch({ workspace: 'timeout' });
      const handlers = makeHandlers({ store, fetchImpl, clock });
      await startAsAlice(handlers, { error: vi.fn() });
      const [note] = jobDocs(store);
      fetchImpl.mockClear();

      const status = JSON.parse((await handlers.getStatus({ headers: fromCaller(ALICE) })).body);
      const stop = await handlers.stopSession(stopRequest(note.id, ALICE));

      expect(status.session).toBeNull();
      expect(stop.status).toBe(404);
      expect(coderCallsOf(fetchImpl)).toEqual([]);
      expect(store.get('lab_jobs', note.id).status).toBe('cleanup_pending');
    });

    function coderCallsOf(fetchImpl) {
      return fetchImpl.mock.calls
        .filter(([url, init]) => String(url).startsWith(CODER.base) && init?.method !== 'GET')
        .map(([url, init]) => `${init.method} ${new URL(url).pathname}`);
    }
  });

  describe('the sweep finds the workspace of a start that failed, by its owner and name', () => {
    const OWNER = { id: coderId('u-fail-1'), name: 'v-aaaaaaaaaaaa' };
    const LOOKUP_PATH = `GET /api/v2/users/${OWNER.name}/workspace/lab-lzb`;
    const foundWorkspace = (overrides = {}) => ({
      id: coderId('ws-found'),
      name: 'lab-lzb',
      owner_id: OWNER.id,
      owner_name: OWNER.name,
      ...overrides,
    });

    /** A start that failed, as `noteUnfinishedStart` writes it, due for its first try. */
    const unfinishedStart = (id = 'fail-1', overrides = {}) => ({
      id,
      type: 'visitor-session',
      status: 'cleanup_pending',
      endStatus: 'ended',
      startFailed: true,
      labId: 'landing-zone-builder-output',
      coderUserId: OWNER.id,
      coderUsername: OWNER.name,
      workspaceName: 'lab-lzb',
      createdAt: iso(NOW),
      endedAt: iso(NOW),
      cleanupAttempts: 0,
      workspaceGone: false,
      userGone: false,
      cleanupAt: iso(NOW),
      retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
      ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
      ...overrides,
    });

    /**
     * Coder with a scripted answer to each of the three calls: the lookup (a workspace object, a status
     * number, or 'timeout' or 'network'), the workspace delete and the user delete (statuses). The last repeats.
     */
    function coderWithLookup({ lookup = [foundWorkspace()], workspace = [202], user = [204] } = {}) {
      const queues = { lookup: [...lookup], workspace: [...workspace], user: [...user] };
      const next = (name) => (queues[name].length > 1 ? queues[name].shift() : queues[name][0]);
      const statusAnswer = (status) => ({ ok: status >= 200 && status < 300, status });
      return vi.fn(async (url, init) => {
        const target = String(url);
        if (init?.method === 'GET' && /\/api\/v2\/users\/[^/]+\/workspace\/[^/]+$/.test(target)) {
          const answer = next('lookup');
          if (answer === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
          if (answer === 'network') throw new TypeError('fetch failed');
          if (typeof answer === 'number') return statusAnswer(answer);
          return { ok: true, status: 200, json: async () => answer };
        }
        if (target.includes('/builds')) return statusAnswer(next('workspace'));
        if (init?.method === 'DELETE' && /\/api\/v2\/users\/[^/]+$/.test(target)) return statusAnswer(next('user'));
        if (isUserRead(url, init)) return coderUserAnswer(url, OWNER.name);
        return { ok: true, status: 200 };
      });
    }

    /** Every Coder call, reads included. */
    const allCalls = (fetchImpl) => fetchImpl.mock.calls.map(([url, init]) => `${init?.method} ${new URL(url).pathname}`);

    const dueAt = NOW + CLEANUP_RETRY_BASE_MS;

    it('looks the workspace up, deletes the one it found by its id, then the user, and saves the session as over', async () => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup();
      now = dueAt;

      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));

      expect(allCalls(fetchImpl)).toEqual([LOOKUP_PATH, `POST /api/v2/workspaces/${coderId('ws-found')}/builds`, `GET /api/v2/users/${OWNER.id}`, `DELETE /api/v2/users/${OWNER.id}`]);
      expect(store.get('lab_jobs', 'fail-1')).toMatchObject({
        status: 'ended',
        workspaceId: coderId('ws-found'),
        workspaceGone: true,
        userGone: true,
      });
    });

    it('keeps the id it found when the user delete is refused, so the next try deletes only the user', async () => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup({ user: [417, 204] });
      now = dueAt;

      expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
      expect(store.get('lab_jobs', 'fail-1')).toMatchObject({ status: 'cleanup_pending', workspaceId: coderId('ws-found'), workspaceGone: true });
      fetchImpl.mockClear();

      now = dueAt + CLEANUP_RETRY_BASE_MS;
      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
      expect(allCalls(fetchImpl)).toEqual([`GET /api/v2/users/${OWNER.id}`, `DELETE /api/v2/users/${OWNER.id}`]);
      expect(store.get('lab_jobs', 'fail-1').status).toBe('ended');
    });

    it('takes the workspace as gone for this try when Coder has none, and lets the user delete confirm it', async () => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup({ lookup: [404] });
      now = dueAt;

      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));

      expect(allCalls(fetchImpl)).toEqual([LOOKUP_PATH, `GET /api/v2/users/${OWNER.id}`, `DELETE /api/v2/users/${OWNER.id}`]);
      expect(store.get('lab_jobs', 'fail-1')).toMatchObject({ status: 'ended', workspaceGone: true, userGone: true });
    });

    it('does not save "gone" from a lookup that found nothing: a workspace that turns up later is found by the next try', async () => {
      const store = cosmosLikeStore([unfinishedStart()]);
      // First try: no workspace yet, and Coder refuses the user (it has one by now). Second try: found.
      const fetchImpl = coderWithLookup({ lookup: [404, foundWorkspace()], user: [417, 204] });
      now = dueAt;

      expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
      const waitingRecord = store.get('lab_jobs', 'fail-1');
      expect(waitingRecord).toMatchObject({ status: 'cleanup_pending', workspaceGone: false });
      expect(waitingRecord.workspaceId).toBeUndefined();
      fetchImpl.mockClear();

      now = dueAt + CLEANUP_RETRY_BASE_MS;
      expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
      expect(allCalls(fetchImpl)).toEqual([LOOKUP_PATH, `POST /api/v2/workspaces/${coderId('ws-found')}/builds`, `GET /api/v2/users/${OWNER.id}`, `DELETE /api/v2/users/${OWNER.id}`]);
      expect(store.get('lab_jobs', 'fail-1').status).toBe('ended');
    });

    it.each([
      ['a workspace owned by someone else', { owner_id: coderId('u-someone-else') }],
      ['a workspace with another name', { name: 'lab-tfv' }],
      ['an answer with no id', { id: undefined }],
      ['an answer whose id is not text', { id: 42 }],
    ])('never deletes %s: nothing is deleted, the user delete is not asked for, and the session waits', async (_name, overrides) => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup({ lookup: [foundWorkspace(overrides)] });
      const log = vi.fn();
      now = dueAt;

      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));

      expect(allCalls(fetchImpl)).toEqual([LOOKUP_PATH]);
      expect(store.get('lab_jobs', 'fail-1')).toMatchObject({ status: 'cleanup_pending', workspaceGone: false });
      expect(log.mock.calls[0][0]).toContain('workspace lookup mismatch, user skipped');
      expect(log.mock.calls[0][0]).not.toMatch(/someone-else|lab-tfv|fail-1|u-fail-1|ws-found/);
    });

    it.each([
      ['a refusal (HTTP 500)', 500, 'workspace lookup HTTP 500, user skipped'],
      ['a timeout', 'timeout', 'workspace lookup timeout, user skipped'],
      ['a network failure', 'network', 'workspace lookup network, user skipped'],
    ])('deletes nothing and waits when the lookup gets %s from Coder', async (_name, answer, logged) => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup({ lookup: [answer] });
      const log = vi.fn();
      now = dueAt;

      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));

      expect(allCalls(fetchImpl)).toEqual([LOOKUP_PATH]);
      expect(log.mock.calls[0][0]).toContain(logged);
    });

    it('waits, without calling Coder, when Coder cannot be called at all', async () => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup();
      now = dueAt;

      expect(await sweep(store, fetchImpl, { config: null })).toEqual(tally({ pending: 1 }));

      expect(fetchImpl).not.toHaveBeenCalled();
      expect(store.get('lab_jobs', 'fail-1').status).toBe('cleanup_pending');
    });

    it('gives up after the last try, like any other session, when the lookup never gets an answer', async () => {
      const store = cosmosLikeStore([unfinishedStart()]);
      const fetchImpl = coderWithLookup({ lookup: [500] });
      now = dueAt;

      for (let attempt = 1; attempt < MAX_CLEANUP_ATTEMPTS; attempt += 1) {
        expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
        now = Date.parse(store.get('lab_jobs', 'fail-1').retryAt);
      }
      expect(await sweep(store, fetchImpl)).toEqual(tally({ failed: 1 }));

      expect(store.get('lab_jobs', 'fail-1')).toMatchObject({ status: 'cleanup_failed', ttl: VISITOR_FAILED_DOC_TTL_SECONDS });
      expect(allCalls(fetchImpl).every((call) => call === LOOKUP_PATH)).toBe(true);
    });

    it('looks nothing up for a session that has a workspace id, or has no workspace name to look for', async () => {
      const store = cosmosLikeStore([
        expiredSession('old-1'), // a running session's record: it has the id (and no name)
        unfinishedStart('has-id', { workspaceId: coderId('ws-known'), coderUserId: coderId('u-known') }),
        unfinishedStart('no-name', { workspaceName: undefined, coderUserId: coderId('u-noname') }),
      ]);
      const fetchImpl = coderWithLookup();
      now = dueAt;

      await sweep(store, fetchImpl);

      expect(allCalls(fetchImpl).filter((call) => call.includes('/workspace/'))).toEqual([]);
      expect(allCalls(fetchImpl)).toEqual(
        expect.arrayContaining([`POST /api/v2/workspaces/${coderId('ws-known')}/builds`, `GET /api/v2/users/${coderId('u-noname')}`, `DELETE /api/v2/users/${coderId('u-noname')}`])
      );
      expect(store.get('lab_jobs', 'no-name')).toMatchObject({ status: 'ended', workspaceGone: true });
    });

    it.each([
      ['a user name with a path climb in it', { coderUsername: 'v-a/../b?c' }],
      ['a user name that is "me"', { coderUsername: 'me' }],
      ['a workspace name with a space in it', { workspaceName: 'lab x' }],
      ['a workspace name that is two dots', { workspaceName: '..' }],
      // Plainly a name, and not one of the labs' (#1403): another person's workspace, say.
      ['a workspace name that is not one of the labs', { workspaceName: 'lab-other' }],
      ['a user name of another shape than the broker makes', { coderUsername: 'v-0123456789' }],
    ])('does not look a workspace up by %s, and does not delete anything', async (_name, overrides) => {
      const store = cosmosLikeStore([unfinishedStart('odd', overrides)]);
      const fetchImpl = coderWithLookup({ lookup: [foundWorkspace()] });
      const log = vi.fn();
      now = dueAt;

      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));

      expect(fetchImpl).not.toHaveBeenCalled();
      expect(log.mock.calls[0][0]).toContain('workspace lookup invalid name, user skipped');
    });

    it('writes the visitor\'s name and the workspace\'s name into the lookup path as they are', async () => {
      const store = cosmosLikeStore([unfinishedStart('odd', { coderUsername: 'v-0a1b2c3d4e5f', workspaceName: 'lab-tfv' })]);
      const fetchImpl = coderWithLookup({ lookup: [404] });
      now = dueAt;

      await sweep(store, fetchImpl);

      expect(String(fetchImpl.mock.calls[0][0])).toBe(`${CODER.base}/api/v2/users/v-0a1b2c3d4e5f/workspace/lab-tfv`);
    });
  });
});
