/**
 * The lab host holds a fixed number of workspaces (CODER_MAX_WORKSPACES, 5
 * unless set). A visitor's start is refused, with a plain sentence, when that
 * many are already up or coming up, whoever they belong to. What must hold:
 * the count is everyone's workspaces, not only visitors'; a full host refuses
 * before anything is made; a count that cannot be read refuses too; and the
 * live routes have the check switched on.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runCosmosQuery } from '../../../test/cosmos-predicate.js';
import { memoryStore } from '../../../test/memory-store.js';
import { createClientIdentity } from '../auth/client-identity.js';
import { DEFAULT_CODER_MAX_WORKSPACES } from './coder-api.js';
import { countBusyWorkspaces } from './visitor-coder.js';
import {
  BUSY_WORKSPACE_STATUSES,
  DEFAULT_VISITOR_MAX_CONCURRENT,
  DOOR_CODES,
  DOOR_REASONS,
  readVisitorMaxConcurrent,
} from './visitor-model.js';
import { VISITOR_SESSION_SWITCH, createVisitorSessionHandlers } from './visitor-session.js';

const NOW = Date.parse('2026-12-30T14:30:15.250Z');
const SITE = 'https://hybridcloudworks.com';
const CODER = 'https://coder.lab.hybridcloudworks.com';
const CONFIG = { base: CODER, token: 'broker-token', max: 5 };
const ORIGIN_SECRET = 'test-origin-secret';

const identity = createClientIdentity({
  originSecret: ORIGIN_SECRET,
  ipSalt: 'test-ip-salt',
  allowUnverifiedOrigin: false,
});

const startRequest = () => ({
  headers: new Headers({ 'x-hcw-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': '203.0.113.77', origin: SITE }),
  url: `${SITE}/api/public/labs/visitor-session`,
  json: async () => ({ labId: 'terraform-validate-walkthrough', turnstileToken: 'turnstile-token' }),
});

function brokerStore() {
  const store = memoryStore(
    {},
    { query: ({ container, query, parameters }) => (container === 'lab_jobs' ? runCosmosQuery({ query, parameters, docs: [] }) : []) }
  );
  store.incrementIf = vi.fn(async () => {
    throw Object.assign(new Error('missing'), { code: 404 });
  });
  return store;
}

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const statusOf = (url) => new URL(url).searchParams.get('q');

/** A Coder that reports `counts` workspaces by status and makes whatever it is asked for. */
function coder(counts) {
  return vi.fn(async (url) => {
    const address = String(url);
    if (address.startsWith('https://challenges.cloudflare.com/')) {
      return json({ success: true, hostname: 'hybridcloudworks.com', action: 'visitor-session' });
    }
    if (address.includes('/api/v2/workspaces?')) {
      const answer = counts[statusOf(address)];
      return typeof answer === 'number' ? json({ count: answer, workspaces: [] }) : answer;
    }
    if (address.endsWith('/api/v2/templates')) return json([{ id: 'tmpl-1', name: 'hcw-lab' }]);
    if (address.endsWith('/api/v2/organizations')) return json([{ id: 'org-1' }]);
    if (address.endsWith('/api/v2/users')) return json({ id: 'u-1', username: 'v-abc123' });
    return json({ id: 'ws-1' });
  });
}

const madeAnything = (fetchImpl) =>
  fetchImpl.mock.calls.some(([, init]) => init?.method === 'POST' && init?.headers?.['Coder-Session-Token']);

async function start(fetchImpl, { enforceHostRoom = true, context } = {}) {
  const handlers = createVisitorSessionHandlers({
    store: brokerStore(),
    identity,
    fetchImpl,
    clock: () => NOW,
    enforceHostRoom,
  });
  const res = await handlers.startSession(startRequest(), context);
  return { status: res.status, headers: res.headers, body: JSON.parse(res.body) };
}

let previousEnv;
beforeEach(() => {
  previousEnv = process.env;
  process.env = {
    [VISITOR_SESSION_SWITCH]: 'true',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    CODER_URL: CODER,
    CODER_BROKER_TOKEN: 'broker-token',
  };
});
afterEach(() => {
  process.env = previousEnv;
});

describe('counting the workspaces on the lab host', () => {
  it('adds the workspaces that are up to the ones coming up, with one read each', async () => {
    const fetchImpl = coder({ 'status:running': 3, 'status:starting': 1 });
    expect(await countBusyWorkspaces(fetchImpl, CONFIG)).toBe(4);
    expect(fetchImpl.mock.calls.map(([url]) => statusOf(url)).sort()).toEqual(
      BUSY_WORKSPACE_STATUSES.map((status) => `status:${status}`).sort()
    );
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(String(url).startsWith(`${CODER}/api/v2/workspaces?`)).toBe(true);
      expect(init).toMatchObject({ method: 'GET', redirect: 'error' });
    }
  });

  it.each([
    ['refuses the read', { ok: false, status: 403 }, 'Failed to count Coder workspaces: HTTP 403'],
    ['answers with no count', json({ workspaces: [] }), 'Coder gave no workspace count'],
    ['answers with a count that is not a whole number', json({ count: '4' }), 'Coder gave no workspace count'],
  ])('throws when Coder %s, and carries nothing Coder wrote', async (_name, answer, message) => {
    const fetchImpl = coder({ 'status:running': 1, 'status:starting': answer });
    await expect(countBusyWorkspaces(fetchImpl, CONFIG)).rejects.toThrow(message);
  });
});

describe('a visitor start and the room on the lab host', () => {
  it('goes ahead when one workspace is still free', async () => {
    const fetchImpl = coder({ 'status:running': 3, 'status:starting': 1 });
    const res = await start(fetchImpl);
    expect(res.status).toBe(201);
    expect(madeAnything(fetchImpl)).toBe(true);
  });

  it('is refused with a plain sentence when the fifth workspace is in use, and makes nothing', async () => {
    const warn = vi.fn();
    const fetchImpl = coder({ 'status:running': 4, 'status:starting': 1 });
    const res = await start(fetchImpl, { context: { warn } });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      ok: false,
      code: DOOR_CODES.host_full,
      reason: 'Every lab workspace is in use right now. Please try again in a few minutes.',
    });
    expect(res.body.reason).toBe(DOOR_REASONS[DOOR_CODES.host_full]);
    expect(res.headers['Retry-After']).toBe('300');
    expect(madeAnything(fetchImpl)).toBe(false);
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      'visitor-session: refused a start: every workspace the lab host holds is in use',
    ]);
  });

  it('follows CODER_MAX_WORKSPACES, the one number the host is sized by', async () => {
    process.env.CODER_MAX_WORKSPACES = '3';
    expect((await start(coder({ 'status:running': 3, 'status:starting': 0 }))).body.code).toBe(DOOR_CODES.host_full);
    expect((await start(coder({ 'status:running': 2, 'status:starting': 0 }))).status).toBe(201);
  });

  it('is refused, and makes nothing, when the host cannot be counted', async () => {
    const warn = vi.fn();
    const fetchImpl = coder({ 'status:running': { ok: false, status: 403 }, 'status:starting': 0 });
    const res = await start(fetchImpl, { context: { warn } });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe(DOOR_CODES.coder_unavailable);
    expect(madeAnything(fetchImpl)).toBe(false);
    // The log line carries the kind of failure and nothing Coder wrote.
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      "visitor-session: refused a start: the lab host's workspaces could not be counted (403)",
    ]);
  });

  it('asks Coder for no count when the check is not switched on', async () => {
    const fetchImpl = coder({ 'status:running': 9, 'status:starting': 9 });
    expect((await start(fetchImpl, { enforceHostRoom: false })).status).toBe(201);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('/api/v2/workspaces?'))).toBe(false);
  });

  it('is switched on for the live routes', () => {
    const routes = readFileSync(new URL('../../functions/labs-public-http.js', import.meta.url), 'utf8');
    const built = routes.match(/createVisitorSessionHandlers\(\{([\s\S]*?)\}\);/);
    expect(built?.[1]).toMatch(/^\s*enforceHostRoom: true,$/m);
  });
});

describe('the visitor limit and the host limit', () => {
  it('never lets the visitor limit be more than the host holds', () => {
    expect(DEFAULT_VISITOR_MAX_CONCURRENT).toBeLessThanOrEqual(DEFAULT_CODER_MAX_WORKSPACES);
    expect(readVisitorMaxConcurrent({ LABS_VISITOR_MAX_CONCURRENT: '9' })).toBe(DEFAULT_CODER_MAX_WORKSPACES);
    expect(readVisitorMaxConcurrent({ LABS_VISITOR_MAX_CONCURRENT: '9', CODER_MAX_WORKSPACES: '12' })).toBe(9);
    expect(readVisitorMaxConcurrent({ LABS_VISITOR_MAX_CONCURRENT: '4', CODER_MAX_WORKSPACES: '3' })).toBe(3);
    expect(readVisitorMaxConcurrent({})).toBe(DEFAULT_VISITOR_MAX_CONCURRENT);
  });
});
