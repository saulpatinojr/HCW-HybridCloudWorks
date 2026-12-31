/**
 * The follow-ups to the visitor lab sessions, from two reviews:
 * #1400 (who may start, read and end a session) and #1403 (the clean-up).
 * https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1400
 * https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1403
 *
 * Each describe names the item it holds. The handlers get the real client
 * identity helper, built as production builds it, and a store that runs the
 * module's own SQL (test/cosmos-predicate.js) and, where it matters, ages
 * records out by their `ttl` the way Cosmos does (test/memory-store.js).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coderId, coderKeyId } from '../../../test/coder-ids.js';
import { runCosmosQuery } from '../../../test/cosmos-predicate.js';
import { memoryStore } from '../../../test/memory-store.js';
import { CODER_CONFIG, PLACE_TOKENS, fakeCoder } from '../../../test/visitor-coder-fake.js';
import { createClientIdentity } from '../auth/client-identity.js';
import { CHECK_ATTEMPTS_PER_WINDOW, CHECK_WINDOW_MS, LOCK_CODES, LOCK_REASONS } from './public-lock.js';
import {
  CLEANUP_LEASE_MS,
  CODER_CALLS_PER_SESSION,
  CODER_CALLS_PER_START,
  CODER_CALL_TIMEOUT_MS,
  CODER_PROVISION_TIMEOUT_MS,
  DOOR_CODES,
  DUE_QUERY,
  EXPIRED_QUERY,
  HOLDING_QUERY,
  MAX_HOLDING_RECORDS,
  MAX_SWEEP_SESSIONS,
  PROVISION_LEASE_MS,
  SWEEP_DEADLINE_MS,
  VISITOR_DOC_TTL_SECONDS,
  VISITOR_PENDING_DOC_TTL_SECONDS,
  VISITOR_CHECK_REASONS,
  VISITOR_READS_PER_WINDOW,
  VISITOR_SESSION_SWITCH,
  createVisitorSessionHandlers,
  reapExpiredVisitorSessions,
} from './visitor-session.js';

const NOW = Date.parse('2026-10-31T12:00:00Z');
const DAY = '2026-10-31';
const SITE = 'https://hybridcloudworks.com';
const CODER = CODER_CONFIG;
const ORIGIN_SECRET = 'test-origin-secret';
const IP_SALT = 'test-ip-salt';
const ALICE = '203.0.113.10';
const BOB = '203.0.113.20';
const iso = (ms) => new Date(ms).toISOString();

const identity = () =>
  createClientIdentity({ originSecret: ORIGIN_SECRET, ipSalt: IP_SALT, allowUnverifiedOrigin: false });
const fromCaller = (ip, extra = {}) =>
  new Headers({ 'x-hcw-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': ip, ...extra });
const keyOf = (ip) => identity().anonymousKey({ headers: fromCaller(ip) }).key;
const ALICE_KEY = keyOf(ALICE);

/** A Cosmos-like store that runs the module's SQL, with the daily cap's conditional increment. */
function store(docs = [], { now = null } = {}) {
  const s = memoryStore(Object.fromEntries(docs.map((d) => [`lab_jobs/${d.id}`, d])), { query: runCosmosQuery, now });
  s.incrementIf = vi.fn(async (container, id, options) => {
    const doc = s.docs.get(`${container}/${id}`);
    if (!doc) throw Object.assign(new Error('NotFound'), { code: 404 });
    const { limit, floor } = options.conditionValues;
    const count = doc.count || 0;
    if ((typeof limit === 'number' && count >= limit) || (typeof floor === 'number' && count <= floor)) {
      throw Object.assign(new Error('PreconditionFailed'), { code: 412 });
    }
    doc.count = count + options.value;
    return doc;
  });
  return s;
}

/** Starts a visitor has used today: what the counter took, less the refunds written for it (#1464 review, round 2). */
const quotaOf = (s, key = ALICE_KEY) => {
  const id = `visitor-quota:${key}:${DAY}`;
  const refunds = [...s.docs.values()].filter((d) => d.kind === 'visitor_refund' && d.quotaId === id).length;
  return (s.get('submission_quota', id)?.count ?? 0) - refunds;
};
const refundDocs = (s) => [...s.docs.keys()].filter((key) => key.startsWith('submission_quota/visitor-refund:'));

/** Turnstile, answering what the test says, and a Coder that makes what it is asked to and whose workspaces are gone when read back. */
function visitorFetch({ siteverify, script } = {}) {
  return fakeCoder({ siteverify, script, onCall: (step, fake) => step === 'workspaceRead' && fake.finishDeletes(true) });
}

const siteverifyCalls = (fetchImpl) =>
  fetchImpl.mock.calls.filter(([url]) => String(url).startsWith('https://challenges.cloudflare.com/')).length;
const coderCalls = (fetchImpl) => fetchImpl.calls();
/** The call that makes a workspace, in a list of Coder's calls. */
const makesWorkspace = (call) => /^POST .*\/members\/[^/]+\/workspaces$/.test(call);

const startAs = (handlers, ip, context) =>
  handlers.startSession(
    {
      headers: fromCaller(ip, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: 'turnstile-token-sample' }),
    },
    context
  );
const statusAs = (handlers, ip, context) => handlers.getStatus({ headers: fromCaller(ip) }, context);
const stopAs = (handlers, ip, id, context) =>
  handlers.stopSession(
    { url: `https://api.hybridcloudworks.com/api/public/labs/visitor-session?sessionId=${id}`, headers: fromCaller(ip) },
    context
  );
const parsed = (res) => ({ status: res.status, body: JSON.parse(res.body) });

const session = (id, overrides = {}) => ({
  id,
  type: 'visitor-session',
  status: 'active',
  clientHash: 'someone-else',
  labId: 'landing-zone-builder-output',
  slot: 0,
  keyId: coderKeyId(id),
  workspaceId: coderId(`ws-${id}`),
  workspaceName: 'lab-lzb',
  accessUrl: `https://code-server--lab-lzb--hcw-visitor-1.coder.lab.hybridcloudworks.com/`,
  expiresAt: iso(NOW + 30 * 60 * 1000),
  ttl: VISITOR_DOC_TTL_SECONDS,
  ...overrides,
});

let now = NOW;
const clock = () => now;

beforeEach(() => {
  now = NOW;
  vi.stubEnv(VISITOR_SESSION_SWITCH, 'true');
  vi.stubEnv('TURNSTILE_SECRET_KEY', 'turnstile-secret');
  vi.stubEnv('CODER_URL', CODER.base);
  vi.stubEnv('CODER_BROKER_TOKEN', PLACE_TOKENS[0]);
  vi.stubEnv('CODER_BROKER_TOKEN_2', PLACE_TOKENS[1]);
  vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '2');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('#1400 item 1: a daily start is spent only when a new lab is really made', () => {
  it('hands the caller back their own running session without counting it', async () => {
    const s = store();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    const first = parsed(await startAs(handlers, ALICE));
    const reloads = [parsed(await startAs(handlers, ALICE)), parsed(await startAs(handlers, ALICE))];

    expect(first.status).toBe(201);
    expect(reloads.map((r) => [r.status, r.body.sessionId])).toEqual([
      [200, first.body.sessionId],
      [200, first.body.sessionId],
    ]);
    expect(quotaOf(s)).toBe(1);
  });

  it('does not count a start refused because the lab is full', async () => {
    const s = store([session('peer-1'), session('peer-2')]);
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    const full = parsed(await startAs(handlers, ALICE));

    expect(full.status).toBe(503);
    expect(full.body.code).toBe(DOOR_CODES.capacity_full);
    expect(quotaOf(s)).toBe(0);
    expect(s.incrementIf).not.toHaveBeenCalled();
  });
});

describe('#1400 item 2: how often one visitor may ask', () => {
  it(`asks Cloudflare at most ${CHECK_ATTEMPTS_PER_WINDOW} times per visitor in ten minutes, then answers 429 before asking`, async () => {
    const fetchImpl = visitorFetch({ siteverify: { success: false, 'error-codes': ['invalid-input-response'] } });
    const context = { warn: vi.fn() };
    const handlers = createVisitorSessionHandlers({ store: store(), identity: identity(), fetchImpl, clock });

    for (let i = 0; i < CHECK_ATTEMPTS_PER_WINDOW; i += 1) expect((await startAs(handlers, ALICE, context)).status).toBe(403);
    const refused = await startAs(handlers, ALICE, context);

    expect(refused.status).toBe(429);
    expect(refused.headers['Retry-After']).toBe(String(CHECK_WINDOW_MS / 1000));
    expect(JSON.parse(refused.body)).toEqual({ ok: false, code: LOCK_CODES.attempts, reason: VISITOR_CHECK_REASONS[LOCK_CODES.attempts] });
    expect(siteverifyCalls(fetchImpl)).toBe(CHECK_ATTEMPTS_PER_WINDOW);
    expect(context.warn).toHaveBeenLastCalledWith(
      'visitor-session: refused a start: too many human verification checks from one visitor'
    );

    // Another visitor is not held to Alice's count, and Alice's window ends.
    expect((await startAs(handlers, BOB, context)).status).toBe(403);
    now += CHECK_WINDOW_MS;
    expect((await startAs(handlers, ALICE, context)).status).toBe(403);
    expect(siteverifyCalls(fetchImpl)).toBe(CHECK_ATTEMPTS_PER_WINDOW + 2);
  });

  it(`reads the status at most ${VISITOR_READS_PER_WINDOW} times per visitor in ten minutes, then answers 429 without a query`, async () => {
    const s = store();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    for (let i = 0; i < VISITOR_READS_PER_WINDOW; i += 1) expect((await statusAs(handlers, ALICE)).status).toBe(200);
    const queries = s.queryDocs.mock.calls.length;
    const refused = parsed(await statusAs(handlers, ALICE));

    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ configured: true, open: false, code: DOOR_CODES.reads_rate_limited });
    expect(s.queryDocs.mock.calls.length).toBe(queries);
    expect((await statusAs(handlers, BOB)).status).toBe(200);
  });

  it('counts a stop against the same limit as the status read, before it reads the store', async () => {
    const s = store();
    const handlers = createVisitorSessionHandlers({
      store: s,
      identity: identity(),
      fetchImpl: visitorFetch(),
      clock,
      readLimiter: { take: () => false },
    });

    expect((await stopAs(handlers, ALICE, 'sess-1')).status).toBe(429);
    expect(s.readDoc).not.toHaveBeenCalled();
  });
});

describe('#1400 item 3: the human verification detail goes to the log, not to the visitor', () => {
  it.each([
    ['our own setting is wrong', { success: false, 'error-codes': ['missing-input-secret'] }, 503, LOCK_CODES.unavailable],
    ['the visitor failed the check', { success: false, 'error-codes': ['invalid-input-response'] }, 403, LOCK_CODES.failed],
    ['the token was made on another site', { success: true, hostname: 'evil.example', action: 'visitor-session' }, 403, LOCK_CODES.failed],
  ])('answers a plain sentence when %s, and logs why', async (_name, siteverify, status, code) => {
    const context = { warn: vi.fn() };
    const handlers = createVisitorSessionHandlers({ store: store(), identity: identity(), fetchImpl: visitorFetch({ siteverify }), clock });

    const res = parsed(await startAs(handlers, ALICE, context));

    expect(res).toEqual({ status, body: { ok: false, code, reason: VISITOR_CHECK_REASONS[code] } });
    // The visitor session's own words, not the lab submission's (#1464 review, finding H).
    expect(VISITOR_CHECK_REASONS[code]).not.toBe(LOCK_REASONS[code]);
    expect(JSON.stringify(res.body)).not.toMatch(/missing-input-secret|invalid-input-response|evil\.example|siteverify|error codes/);
    const [line] = context.warn.mock.calls.at(-1);
    expect(line).toMatch(/^visitor-session: refused a start by the human verification check: /);
    expect(line).toMatch(/missing-input-secret|invalid-input-response|evil\.example/);
  });
});

describe('#1403 item 2: a start whose process died', () => {
  it('gives the lease room for every Coder call of a start at its timeout', () => {
    expect(PROVISION_LEASE_MS).toBeGreaterThan(CODER_CALLS_PER_START * CODER_PROVISION_TIMEOUT_MS);
  });

  it('counts those calls as a start makes them', async () => {
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: store(), identity: identity(), fetchImpl, clock });
    expect((await startAs(handlers, ALICE)).status).toBe(201);
    expect(coderCalls(fetchImpl)).toHaveLength(CODER_CALLS_PER_START);
  });
});

describe('#1403 item 5: a session whose workspace Coder has not confirmed as deleted still holds a slot', () => {
  const waiting = (id, overrides) =>
    session(id, { status: 'cleanup_pending', retryAt: iso(NOW + 60_000), accessUrl: undefined, ...overrides });

  it.each([
    ['waiting, with the workspace not yet deleted', waiting('w-1', { workspaceGone: false }), 1],
    ['waiting, with the workspace gone and only the key left', waiting('w-1', { workspaceGone: true }), 0],
    ['given up, with the workspace not deleted', waiting('w-1', { status: 'cleanup_failed', workspaceGone: false }), 1],
    ['a start under way', session('p-1', { status: 'provisioning', retryAt: iso(NOW + 60_000) }), 1],
    ['over', session('e-1', { status: 'ended', keyGone: true, workspaceGone: true }), 0],
  ])('counts %s, as the slots it holds', async (_name, record, holds) => {
    const handlers = createVisitorSessionHandlers({ store: store([record]), identity: identity(), fetchImpl: visitorFetch(), clock });

    const status = parsed(await statusAs(handlers, ALICE)).body;

    expect(status.bounds.activeCount).toBe(holds);
  });

  it('refuses a new start while one running and one waiting session fill the two slots', async () => {
    const s = store([session('peer-1'), waiting('w-1', { workspaceGone: false })]);
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    const res = parsed(await startAs(handlers, ALICE));

    expect(res.status).toBe(503);
    expect(res.body.code).toBe(DOOR_CODES.capacity_full);
    expect(parsed(await statusAs(handlers, ALICE)).body).toMatchObject({ open: false, code: DOOR_CODES.capacity_full });
  });
});

describe('#1403 item 6: a session that leaves active drops the lab address', () => {
  it('keeps no accessUrl once a stop has claimed it, whether Coder finished or not', async () => {
    const s = store([session('s-1', { clientHash: ALICE_KEY }), session('s-2', { clientHash: keyOf(BOB) })]);
    const fetchImpl = visitorFetch({ script: { workspaceRead: [500, 410] } });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    await stopAs(handlers, ALICE, 's-1');
    expect(s.get('lab_jobs', 's-1').status).toBe('cleanup_pending');
    expect(s.get('lab_jobs', 's-1').accessUrl).toBeUndefined();

    await stopAs(handlers, BOB, 's-2');
    expect(s.get('lab_jobs', 's-2').status).toBe('ended');
    expect(s.get('lab_jobs', 's-2').accessUrl).toBeUndefined();
  });
});

describe('#1403 item 7: the stop says whether the clean-up is done', () => {
  it.each([
    ['Coder confirmed both are gone', { workspaceRead: [410] }, 'done'],
    ['Coder has yet to delete the workspace', { workspaceRead: [500] }, 'pending'],
  ])('answers cleanup %s', async (_name, script, cleanup) => {
    const s = store([session('s-1', { clientHash: ALICE_KEY })]);
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch({ script }), clock });

    expect(parsed(await stopAs(handlers, ALICE, 's-1'))).toEqual({ status: 200, body: { ok: true, status: 'ended', cleanup } });
  });
});

describe('#1403 item 8: records age out when Cosmos would delete them', () => {
  it('keeps a finished session two hours and a waiting one a week, counted from their last write', async () => {
    const s = store([], { now: clock });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });
    const alice = parsed(await startAs(handlers, ALICE)).body.sessionId;
    const bob = parsed(await startAs(handlers, BOB)).body.sessionId;

    // Alice ends hers and Coder confirms; Bob's clean-up is refused and waits.
    await stopAs(handlers, ALICE, alice);
    const refusing = createVisitorSessionHandlers({
      store: s,
      identity: identity(),
      fetchImpl: visitorFetch({ script: { workspaceRead: [500] } }),
      clock,
    });
    await stopAs(refusing, BOB, bob);
    expect([s.get('lab_jobs', alice)?.status, s.get('lab_jobs', bob)?.status]).toEqual(['ended', 'cleanup_pending']);

    now += VISITOR_DOC_TTL_SECONDS * 1000;
    expect(s.get('lab_jobs', alice)).toBeNull();
    expect(s.get('lab_jobs', bob)).not.toBeNull();

    now = NOW + VISITOR_PENDING_DOC_TTL_SECONDS * 1000;
    expect(s.get('lab_jobs', bob)).toBeNull();
  });
});

describe('#1464 review, finding A: starts that overlap cannot get past the limits', () => {
  const labsMade = (fetchImpl) => coderCalls(fetchImpl).filter(makesWorkspace).length;
  const active = (s) =>
    [...s.docs.entries()].filter(([path, doc]) => path.startsWith('lab_jobs/') && doc.status === 'active').length;

  it('lets only one of two starts by one visitor at the same moment make a lab, and spends one start', async () => {
    const s = store();
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    const results = (await Promise.all([startAs(handlers, ALICE), startAs(handlers, ALICE)])).map(parsed);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409).body.code).toBe(DOOR_CODES.start_in_progress);
    expect(quotaOf(s)).toBe(1);
    expect(active(s)).toBe(1);
    expect(labsMade(fetchImpl)).toBe(1);
    // The lock is let go when the start ends: the next press gets the running session back.
    expect(parsed(await startAs(handlers, ALICE)).status).toBe(200);
  });

  it('lets only one of two visitors starting at the same moment take the last slot', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const s = store();
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    const [alice, bob] = (await Promise.all([startAs(handlers, ALICE), startAs(handlers, BOB)])).map(parsed);

    expect([alice.status, bob.status].sort()).toEqual([201, 503]);
    expect([alice, bob].find((r) => r.status === 503).body.code).toBe(DOOR_CODES.capacity_full);
    expect(active(s)).toBe(1);
    expect(labsMade(fetchImpl)).toBe(1);
    // The visitor turned away spent nothing.
    const turnedAway = alice.status === 503 ? ALICE_KEY : keyOf(BOB);
    expect(quotaOf(s, turnedAway)).toBe(0);
  });

  it('takes over a start lock whose time has passed, and not one that is still running', async () => {
    const lockId = `visitor-start:${ALICE_KEY}`;
    const s = store();
    s.docs.set(`submission_quota/${lockId}`, { id: lockId, sessionId: 'other', expiresAt: iso(NOW + 1000), _etag: '"l1"' });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    expect(parsed(await startAs(handlers, ALICE)).status).toBe(409);
    now = NOW + 1000;
    expect(parsed(await startAs(handlers, ALICE)).status).toBe(201);
  });

  it("lets a session's slot go when it ends, so the next visitor can take it", async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const s = store();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });
    const alice = parsed(await startAs(handlers, ALICE)).body.sessionId;
    expect(s.get('submission_quota', 'visitor-slot:0')).toMatchObject({ sessionId: alice });
    expect(parsed(await startAs(handlers, BOB)).status).toBe(503);

    await stopAs(handlers, ALICE, alice);

    expect(s.get('submission_quota', 'visitor-slot:0').sessionId).toBeNull();
    expect(parsed(await startAs(handlers, BOB)).status).toBe(201);
  });

  it('takes over a slot that was never let go only once it is old and its session holds no lab', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const s = store([session('gone-1', { status: 'ended', keyGone: true, workspaceGone: true })]);
    s.docs.set('submission_quota/visitor-slot:0', { id: 'visitor-slot:0', sessionId: 'gone-1', takenAt: iso(NOW - 60_000), _etag: '"s1"' });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    // Too young to judge: a session that has just taken a slot may not be visible yet.
    expect(parsed(await startAs(handlers, ALICE)).status).toBe(503);
    now = NOW + PROVISION_LEASE_MS;
    expect(parsed(await startAs(handlers, ALICE)).status).toBe(201);
  });
});

describe('#1464 review, finding B: the list of labs is read again after a sweep the start waited for', () => {
  it('still counts a session past its hour whose workspace delete Coder refused during that sweep', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const s = store([session('old-1', { expiresAt: iso(NOW - 1000) })]);
    const fetchImpl = visitorFetch({ script: { workspaceRead: [500] } });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    const res = parsed(await startAs(handlers, ALICE));

    expect(s.get('lab_jobs', 'old-1')).toMatchObject({ status: 'cleanup_pending', workspaceGone: false });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe(DOOR_CODES.capacity_full);
    expect(coderCalls(fetchImpl).some(makesWorkspace)).toBe(false);
  });
});

describe('#1464 review, finding C: a daily start is given back at most once', () => {
  const dead = (overrides = {}) =>
    session('p-1', {
      status: 'provisioning',
      endStatus: 'ended',
      clientHash: ALICE_KEY,
      keyId: undefined,
      keyName: 'visitor-p-1',
      workspaceId: undefined,
      dailyCap: { container: 'submission_quota', id: `visitor-quota:${ALICE_KEY}:${DAY}` },
      dailyCapRefund: 'pending',
      keyGone: false,
      workspaceGone: false,
      retryAt: iso(NOW - 1000),
      ...overrides,
    });
  const nothingThere = fakeCoder();

  it('gives back the start of a start whose process died, when the sweep cleans its record, and only once', async () => {
    const s = store([dead()]);
    s.docs.set(`submission_quota/visitor-quota:${ALICE_KEY}:${DAY}`, { id: `visitor-quota:${ALICE_KEY}:${DAY}`, count: 2, _etag: '"q"' });

    await reapExpiredVisitorSessions(s, nothingThere, CODER, { nowIso: iso(now) });
    now += 60 * 60 * 1000;
    await reapExpiredVisitorSessions(s, nothingThere, CODER, { nowIso: iso(now) });

    expect(quotaOf(s)).toBe(1);
    expect(refundDocs(s)).toEqual(['submission_quota/visitor-refund:p-1']);
    expect(s.get('lab_jobs', 'p-1')).toMatchObject({ status: 'ended', dailyCapRefund: 'given' });
  });

  it('gives nothing back for a record whose start already gave it back, or that started', async () => {
    const s = store([dead({ dailyCapRefund: 'given', status: 'cleanup_pending' }), dead({ id: 'p-2', dailyCapRefund: 'spent', status: 'cleanup_pending' })]);
    s.docs.set(`submission_quota/visitor-quota:${ALICE_KEY}:${DAY}`, { id: `visitor-quota:${ALICE_KEY}:${DAY}`, count: 2, _etag: '"q"' });

    await reapExpiredVisitorSessions(s, nothingThere, CODER, { nowIso: iso(now) });

    expect(quotaOf(s)).toBe(2);
    expect(refundDocs(s)).toEqual([]);
  });

  it('leaves the give-back to the sweep, and gives it back once in all, when the failed start cannot write its note', async () => {
    const s = store();
    const replace = s.replaceDocIfMatch.getMockImplementation();
    let refuse = true;
    s.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
      if (container === 'lab_jobs' && refuse) throw Object.assign(new Error('down'), { code: 503 });
      return replace(container, doc, options);
    });
    const fetchImpl = visitorFetch({ script: { create: [400] } });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    expect((await startAs(handlers, ALICE, { error: vi.fn() })).status).toBe(502);
    expect(quotaOf(s)).toBe(1);

    refuse = false;
    now = NOW + PROVISION_LEASE_MS;
    await reapExpiredVisitorSessions(s, fetchImpl, CODER, { nowIso: iso(now) });
    await reapExpiredVisitorSessions(s, fetchImpl, CODER, { nowIso: iso(now + 60 * 60 * 1000) });
    expect(quotaOf(s)).toBe(0);
  });
});

describe('#1464 review, finding G: a clean-up given up for good no longer holds a slot', () => {
  it('does not count it, and lets its slot go when it is given up', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const s = store([
      session('f-1', {
        clientHash: ALICE_KEY,
        status: 'cleanup_pending',
        cleanupAttempts: 4,
        cleanupRounds: 24,
        workspaceGone: false,
        slot: 0,
        retryAt: iso(NOW - 1000),
      }),
    ]);
    s.docs.set('submission_quota/visitor-slot:0', { id: 'visitor-slot:0', sessionId: 'f-1', takenAt: iso(NOW - 1000), _etag: '"s"' });
    const refusing = fakeCoder({ script: { keyDelete: [500], workspaceRead: [500] } });
    const log = vi.fn();

    await reapExpiredVisitorSessions(s, refusing, CODER, { nowIso: iso(now), log });

    expect(s.get('lab_jobs', 'f-1').status).toBe('cleanup_failed');
    expect(s.get('lab_jobs', 'f-1').retryAt).toBeUndefined();
    expect(s.get('submission_quota', 'visitor-slot:0').sessionId).toBeNull();
    expect(log.mock.calls.at(-1)[0]).toMatch(/given up for good .* no longer counts against the visitor lab limit/);
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });
    expect(parsed(await statusAs(handlers, BOB)).body.bounds.activeCount).toBe(0);
    expect(parsed(await startAs(handlers, BOB)).status).toBe(201);
  });
});

describe('#1464 review, round 2', () => {
  const labsIn = (s) =>
    [...s.docs.entries()].filter(
      ([path, doc]) => path.startsWith('lab_jobs/') && ['active', 'provisioning'].includes(doc.status)
    ).length;

  it('1: counts a session saved before slots existed that is past its hour, while the sweep is held back', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const legacy = session('legacy-1', { expiresAt: iso(NOW + 30_000) });
    const s = store([legacy]);
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    // A status read runs the sweep and holds the next one back for a minute.
    await statusAs(handlers, BOB);
    now = NOW + 40_000; // the legacy session is now past its hour, and the sweep is still held back
    const res = parsed(await startAs(handlers, ALICE));

    expect(res.status).toBe(503);
    expect(res.body.code).toBe(DOOR_CODES.capacity_full);
    expect(coderCalls(fetchImpl).some(makesWorkspace)).toBe(false);
  });

  it('2: lets two visitors starting at once take only the room a session saved before slots existed leaves', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '2');
    const s = store([session('legacy-1')]);
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    const results = (await Promise.all([startAs(handlers, ALICE), startAs(handlers, BOB)])).map(parsed);

    expect(results.map((r) => r.status).sort()).toEqual([201, 503]);
    expect(labsIn(s)).toBe(2); // the old session and one new one
  });

  it("3: hands back the caller's session that a start finished while this one waited for the lock", async () => {
    const s = store();
    const create = s.createDoc.getMockImplementation();
    let firstDone;
    const first = new Promise((resolve) => {
      firstDone = resolve;
    });
    let lockTries = 0;
    s.createDoc.mockImplementation(async (container, doc) => {
      if (String(doc.id).startsWith('visitor-start:')) {
        lockTries += 1;
        if (lockTries === 2) await first; // the second request reaches the lock only after the first start ends
      }
      return create(container, doc);
    });
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    const a = startAs(handlers, ALICE).then((res) => {
      firstDone();
      return res;
    });
    const b = startAs(handlers, ALICE);
    const [ra, rb] = (await Promise.all([a, b])).map(parsed);

    expect([ra.status, rb.status]).toEqual([201, 200]);
    expect(rb.body.sessionId).toBe(ra.body.sessionId);
    expect(coderCalls(fetchImpl).filter(makesWorkspace)).toHaveLength(1);
    expect(quotaOf(s)).toBe(1);
  });

  describe('5: a give-back that fails is tried again, and still happens once', () => {
    const failingThenWorking = (s, matches, times = 1) => {
      const create = s.createDoc.getMockImplementation();
      let left = times;
      s.createDoc.mockImplementation(async (container, doc) => {
        if (matches(doc) && left > 0) {
          left -= 1;
          throw Object.assign(new Error('throttled'), { code: 429 });
        }
        return create(container, doc);
      });
    };
    const refusingWorkspace = () => visitorFetch({ script: { create: [400] } });

    it('keeps the marker pending when the refund cannot be written, and the sweep writes it later, once', async () => {
      const s = store();
      failingThenWorking(s, (doc) => String(doc.id).startsWith('visitor-refund:'));
      const fetchImpl = refusingWorkspace();
      const context = { error: vi.fn() };
      const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

      expect((await startAs(handlers, ALICE, context)).status).toBe(502);
      const [note] = [...s.docs.entries()].filter(([path]) => path.startsWith('lab_jobs/')).map(([, d]) => d);
      expect(note).toMatchObject({ status: 'cleanup_pending', dailyCapRefund: 'pending' });
      expect(quotaOf(s)).toBe(1);
      expect(context.error).toHaveBeenCalledWith('visitor-session: a daily start could not be given back yet (429)');

      now = Date.parse(note.retryAt);
      await reapExpiredVisitorSessions(s, fetchImpl, CODER, { nowIso: iso(now) });
      await reapExpiredVisitorSessions(s, fetchImpl, CODER, { nowIso: iso(now + 60 * 60 * 1000) });

      expect(quotaOf(s)).toBe(0);
      expect(refundDocs(s)).toHaveLength(1);
      expect(s.get('lab_jobs', note.id).dailyCapRefund).toBe('given');
    });

    it('does not finish a record whose refund is still owed, even when Coder has nothing left', async () => {
      const s = store([
        session('p-9', {
          status: 'cleanup_pending',
          endStatus: 'ended',
          startFailed: true,
          keyGone: true,
          workspaceGone: true,
          dailyCap: { container: 'submission_quota', id: `visitor-quota:${ALICE_KEY}:${DAY}` },
          dailyCapRefund: 'pending',
          retryAt: iso(NOW),
        }),
      ]);
      failingThenWorking(s, (doc) => String(doc.id).startsWith('visitor-refund:'));

      await reapExpiredVisitorSessions(s, vi.fn(), CODER, { nowIso: iso(now) });
      expect(s.get('lab_jobs', 'p-9')).toMatchObject({ status: 'cleanup_pending', dailyCapRefund: 'pending' });

      now = Date.parse(s.get('lab_jobs', 'p-9').retryAt);
      await reapExpiredVisitorSessions(s, vi.fn(), CODER, { nowIso: iso(now) });
      expect(s.get('lab_jobs', 'p-9')).toMatchObject({ status: 'ended', dailyCapRefund: 'given' });
      expect(refundDocs(s)).toEqual(['submission_quota/visitor-refund:p-9']);
    });

    it('adds no second refund when the refund was written but the marker was not', async () => {
      const s = store();
      const replace = s.replaceDocIfMatch.getMockImplementation();
      // The note is written, the refund is written, then the write that turns the marker to `given` fails.
      let noteWrites = 0;
      s.replaceDocIfMatch.mockImplementation(async (container, doc, options) => {
        if (container === 'lab_jobs' && doc.startFailed) {
          noteWrites += 1;
          if (noteWrites === 2) throw Object.assign(new Error('down'), { code: 503 });
        }
        return replace(container, doc, options);
      });
      const fetchImpl = refusingWorkspace();
      const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

      await startAs(handlers, ALICE, { error: vi.fn() });
      expect(refundDocs(s)).toHaveLength(1);
      const [note] = [...s.docs.entries()].filter(([path]) => path.startsWith('lab_jobs/')).map(([, d]) => d);
      expect(note.dailyCapRefund).toBe('pending');

      now = Date.parse(note.retryAt);
      await reapExpiredVisitorSessions(s, fetchImpl, CODER, { nowIso: iso(now) });
      expect(refundDocs(s)).toHaveLength(1);
      expect(quotaOf(s)).toBe(0);
      expect(s.get('lab_jobs', note.id).dailyCapRefund).toBe('given');
    });
  });
});

describe('#1464 review, round 3: every holder owns one of the slots, and slots never age out', () => {
  const labsIn = (s) =>
    [...s.docs.entries()].filter(
      ([path, doc]) => path.startsWith('lab_jobs/') && ['active', 'provisioning'].includes(doc.status)
    ).length;
  const slotDoc = (n, sessionId, takenAt) => ({ id: `visitor-slot:${n}`, kind: 'visitor_slot', sessionId, takenAt, ttl: -1 });
  const putSlot = (s, n, sessionId, takenAt) =>
    s.docs.set(`submission_quota/visitor-slot:${n}`, { ...slotDoc(n, sessionId, takenAt), _etag: `"slot-${n}"` });
  const OLD = iso(NOW - 60 * 60 * 1000);

  it('1: keeps a slot for as long as its session may hold a lab, past a week, and counts it', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '1');
    const s = store([], { now: clock });
    const refusing = visitorFetch({ script: { workspaceRead: [500] } });
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });
    const alice = parsed(await startAs(handlers, ALICE)).body.sessionId;
    const ending = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: refusing, clock });
    await stopAs(ending, ALICE, alice);
    expect(s.get('lab_jobs', alice)).toMatchObject({ status: 'cleanup_pending', workspaceGone: false, slot: 0 });

    // The waiting record is written again on day 6 (a retry), so on day 8 it is still there.
    const DAY_MS = 24 * 60 * 60 * 1000;
    now = NOW + 6 * DAY_MS;
    const record = s.get('lab_jobs', alice);
    await s.replaceDocIfMatch('lab_jobs', { ...record, retryAt: iso(NOW + 9 * DAY_MS) }, { partitionKey: alice });
    now = NOW + 8 * DAY_MS;
    expect(s.get('lab_jobs', alice)).not.toBeNull();

    expect(s.get('submission_quota', 'visitor-slot:0')).toMatchObject({ sessionId: alice, ttl: -1 });
    const later = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });
    const bob = parsed(await startAs(later, BOB));
    expect(bob.status).toBe(503);
    expect(bob.body.code).toBe(DOOR_CODES.capacity_full);
  });

  it('2: counts an old session, a session in slot 1 and a crashed reservation in slot 0 together, at a limit of 2', async () => {
    vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '2');
    // The old session passes its hour while the sweep is held back, so only the full count sees it.
    const s = store([session('legacy-1', { expiresAt: iso(NOW + 30_000) }), session('s-1', { slot: 1 })]);
    putSlot(s, 1, 's-1', OLD);
    putSlot(s, 0, 'crashed-start', OLD); // its record was never written, and it is old enough to take over
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });
    await statusAs(handlers, BOB); // runs the sweep, and holds the next one back for a minute
    now = NOW + 40_000;

    const res = parsed(await startAs(handlers, ALICE));

    expect(res.status).toBe(503);
    expect(labsIn(s)).toBe(2);
    expect(coderCalls(fetchImpl).some(makesWorkspace)).toBe(false);
  });

  it('3: gives an old session a slot before taking one, so a start in flight in another slot is not overrun', async () => {
    const s = store([session('legacy-1')]);
    putSlot(s, 0, 'crashed-start', OLD);
    putSlot(s, 1, 'in-flight', iso(NOW - 1000)); // a start that has its slot and has not written its record yet
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    const res = parsed(await startAs(handlers, ALICE));

    // Two holders already: the old session (now in slot 0) and the start in flight.
    expect(res.status).toBe(503);
    expect(s.get('submission_quota', 'visitor-slot:0').sessionId).toBe('legacy-1');
    expect(coderCalls(fetchImpl).some(makesWorkspace)).toBe(false);
  });

  it('4: never lets two starts at once go past the limit, against an old session and a crashed reservation', async () => {
    const s = store([session('legacy-1')]);
    putSlot(s, 0, 'crashed-start', OLD);
    const fetchImpl = visitorFetch();
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl, clock });

    const results = (await Promise.all([startAs(handlers, ALICE), startAs(handlers, BOB)])).map(parsed);

    expect(results.map((r) => r.status).sort()).toEqual([201, 503]);
    expect(labsIn(s)).toBe(2); // the old session and one new one
    const named = [0, 1].map((n) => s.get('submission_quota', `visitor-slot:${n}`)?.sessionId);
    expect(new Set(named).size).toBe(2);
    expect(named).toContain('legacy-1');
  });
});

describe('#1403, found while the timer was built: bounded queries, a deadline inside the lease', () => {
  const expiredAt = (id, overrides = {}) => session(id, { expiresAt: iso(NOW - 60_000), ...overrides });

  it('bounds each of the three queries with TOP: the sweep reads no more than it takes up, the routes no more than MAX_HOLDING_RECORDS', async () => {
    for (const query of [EXPIRED_QUERY, DUE_QUERY, HOLDING_QUERY]) expect(query).toMatch(/^SELECT TOP @top \* FROM c WHERE /);
    const s = store([expiredAt('e-1')]);
    const handlers = createVisitorSessionHandlers({ store: s, identity: identity(), fetchImpl: visitorFetch(), clock });

    await statusAs(handlers, ALICE);
    await reapExpiredVisitorSessions(s, visitorFetch(), CODER, { nowIso: iso(now), limit: 3 });

    const tops = s.queryDocs.mock.calls
      .filter(([container]) => container === 'lab_jobs')
      .map(([, sql, parameters]) => [sql, parameters.find((p) => p.name === '@top')?.value]);
    expect(tops).toContainEqual([HOLDING_QUERY, MAX_HOLDING_RECORDS]);
    expect(tops).toContainEqual([EXPIRED_QUERY, 3]);
    expect(tops).toContainEqual([DUE_QUERY, 3]);
    expect(tops.every(([, top]) => Number.isInteger(top) && top > 0)).toBe(true);
  });

  it('returns no more rows than the TOP asks for, as Cosmos would, so a list past the bound is not read', async () => {
    const s = store(Array.from({ length: 5 }, (_, i) => expiredAt(`e-${i}`)));

    const tally = await reapExpiredVisitorSessions(s, visitorFetch({ script: { workspaceRead: [410] } }), CODER, { nowIso: iso(now), limit: 2 });

    expect(tally).toMatchObject({ reaped: 2 });
    await expect(s.queryDocs.mock.results[0].value).resolves.toHaveLength(2);
  });

  it('takes up no new session once the deadline has passed, so its claims end inside their lease, and says how many wait', async () => {
    const s = store(Array.from({ length: MAX_SWEEP_SESSIONS }, (_, i) => expiredAt(`e-${i}`)));
    // Every Coder call takes its whole timeout, and each session needs three (the key, the workspace's read, its
    // delete), so the deadline falls before the last session.
    const slow = fakeCoder({
      script: { keyDelete: [204], workspaceDelete: [201] },
      onCall: () => {
        now += CODER_CALL_TIMEOUT_MS;
      },
    });
    for (let i = 0; i < MAX_SWEEP_SESSIONS; i += 1) slow.seed(coderId(`ws-e-${i}`));
    const log = vi.fn();
    const perSession = 3 * CODER_CALL_TIMEOUT_MS;
    const expected = Math.ceil(SWEEP_DEADLINE_MS / perSession);
    expect(expected).toBeLessThan(MAX_SWEEP_SESSIONS);

    const tally = await reapExpiredVisitorSessions(s, slow, CODER, { nowIso: iso(NOW), log, clock });

    expect(tally).toMatchObject({ pending: expected });
    expect(log).toHaveBeenCalledWith(
      `visitor-session: the sweep stopped before its lease ran out, leaving ${MAX_SWEEP_SESSIONS - expected} sessions for the next run`
    );
    // The ones left were not claimed: no lease, still active, for the next run.
    expect([...s.docs.values()].filter((d) => d.status === 'active')).toHaveLength(MAX_SWEEP_SESSIONS - expected);
    // And the last session it did take finished before the lease would have run out.
    expect(now - NOW).toBeLessThanOrEqual(CLEANUP_LEASE_MS);
  });

  it('pins the arithmetic: the deadline leaves room for the slowest session, and still leaves most of the lease for work', () => {
    expect(SWEEP_DEADLINE_MS + CODER_CALLS_PER_SESSION * CODER_CALL_TIMEOUT_MS).toBeLessThanOrEqual(CLEANUP_LEASE_MS);
    expect(SWEEP_DEADLINE_MS).toBeGreaterThan(CLEANUP_LEASE_MS / 2);
    expect(CODER_CALLS_PER_SESSION).toBe(5);
  });
});
