/**
 * agentic/worker-lease.js — the two worker routes that keep or hand back a
 * lease (ADR 0052, section 4; the job contract, sections 4.2 and 4.4):
 *
 *   POST jobs/{id}/heartbeat   extend the lease
 *   POST jobs/{id}/release     hand the job back
 */
import { RELEASE_REASONS, heartbeatLeaseUntil, releaseJob } from './jobs.js';
import { note, replaceJob, stampEndedWithoutAnswer } from './service.js';
import { hasLeaseId, holdsLease, jobRoute, json, leaseLost, nowMsOf } from './worker-common.js';

/** Extend the lease, unless it is lost or the job has been claimed too long. */
async function extendLease(deps, job, body) {
  if (!holdsLease(job, body.leaseId)) return leaseLost(deps.log, 'heartbeat');
  const nowMs = nowMsOf(deps);
  const until = heartbeatLeaseUntil(job, nowMs);
  if (until === null) return leaseLost(deps.log, 'heartbeat');
  const written = await replaceJob(deps.store, {
    ...job,
    claim: { ...job.claim, leaseUntil: new Date(until).toISOString() },
  });
  return json(200, { leaseUntil: written.claim.leaseUntil, leaseRemainingMs: Math.max(0, until - nowMs) });
}

/** Put the job back (or, past the release cap, count it as a lapse). */
async function giveBack(deps, job, body) {
  if (!holdsLease(job, body.leaseId)) return leaseLost(deps.log, 'release');
  const { job: next, capped } = releaseJob(job, nowMsOf(deps));
  const written = await replaceJob(deps.store, next);
  if (capped) note(deps.log, 'release', 'release-cap');
  const failed = written.status === 'failed';
  if (failed) await stampEndedWithoutAnswer(deps, written);
  return json(200, { status: failed ? 'failed' : 'queued' });
}

/** POST /api/agentic/v1/jobs/{id}/heartbeat */
export const heartbeat = (deps, request, context) =>
  jobRoute(deps, request, context, {
    route: 'heartbeat',
    failedLine: 'agentic heartbeat: failed',
    isValid: hasLeaseId,
    decide: (job, body) => extendLease(deps, job, body),
  });

/** POST /api/agentic/v1/jobs/{id}/release */
export const release = (deps, request, context) =>
  jobRoute(deps, request, context, {
    route: 'release',
    failedLine: 'agentic release: failed',
    isValid: (body) => hasLeaseId(body) && RELEASE_REASONS.includes(body.reason),
    decide: (job, body) => giveBack(deps, job, body),
  });
