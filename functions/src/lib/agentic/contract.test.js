/**
 * The Agentic AI job contract's tests (docs/architecture/agentic-ai-job-contract.md,
 * section 8), run against the real handlers, the real worker guard and an
 * in-memory Cosmos with real ETags (test/memory-store.js), with a fake
 * worker making the calls. Each `it` names the contract line it covers.
 *
 * Placeholder data only: made-up content, worker names and account ids.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { createAgenticWorkerGuard } from './worker-guard.js';
import { createAgenticWorkerHandlers } from './worker-handlers.js';
import { createAgenticAdminHandlers } from './admin-handlers.js';
import { sweepAgenticJobs } from './service.js';
import {
  AGENTIC_JOBS_CONTAINER,
  LEASE_MS,
  MAX_ATTEMPTS,
  MAX_CLAIMED_MS,
  MAX_RELEASES,
  jobIdFor,
} from './jobs.js';
import { ENGINE_CONTAINER, ENGINE_DOC_ID, ENGINE_LABELS, assertCloudAllowed, AgenticEngineSelectedError, AgenticEngineUnknownError } from './engine.js';
import { buildTokenRecord, generateWorkerToken, tokenRecordId, hashWorkerToken, isWorkerId, WORKER_STATUS_KIND } from './tokens.js';
import { AI_TASKS, QUEUEABLE_TASKS } from '../ai/tasks.js';
import { chainDetails } from '../ai/router-chain.js';
import { createSocialCaptionHandlers } from '../social-caption.js';
import { createSocialCaptionQueuer } from '../triggers/social-caption-trigger.js';
import { ARTICLE_OPEN, ARTICLE_CLOSE } from '../ai/prompt-fence.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

const START = Date.parse('2026-12-21T10:00:00.000Z');
const CONTENT_ID = 'content-example-1';
const WORKER = 'worker-example';

/** Answers the few query shapes the Agentic AI code sends, the way Cosmos would. */
function runQuery({ query: sql, parameters, docs }) {
  const p = Object.fromEntries(parameters.map((x) => [x.name, x.value]));
  let rows = docs;
  if (sql.includes("c.status = 'claimed'")) rows = rows.filter((d) => d.status === 'claimed');
  if (sql.includes("c.status = 'queued'")) rows = rows.filter((d) => d.status === 'queued');
  if (sql.includes('c.claim.workerId = @workerId')) rows = rows.filter((d) => d.claim?.workerId === p['@workerId']);
  if (sql.includes('c.claim.leaseUntil <= @now')) rows = rows.filter((d) => d.claim?.leaseUntil <= p['@now']);
  if (sql.includes('c.createdAt <= @dayAgo')) rows = rows.filter((d) => d.createdAt <= p['@dayAgo']);
  if (sql.includes('STARTSWITH(c.id, @prefix)')) rows = rows.filter((d) => d.id.startsWith(p['@prefix']));
  if (/[^.]c\.workerId = @workerId/.test(sql)) rows = rows.filter((d) => d.workerId === p['@workerId']);
  if (sql.includes('c.kind = @kind')) rows = rows.filter((d) => d.kind === p['@kind']);
  if (sql.includes('ORDER BY c.createdAt ASC')) rows = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (sql.includes('ORDER BY c.createdAt DESC')) rows = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (sql.includes('SELECT VALUE COUNT(1)')) return [rows.length];
  const top = /SELECT TOP (\d+)/.exec(sql);
  return top ? rows.slice(0, Number(top[1])) : rows;
}

/** The memory store, with the three verbs it does not have (patch, delete, conditional increment). */
function makeStore(clock) {
  const store = memoryStore({}, { query: runQuery });
  const at = (c, id) => `${c}/${id}`;
  let etag = 1000;
  store.patchDoc = vi.fn(async (container, id, updates, { ifMatch } = {}) => {
    const doc = store.docs.get(at(container, id));
    if (!doc) throw Object.assign(new Error('not found'), { code: 404 });
    if (ifMatch && doc._etag !== ifMatch) throw Object.assign(new Error('precondition'), { code: 412 });
    for (const key of Object.keys(updates)) if (key.includes('.')) throw new Error('dotted key');
    const next = { ...doc, ...updates, _etag: `"p${++etag}"` };
    for (const [key, value] of Object.entries(updates)) if (value === undefined) delete next[key];
    store.docs.set(at(container, id), next);
    return structuredClone(next);
  });
  store.deleteDoc = vi.fn(async (container, id) => {
    store.docs.delete(at(container, id));
  });
  store.incrementIf = vi.fn(async (container, id, { value, conditionValues }) => {
    const doc = store.docs.get(at(container, id));
    if (!doc) throw Object.assign(new Error('not found'), { code: 404 });
    if (!(doc.windowStartMs > conditionValues.windowFloor && doc.count < conditionValues.limit)) {
      throw Object.assign(new Error('precondition'), { code: 412 });
    }
    store.docs.set(at(container, id), { ...doc, count: doc.count + value, _etag: `"i${++etag}"` });
  });
  store.clock = clock;
  return store;
}

const liveContent = (overrides = {}) => ({
  id: CONTENT_ID,
  Title: 'Example title',
  Summary: 'Example summary',
  contentStatus: 'published_blog',
  slug: 'example-piece',
  ...overrides,
});

const request = ({ body = {}, params = {}, token = null } = {}) => ({
  json: async () => body,
  params,
  headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}),
});
const context = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
const parse = (res) => (res.body ? JSON.parse(res.body) : null);

const guardAs = (role, user = { oid: '00000000-0000-0000-0000-000000000001' }) => ({
  requireRole: vi.fn(async () => (role ? { user, role, error: null } : { error: { status: 403, body: '{}' } })),
});

function setup({ engine = 'agentic' } = {}) {
  let t = START;
  const clock = { now: () => t, advance: (ms) => (t += ms) };
  const store = makeStore(clock);
  const log = { warn: vi.fn(), log: vi.fn() };
  const nowDate = () => new Date(clock.now());
  store.docs.set(`content/${CONTENT_ID}`, { ...liveContent(), _etag: '"c1"' });
  if (engine) store.docs.set(`${ENGINE_CONTAINER}/${ENGINE_DOC_ID}`, { id: ENGINE_DOC_ID, version: 1, tasks: { socialCaption: engine }, _etag: '"g1"' });
  const workerGuard = createAgenticWorkerGuard({ store, now: clock.now, log });
  const worker = createAgenticWorkerHandlers({ workerGuard, store, now: nowDate, log });
  const admin = createAgenticAdminHandlers({ guard: guardAs('super_admin'), store, now: nowDate, log });
  const editor = createAgenticAdminHandlers({ guard: guardAs('editor'), store, now: nowDate, log });
  const addToken = (workerId = WORKER, { madeAt = clock.now() } = {}) => {
    const token = generateWorkerToken();
    const record = buildTokenRecord({ token, workerId, actor: 'test', now: () => new Date(madeAt) });
    store.docs.set(`admin_config/${record.id}`, { ...record, _etag: '"t1"' });
    return token;
  };
  const enqueue = async (body = { contentId: CONTENT_ID, platforms: ['linkedin'], accountIds: ['account-example-1'] }) =>
    editor.enqueue(request({ body }), context);
  const job = (id = jobIdFor('socialCaption', CONTENT_ID)) => store.get(AGENTIC_JOBS_CONTAINER, id);
  const claimBody = { workerVersion: '0.1.0', model: 'example-model:7b', contractVersions: [1] };
  const claimAs = (token, body = claimBody) => worker.claim(request({ body, token }), context);
  const resultAs = (token, id, body) => worker.result(request({ body, params: { id }, token }), context);
  const drafts = () => [...store.docs.keys()].filter((k) => k.startsWith('social_posts/'));
  return { store, clock, log, worker, admin, editor, addToken, enqueue, job, claimAs, resultAs, drafts, claimBody };
}

const okResult = (leaseId, extra = {}) => ({
  leaseId,
  resultId: 'result-0001',
  status: 'succeeded',
  model: 'example-model:7b',
  output: 'A caption about the example piece.',
  usage: { inputTokens: 120, outputTokens: 40, durationMs: 900 },
  ...extra,
});

describe('claim', () => {
  it('1: answers 204 on an empty queue and records lastSeenAt at most once a minute', async () => {
    const s = setup();
    const token = s.addToken();
    expect((await s.claimAs(token)).status).toBe(204);
    const status = s.store.get('admin_config', `agentic-worker-${WORKER}`);
    expect(status.lastSeenAt).toBe(new Date(START).toISOString());
    s.clock.advance(30_000);
    await s.claimAs(token);
    expect(s.store.get('admin_config', `agentic-worker-${WORKER}`).lastSeenAt).toBe(new Date(START).toISOString());
    s.clock.advance(31_000);
    await s.claimAs(token);
    expect(s.store.get('admin_config', `agentic-worker-${WORKER}`).lastSeenAt).toBe(new Date(START + 61_000).toISOString());
  });

  it('2: takes the oldest queued job, with a lease and leaseRemainingMs, and never the target or counts', async () => {
    const s = setup();
    const token = s.addToken();
    s.store.docs.set('content/content-example-2', { ...liveContent({ id: 'content-example-2' }), _etag: '"c2"' });
    await s.enqueue();
    s.clock.advance(1000);
    await s.enqueue({ contentId: 'content-example-2' });
    const res = await s.claimAs(token);
    expect(res.status).toBe(200);
    const body = parse(res);
    expect(body.job.id).toBe(jobIdFor('socialCaption', CONTENT_ID));
    expect(body.lease.leaseRemainingMs).toBe(LEASE_MS);
    expect(Object.keys(body.job).sort()).toEqual(['contractVersion', 'id', 'request', 'task']);
    expect(JSON.stringify(body)).not.toMatch(/target|createdBy|attempts|releases|account-example/);
  });

  it('3: a second claim by the same worker returns the same job and lease', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const first = parse(await s.claimAs(token));
    const second = parse(await s.claimAs(token));
    expect(second.job.id).toBe(first.job.id);
    expect(second.lease.leaseId).toBe(first.lease.leaseId);
  });

  it('4: two workers racing for one job: one gets it, the other gets 204', async () => {
    const s = setup();
    const a = s.addToken('worker-a');
    const b = s.addToken('worker-b');
    await s.enqueue();
    const [ra, rb] = await Promise.all([s.claimAs(a), s.claimAs(b)]);
    expect([ra.status, rb.status].sort()).toEqual([200, 204]);
  });

  it('14: a model name that does not match the pattern is refused on claim', async () => {
    const s = setup();
    const token = s.addToken();
    const res = await s.claimAs(token, { ...s.claimBody, model: 'bad model <script>' });
    expect(res.status).toBe(400);
  });
});

describe('leases', () => {
  it('5 and 6: a swept lapse puts the job back with one more attempt; the third lapse fails it with lease-expired', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      expect((await s.claimAs(token)).status).toBe(200);
      s.clock.advance(LEASE_MS + 1);
      await sweepAgenticJobs({ store: s.store, now: () => new Date(s.clock.now()), log: s.log });
      if (attempt < MAX_ATTEMPTS) {
        expect(s.job()).toMatchObject({ status: 'queued', attempts: attempt });
      }
    }
    expect(s.job()).toMatchObject({ status: 'failed', result: { error: { code: 'lease-expired' } } });
    expect(s.store.get('content', CONTENT_ID).socialCaptionError).toContain('lease-expired');
  });

  it('7: a heartbeat after MAX_CLAIMED_MS answers 409', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    const beat = () => s.worker.heartbeat(request({ body: { leaseId: lease.leaseId }, params: { id: job.id }, token }), context);
    s.clock.advance(60_000);
    expect((await beat()).status).toBe(200);
    s.clock.advance(MAX_CLAIMED_MS);
    expect((await beat()).status).toBe(409);
  });

  it('15: a release puts the job back without an attempt; the release after the fifth counts as a lapse', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    for (let i = 1; i <= MAX_RELEASES + 1; i += 1) {
      const { job, lease } = parse(await s.claimAs(token));
      const res = await s.worker.release(request({ body: { leaseId: lease.leaseId, reason: 'shutting-down' }, params: { id: job.id }, token }), context);
      expect(res.status).toBe(200);
      if (i <= MAX_RELEASES) expect(s.job()).toMatchObject({ status: 'queued', attempts: 0, releases: i });
    }
    expect(s.job()).toMatchObject({ status: 'queued', attempts: 1 });
  });
});

describe('results', () => {
  it('8 and 22: a result after leaseUntil, before the job was put back, is accepted and writes one draft with the Agentic AI label', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    s.clock.advance(LEASE_MS + 5000);
    const res = await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(res.status).toBe(200);
    expect(s.drafts()).toHaveLength(1);
    const draft = s.store.get('social_posts', `${job.id}-r1`);
    expect(draft).toMatchObject({ status: 'draft', scheduledAt: null, publerJobId: null, source: 'agentic' });
    expect(draft.aiEngine).toMatchObject({ id: 'agentic', label: ENGINE_LABELS.agentic, model: 'example-model:7b', workerId: WORKER, jobId: job.id });
  });

  it('9: a result after the job was put back answers 409 lease-lost and writes nothing', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    s.clock.advance(LEASE_MS + 1);
    await sweepAgenticJobs({ store: s.store, now: () => new Date(s.clock.now()), log: s.log });
    const res = await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(res.status).toBe(409);
    expect(parse(res).error).toBe('lease-lost');
    expect(s.drafts()).toHaveLength(0);
  });

  it('10: the same result twice writes one draft and answers 200 both times; a 422 is answered 422 again', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    const first = await s.resultAs(token, job.id, okResult(lease.leaseId));
    const second = await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(parse(second)).toEqual(parse(first));
    expect(s.drafts()).toHaveLength(1);

    const t = setup();
    const token2 = t.addToken();
    await t.enqueue();
    const claimed = parse(await t.claimAs(token2));
    const bad = okResult(claimed.lease.leaseId, { output: '   ' });
    expect((await t.resultAs(token2, claimed.job.id, bad)).status).toBe(422);
    expect((await t.resultAs(token2, claimed.job.id, bad)).status).toBe(422);
  });

  it('11: a different resultId for a finished job answers 409', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId));
    const res = await s.resultAs(token, job.id, okResult(lease.leaseId, { resultId: 'result-0002' }));
    expect(res.status).toBe(409);
    expect(parse(res).error).toBe('already-finished');
  });

  it('12: a body that names a target is written to the job’s own frozen target', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId, { target: { kind: 'content', contentId: 'other', url: 'https://example.invalid' } }));
    const draft = s.store.get('social_posts', `${job.id}-r1`);
    expect(draft).toMatchObject({ contentId: CONTENT_ID, platforms: ['linkedin'], accountIds: ['account-example-1'] });
    expect(String(draft.url ?? '')).not.toContain('example.invalid');
    expect(s.store.get('content', 'other')).toBeNull();
  });

  it('13: control characters and web addresses are removed; empty after cleaning fails with invalid-output and no draft', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId, { output: 'Read\u0007 this https://example.invalid/x now www.example.invalid' }));
    const caption = s.store.get('social_posts', `${job.id}-r1`).caption;
    expect(caption).not.toMatch(/\u0007|https?:|www\./);
    expect(caption).toContain('Read this');

    const t = setup();
    const token2 = t.addToken();
    await t.enqueue();
    const claimed = parse(await t.claimAs(token2));
    const res = await t.resultAs(token2, claimed.job.id, okResult(claimed.lease.leaseId, { output: '\u0001 https://example.invalid ' }));
    expect(res.status).toBe(422);
    expect(t.job()).toMatchObject({ status: 'failed', result: { error: { code: 'invalid-output' } } });
    expect(t.drafts()).toHaveLength(0);
  });

  it('14: a model name that does not match the pattern is refused on result', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    const res = await s.resultAs(token, job.id, okResult(lease.leaseId, { model: 'x'.repeat(200) }));
    expect(res.status).toBe(422);
    expect(s.drafts()).toHaveLength(0);
  });

  it('16: a finished job’s request.messages is empty', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    expect(s.job().request.messages.length).toBeGreaterThan(0);
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(s.job().request.messages).toEqual([]);
  });

  it('22: a later save of the social post cannot change aiEngine', async () => {
    const { SOCIAL_EDITABLE, SOCIAL_CREATE_FIELDS } = await import('../admin-crud/social-post-rules.js');
    expect(SOCIAL_EDITABLE).not.toContain('aiEngine');
    expect(SOCIAL_CREATE_FIELDS).not.toContain('aiEngine');
  });
});

describe('another worker’s job', () => {
  it('answers 404 to heartbeat, result and release, before and after it finishes', async () => {
    const s = setup();
    const mine = s.addToken('worker-a');
    const theirs = s.addToken('worker-b');
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(mine));
    const as = (token, route, body) => s.worker[route](request({ body, params: { id: job.id }, token }), context);
    expect((await as(theirs, 'heartbeat', { leaseId: lease.leaseId })).status).toBe(404);
    expect((await as(theirs, 'release', { leaseId: lease.leaseId, reason: 'shutting-down' })).status).toBe(404);
    expect((await as(theirs, 'result', okResult(lease.leaseId))).status).toBe(404);
    expect(s.job().status).toBe('claimed');
    await s.resultAs(mine, job.id, okResult(lease.leaseId));
    expect((await as(theirs, 'result', okResult(lease.leaseId))).status).toBe(404);
    expect(s.drafts()).toHaveLength(1);
  });
});

describe('the worker token', () => {
  it('17: revoked, expired, unknown, badly shaped and missing tokens answer 401; the badly shaped one reads nothing', async () => {
    const s = setup();
    const revoked = s.addToken('worker-revoked');
    await s.admin.revokeToken(request({ params: { workerId: 'worker-revoked' } }), context);
    const expired = s.addToken('worker-old', { madeAt: START - 181 * 86_400_000 });
    const unknown = generateWorkerToken();
    for (const token of [revoked, expired, unknown, null]) {
      expect((await s.claimAs(token)).status, String(token && token.slice(0, 6))).toBe(401);
    }
    s.store.readDoc.mockClear();
    expect((await s.claimAs('hcwaw_short')).status).toBe(401);
    expect(s.store.readDoc).not.toHaveBeenCalled();
  });

  it('makes a token shown once, stores only its hash, and replacing it stops the old one', async () => {
    const s = setup();
    const made = await s.admin.makeToken(request({ params: { workerId: WORKER } }), context);
    expect(made.status).toBe(200);
    expect(made.headers['Cache-Control']).toBe('no-store');
    const { token } = parse(made);
    const record = s.store.get('admin_config', tokenRecordId(hashWorkerToken(token)));
    expect(record.hash).toBe(hashWorkerToken(token));
    expect(JSON.stringify(record)).not.toContain(token);
    expect(JSON.stringify(s.store.audit)).not.toContain(token);
    expect(JSON.stringify(s.store.audit)).not.toContain(record.hash);
    const again = parse(await s.admin.makeToken(request({ params: { workerId: WORKER } }), context));
    expect((await s.claimAs(token)).status).toBe(401);
    expect((await s.claimAs(again.token)).status).toBe(204);
    const status = parse(await s.editor.status(request(), context));
    expect(JSON.stringify(status)).not.toContain(record.hash);
  });

  it('only a super admin may make or revoke a token, or set the engine', async () => {
    const s = setup();
    const refusing = createAgenticAdminHandlers({ guard: { requireRole: vi.fn(async (_r, role) => (role === 'super_admin' ? { error: { status: 403, body: '{}' } } : { user: { oid: 'x' }, role: 'editor' })) }, store: s.store });
    expect((await refusing.makeToken(request({ params: { workerId: WORKER } }), context)).status).toBe(403);
    expect((await refusing.revokeToken(request({ params: { workerId: WORKER } }), context)).status).toBe(403);
    expect((await refusing.setEngine(request({ body: { task: 'socialCaption', engine: 'cloud' } }), context)).status).toBe(403);
  });

  it('18: revoking a token puts its job back without adding to attempts', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    await s.claimAs(token);
    expect(s.job().status).toBe('claimed');
    const res = await s.admin.revokeToken(request({ params: { workerId: WORKER } }), context);
    expect(parse(res)).toMatchObject({ revoked: 1, releasedJobs: 1 });
    expect(s.job()).toMatchObject({ status: 'queued', attempts: 0, claim: null });
  });

  it('19: an agent key is refused on every cms/agentic route', async () => {
    const s = setup();
    const handlers = createAgenticAdminHandlers({ guard: guardAs('super_admin', { oid: 'agent-example', agent: 'koda' }), store: s.store });
    for (const action of ['enqueue', 'listJobs', 'requeue', 'cancel', 'status', 'setEngine', 'makeToken', 'revokeToken']) {
      const res = await handlers[action](request({ params: { id: 'x', workerId: WORKER }, body: {} }), context);
      expect(res.status, action).toBe(403);
    }
  });

  it('19: a worker token alone is refused by the admin routes, and a sign-in by the worker routes', async () => {
    const s = setup();
    const token = s.addToken();
    const signedOut = createAgenticAdminHandlers({ guard: guardAs(null), store: s.store });
    expect((await signedOut.status(request({ token }), context)).status).toBe(403);
    const signIn = request({ body: s.claimBody });
    signIn.headers.set('authorization', 'Bearer eyJhbGciOiJSUzI1NiJ9.e30.sig');
    expect((await s.worker.claim(signIn, context)).status).toBe(401);
  });
});

describe('engines and tasks', () => {
  it('20: no public task is queueable, and the engine can be set only for a queueable task', async () => {
    for (const id of QUEUEABLE_TASKS) expect(AI_TASKS[id].public, id).not.toBe(true);
    const s = setup();
    const publicTask = Object.keys(AI_TASKS).find((id) => AI_TASKS[id].public);
    for (const task of [publicTask, 'articleDraft', 'not-a-task']) {
      const res = await s.admin.setEngine(request({ body: { task, engine: 'agentic' } }), context);
      expect(res.status, task).toBe(400);
    }
    const ok = await s.admin.setEngine(request({ body: { task: 'socialCaption', engine: 'cloud' } }), context);
    expect(parse(ok).engines.socialCaption).toBe('cloud');
  });

  it('21: a caption job queued past 7 days expires and nothing runs it on a cloud model', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    s.clock.advance(7 * 86_400_000 + 1000);
    await sweepAgenticJobs({ store: s.store, now: () => new Date(s.clock.now()), log: s.log });
    expect(s.job()).toMatchObject({ status: 'expired', result: { error: { code: 'job-expired' } } });
    expect((await s.claimAs(token)).status).toBe(204);
  });

  it('23: the router refuses a socialCaption call under agentic without the cloud override, and when the engine cannot be read', async () => {
    const config = { load: async () => ({ providers: [], features: {}, selection: null, catalog: null }) };
    const agentic = { readDoc: vi.fn(async () => ({ id: ENGINE_DOC_ID, tasks: { socialCaption: 'agentic' } })) };
    await expect(chainDetails({ config, store: agentic, env: {} }, 'socialCaption')).rejects.toBeInstanceOf(AgenticEngineSelectedError);
    await expect(assertCloudAllowed(agentic, 'socialCaption', 'cloud')).resolves.toBeUndefined();
    const broken = { readDoc: vi.fn(async () => { throw Object.assign(new Error('down'), { code: 503 }); }) };
    await expect(chainDetails({ config, store: broken, env: {} }, 'socialCaption', { engineOverride: 'cloud' })).rejects.toBeInstanceOf(AgenticEngineUnknownError);
    // A task that is not queueable is never read.
    await assertCloudAllowed(broken, 'articleDraft');
    expect(broken.readDoc).toHaveBeenCalledTimes(1);
  });

  it('25: an agent key’s generateSocialCaption under agentic answers 409 agentic-engine-selected and queues nothing', async () => {
    const s = setup();
    const agentUser = { oid: 'agent-example', agent: 'koda' };
    const ai = { generateTextResponse: vi.fn(async () => 'never') };
    const h = createSocialCaptionHandlers({ guard: guardAs('editor', agentUser), store: s.store, ai });
    const res = await h.generateSocialCaption(request({ body: { contentId: CONTENT_ID } }), context);
    expect(res.status).toBe(409);
    expect(parse(res).error).toBe('agentic-engine-selected');
    expect(ai.generateTextResponse).not.toHaveBeenCalled();
    expect(s.job()).toBeNull();
    const override = await h.generateSocialCaption(request({ body: { contentId: CONTENT_ID, engineOverride: 'cloud' } }), context);
    expect(override.status).toBe(403);
  });
});

describe('enqueue', () => {
  it('26: ignores a title and summary in the body, fences the stored ones, and refuses content that is not live', async () => {
    const s = setup();
    const res = await s.enqueue({ contentId: CONTENT_ID, title: 'Injected title', summary: 'Injected summary' });
    expect(res.status).toBe(201);
    const prompt = s.job().request.messages.map((m) => m.content).join('\n');
    expect(prompt).not.toContain('Injected');
    const open = prompt.lastIndexOf(ARTICLE_OPEN);
    const close = prompt.lastIndexOf(ARTICLE_CLOSE);
    expect(open).toBeGreaterThan(-1);
    expect(prompt.indexOf('Example title')).toBeGreaterThan(open);
    expect(prompt.indexOf('Example summary')).toBeLessThan(close);

    s.store.docs.set('content/draft-example', { id: 'draft-example', Title: 'x', contentStatus: 'draft', _etag: '"d"' });
    const refused = await s.enqueue({ contentId: 'draft-example' });
    expect(refused.status).toBe(409);
    expect(parse(refused).error).toBe('content-not-live');
  });

  it('27: a second enqueue answers 409 already-queued; the trigger firing twice makes one job', async () => {
    const s = setup();
    expect((await s.enqueue()).status).toBe(201);
    const again = await s.enqueue();
    expect(again.status).toBe(409);
    expect(parse(again).error).toBe('already-queued');
    const jobs = [...s.store.docs.keys()].filter((k) => k.startsWith(`${AGENTIC_JOBS_CONTAINER}/`));
    expect(jobs).toHaveLength(1);
  });

  it('refuses an enqueue while captions run on the cloud engine', async () => {
    const s = setup({ engine: 'cloud' });
    const res = await s.enqueue();
    expect(res.status).toBe(409);
    expect(parse(res).error).toBe('engine-not-agentic');
  });

  it('Queue again raises the run and rebuilds the prompt; cancel refuses a claimed job', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    expect((await s.editor.cancel(request({ params: { id: job.id } }), context)).status).toBe(409);
    await s.resultAs(token, job.id, okResult(lease.leaseId));
    const again = await s.editor.requeue(request({ params: { id: job.id } }), context);
    expect(again.status).toBe(200);
    expect(s.job()).toMatchObject({ status: 'queued', run: 2, attempts: 0, releases: 0 });
    expect(s.job().request.messages.length).toBeGreaterThan(0);
    const next = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(next.lease.leaseId, { resultId: 'result-0002' }));
    expect(s.store.get('social_posts', `${job.id}-r2`)).not.toBeNull();
    expect(s.drafts()).toHaveLength(2);
  });
});

describe('the publish trigger under Agentic AI', () => {
  it('29: enqueues, writes no post and stamps socialCaptionJobId; firing twice makes one job', async () => {
    const s = setup();
    s.store.docs.set('admin_config/social_autopost', {
      id: 'social_autopost',
      configScope: ADMIN_CONFIG_PARTITION,
      enabled: true,
      accountIds: [{ id: 'account-example-1', provider: 'linkedin' }],
      _etag: '"a"',
    });
    const ai = { generateTextResponse: vi.fn(async () => 'never') };
    const publer = { configured: true, request: vi.fn() };
    const queuer = createSocialCaptionQueuer({ store: s.store, ai, publer, now: () => new Date(s.clock.now()), uuid: () => 'uuid-example', log: {} });
    const armed = () => s.store.docs.set(`content/${CONTENT_ID}`, { ...s.store.get('content', CONTENT_ID), socialCaptionTrigger: true });
    armed();
    const first = await queuer.run(CONTENT_ID, 'event-1');
    expect(first).toMatchObject({ ran: true, reason: 'queued_for_agentic' });
    armed();
    const second = await queuer.run(CONTENT_ID, 'event-2');
    expect(second).toMatchObject({ ran: true, reason: 'agentic_already_queued' });
    expect(ai.generateTextResponse).not.toHaveBeenCalled();
    expect(publer.request).not.toHaveBeenCalled();
    expect(s.drafts()).toHaveLength(0);
    const content = s.store.get('content', CONTENT_ID);
    expect(content.socialCaptionJobId).toBe(jobIdFor('socialCaption', CONTENT_ID));
    expect(content.socialCaptionTrigger).toBe(false);
    expect(s.job().target.accountIds).toEqual(['account-example-1']);
  });
});

describe('changes since review', () => {
  it('M1: a result whose job save loses a race (the job was put back meanwhile) answers 409 and writes no draft and no stamp', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    const realReplace = s.store.replaceDocIfMatch.getMockImplementation();
    s.store.replaceDocIfMatch.mockImplementationOnce(async (container, doc, options) => {
      // The sweeper puts the job back between the result route's read and its write.
      const current = s.store.get(container, doc.id);
      s.store.docs.set(`${container}/${doc.id}`, { ...current, status: 'queued', claim: null, attempts: 1, _etag: '"swept"' });
      return realReplace(container, doc, options);
    });
    const res = await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(res.status).toBe(409);
    expect(parse(res).error).toBe('lease-lost');
    expect(s.drafts()).toHaveLength(0);
    const content = s.store.get('content', CONTENT_ID);
    expect(content.socialPostId).toBeUndefined();
    expect(content.socialCaptionGeneratedAt).toBeUndefined();
    expect(s.job()).toMatchObject({ status: 'queued', attempts: 1 });
  });

  it('M1: a crash after the job is finished and before the draft is written is mended by the replay, with one draft', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    s.store.fail('social_posts', `${job.id}-r1`, 'createDoc', Object.assign(new Error('unavailable'), { code: 503 }));
    const first = await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(first.status).toBe(503);
    expect(s.job()).toMatchObject({ status: 'succeeded', result: { draft: { kind: 'social_posts', id: `${job.id}-r1` } } });
    expect(s.drafts()).toHaveLength(0);
    const again = await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(again.status).toBe(200);
    expect(parse(again)).toEqual({ status: 'succeeded', draft: { kind: 'social_posts', id: `${job.id}-r1` } });
    expect(s.drafts()).toHaveLength(1);
    const content = s.store.get('content', CONTENT_ID);
    expect(content.socialPostId).toBe(`${job.id}-r1`);
    expect(content.socialCaptionGeneratedAt).toBe(s.job().finishedAt);
    await s.resultAs(token, job.id, okResult(lease.leaseId));
    expect(s.drafts()).toHaveLength(1);
  });

  it('M2: a worker name starting with token- is refused, and a document that only shares the token prefix is never treated as a token', async () => {
    expect(isWorkerId('token-laptop')).toBe(false);
    expect(isWorkerId('laptop-token')).toBe(true);
    const s = setup();
    const refused = await s.admin.makeToken(request({ params: { workerId: 'token-laptop' } }), context);
    expect(refused.status).toBe(400);
    // A status document whose id happens to start with the token prefix.
    s.store.docs.set('admin_config/agentic-worker-token-laptop', {
      id: 'agentic-worker-token-laptop',
      configScope: ADMIN_CONFIG_PARTITION,
      kind: WORKER_STATUS_KIND,
      workerId: WORKER,
      _etag: '"s1"',
    });
    const made = parse(await s.admin.makeToken(request({ params: { workerId: WORKER } }), context));
    expect(made.replaced).toBe(false);
    expect(s.store.get('admin_config', 'agentic-worker-token-laptop')).not.toBeNull();
    const status = parse(await s.editor.status(request(), context));
    expect(status.tokens).toHaveLength(1);
    const revoked = parse(await s.admin.revokeToken(request({ params: { workerId: WORKER } }), context));
    expect(revoked.revoked).toBe(1);
    expect(s.store.get('admin_config', 'agentic-worker-token-laptop')).not.toBeNull();
  });

  it('F2: invisible and direction-changing characters are removed from the model output', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId, { output: 'A cap\u200Btion\u00AD \u202Eabout\u202C \u2066the\u2069 piece\uFEFF' }));
    const caption = s.store.get('social_posts', `${job.id}-r1`).caption;
    expect(caption).toBe('A caption about the piece');
  });

  it('F3: Queue again refuses a request over the size limit (413) and a job with no target (409), changing nothing', async () => {
    const s = setup();
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId));
    s.store.docs.set(`content/${CONTENT_ID}`, { ...s.store.get('content', CONTENT_ID), Summary: 'word '.repeat(10_000) });
    const tooLarge = await s.editor.requeue(request({ params: { id: job.id } }), context);
    expect(tooLarge.status).toBe(413);
    expect(parse(tooLarge).error).toBe('payload-too-large');
    expect(s.job()).toMatchObject({ status: 'succeeded', run: 1 });
    s.store.docs.set(`${AGENTIC_JOBS_CONTAINER}/${job.id}`, { ...s.store.get(AGENTIC_JOBS_CONTAINER, job.id), target: null });
    const noTarget = await s.editor.requeue(request({ params: { id: job.id } }), context);
    expect(noTarget.status).toBe(409);
    expect(parse(noTarget).error).toBe('content-not-live');
    expect(s.job()).toMatchObject({ status: 'succeeded', run: 1 });
  });

  it('F1: a Replace whose clean-up of the old token fails still shows the new token, which works', async () => {
    const s = setup();
    const old = s.addToken();
    s.store.deleteDoc.mockImplementationOnce(async () => {
      throw Object.assign(new Error('unavailable'), { code: 503 });
    });
    const res = await s.admin.makeToken(request({ params: { workerId: WORKER } }), context);
    expect(res.status).toBe(200);
    const body = parse(res);
    expect(body).toMatchObject({ replaced: true, oldTokenStopped: false });
    expect((await s.claimAs(body.token)).status).toBe(204);
    expect(JSON.stringify(s.log.warn.mock.calls)).toContain('agentic token: old-token-not-deleted');
    expect(JSON.stringify(s.log.warn.mock.calls)).not.toContain(old);
    // The next Replace removes both older tokens.
    s.clock.advance(1000);
    const next = parse(await s.admin.makeToken(request({ params: { workerId: WORKER } }), context));
    expect(next.oldTokenStopped).toBe(true);
    expect((await s.claimAs(old)).status).toBe(401);
    expect((await s.claimAs(body.token)).status).toBe(401);
  });
});

describe('logs', () => {
  let s;
  beforeEach(() => {
    s = setup();
  });

  it('carry no token, job id, worker name, model or output', async () => {
    const token = s.addToken();
    await s.enqueue();
    const { job, lease } = parse(await s.claimAs(token));
    await s.resultAs(token, job.id, okResult(lease.leaseId, { output: '' }));
    await s.claimAs(generateWorkerToken());
    const lines = JSON.stringify([s.log.warn.mock.calls, s.log.log.mock.calls, context.error.mock.calls]);
    for (const secret of [token, job.id, WORKER, 'example-model', lease.leaseId]) {
      expect(lines).not.toContain(secret);
    }
  });
});
