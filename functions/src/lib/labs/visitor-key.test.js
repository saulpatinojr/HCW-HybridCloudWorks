/**
 * How a visitor gets into their lab (ADR 0065, option I), from the server's
 * side: whose account owns the workspace, what the visitor's key may do, who is
 * told it and when, and what is left behind when a step fails. The Coder here
 * is test/visitor-coder-fake.js, written from Coder v2.40.4's source; nothing
 * in this file was tried on a running Coder.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coderId, coderKeyId } from '../../../test/coder-ids.js';
import { CODER_BASE, CODER_CONFIG, PLACES, PLACE_TOKENS, accountId, fakeCoder } from '../../../test/visitor-coder-fake.js';
import {
  ALICE,
  BOB,
  handlersFor,
  jobDocs,
  openTheDoor,
  parsed,
  start,
  status,
  stop,
  usedStarts,
  visitorStore,
} from '../../../test/visitor-session-kit.js';
import { accountProblem } from './visitor-account.js';
import { createVisitorKey, deleteKeyCall, findVisitorKey, keyHasLimits, VISITOR_KEY_SCOPE } from './visitor-key.js';
import { CLEANUP_RETRY_BASE_MS, DOOR_CODES, placeConfig, reapExpiredVisitorSessions } from './visitor-session.js';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
let now = NOW;
const clock = () => now;
const coder = (options = {}) => fakeCoder({ now: clock, ...options });
const setUp = (fetchImpl, store = visitorStore()) => ({ store, handlers: handlersFor({ store, fetchImpl, clock }) });
const bodyOf = (fetchImpl, step) => {
  const at = fetchImpl.steps().indexOf(step);
  return JSON.parse(fetchImpl.mock.calls.filter(([url]) => new URL(String(url)).origin === CODER_BASE)[at][1].body);
};

beforeEach(() => {
  now = NOW;
  openTheDoor();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the visitor’s key', () => {
  it('is asked for with the three limits: apps only, this workspace only, until the session ends', async () => {
    const fetchImpl = coder({ onCall: () => { now += 1000; } });
    const { handlers } = setUp(fetchImpl);

    const { body } = parsed(await start(handlers));

    const asked = bodyOf(fetchImpl, 'key');
    expect(asked).toEqual({
      lifetime: expect.any(Number),
      scopes: ['coder:application_connect'],
      token_name: `visitor-${body.sessionId}`,
      allow_list: [`workspace:${coderId('ws-1')}`],
    });
    // Nanoseconds, counted from when it was asked for (five calls after the start), so it ends with the session.
    expect(asked.lifetime).toBe((HOUR - 5000) * 1e6);
    expect(body.expiresAt).toBe(iso(NOW + HOUR));
    // The browser is told how long that is, so its own clock does not matter (seven calls went by).
    expect(body.keySeconds).toBe(3600 - 7);
  });

  it('is given once, in the answer to the start, and that answer may not be kept by any cache', async () => {
    const fetchImpl = coder();
    const { store, handlers } = setUp(fetchImpl);

    const first = await start(handlers);
    const { key, sessionId } = parsed(first).body;
    const again = parsed(await start(handlers));
    const read = parsed(await status(handlers));

    expect(first.status).toBe(201);
    expect(first.headers['Cache-Control']).toBe('no-store, private');
    expect(key).toMatch(/^[A-Za-z0-9]{10}-[A-Za-z0-9]{22}$/);
    // A second press, a refresh and another browser on the same network get the session, never the key.
    expect(again).toMatchObject({ status: 200, body: { sessionId } });
    expect(again.body).not.toHaveProperty('key');
    expect(again.body).not.toHaveProperty('keySeconds');
    expect(read.body.session.id).toBe(sessionId);
    const [, secret] = key.split('-');
    for (const text of [JSON.stringify(again), JSON.stringify(read), JSON.stringify([...store.docs.values()])]) {
      expect(text).not.toContain(secret);
    }
    // All three name the page that takes the key; only the first brings one.
    const page = `https://code-server--lab-lzb-${sessionId.slice(0, 8)}--hcw-visitor-1.coder.lab.hybridcloudworks.com/_hcw/visitor/`;
    expect([parsed(first).body.openUrl, again.body.openUrl, read.body.session.openUrl]).toEqual([page, page, page]);
    // The record keeps the public id, which is what deletes it.
    expect(store.get('lab_jobs', sessionId).keyId).toBe(key.slice(0, 10));
  });

  it('is in no address and no log line, whether the start works or fails', async () => {
    const context = { warn: vi.fn(), error: vi.fn() };
    const works = coder();
    const { body } = parsed(await start(setUp(works).handlers, ALICE, context));
    const fails = coder();
    const { store, handlers } = setUp(fails);
    store.fail('lab_jobs', 'any', 'replaceDocIfMatch', { code: 503 });
    const replace = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
      if (container === 'lab_jobs' && doc.status === 'active') throw Object.assign(new Error('down'), { code: 503 });
      return replace(container, doc, options);
    });
    const failed = await start(handlers, ALICE, context);

    expect(failed.status).toBe(502);
    expect(failed.body).not.toContain('s'.repeat(22));
    const lines = [...context.warn.mock.calls, ...context.error.mock.calls].flat().join('\n');
    const addresses = [...works.mock.calls, ...fails.mock.calls].map(([url]) => String(url)).join('\n');
    for (const text of [lines, addresses, body.accessUrl]) {
      expect(text).not.toContain('s'.repeat(22));
      expect(text).not.toContain(PLACE_TOKENS[0]);
    }
    expect(lines).toContain('a start failed at saving the session (503)');
  });

  it('is asked for with the place’s own token, and so is every other call for that place', async () => {
    const fetchImpl = coder();
    const { handlers } = setUp(fetchImpl);

    await start(handlers, ALICE);
    await start(handlers, BOB);

    const tokens = fetchImpl.mock.calls.filter(([url]) => new URL(String(url)).origin === CODER_BASE).map(([, init]) => init.headers.Authorization);
    const half = tokens.length / 2;
    expect(new Set(tokens.slice(0, half))).toEqual(new Set([`Bearer ${PLACE_TOKENS[0]}`]));
    expect(new Set(tokens.slice(half))).toEqual(new Set([`Bearer ${PLACE_TOKENS[1]}`]));
    // Two owners, one workspace each: neither key would open the other's even without its limit.
    expect([...fetchImpl.workspaces.values()].map((w) => w.owner_name)).toEqual(PLACES.map((p) => p.account));
  });

  const limits = { workspaceId: coderId('ws-1'), expiresAtMs: NOW + HOUR };
  const good = { scopes: [VISITOR_KEY_SCOPE], allow_list: [`workspace:${coderId('ws-1')}`], expires_at: iso(NOW + HOUR) };
  it.each([
    ['all three limits', {}, true],
    ['a clock a few seconds ahead', { expires_at: iso(NOW + HOUR + 5000) }, true],
    ['every scope', { scopes: ['coder:all'] }, false],
    ['one scope too many', { scopes: [VISITOR_KEY_SCOPE, 'workspace:read'] }, false],
    ['no scopes', { scopes: undefined }, false],
    ['every resource', { allow_list: ['*:*'] }, false],
    ['every workspace', { allow_list: ['workspace:*'] }, false],
    ['another workspace', { allow_list: [`workspace:${coderId('ws-2')}`] }, false],
    ['a second workspace', { allow_list: [...good.allow_list, `workspace:${coderId('ws-2')}`] }, false],
    ['no allow list', { allow_list: undefined }, false],
    ['an end after the session’s', { expires_at: iso(NOW + 2 * HOUR) }, false],
    ['no end', { expires_at: undefined }, false],
  ])('is read back, and used only with its limits: %s', (_name, record, fits) => {
    expect(keyHasLimits({ ...good, ...record }, limits)).toBe(fits);
  });

  it('is never given out when Coder made one without the limits; the session is not started and the key is deleted', async () => {
    // Coder ignores a field it does not know, so this is what a renamed field would look like.
    const fetchImpl = coder({ script: { keyRead: [{ scopes: ['coder:all'], allow_list: ['*:*'], expires_at: iso(NOW + HOUR) }] } });
    const { store, handlers } = setUp(fetchImpl);

    const res = parsed(await start(handlers));

    expect(res).toMatchObject({ status: 502, body: { code: DOOR_CODES.coder_unavailable } });
    expect(res.body).not.toHaveProperty('key');
    now += CLEANUP_RETRY_BASE_MS;
    await reapExpiredVisitorSessions(store, fetchImpl, CODER_CONFIG, { nowIso: iso(now) });
    expect(fetchImpl.keys.size).toBe(0);
  });

  it('is not asked for once the session’s hour has passed', async () => {
    const fetchImpl = coder();
    const ask = createVisitorKey(fetchImpl, placeConfig(CODER_CONFIG, 0), { sessionId: 's-1', workspaceId: coderId('ws-1'), expiresAtMs: NOW, nowMs: NOW });
    await expect(ask).rejects.toThrow('ended before its key was made');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([[{}], [{ key: 'short' }], [{ key: 42 }], [{ key: `${'a'.repeat(10)}-${'b'.repeat(22)}/../x` }]])('is refused when Coder’s answer is not a key: %j', async (made) => {
    const ask = createVisitorKey(coder({ script: { key: [made] } }), placeConfig(CODER_CONFIG, 0), { sessionId: 's-1', workspaceId: coderId('ws-1'), expiresAtMs: NOW + HOUR, nowMs: NOW });
    await expect(ask).rejects.toThrow('Coder gave no visitor key');
  });

  it('is found and deleted only by a name and an id of the broker’s own shape', async () => {
    const fetchImpl = coder();
    const place = placeConfig(CODER_CONFIG, 0);
    for (const name of ['me', '../x', 'visitor-', 'visitor-a/b', 'someone', undefined, 7]) {
      expect(await findVisitorKey(fetchImpl, place, name), String(name)).toEqual({ kind: 'lookup invalid name' });
    }
    for (const id of ['', 'tokens', '../tokens/x', 'abcdefghij-secret', undefined, 7]) {
      expect(await deleteKeyCall(fetchImpl, place, id), String(id)).toEqual({ kind: 'invalid id' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    const other = coder({ script: { keyByName: [{ id: coderKeyId('x'), token_name: 'visitor-other' }] } });
    expect(await findVisitorKey(other, place, 'visitor-s-1')).toEqual({ kind: 'lookup mismatch' });
  });
});

describe('the account a visitor’s workspace is made for', () => {
  const user = { id: accountId(0), username: 'hcw-visitor-1', roles: [], login_type: 'github' };
  it.each([
    ['the place’s own account, a plain member', {}, null],
    ['the same, with the member role written out', { roles: [{ name: 'member' }] }, null],
    ['the other place’s account', { username: 'hcw-visitor-2' }, 'not the account of this visitor place'],
    ['somebody else’s', { username: 'a-learner' }, 'not the account of this visitor place'],
    ['an answer with no id', { id: undefined }, 'not the account of this visitor place'],
    ['an Owner', { roles: [{ name: 'owner' }] }, 'more than a plain member'],
    ['a user admin', { roles: [{ name: 'member' }, { name: 'user-admin' }] }, 'more than a plain member'],
    ['an answer that does not say its roles', { roles: undefined }, 'more than a plain member'],
    ['an account that signs in with a password', { login_type: 'password' }, 'sign-in type is not GitHub'],
  ])('%s', (_name, overrides, problem) => {
    const found = accountProblem({ ...user, ...overrides }, 'hcw-visitor-1');
    if (problem === null) expect(found).toBeNull();
    else expect(found).toContain(problem);
  });

  it.each([
    ['the token is an Owner’s', { me: [{ ...user, roles: [{ name: 'owner' }] }] }],
    ['both places were given the same token’s account', { me: [{ ...user, username: 'hcw-visitor-2' }] }],
    ['Coder refuses the token', { me: [401] }],
    ['the account cannot be read', { me: ['timeout'] }],
    ['the account still has a workspace', { list: [{ count: 1, workspaces: [] }] }],
    ['the account’s workspaces cannot be counted', { list: [{ workspaces: [] }] }],
  ])('nothing is made when %s; the visitor keeps their daily start and nobody’s place is held', async (_name, script) => {
    const fetchImpl = coder({ script });
    const { store, handlers } = setUp(fetchImpl);

    const res = parsed(await start(handlers, ALICE, { error: vi.fn() }));

    expect(res).toMatchObject({ status: 502, body: { code: DOOR_CODES.coder_unavailable } });
    expect(fetchImpl.calls().every((call) => call.startsWith('GET '))).toBe(true);
    expect(jobDocs(store)).toEqual([expect.objectContaining({ status: 'ended', keyGone: true, workspaceGone: true })]);
    expect(usedStarts(store)).toBe(0);
    expect(store.get('submission_quota', 'visitor-slot:0').sessionId).toBeNull();
  });

  it('never makes, reads or deletes a Coder user, from a start to the end of its clean-up', async () => {
    const fetchImpl = coder();
    const { store, handlers } = setUp(fetchImpl);
    const { sessionId } = parsed(await start(handlers)).body;
    await stop(handlers, sessionId);
    fetchImpl.finishDeletes();
    now += CLEANUP_RETRY_BASE_MS;
    await reapExpiredVisitorSessions(store, fetchImpl, CODER_CONFIG, { nowIso: iso(now) });

    expect(store.get('lab_jobs', sessionId).status).toBe('ended');
    // The only user it ever names is the token's own.
    for (const call of fetchImpl.calls().filter((c) => c.includes('/users'))) expect(call).toMatch(/ \/api\/v2\/users\/me(\/|$)/);
    expect(fetchImpl.calls()).not.toContain('DELETE /api/v2/users/me');
    expect(fetchImpl.steps()).not.toContain('other');
  });
});

describe('ending a session', () => {
  it('deletes the key before it touches the workspace, and gives the place to nobody until the workspace is gone', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const fetchImpl = coder();
    const { store, handlers } = setUp(fetchImpl);
    const { sessionId } = parsed(await start(handlers)).body;
    const before = fetchImpl.steps().length;

    expect(parsed(await stop(handlers, sessionId)).body).toEqual({ ok: true, status: 'ended', cleanup: 'pending' });

    expect(fetchImpl.steps().slice(before)).toEqual(['keyDelete', 'workspaceRead', 'workspaceDelete']);
    expect(fetchImpl.keys.size).toBe(0);
    // Coder accepted the delete; that is not a workspace that is gone. The next visitor would share its account.
    expect(store.get('lab_jobs', sessionId)).toMatchObject({ status: 'cleanup_pending', keyGone: true, workspaceGone: false });
    expect(parsed(await start(handlers, BOB)).status).toBe(503);

    fetchImpl.finishDeletes();
    now += CLEANUP_RETRY_BASE_MS;
    await reapExpiredVisitorSessions(store, fetchImpl, CODER_CONFIG, { nowIso: iso(now) });
    expect(store.get('lab_jobs', sessionId)).toMatchObject({ status: 'ended', workspaceConfirmedBy: 'deleted' });
    expect(parsed(await start(handlers, BOB)).status).toBe(201);
  });

  it('still deletes the workspace when the key’s delete is refused, and tries the key again', async () => {
    const fetchImpl = coder({ script: { keyDelete: [500, undefined] } });
    const { store, handlers } = setUp(fetchImpl);
    const { sessionId } = parsed(await start(handlers)).body;

    await stop(handlers, sessionId);
    expect(store.get('lab_jobs', sessionId)).toMatchObject({ keyGone: false, status: 'cleanup_pending' });
    expect(fetchImpl.steps().at(-1)).toBe('workspaceDelete');

    fetchImpl.finishDeletes();
    now += CLEANUP_RETRY_BASE_MS;
    await reapExpiredVisitorSessions(store, fetchImpl, CODER_CONFIG, { nowIso: iso(now) });
    expect(store.get('lab_jobs', sessionId)).toMatchObject({ status: 'ended', keyConfirmedBy: 'ok' });
    expect(fetchImpl.keys.size).toBe(0);
  });
});

describe('a session whose key could not be made is cleaned up', () => {
  it.each([
    ['Coder refuses it', { key: [403] }],
    ['no answer comes', { key: ['timeout'] }],
    ['the answer is not a key', { key: [{}] }],
    ['its limits cannot be read back', { keyRead: [500] }],
  ])('%s: the visitor gets no session, and the workspace and any key are deleted', async (_name, script) => {
    const fetchImpl = coder({ script });
    const { store, handlers } = setUp(fetchImpl);
    const context = { error: vi.fn() };

    const res = parsed(await start(handlers, ALICE, context));

    expect(res).toMatchObject({ status: 502, body: { code: DOOR_CODES.coder_unavailable } });
    expect(res.body).not.toHaveProperty('accessUrl');
    expect(context.error.mock.calls[0][0]).toMatch(/^visitor-session: a start failed at the visitor key \(\w+\)$/);
    const [note] = jobDocs(store);
    expect(note).toMatchObject({ status: 'cleanup_pending', slot: 0, workspaceId: coderId('ws-1'), keyName: `visitor-${note.id}`, keyGone: false, workspaceGone: false });
    expect(note).not.toHaveProperty('clientHash');
    expect(usedStarts(store)).toBe(0);

    for (let i = 0; i < 2; i += 1) {
      now = Date.parse(store.get('lab_jobs', note.id).retryAt);
      await reapExpiredVisitorSessions(store, fetchImpl, CODER_CONFIG, { nowIso: iso(now) });
      fetchImpl.finishDeletes();
    }
    expect(store.get('lab_jobs', note.id).status).toBe('ended');
    expect(fetchImpl.keys.size).toBe(0);
    expect([...fetchImpl.workspaces.values()].every((w) => w.deleted)).toBe(true);
  });
});
