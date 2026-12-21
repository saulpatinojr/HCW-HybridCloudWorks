/**
 * agentic/worker-handlers.js — the four routes the Agentic AI worker calls
 * (ADR 0052, section 4; the job contract, section 4), under
 * `/api/agentic/v1/`:
 *
 *   POST claim                 the next job and a lease, or 204
 *   POST jobs/{id}/heartbeat   extend the lease
 *   POST jobs/{id}/result      the answer, or why there is none
 *   POST jobs/{id}/release     hand the job back
 *
 * Every route takes a worker token (worker-guard.js) and nothing else. A
 * worker reads a job only through a claim it holds: it cannot list jobs,
 * read another job or read a finished one. Where the answer goes is the
 * job's own frozen `target`; anything the worker's body says about a target
 * or a record is ignored. Log lines name the route and one fixed code.
 */
import { randomUUID } from 'node:crypto';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { featureSource, recordAiUsage } from '../ai/usage.js';
import { errorFacts } from '../http/error-response.js';
import {
  CONTRACT_VERSION,
  HEARTBEAT_EVERY_MS,
  AGENTIC_JOBS_CONTAINER,
  MAX_RESULT_BYTES,
  RELEASE_REASONS,
  WORKER_ERROR_CODES,
  claimJob,
  expireJob,
  finishJob,
  hasExpired,
  heartbeatLeaseUntil,
  isFinished,
  isJobId,
  isReportedName,
  jobView,
  lapseJob,
  leaseHasLapsed,
  leaseView,
  releaseJob,
  cleanOutput,
} from './jobs.js';
import { DRAFT_WRITERS, QUEUE_TASKS, contentStampsOnSuccess, contentStampsOnFailure } from './task-kinds.js';
import { WRITE_TRIES, note, readJob, replaceJob, stampContent, stampEndedWithoutAnswer, sweepLapsedLeases, updateJob } from './service.js';
import { WORKER_STATUS_KIND, workerStatusId } from './tokens.js';

/** How many queued jobs one claim tries before it answers 204. */
export const CLAIM_TRIES = 5;
/** How often a worker's status document is written at most, unless what it reports changed. */
export const STATUS_EVERY_MS = 60_000;

const RESULT_ID = /^[A-Za-z0-9-]{8,64}$/;
const LEASE_ID = /^[A-Za-z0-9-]{8,64}$/;

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

const noContent = () => ({ status: 204, headers: { 'Cache-Control': 'no-store' } });

async function bodyOf(request) {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

const nowMsOf = (deps) => deps.now().getTime();

/**
 * Record that the worker is alive, at most once a minute unless the model or
 * version it reports changed. Best effort: a claim never fails for it.
 */
async function touchStatus(deps, workerId, { model, workerVersion }) {
  const { store } = deps;
  const id = workerStatusId(workerId);
  const nowMs = nowMsOf(deps);
  const lastSeenAt = new Date(nowMs).toISOString();
  try {
    const doc = await store.readDoc('admin_config', id, ADMIN_CONFIG_PARTITION);
    if (!doc) {
      await store.createDoc('admin_config', {
        id,
        configScope: ADMIN_CONFIG_PARTITION,
        kind: WORKER_STATUS_KIND,
        workerId,
        lastSeenAt,
        model,
        workerVersion,
      });
      return;
    }
    const changed = doc.model !== model || doc.workerVersion !== workerVersion;
    const last = Date.parse(doc.lastSeenAt || '') || 0;
    if (!changed && nowMs - last < STATUS_EVERY_MS) return;
    await store.replaceDocIfMatch(
      'admin_config',
      { ...doc, lastSeenAt, model, workerVersion },
      { partitionKey: ADMIN_CONFIG_PARTITION }
    );
  } catch (error) {
    // Another claim wrote it first, or the write failed: the next claim tries again.
    if (!isAlreadyExists(error) && !isPreconditionFailed(error)) note(deps.log, 'claim', 'cosmos-conflict');
  }
}

/** The claim answer for a job this worker holds. */
const claimAnswer = (job, nowMs) =>
  json(200, { job: jobView(job), lease: leaseView(job, nowMs), heartbeatEveryMs: HEARTBEAT_EVERY_MS });

/** The claimed job this worker already holds, or null (a lapsed one is put back first). */
async function ownClaim(deps, workerId) {
  const nowMs = nowMsOf(deps);
  const held = await deps.store.queryDocs(
    AGENTIC_JOBS_CONTAINER,
    "SELECT TOP 1 * FROM c WHERE c.status = 'claimed' AND c.claim.workerId = @workerId",
    [{ name: '@workerId', value: workerId }]
  );
  const job = held[0] || null;
  if (!job) return null;
  if (!leaseHasLapsed(job, nowMs)) return job;
  const written = await updateJob(deps, job, (current) => (leaseHasLapsed(current, nowMs) ? lapseJob(current, nowMs) : null));
  if (written?.status === 'failed') await stampEndedWithoutAnswer(deps, written);
  return null;
}

/** Take the oldest queued job this worker can run, under a conditional write. */
async function takeOldest(deps, workerId, contractVersions) {
  const queued = await deps.store.queryDocs(
    AGENTIC_JOBS_CONTAINER,
    `SELECT TOP ${CLAIM_TRIES * 2} * FROM c WHERE c.status = 'queued' ORDER BY c.createdAt ASC`,
    []
  );
  let tries = 0;
  for (const job of queued) {
    if (tries >= CLAIM_TRIES) break;
    const nowMs = nowMsOf(deps);
    if (hasExpired(job, nowMs)) {
      const expired = await updateJob(deps, job, (current) => (hasExpired(current, nowMs) ? expireJob(current, nowMs) : null));
      if (expired) {
        note(deps.log, 'claim', 'job-expired');
        await stampEndedWithoutAnswer(deps, expired);
      }
      continue;
    }
    if (!contractVersions.includes(job.contractVersion)) continue;
    tries += 1;
    try {
      return await replaceJob(deps.store, claimJob(job, { workerId, leaseId: randomUUID(), nowMs }));
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
      note(deps.log, 'claim', 'cosmos-conflict');
    }
  }
  return null;
}

/** POST /api/agentic/v1/claim */
async function claim(deps, request, context) {
  const auth = await deps.workerGuard.authenticate(request);
  if (auth.error) return auth.error;
  const { workerId } = auth.worker;
  try {
    const body = await bodyOf(request);
    if (!body || !isReportedName(body.workerVersion) || !isReportedName(body.model)) {
      return json(400, { error: 'invalid-request', message: 'workerVersion and model must be plain names.' });
    }
    const contractVersions = Array.isArray(body.contractVersions)
      ? body.contractVersions.filter((v) => Number.isInteger(v))
      : [CONTRACT_VERSION];
    await touchStatus(deps, workerId, { model: body.model, workerVersion: body.workerVersion });
    await sweepLapsedLeases(deps);
    const held = await ownClaim(deps, workerId);
    if (held) return claimAnswer(held, nowMsOf(deps));
    const taken = await takeOldest(deps, workerId, contractVersions);
    return taken ? claimAnswer(taken, nowMsOf(deps)) : noContent();
  } catch (error) {
    context.error?.('agentic claim: failed', errorFacts(error));
    return json(503, { error: 'unavailable' });
  }
}

/**
 * True when the job belongs to another worker: it holds the claim, or it
 * finished the job. Such a job answers 404, as a missing one does (contract
 * section 4), so a worker learns nothing about another worker's jobs.
 */
const heldByAnother = (job, workerId) => {
  const holder = job.status === 'claimed' ? job.claim?.workerId : job.result?.workerId;
  return typeof holder === 'string' && holder !== workerId;
};

/** The job named by the route, if the id is one this site makes. */
async function routeJob(deps, request) {
  const id = String(request.params?.id || '');
  return isJobId(id) ? readJob(deps.store, id) : null;
}

/** POST /api/agentic/v1/jobs/{id}/heartbeat */
async function heartbeat(deps, request, context) {
  const auth = await deps.workerGuard.authenticate(request);
  if (auth.error) return auth.error;
  const { workerId } = auth.worker;
  try {
    const body = await bodyOf(request);
    if (!body || typeof body.leaseId !== 'string' || !LEASE_ID.test(body.leaseId)) {
      return json(400, { error: 'invalid-request' });
    }
    let job = await routeJob(deps, request);
    for (let attempt = 0; attempt < WRITE_TRIES; attempt += 1) {
      if (!job || heldByAnother(job, workerId)) return json(404, { error: 'not-found' });
      if (job.status !== 'claimed' || job.claim?.leaseId !== body.leaseId) {
        note(deps.log, 'heartbeat', 'lease-lost');
        return json(409, { error: 'lease-lost' });
      }
      const nowMs = nowMsOf(deps);
      const until = heartbeatLeaseUntil(job, nowMs);
      if (until === null) {
        note(deps.log, 'heartbeat', 'lease-lost');
        return json(409, { error: 'lease-lost' });
      }
      try {
        const written = await replaceJob(deps.store, {
          ...job,
          claim: { ...job.claim, leaseUntil: new Date(until).toISOString() },
        });
        return json(200, { leaseUntil: written.claim.leaseUntil, leaseRemainingMs: Math.max(0, until - nowMs) });
      } catch (error) {
        if (!isPreconditionFailed(error)) throw error;
        job = await readJob(deps.store, job.id);
      }
    }
    note(deps.log, 'heartbeat', 'cosmos-conflict');
    return json(503, { error: 'cosmos-conflict' });
  } catch (error) {
    context.error?.('agentic heartbeat: failed', errorFacts(error));
    return json(503, { error: 'unavailable' });
  }
}

/** The answer a stored result gives again, for a retry with the same resultId. */
function replayOf(result) {
  if (result.statusCode === 422) return json(422, { error: 'invalid-output' });
  if (result.status === 'succeeded') return json(200, { status: 'succeeded', draft: result.draft });
  return json(200, { status: 'failed' });
}

/** Token counts a worker reports, kept only as small whole numbers. */
function cleanUsage(usage) {
  const count = (value) => (Number.isInteger(value) && value >= 0 && value <= 10_000_000 ? value : 0);
  const u = usage && typeof usage === 'object' ? usage : {};
  return { inputTokens: count(u.inputTokens), outputTokens: count(u.outputTokens), durationMs: count(u.durationMs) };
}

/**
 * What a result body means, before anything is written: `{ bad }` for a
 * request to refuse with 400 and no change, or the outcome to store.
 */
function judgeResult(job, body) {
  if (body.status === 'failed') {
    const code = body.error?.code;
    if (!WORKER_ERROR_CODES.includes(code)) return { bad: true };
    return { statusCode: 200, status: 'failed', errorCode: code, model: isReportedName(body.model) ? body.model : null };
  }
  const invalid = { statusCode: 422, status: 'failed', errorCode: 'invalid-output', model: null };
  if (!isReportedName(body.model)) return invalid;
  if (typeof body.output !== 'string' || Buffer.byteLength(body.output, 'utf8') > MAX_RESULT_BYTES) {
    return { ...invalid, model: body.model };
  }
  const kind = QUEUE_TASKS[job.task];
  const text = cleanOutput(body.output, kind?.maxChars || MAX_RESULT_BYTES);
  if (!kind || !text) return { ...invalid, model: body.model };
  if (kind.responseFormat === 'json') {
    try {
      JSON.parse(text);
    } catch {
      return { ...invalid, model: body.model };
    }
  }
  return { statusCode: 200, status: 'succeeded', errorCode: null, model: body.model, text };
}

/** Write what a judged result produces (draft, content stamp), then finish the job under its ETag. */
async function applyResult(deps, job, body, judged, workerId) {
  const nowMs = nowMsOf(deps);
  let draft = null;
  if (judged.status === 'succeeded') {
    const write = DRAFT_WRITERS[job.target?.kind];
    if (!write) throw new Error('no draft writer for this target');
    draft = await write({ store: deps.store, job, text: judged.text, model: judged.model, workerId, nowMs });
    await stampContent(deps, job.target.contentId, contentStampsOnSuccess(job.task, draft, nowMs));
  }
  const usage = cleanUsage(body.usage);
  const result = {
    resultId: body.resultId,
    statusCode: judged.statusCode,
    status: judged.status,
    model: judged.model,
    usage,
    error: judged.errorCode ? { code: judged.errorCode } : null,
    draft,
    workerId,
  };
  const written = await replaceJob(deps.store, finishJob(job, judged.status, result, nowMs));
  if (judged.status !== 'succeeded') {
    // Stamped only once the job is finished, so a lost race never marks a
    // piece of content as failed while its job is still running.
    await stampContent(deps, job.target?.contentId, contentStampsOnFailure(job.task, judged.errorCode));
  } else {
    await recordAiUsage(
      { store: deps.store, ai: null, now: deps.now },
      {
        provider: 'agentic',
        model: judged.model,
        promptTokens: usage.inputTokens,
        completionTokens: usage.outputTokens,
        source: featureSource(job.task),
        costUsd: 0,
      }
    );
  }
  return written;
}

/** POST /api/agentic/v1/jobs/{id}/result */
async function result(deps, request, context) {
  const auth = await deps.workerGuard.authenticate(request);
  if (auth.error) return auth.error;
  const { workerId } = auth.worker;
  try {
    const body = await bodyOf(request);
    if (
      !body ||
      typeof body.leaseId !== 'string' ||
      !LEASE_ID.test(body.leaseId) ||
      typeof body.resultId !== 'string' ||
      !RESULT_ID.test(body.resultId) ||
      !['succeeded', 'failed'].includes(body.status)
    ) {
      return json(400, { error: 'invalid-request' });
    }
    let job = await routeJob(deps, request);
    for (let attempt = 0; attempt < WRITE_TRIES; attempt += 1) {
      if (!job || heldByAnother(job, workerId)) return json(404, { error: 'not-found' });
      if (isFinished(job)) {
        if (job.result?.resultId === body.resultId && job.result?.workerId === workerId) return replayOf(job.result);
        note(deps.log, 'result', 'already-finished');
        return json(409, { error: 'already-finished' });
      }
      // A lease that has passed but was not put back yet still counts: the
      // job is still claimed under this leaseId, so finished work is kept.
      if (job.status !== 'claimed' || job.claim?.leaseId !== body.leaseId || job.claim?.workerId !== workerId) {
        note(deps.log, 'result', 'lease-lost');
        return json(409, { error: 'lease-lost' });
      }
      const judged = judgeResult(job, body);
      if (judged.bad) return json(400, { error: 'invalid-request' });
      try {
        const written = await applyResult(deps, job, body, judged, workerId);
        if (judged.statusCode === 422) note(deps.log, 'result', 'invalid-output');
        return replayOf(written.result);
      } catch (error) {
        if (!isPreconditionFailed(error)) throw error;
        job = await readJob(deps.store, job.id);
      }
    }
    note(deps.log, 'result', 'cosmos-conflict');
    return json(503, { error: 'cosmos-conflict' });
  } catch (error) {
    context.error?.('agentic result: failed', errorFacts(error));
    return json(503, { error: 'unavailable' });
  }
}

/** POST /api/agentic/v1/jobs/{id}/release */
async function release(deps, request, context) {
  const auth = await deps.workerGuard.authenticate(request);
  if (auth.error) return auth.error;
  const { workerId } = auth.worker;
  try {
    const body = await bodyOf(request);
    if (!body || typeof body.leaseId !== 'string' || !LEASE_ID.test(body.leaseId) || !RELEASE_REASONS.includes(body.reason)) {
      return json(400, { error: 'invalid-request' });
    }
    let job = await routeJob(deps, request);
    for (let attempt = 0; attempt < WRITE_TRIES; attempt += 1) {
      if (!job || heldByAnother(job, workerId)) return json(404, { error: 'not-found' });
      if (job.status !== 'claimed' || job.claim?.leaseId !== body.leaseId) {
        note(deps.log, 'release', 'lease-lost');
        return json(409, { error: 'lease-lost' });
      }
      const { job: next, capped } = releaseJob(job, nowMsOf(deps));
      try {
        const written = await replaceJob(deps.store, next);
        if (capped) note(deps.log, 'release', 'release-cap');
        if (written.status === 'failed') await stampEndedWithoutAnswer(deps, written);
        return json(200, { status: written.status === 'failed' ? 'failed' : 'queued' });
      } catch (error) {
        if (!isPreconditionFailed(error)) throw error;
        job = await readJob(deps.store, job.id);
      }
    }
    note(deps.log, 'release', 'cosmos-conflict');
    return json(503, { error: 'cosmos-conflict' });
  } catch (error) {
    context.error?.('agentic release: failed', errorFacts(error));
    return json(503, { error: 'unavailable' });
  }
}

/**
 * @param {object} deps
 * @param {{ authenticate: Function }} deps.workerGuard
 * @param {object} deps.store - readDoc, createDoc, replaceDocIfMatch, patchDoc, queryDocs, upsertDoc
 * @param {() => Date} [deps.now]
 * @param {{ warn?: Function }} [deps.log]
 */
export function createAgenticWorkerHandlers({ workerGuard, store, now = () => new Date(), log = console }) {
  const deps = { workerGuard, store, now, log };
  return {
    claim: (request, context) => claim(deps, request, context),
    heartbeat: (request, context) => heartbeat(deps, request, context),
    result: (request, context) => result(deps, request, context),
    release: (request, context) => release(deps, request, context),
  };
}
