/**
 * A clean-up Coder has not confirmed is kept and retried (#1388, #1403).
 *
 * Ending a session deletes the visitor's key and then its workspace
 * (visitor-cleanup.js). Coder deletes a workspace with a build that finishes
 * later, so the first try of nearly every session ends with the workspace
 * still there, and a later try reads it back and finds it gone: the retry is
 * the normal path. The Coder is test/visitor-coder-fake.js.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coderId, coderKeyId } from '../../../test/coder-ids.js';
import { CODER_BASE, CODER_CONFIG, fakeCoder } from '../../../test/visitor-coder-fake.js';
import {
  activeSession as sessionUntil,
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
import {
  CLEANUP_LEASE_MS,
  CLEANUP_REARM_MS,
  CLEANUP_RETRY_BASE_MS,
  CODER_CALL_TIMEOUT_MS,
  CODER_PROVISION_TIMEOUT_MS,
  createVisitorWorkspace,
  DOOR_CODES,
  errorKind,
  isCoderId,
  isLabWorkspaceName,
  MAX_CLEANUP_ATTEMPTS,
  MAX_CLEANUP_ROUNDS,
  MAX_SWEEP_SESSIONS,
  placeConfig,
  PROVISION_LEASE_MS,
  reapExpiredVisitorSessions,
  RETRY_SWEEP_EVERY_MS,
  VALID_LAB_WORKSPACES,
  VISITOR_DOC_TTL_SECONDS,
  VISITOR_FAILED_DOC_TTL_SECONDS,
  VISITOR_PENDING_DOC_TTL_SECONDS,
} from './visitor-session.js';
import { visitorWorkspaceName } from './visitor-model.js';

const NOW = Date.parse('2026-10-17T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const tally = (counts = {}) => ({ reaped: 0, finished: 0, pending: 0, failed: 0, ...counts });
let now = NOW;
const clock = () => now;

const running = (id, overrides) => sessionUntil(id, iso(NOW + 30 * 60 * 1000), overrides);
const expired = (id, overrides) => sessionUntil(id, iso(NOW - 60 * 1000), overrides);
/** A session already waiting for its next try: the key is gone, the workspace's delete was asked for. */
const waiting = (id, overrides = {}) =>
  running(id, {
    status: 'cleanup_pending',
    endStatus: 'ended',
    endedAt: iso(NOW),
    cleanupAttempts: 1,
    cleanupAt: iso(NOW),
    keyGone: true,
    workspaceGone: false,
    retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
    ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
    ...overrides,
  });

/** What Coder answers a read of a session's workspace with. */
const workspace = (id, build = { transition: 'start', status: 'running' }) => ({
  id: coderId(`ws-${id}`),
  name: 'lab-lzb',
  owner_name: 'hcw-visitor-1',
  latest_build: build,
});
/** A Coder that has the sessions' workspaces and keys, with any scripted answers on top. */
function coderHolding(ids, script = {}) {
  const fetchImpl = fakeCoder({ script });
  for (const id of ids) {
    fetchImpl.seed(coderId(`ws-${id}`));
    fetchImpl.seedKey(coderKeyId(id));
  }
  return fetchImpl;
}
/** A Coder with nothing left: keys delete, and every workspace reads as deleted. */
const emptyCoder = (script = {}) => fakeCoder({ script: { keyDelete: [204], workspaceRead: [410], ...script } });

const KEY = (id) => `DELETE /api/v2/users/me/keys/${coderKeyId(id)}`;
const READ = (id) => `GET /api/v2/workspaces/${coderId(`ws-${id}`)}`;
const DELETE = (id) => `POST /api/v2/workspaces/${coderId(`ws-${id}`)}/builds`;

const sweep = (store, fetchImpl, { config = CODER_CONFIG, log } = {}) =>
  reapExpiredVisitorSessions(store, fetchImpl, config, { nowIso: iso(now), log });
const record = (store, id) => store.get('lab_jobs', id);
const lines = (log) => log.mock.calls.map(([line]) => line).join('\n');
const setUp = (records, fetchImpl) => {
  const store = visitorStore(records);
  return { store, handlers: handlersFor({ store, fetchImpl, clock }) };
};

beforeEach(() => {
  now = NOW;
  openTheDoor();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('when a visitor ends a session', () => {
  it('answers success and keeps the record waiting, with the key done, while Coder deletes the workspace', async () => {
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([running('s-1')], fetchImpl);
    const context = { warn: vi.fn() };

    const res = parsed(await stop(handlers, 's-1', ALICE, context));

    expect(res).toEqual({ status: 200, body: { ok: true, status: 'ended', cleanup: 'pending' } });
    expect(record(store, 's-1')).toMatchObject({
      status: 'cleanup_pending',
      endStatus: 'ended',
      endedAt: iso(NOW),
      cleanupAttempts: 1,
      keyGone: true,
      keyConfirmedBy: 'ok',
      workspaceGone: false,
      retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
      ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
      // The ids stay: the retry needs them, and so would a person.
      keyId: coderKeyId('s-1'),
      workspaceId: coderId('ws-s-1'),
    });
    expect(fetchImpl.calls()).toEqual([KEY('s-1'), READ('s-1'), DELETE('s-1')]);
    // Logged in fixed words, and nothing that names the session.
    expect(context.warn.mock.calls).toEqual([
      ["visitor-session: a session's Coder clean-up is not finished (key ok, workspace delete asked for); try 1 of 5"],
    ]);
  });

  it('answers success again, without calling Coder, until the next try is due', async () => {
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([running('s-1')], fetchImpl);
    await stop(handlers, 's-1');
    fetchImpl.mockClear();

    now = NOW + CLEANUP_RETRY_BASE_MS - 1;
    expect((await stop(handlers, 's-1')).status).toBe(200);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1 });
  });

  it('retries on a later stop, asks Coder only about the workspace, and saves the session as ended', async () => {
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([running('s-1')], fetchImpl);
    await stop(handlers, 's-1');
    fetchImpl.finishDeletes();
    fetchImpl.mockClear();

    now = NOW + CLEANUP_RETRY_BASE_MS + 1000;
    expect(parsed(await stop(handlers, 's-1')).body.cleanup).toBe('done');

    expect(fetchImpl.calls()).toEqual([READ('s-1')]);
    expect(record(store, 's-1')).toMatchObject({
      status: 'ended',
      endedAt: iso(NOW), // when the visitor ended it, not when Coder finished
      cleanupAttempts: 2,
      keyGone: true,
      workspaceGone: true,
      workspaceConfirmedBy: 'deleted',
      ttl: VISITOR_DOC_TTL_SECONDS,
    });
    expect(record(store, 's-1').retryAt).toBeUndefined();
  });

  it('counts a key that Coder no longer has as done, and says so in the log', async () => {
    const context = { warn: vi.fn() };
    const { store, handlers } = setUp([running('s-1')], fakeCoder({ script: { workspaceRead: [410] } }));
    await stop(handlers, 's-1', ALICE, context);
    expect(record(store, 's-1')).toMatchObject({ status: 'ended', keyConfirmedBy: 'gone', workspaceConfirmedBy: 'deleted' });
    expect(context.warn.mock.calls).toEqual([
      ["visitor-session: a session's Coder clean-up was taken as done on a 404 (key gone, workspace deleted)"],
    ]);

    const quiet = { warn: vi.fn() };
    const second = setUp([running('s-2')], emptyCoder());
    await stop(second.handlers, 's-2', ALICE, quiet);
    expect(record(second.store, 's-2').status).toBe('ended');
    expect(quiet.warn).not.toHaveBeenCalled();
  });

  it('never takes a 404 for a workspace it knows as deleted: the token may not be allowed to see it', async () => {
    const fetchImpl = coderHolding(['s-1'], { workspaceRead: [404] });
    const { store, handlers } = setUp([running('s-1')], fetchImpl);
    const context = { warn: vi.fn() };
    expect(parsed(await stop(handlers, 's-1', ALICE, context)).body.cleanup).toBe('pending');
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', keyGone: true, workspaceGone: false });
    expect(lines(context.warn)).toContain('workspace lookup HTTP 404');
  });

  it('forgets nothing when the two places’ tokens were stored in each other’s rows', async () => {
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([running('s-1')], fetchImpl);
    vi.stubEnv('CODER_BROKER_TOKEN', 'broker-token-2');
    vi.stubEnv('CODER_BROKER_TOKEN_2', 'broker-token');
    const context = { warn: vi.fn() };
    await stop(handlers, 's-1', ALICE, context);
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', keyGone: false, workspaceGone: false });
    expect(lines(context.warn)).toContain('key account mismatch, workspace lookup HTTP 404');
    expect(fetchImpl.workspaces.size).toBe(1);

    // Put right, the next try ends both.
    vi.stubEnv('CODER_BROKER_TOKEN', 'broker-token');
    vi.stubEnv('CODER_BROKER_TOKEN_2', 'broker-token-2');
    now = NOW + CLEANUP_RETRY_BASE_MS;
    await stop(handlers, 's-1');
    expect(fetchImpl.keys.size).toBe(0);
    expect(record(store, 's-1')).toMatchObject({ keyGone: true, workspaceGone: false });
  });

  it('takes over another request’s claim once its lease has run out, and not before', async () => {
    const claim = running('s-1', { status: 'ending', endStatus: 'ended', retryAt: iso(NOW + CLEANUP_LEASE_MS), cleanupAttempts: 1 });
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([claim], fetchImpl);
    now = NOW + CLEANUP_LEASE_MS - 1;
    expect((await stop(handlers, 's-1')).status).toBe(200);
    expect(fetchImpl).not.toHaveBeenCalled();
    now = NOW + CLEANUP_LEASE_MS;
    await stop(handlers, 's-1');
    expect(fetchImpl.calls()).toEqual([KEY('s-1'), READ('s-1'), DELETE('s-1')]);
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 2 });
  });

  it.each([
    ['a refusal (HTTP 500)', 500, 'workspace lookup HTTP 500'],
    ['a timeout', 'timeout', 'workspace lookup timeout'],
    ['a network failure', 'network', 'workspace lookup network'],
  ])('deletes nothing it could not read: %s leaves the session waiting', async (_name, answer, logged) => {
    const fetchImpl = coderHolding(['s-1'], { workspaceRead: [answer] });
    const { store, handlers } = setUp([running('s-1')], fetchImpl);
    const context = { warn: vi.fn() };

    expect((await stop(handlers, 's-1', ALICE, context)).status).toBe(200);
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', keyGone: true, workspaceGone: false });
    expect(fetchImpl.calls()).toEqual([KEY('s-1'), READ('s-1')]);
    expect(lines(context.warn)).toContain(logged);
  });

  it.each([
    ['a refusal', 409, 'workspace HTTP 409'],
    ['a timeout', 'timeout', 'workspace timeout'],
    ['a network failure', 'network', 'workspace network'],
  ])('waits when the delete itself gets %s', async (_name, answer, logged) => {
    const { store, handlers } = setUp([running('s-1')], coderHolding(['s-1'], { workspaceDelete: [answer] }));
    const context = { warn: vi.fn() };
    await stop(handlers, 's-1', ALICE, context);
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', workspaceGone: false });
    expect(lines(context.warn)).toContain(logged);
  });

  it('leaves a session waiting, not ended, when Coder cannot be called at all, unless it has nothing there', async () => {
    vi.stubEnv('CODER_BROKER_TOKEN', '');
    vi.stubEnv('CODER_URL', '');
    const bare = running('bare', { workspaceId: undefined, workspaceName: undefined, keyId: undefined });
    const fetchImpl = fakeCoder();
    const { store, handlers } = setUp([running('s-1'), bare], fetchImpl);

    await stop(handlers, 's-1');
    await stop(handlers, 'bare');

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(record(store, 's-1').status).toBe('cleanup_pending');
    expect(record(store, 'bare').status).toBe('ended');
  });

  it('waits when its own place has no token any more, and never asks with the other place’s', async () => {
    vi.stubEnv('CODER_BROKER_TOKEN_2', '');
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([running('s-1', { slot: 1 })], fetchImpl);
    const context = { warn: vi.fn() };
    await stop(handlers, 's-1', ALICE, context);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(record(store, 's-1').status).toBe('cleanup_pending');
    expect(lines(context.warn)).toContain('key unconfigured, workspace unconfigured');
  });

  it('tells another caller nothing about a session that is waiting for its clean-up: 404', async () => {
    const { store, handlers } = setUp([waiting('s-1')], fakeCoder());
    expect((await stop(handlers, 's-1', BOB)).status).toBe(404);
    expect(record(store, 's-1').status).toBe('cleanup_pending');
  });

  it('makes one set of Coder calls when two stop requests arrive at the same moment', async () => {
    const fetchImpl = coderHolding(['s-1']);
    const { store, handlers } = setUp([running('s-1')], fetchImpl);

    const both = await Promise.all([stop(handlers, 's-1'), stop(handlers, 's-1')]);

    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(fetchImpl.calls()).toEqual([KEY('s-1'), READ('s-1'), DELETE('s-1')]);
    expect(record(store, 's-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1 });
  });

  it('does not show a waiting session, and lets the visitor start another in the other place', async () => {
    const fetchImpl = fakeCoder();
    const { store, handlers } = setUp([], fetchImpl);
    const first = parsed(await start(handlers)).body;
    await stop(handlers, first.sessionId);
    expect(record(store, first.sessionId)).toMatchObject({ status: 'cleanup_pending', slot: 0 });

    expect(parsed(await status(handlers)).body.session).toBeNull();
    const second = parsed(await start(handlers));
    expect(second.status).toBe(201);
    expect(record(store, second.body.sessionId).slot).toBe(1);
  });
});

describe('when the sweep finds one', () => {
  it('retries a waiting session once its time has come, and saves it as it was going to be saved', async () => {
    const { store } = setUp([waiting('s-1', { endStatus: 'expired' })]);
    const fetchImpl = emptyCoder();

    now = NOW + CLEANUP_RETRY_BASE_MS - 1;
    expect(await sweep(store, fetchImpl)).toEqual(tally());
    expect(fetchImpl).not.toHaveBeenCalled();

    now = NOW + CLEANUP_RETRY_BASE_MS;
    expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
    expect(fetchImpl.calls()).toEqual([READ('s-1')]);
    expect(record(store, 's-1')).toMatchObject({ status: 'expired', workspaceGone: true });
  });

  it('keeps an expired session waiting while Coder is busy, backs off more each time, and gives up the round after the last try', async () => {
    const { store } = setUp([expired('old-1')]);
    const fetchImpl = coderHolding(['old-1']);
    const log = vi.fn();

    for (let attempt = 1; attempt < MAX_CLEANUP_ATTEMPTS; attempt += 1) {
      expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));
      expect(record(store, 'old-1')).toMatchObject({ status: 'cleanup_pending', endStatus: 'expired', cleanupAttempts: attempt });
      // After try n, the next waits n times the base: 2, 4, 6, 8 minutes.
      expect(record(store, 'old-1').retryAt).toBe(iso(now + CLEANUP_RETRY_BASE_MS * attempt));
      now = Date.parse(record(store, 'old-1').retryAt);
    }
    expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ failed: 1 }));

    expect(record(store, 'old-1')).toMatchObject({
      status: 'cleanup_failed',
      cleanupAttempts: MAX_CLEANUP_ATTEMPTS,
      keyGone: true,
      workspaceGone: false,
      ttl: VISITOR_FAILED_DOC_TTL_SECONDS,
      workspaceId: coderId('ws-old-1'),
      retryAt: iso(now + CLEANUP_REARM_MS), // another round, an hour on (#1403, item 3)
    });
    expect(log.mock.calls.at(-1)[0]).toContain(`given up after ${MAX_CLEANUP_ATTEMPTS} tries in round 1`);
    expect(lines(log)).not.toMatch(new RegExp(`old-1|${coderKeyId('old-1')}|${coderId('ws-old-1')}`));
    // The key once and the delete once: a delete that is under way is not asked for again.
    expect(fetchImpl.calls().filter((call) => !call.startsWith('GET'))).toEqual([KEY('old-1'), DELETE('old-1')]);

    // Not looked at again before its next round, by the sweep or a stop.
    fetchImpl.mockClear();
    now += CLEANUP_REARM_MS - 1000;
    expect(await sweep(store, fetchImpl)).toEqual(tally());
    const handlers = handlersFor({ store, fetchImpl, clock });
    expect(parsed(await stop(handlers, 'old-1')).body).toEqual({ ok: true, status: 'ended', cleanup: 'failed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['failed', { transition: 'delete', status: 'failed' }, true],
    ['was cancelled', { transition: 'delete', status: 'canceled' }, true],
    ['is queued', { transition: 'delete', status: 'pending' }, false],
    ['is running', { transition: 'delete', status: 'deleting' }, false],
  ])('asks for the workspace’s delete again only when the last one is not under way: it %s', async (_name, build, again) => {
    const { store } = setUp([waiting('w-1', { retryAt: iso(NOW) })]);
    const fetchImpl = coderHolding(['w-1'], { workspaceRead: [workspace('w-1', build)] });
    expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
    expect(fetchImpl.calls()).toEqual(again ? [READ('w-1'), DELETE('w-1')] : [READ('w-1')]);
  });

  it('takes a given-up record up again an hour later, as a new round, and finishes it (#1403, item 3)', async () => {
    const { store } = setUp([waiting('f-1', { status: 'cleanup_failed', cleanupAttempts: MAX_CLEANUP_ATTEMPTS, retryAt: iso(NOW + CLEANUP_REARM_MS) })]);
    const fetchImpl = coderHolding(['f-1']);

    now = NOW + CLEANUP_REARM_MS;
    expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
    expect(record(store, 'f-1')).toMatchObject({ status: 'cleanup_pending', cleanupAttempts: 1, cleanupRounds: 1 });

    fetchImpl.finishDeletes();
    now = Date.parse(record(store, 'f-1').retryAt);
    expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
    expect(record(store, 'f-1').status).toBe('ended');
  });

  it('leaves a record for a person after the last round, and the next visitor in that place is refused until they have looked', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const { store } = setUp([waiting('f-2', { cleanupAttempts: MAX_CLEANUP_ATTEMPTS - 1, cleanupRounds: MAX_CLEANUP_ROUNDS, retryAt: iso(NOW) })]);
    const fetchImpl = coderHolding(['f-2'], { workspaceDelete: [500] });
    const log = vi.fn();

    expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ failed: 1 }));
    expect(record(store, 'f-2')).toMatchObject({ status: 'cleanup_failed', ttl: VISITOR_FAILED_DOC_TTL_SECONDS });
    expect(record(store, 'f-2').retryAt).toBeUndefined();
    expect(log.mock.calls.at(-1)[0]).toContain('given up for good');

    // It no longer counts against the limit, but its workspace is still on the account, so nobody is put beside it.
    const context = { error: vi.fn() };
    const handlers = handlersFor({ store, fetchImpl, clock });
    expect((await start(handlers, BOB, context)).status).toBe(502);
    expect(lines(context.error)).toContain('a start failed at the visitor account’s workspaces');
    expect(fetchImpl.steps()).not.toContain('create');

    // Days later nothing has touched it, and a stop still says that it failed.
    fetchImpl.mockClear();
    now += 3 * 24 * 60 * 60 * 1000;
    expect(await sweep(store, fetchImpl)).toEqual(tally());
    expect(parsed(await stop(handlers, 'f-2')).body).toEqual({ ok: true, status: 'ended', cleanup: 'failed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('takes over a claim whose holder never finished, once its lease has run out and not before', async () => {
    const stuck = waiting('stuck', { status: 'ending', retryAt: iso(NOW + CLEANUP_LEASE_MS) });
    const { store } = setUp([stuck]);
    const fetchImpl = emptyCoder();

    now = NOW + CLEANUP_LEASE_MS - 1;
    expect(await sweep(store, fetchImpl)).toEqual(tally());
    now = NOW + CLEANUP_LEASE_MS;
    expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
    expect(record(store, 'stuck')).toMatchObject({ status: 'ended', cleanupAttempts: 2 });
  });

  it('makes one set of Coder calls when two sweeps meet a waiting session at the same moment', async () => {
    const { store } = setUp([waiting('s-1', { retryAt: iso(NOW) })]);
    const fetchImpl = emptyCoder();
    const [first, second] = await Promise.all([sweep(store, fetchImpl), sweep(store, fetchImpl)]);
    expect(first.finished + second.finished).toBe(1);
    expect(first.failed + second.failed).toBe(0);
    expect(fetchImpl.calls()).toEqual([READ('s-1')]);
  });

  it('finishes, once Coder can be called, a session it could not clean when Coder could not', async () => {
    const { store } = setUp([expired('old-1')]);
    const fetchImpl = emptyCoder();
    expect(await sweep(store, fetchImpl, { config: null })).toEqual(tally({ pending: 1 }));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(record(store, 'old-1')).toMatchObject({ status: 'cleanup_pending', keyGone: false, workspaceGone: false });

    now += CLEANUP_RETRY_BASE_MS;
    expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
    expect(fetchImpl.calls()).toEqual([KEY('old-1'), READ('old-1')]);
    expect(record(store, 'old-1').status).toBe('expired');
  });

  it('logs by kind only, and carries on, when the waiting sessions cannot be listed', async () => {
    const { store } = setUp([expired('old-1')]);
    const query = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (container, sql, parameters) => {
      if (parameters.some((p) => p.name === '@dueIso')) throw Object.assign(new Error('the account key is abc123'), { code: 503 });
      return query(container, sql, parameters);
    });
    const log = vi.fn();
    expect(await sweep(store, emptyCoder(), { log })).toEqual(tally({ reaped: 1 }));
    expect(log).toHaveBeenCalledTimes(1);
    expect(lines(log)).toContain('503');
    expect(lines(log)).not.toContain('abc123');
  });

  it('runs from the status route, behind the answer, at most once in the retry interval', async () => {
    const due = (id) => waiting(id, { retryAt: iso(NOW - 1000) });
    const { store, handlers } = setUp([due('s-1')], emptyCoder());
    expect((await status(handlers, BOB)).status).toBe(200);
    await vi.waitFor(() => expect(record(store, 's-1').status).toBe('ended'));

    store.docs.set('lab_jobs/s-2', { ...structuredClone(due('s-2')), _etag: '"seed"' });
    now = NOW + RETRY_SWEEP_EVERY_MS - 1;
    await status(handlers, BOB);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(record(store, 's-2').status).toBe('cleanup_pending');

    now = NOW + RETRY_SWEEP_EVERY_MS;
    await status(handlers, BOB);
    await vi.waitFor(() => expect(record(store, 's-2').status).toBe('ended'));
  });

  it('runs from the status route at most once in the interval even when a session is past its hour', async () => {
    const { store, handlers } = setUp([expired('old-1')], emptyCoder());
    await status(handlers, BOB);
    await vi.waitFor(() => expect(record(store, 'old-1').status).toBe('expired'));
    // The status read's own query, then the sweep's two (past their hour; due again).
    expect(store.queryDocs).toHaveBeenCalledTimes(3);

    store.docs.set('lab_jobs/old-2', { ...structuredClone(expired('old-2')), _etag: '"seed"' });
    now = NOW + RETRY_SWEEP_EVERY_MS - 1;
    await status(handlers, BOB);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.queryDocs).toHaveBeenCalledTimes(4);
    expect(record(store, 'old-2').status).toBe('active');
  });

  it('runs from the start route too, behind the answer, when nothing is past its hour', async () => {
    const { store, handlers } = setUp([waiting('s-1', { slot: 1, retryAt: iso(NOW - 1000) })], emptyCoder());
    expect((await start(handlers, BOB)).status).toBe(201);
    await vi.waitFor(() => expect(record(store, 's-1').status).toBe('ended'));
  });

  it('takes up no more than its limit of sessions, and the next sweep takes the rest', async () => {
    const { store } = setUp([expired('old-1'), expired('old-2'), expired('old-3')]);
    const limited = () => reapExpiredVisitorSessions(store, emptyCoder(), CODER_CONFIG, { nowIso: iso(now), limit: 2 });
    expect(await limited()).toEqual(tally({ reaped: 2 }));
    expect(record(store, 'old-3').status).toBe('active');
    expect(await limited()).toEqual(tally({ reaped: 1 }));
    expect(MAX_SWEEP_SESSIONS).toBe(10);
  });
});

describe('every call to Coder', () => {
  /** The options of every Coder call of a start and of its whole clean-up, and of a clean-up by name. */
  async function everyCall() {
    const fetchImpl = fakeCoder();
    const { store, handlers } = setUp([waiting('named', { slot: 1, keyGone: false, keyId: undefined, keyName: 'visitor-named', workspaceId: undefined, retryAt: iso(NOW) })], fetchImpl);
    const { sessionId } = parsed(await start(handlers)).body;
    await stop(handlers, sessionId);
    await sweep(store, fetchImpl);
    return fetchImpl;
  }

  it('has a timeout, and never follows a redirect, which would carry the token along (#1388, #1403)', async () => {
    const fetchImpl = await everyCall();
    const inits = fetchImpl.mock.calls.filter(([url]) => new URL(String(url)).origin === CODER_BASE).map(([, init]) => init);
    expect(new Set(fetchImpl.steps())).toEqual(
      new Set(['me', 'list', 'templates', 'organizations', 'create', 'key', 'keyRead', 'keyDelete', 'workspaceRead', 'workspaceDelete', 'keyByName', 'workspaceByName'])
    );
    for (const init of inits) {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.redirect).toBe('error');
    }
  });

  it('gives the calls that make a session longer than the ones that end it, unless the config says otherwise', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    expect([CODER_PROVISION_TIMEOUT_MS, CODER_CALL_TIMEOUT_MS]).toEqual([30_000, 10_000]);
    await createVisitorWorkspace(fakeCoder(), placeConfig(CODER_CONFIG, 0), { userId: coderId('u'), workspaceName: 'lab-lzb' });
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([CODER_PROVISION_TIMEOUT_MS, CODER_PROVISION_TIMEOUT_MS, CODER_PROVISION_TIMEOUT_MS]);

    timeout.mockClear();
    const { store } = setUp([expired('old-1')]);
    await sweep(store, emptyCoder());
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([CODER_CALL_TIMEOUT_MS, CODER_CALL_TIMEOUT_MS]);

    timeout.mockClear();
    const again = setUp([expired('old-2')]);
    await sweep(again.store, emptyCoder(), { config: { ...CODER_CONFIG, timeoutMs: 25 } });
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([25, 25]);
  });

  it('does not hold a sweep open on a Coder that never answers: the call times out and the session waits', async () => {
    const { store } = setUp([expired('old-1')]);
    const hanging = vi.fn((url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
    const log = vi.fn();
    expect(await sweep(store, hanging, { config: { ...CODER_CONFIG, timeoutMs: 25 }, log })).toEqual(tally({ pending: 1 }));
    expect(lines(log)).toContain('key timeout, workspace lookup timeout');
  });
});

describe('what a stored record is trusted to say', () => {
  it.each([
    ['a path climb', '..'],
    ['a single dot', '.'],
    ['a slash', 'ws/../x'],
    ['a question mark', 'a?b'],
    ['a hash', 'a#b'],
    ['a percent escape', 'a%2Fb'],
    ['a space', 'a b'],
    ['Coder’s name for the caller’s own account', 'me'],
    ['a plausible name that is no id', 'ws-1_a.b'],
    ['a number', 42],
  ])('never sends %s to Coder as an id of a workspace or a key, and leaves the session waiting', async (_name, unsafe) => {
    const { store } = setUp([expired('bad-w', { workspaceId: unsafe }), expired('bad-k', { keyId: unsafe })]);
    const fetchImpl = emptyCoder();
    const log = vi.fn();
    expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 2 }));
    // Only the good half of each: one key delete, one workspace read.
    expect(fetchImpl.calls()).toEqual([KEY('bad-w'), READ('bad-k')]);
    expect(lines(log)).toContain('key ok, workspace invalid id');
    expect(lines(log)).toContain('key invalid id, workspace deleted');
  });

  it('writes a UUID into the path as it is, in either case', async () => {
    const id = '88888888-7933-4665-AEF2-2393F84A0D05';
    const { store } = setUp([expired('old-1', { workspaceId: id })]);
    const fetchImpl = emptyCoder();
    await sweep(store, fetchImpl);
    expect(fetchImpl.calls().at(-1)).toBe(`GET /api/v2/workspaces/${id}`);
  });

  it.each([
    ['is another account’s', { owner_name: 'a-learner' }],
    ['is the other visitor place’s', { owner_name: 'hcw-visitor-2' }],
    ['has another id', { id: coderId('ws-other') }],
    ['has no id', { id: undefined }],
  ])('never deletes a workspace that %s, whatever the record says', async (_name, overrides) => {
    const { store } = setUp([expired('old-1')]);
    const fetchImpl = coderHolding(['old-1'], { workspaceRead: [{ ...workspace('old-1'), ...overrides }] });
    const log = vi.fn();
    expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));
    expect(fetchImpl.steps()).not.toContain('workspaceDelete');
    expect(lines(log)).toContain('workspace lookup mismatch');
  });

  it('tells an id from something else, and a lab’s workspace name from another', () => {
    for (const ok of ['88888888-7933-4665-aef2-2393f84a0d05', '88888888-7933-4665-AEF2-2393F84A0D05']) expect(isCoderId(ok), ok).toBe(true);
    for (const bad of ['', '..', 'ws-1', 'me', 'a/b', '88888888-7933-4665-aef2-2393f84a0d0', '88888888-7933-4665-aef2-2393f84a0d05\n', '88888888793346650aef22393f84a0d05', null, undefined, 7, {}]) {
      expect(isCoderId(bad), String(bad)).toBe(false);
    }
    for (const ok of Object.values(VALID_LAB_WORKSPACES)) expect(isLabWorkspaceName(ok), ok).toBe(true);
    for (const labId of Object.keys(VALID_LAB_WORKSPACES)) {
      const name = visitorWorkspaceName(labId, '88888888-7933-4665-aef2-2393f84a0d05');
      expect(isLabWorkspaceName(name), name).toBe(true);
      // Coder's limit for a workspace's name, and the lab host's rule for the names it serves.
      expect(name).toMatch(/^lab-[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(name.length).toBeLessThanOrEqual(32);
    }
    for (const bad of ['lab-lzb-1a2b3c4', 'lab-lzb-1A2B3C4D', 'lab-lzb-1a2b3c4d-1a2b3c4d', 'lab-other-1a2b3c4d']) {
      expect(isLabWorkspaceName(bad), bad).toBe(false);
    }
    for (const bad of ['lab-other', 'lab-lzb/x', '..', 'me', '', 7, null]) expect(isLabWorkspaceName(bad), String(bad)).toBe(false);
  });

  it.each([['active'], ['cleanup_failed'], [undefined]])('takes only ended or expired for what a session becomes, not %s', async (endStatus) => {
    const { store } = setUp([waiting('weird', { endStatus, retryAt: iso(NOW), workspaceGone: true })]);
    await sweep(store, emptyCoder());
    expect(record(store, 'weird').status).toBe('expired');
  });

  it('counts a try that is not a count as the first, so the bound is reached', async () => {
    for (const attempts of [-50, 1.5, '3', null, Number.NaN]) {
      const { store } = setUp([expired('count-1', { cleanupAttempts: attempts })]);
      await sweep(store, emptyCoder({ workspaceRead: [500] }));
      expect(record(store, 'count-1').cleanupAttempts, String(attempts)).toBe(1);
    }
  });

  it('writes the claim with a lease and a longer ttl than a finished record, and keeps what an expired session was becoming', async () => {
    const fetchImpl = coderHolding(['old-1']);
    const { store, handlers } = setUp([expired('old-1')], fetchImpl);
    await sweep(store, fetchImpl);
    expect(store.replaceDocIfMatch.mock.calls[0][1]).toMatchObject({
      status: 'ending',
      endStatus: 'expired',
      cleanupAttempts: 1,
      retryAt: iso(NOW + CLEANUP_LEASE_MS),
      ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
    });
    expect(VISITOR_PENDING_DOC_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
    fetchImpl.finishDeletes();
    now = NOW + CLEANUP_RETRY_BASE_MS;
    await stop(handlers, 'old-1');
    expect(record(store, 'old-1')).toMatchObject({ status: 'expired', endStatus: 'expired' });
  });

  it('says only the shape of an error: a status, a system code or a class, never a host name or an id', () => {
    const kind = (code, name) => errorKind(Object.assign(new Error('text'), { code, name }));
    expect([kind(503, 'Error'), kind('ECONNRESET', 'Error'), kind(undefined, 'TimeoutError'), errorKind(new TypeError('x'))]).toEqual(['503', 'ECONNRESET', 'TimeoutError', 'TypeError']);
    for (const leaky of ['myaccount.documents.azure.com', '88888888-7933-4665-aef2-2393f84a0d05', 'sess-secretid-1', 'the key is abc123 !', 'ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH', '']) {
      expect(kind(leaky, 'Error'), leaky).toBe('error');
    }
    for (const odd of [null, 'a string', {}]) expect(errorKind(odd)).toBe('error');
  });
});

describe('a start that fails after its record is written', () => {
  it('answers 502 and keeps a note with the slot and the names, and no id, when the workspace call times out', async () => {
    const { store, handlers } = setUp([], fakeCoder({ script: { create: ['timeout'] } }));
    const context = { error: vi.fn() };
    expect(parsed(await start(handlers, ALICE, context))).toMatchObject({ status: 502, body: { code: DOOR_CODES.coder_unavailable } });

    const [note, ...others] = jobDocs(store);
    expect(others).toEqual([]);
    expect(note).toMatchObject({
      status: 'cleanup_pending',
      endStatus: 'ended',
      startFailed: true,
      slot: 0,
      workspaceName: `lab-lzb-${note.id.slice(0, 8)}`,
      cleanupAttempts: 0,
      workspaceGone: false,
      keyGone: true, // never asked for
      // Not at once: a create Coder is still finishing is given time to finish.
      retryAt: iso(NOW + CLEANUP_RETRY_BASE_MS),
      ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
    });
    for (const field of ['workspaceId', 'keyId', 'clientHash', 'accessUrl']) expect(note[field]).toBeUndefined();
    expect(lines(context.error)).toBe('visitor-session: a start failed at the workspace (TimeoutError)');
    // It is not a session anyone can see or end.
    expect(parsed(await status(handlers)).body.session).toBeNull();
    expect((await stop(handlers, note.id)).status).toBe(404);
  });

  it.each([
    ['refuses it outright (400): nothing was made, so the record is over at once', 400, 'ended'],
    ['times the request out (408): it may have been made', 408, 'cleanup_pending'],
    ['fails (503): it may have been made', 503, 'cleanup_pending'],
  ])('when Coder %s', async (_name, code, becomes) => {
    const { store, handlers } = setUp([], fakeCoder({ script: { create: [code] } }));
    expect((await start(handlers, ALICE, { error: vi.fn() })).status).toBe(502);
    expect(jobDocs(store)[0].status).toBe(becomes);
    expect(store.get('submission_quota', 'visitor-slot:0').sessionId === null).toBe(becomes === 'ended');
    expect(usedStarts(store)).toBe(0);
  });

  it('writes the record before it asks Coder for anything, so even a call that never answers leaves one (#1403, item 2)', async () => {
    const seen = [];
    const { store, handlers } = setUp([], fakeCoder({ onCall: () => seen.push(jobDocs(store).map((d) => d.status)) }));
    expect((await start(handlers)).status).toBe(201);
    expect(seen.length).toBeGreaterThan(0);
    for (const statuses of seen) expect(statuses).toEqual(['provisioning']);
    const [session] = jobDocs(store);
    expect(session).toMatchObject({ status: 'active', ttl: VISITOR_DOC_TTL_SECONDS });
    expect(session.retryAt).toBeUndefined();
  });

  it.each([[429], [503]])('answers 503, asks Coder for nothing, and gives the start back when the record cannot be written (%s)', async (code) => {
    const fetchImpl = fakeCoder();
    const { store, handlers } = setUp([], fetchImpl);
    const create = store.createDoc.getMockImplementation();
    store.createDoc.mockImplementation(async (container, doc) => {
      if (container === 'lab_jobs') throw Object.assign(new Error('cosmos is down'), { code });
      return create(container, doc);
    });
    const context = { error: vi.fn() };
    expect((await start(handlers, ALICE, context)).status).toBe(503);
    expect(fetchImpl.calls()).toEqual([]);
    expect(usedStarts(store)).toBe(0);
    expect(lines(context.error)).toBe(`visitor-session: a start could not be recorded (${code})`);
  });

  it('still answers 502, and says by kind only that the note was not written; the record stays for the sweep', async () => {
    const { store, handlers } = setUp([], fakeCoder({ script: { create: ['timeout'] } }));
    const replace = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
      if (container === 'lab_jobs') throw Object.assign(new Error('cosmos is down'), { code: 503 });
      return replace(container, doc, options);
    });
    const context = { error: vi.fn() };
    expect((await start(handlers, ALICE, context)).status).toBe(502);
    expect(context.error.mock.calls.map(([line]) => line)).toEqual([
      'visitor-session: a start failed at the workspace (TimeoutError)',
      'visitor-session: a failed start could not be noted for clean-up (503)',
    ]);
    expect(jobDocs(store)[0]).toMatchObject({ status: 'provisioning', retryAt: iso(NOW + PROVISION_LEASE_MS) });
  });

  it('notes both ids when Coder made everything and the session could not be saved', async () => {
    const { store, handlers } = setUp([], fakeCoder());
    const replace = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
      if (doc.status === 'active') throw Object.assign(new Error('throttled'), { code: 429 });
      return replace(container, doc, options);
    });
    expect((await start(handlers, ALICE, { error: vi.fn() })).status).toBe(502);
    expect(jobDocs(store)[0]).toMatchObject({ status: 'cleanup_pending', workspaceId: coderId('ws-1'), keyId: 'Key0000001', keyGone: false, workspaceGone: false });
    expect(usedStarts(store)).toBe(0);
  });

  it('refuses a second start by the same visitor while their first is being set up, without spending a start', async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const { store, handlers } = setUp([], fakeCoder({ onCall: (step) => (step === 'me' ? gate : undefined) }));
    const first = start(handlers);
    await vi.waitFor(() => expect(jobDocs(store)).toHaveLength(1));
    const second = parsed(await start(handlers));
    release();
    expect(second).toMatchObject({ status: 409, body: { code: DOOR_CODES.start_in_progress } });
    expect((await first).status).toBe(201);
    expect(usedStarts(store)).toBe(1);
  });
});

describe('the sweep finds what a start that failed, or whose process died, left behind, by its names', () => {
  /** A start whose process died: its record says the slot and the names, and no id. */
  const crashed = (overrides = {}) => ({
    id: 'p-1',
    type: 'visitor-session',
    status: 'provisioning',
    endStatus: 'ended',
    labId: 'landing-zone-builder-output',
    slot: 0,
    workspaceName: 'lab-lzb',
    keyName: 'visitor-p-1',
    cleanupAttempts: 0,
    keyGone: false,
    workspaceGone: false,
    retryAt: iso(NOW + PROVISION_LEASE_MS),
    ttl: VISITOR_PENDING_DOC_TTL_SECONDS,
    ...overrides,
  });
  const BY_NAME = ['GET /api/v2/users/me/keys/tokens/visitor-p-1', 'GET /api/v2/users/me/workspace/lab-lzb'];

  it('leaves it alone while its lease runs, then finds and deletes the key and the workspace', async () => {
    const { store } = setUp([crashed()]);
    const fetchImpl = coderHolding(['p-1']);
    fetchImpl.seedKey(coderKeyId('p-1'), { token_name: 'visitor-p-1' });
    now = NOW + PROVISION_LEASE_MS - 1000;
    await sweep(store, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();

    now = NOW + PROVISION_LEASE_MS;
    expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
    expect(fetchImpl.calls()).toEqual([BY_NAME[0], KEY('p-1'), BY_NAME[1], DELETE('p-1')]);
    expect(record(store, 'p-1')).toMatchObject({ keyId: coderKeyId('p-1'), keyGone: true, workspaceId: coderId('ws-p-1') });

    // The id it found is kept, so the next try reads by id.
    fetchImpl.finishDeletes();
    fetchImpl.mockClear();
    now = Date.parse(record(store, 'p-1').retryAt);
    expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
    expect(fetchImpl.calls()).toEqual([READ('p-1')]);
  });

  it('takes no key and no workspace of those names as nothing made', async () => {
    const { store } = setUp([crashed()]);
    const fetchImpl = fakeCoder();
    now = NOW + PROVISION_LEASE_MS;
    expect(await sweep(store, fetchImpl)).toEqual(tally({ finished: 1 }));
    // Whose token it is is asked once, before "not there" is believed.
    expect(fetchImpl.calls()).toEqual([BY_NAME[0], 'GET /api/v2/users/me', BY_NAME[1]]);
    expect(record(store, 'p-1')).toMatchObject({ status: 'ended', keyConfirmedBy: 'not found', workspaceConfirmedBy: 'not found' });
  });

  it.each([
    ['another account’s', { username: 'hcw-visitor-2' }, 'account mismatch'],
    ['one Coder refuses', 401, 'account HTTP 401'],
    ['one it cannot find an account for', 404, 'account HTTP 404'],
  ])('does not believe "not there" from a token that is %s', async (_name, me, logged) => {
    const { store } = setUp([crashed({ retryAt: iso(NOW) })]);
    const log = vi.fn();
    expect(await sweep(store, fakeCoder({ script: { me: [me] } }), { log })).toEqual(tally({ pending: 1 }));
    expect(record(store, 'p-1')).toMatchObject({ keyGone: false, workspaceGone: false });
    expect(lines(log)).toContain(`key ${logged}, workspace ${logged}`);
  });

  it.each([
    ['HTTP 500', 500],
    ['a timeout', 'timeout'],
    ['a network failure', 'network'],
  ])('waits when the lookups by name get %s, and gives the round up after the last try', async (_name, answer) => {
    const { store } = setUp([crashed({ retryAt: iso(NOW) })]);
    const fetchImpl = fakeCoder({ script: { keyByName: [answer], workspaceByName: [answer] } });
    for (let attempt = 1; attempt < MAX_CLEANUP_ATTEMPTS; attempt += 1) {
      expect(await sweep(store, fetchImpl)).toEqual(tally({ pending: 1 }));
      now = Date.parse(record(store, 'p-1').retryAt);
    }
    expect(await sweep(store, fetchImpl)).toEqual(tally({ failed: 1 }));
    expect(record(store, 'p-1')).toMatchObject({ status: 'cleanup_failed', keyGone: false, workspaceGone: false });
  });

  it.each([
    ['a workspace of another account', { owner_name: 'a-learner' }],
    ['a workspace with another name', { name: 'lab-tfv' }],
    ['an answer whose id is not an id', { id: 42 }],
  ])('never deletes %s that a lookup by name answers with', async (_name, overrides) => {
    const { store } = setUp([crashed({ retryAt: iso(NOW) })]);
    const fetchImpl = fakeCoder({ script: { workspaceByName: [{ ...workspace('p-1'), ...overrides }] } });
    const log = vi.fn();
    expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));
    expect(fetchImpl.steps()).not.toContain('workspaceDelete');
    expect(lines(log)).toContain('workspace lookup mismatch');
  });

  it.each([
    ['a workspace name with a space', { workspaceName: 'lab x' }],
    ['a workspace name that is two dots', { workspaceName: '..' }],
    ['a workspace name that is not one of the labs', { workspaceName: 'lab-other' }],
  ])('does not look anything up by %s', async (_name, overrides) => {
    const { store } = setUp([crashed({ keyGone: true, retryAt: iso(NOW), ...overrides })]);
    const fetchImpl = fakeCoder();
    const log = vi.fn();
    expect(await sweep(store, fetchImpl, { log })).toEqual(tally({ pending: 1 }));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(lines(log)).toContain('workspace lookup invalid name');
  });
});
