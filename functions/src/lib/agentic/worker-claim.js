/**
 * agentic/worker-claim.js — `POST /api/agentic/v1/claim` (ADR 0052, section
 * 4; the job contract, section 4.1): the next job and a lease, or 204.
 *
 * A worker reads a job only through a claim it holds. A claim first records
 * that the worker is alive, puts lapsed leases back, returns the job this
 * worker already holds, and otherwise takes the oldest queued job it can run
 * under a conditional write.
 */
import { randomUUID } from 'node:crypto';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { errorFacts } from '../http/error-response.js';
import {
  CONTRACT_VERSION,
  HEARTBEAT_EVERY_MS,
  AGENTIC_JOBS_CONTAINER,
  claimJob,
  expireJob,
  hasExpired,
  isReportedName,
  jobView,
  lapseJob,
  leaseHasLapsed,
  leaseView,
} from './jobs.js';
import { note, replaceJob, stampEndedWithoutAnswer, sweepLapsedLeases, updateJob } from './service.js';
import { WORKER_STATUS_KIND, workerStatusId } from './tokens.js';
import { bodyOf, json, noContent, nowMsOf } from './worker-common.js';

/** How many queued jobs one claim tries before it answers 204. */
export const CLAIM_TRIES = 5;
/** How often a worker's status document is written at most, unless what it reports changed. */
export const STATUS_EVERY_MS = 60_000;

/** A new worker status document. */
const newStatus = (workerId, lastSeenAt, { model, workerVersion }) => ({
  id: workerStatusId(workerId),
  configScope: ADMIN_CONFIG_PARTITION,
  kind: WORKER_STATUS_KIND,
  workerId,
  lastSeenAt,
  model,
  workerVersion,
});

/** True when the status document is due a write: what it reports changed, or a minute has passed. */
function statusIsDue(doc, nowMs, { model, workerVersion }) {
  if (doc.model !== model || doc.workerVersion !== workerVersion) return true;
  const last = Date.parse(doc.lastSeenAt || '') || 0;
  return nowMs - last >= STATUS_EVERY_MS;
}

/**
 * Record that the worker is alive, at most once a minute unless the model or
 * version it reports changed. Best effort: a claim never fails for it.
 */
async function touchStatus(deps, workerId, reported) {
  const { store } = deps;
  const nowMs = nowMsOf(deps);
  const lastSeenAt = new Date(nowMs).toISOString();
  try {
    const doc = await store.readDoc('admin_config', workerStatusId(workerId), ADMIN_CONFIG_PARTITION);
    if (!doc) {
      await store.createDoc('admin_config', newStatus(workerId, lastSeenAt, reported));
    } else if (statusIsDue(doc, nowMs, reported)) {
      await store.replaceDocIfMatch(
        'admin_config',
        { ...doc, lastSeenAt, model: reported.model, workerVersion: reported.workerVersion },
        { partitionKey: ADMIN_CONFIG_PARTITION }
      );
    }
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

/** True when the queued job has waited too long; it is expired on the way and skipped. */
async function expiredOnTheWay(deps, job) {
  const nowMs = nowMsOf(deps);
  if (!hasExpired(job, nowMs)) return false;
  const expired = await updateJob(deps, job, (current) => (hasExpired(current, nowMs) ? expireJob(current, nowMs) : null));
  if (expired) {
    note(deps.log, 'claim', 'job-expired');
    await stampEndedWithoutAnswer(deps, expired);
  }
  return true;
}

/** Claim one queued job under its ETag, or null when another claim changed it first. */
async function tryClaim(deps, job, workerId) {
  try {
    return await replaceJob(deps.store, claimJob(job, { workerId, leaseId: randomUUID(), nowMs: nowMsOf(deps) }));
  } catch (error) {
    if (!isPreconditionFailed(error)) throw error;
    note(deps.log, 'claim', 'cosmos-conflict');
    return null;
  }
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
    if (await expiredOnTheWay(deps, job)) continue;
    if (!contractVersions.includes(job.contractVersion)) continue;
    tries += 1;
    const taken = await tryClaim(deps, job, workerId);
    if (taken) return taken;
  }
  return null;
}

/** What a claim body reports, or null when its names are not plain. */
function claimReport(body) {
  if (!body || !isReportedName(body.workerVersion) || !isReportedName(body.model)) return null;
  const contractVersions = Array.isArray(body.contractVersions)
    ? body.contractVersions.filter((v) => Number.isInteger(v))
    : [CONTRACT_VERSION];
  return { model: body.model, workerVersion: body.workerVersion, contractVersions };
}

/** POST /api/agentic/v1/claim */
export async function claim(deps, request, context) {
  const auth = await deps.workerGuard.authenticate(request);
  if (auth.error) return auth.error;
  const { workerId } = auth.worker;
  try {
    const report = claimReport(await bodyOf(request));
    if (!report) return json(400, { error: 'invalid-request', message: 'workerVersion and model must be plain names.' });
    await touchStatus(deps, workerId, report);
    await sweepLapsedLeases(deps);
    const job = (await ownClaim(deps, workerId)) || (await takeOldest(deps, workerId, report.contractVersions));
    return job ? claimAnswer(job, nowMsOf(deps)) : noContent();
  } catch (error) {
    context.error?.('agentic claim: failed', errorFacts(error));
    return json(503, { error: 'unavailable' });
  }
}
