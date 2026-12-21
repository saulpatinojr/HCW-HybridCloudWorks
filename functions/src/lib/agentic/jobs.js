/**
 * agentic/jobs.js — the Agentic AI job: its constants, its id, and every
 * change a job may go through, as pure functions (ADR 0052, sections 3, 4
 * and 7; the job contract, sections 1, 2 and 4). Nothing here does I/O: the
 * handlers read a job, call one of these, and write the result back with a
 * conditional write on the `_etag` it was read with.
 *
 * Words used here (the contract defines them): a job is `queued` until a
 * worker claims it; a claim holds it under a lease (LEASE_MS, extended by a
 * heartbeat, never past MAX_CLAIMED_MS); a lease that runs out puts the job
 * back with `attempts` one higher, and the third such lapse fails it; a
 * release hands it back without using an attempt, MAX_RELEASES times per run.
 */
import { createHash } from 'node:crypto';
import { waitLimitDaysFor } from '../ai/tasks.js';
import { UNSEEN } from '../ai/prompt-fence.js';

export const AGENTIC_JOBS_CONTAINER = 'agentic_jobs';
export const CONTRACT_VERSION = 1;
export const LEASE_MS = 300_000;
export const HEARTBEAT_EVERY_MS = 60_000;
export const MAX_CLAIMED_MS = 1_800_000;
export const MAX_ATTEMPTS = 3;
export const MAX_RELEASES = 5;
export const KEEP_FINISHED_DAYS = 30;
export const MAX_PAYLOAD_BYTES = 32_768;
export const MAX_RESULT_BYTES = 16_384;
export const REPORTED_NAME_PATTERN = /^[A-Za-z0-9._:/-]{1,100}$/;

export const STATUSES = Object.freeze(['queued', 'claimed', 'succeeded', 'failed', 'cancelled', 'expired']);
export const FINISHED_STATUSES = Object.freeze(['succeeded', 'failed', 'cancelled', 'expired']);
export const WORKER_ERROR_CODES = Object.freeze([
  'model-unreachable',
  'model-error',
  'model-timeout',
  'output-too-large',
  'unsupported-request',
]);
export const RELEASE_REASONS = Object.freeze(['shutting-down', 'unsupported-contract', 'model-changed']);

/** A job id: `aj-<task>-<first 32 hex characters of the SHA-256 of the content id>`. */
export function jobIdFor(task, contentId) {
  const digest = createHash('sha256').update(String(contentId), 'utf8').digest('hex').slice(0, 32);
  return `aj-${task}-${digest}`;
}

/** True for a string shaped like a job id this site makes. */
export const isJobId = (value) => typeof value === 'string' && /^aj-[A-Za-z0-9]{1,40}-[0-9a-f]{32}$/.test(value);

/** The draft's id: worked out from the job and its run, so a retry finds the draft it already wrote. */
export const draftIdFor = (job) => `${job.id}-r${job.run}`;

export const isFinished = (job) => FINISHED_STATUSES.includes(job?.status);

/** True for a model or worker version name the site will store and show. */
export const isReportedName = (value) => typeof value === 'string' && REPORTED_NAME_PATTERN.test(value);

/** The JSON size of a request, in bytes. */
export const requestBytes = (request) => Buffer.byteLength(JSON.stringify(request ?? null), 'utf8');

const iso = (ms) => new Date(ms).toISOString();

/**
 * A new job. `queuedAt` is when it last entered the queue from outside (the
 * enqueue, or a Queue again), so a run that was queued again is measured
 * against its wait limit from then, not from the first run. A release or a
 * lapsed lease does not move it.
 */
export function buildJob({ task, contentId, request, target, createdBy, nowMs }) {
  return {
    id: jobIdFor(task, contentId),
    contractVersion: CONTRACT_VERSION,
    task,
    status: 'queued',
    run: 1,
    createdAt: iso(nowMs),
    createdBy,
    queuedAt: iso(nowMs),
    request,
    target,
    attempts: 0,
    releases: 0,
    claim: null,
    lastClaimedAt: null,
    result: null,
    finishedAt: null,
    ttl: -1,
  };
}

/** The fields every finish writes: the prompt cleared, kept for KEEP_FINISHED_DAYS. */
function finished(job, status, result, nowMs) {
  return {
    ...job,
    status,
    claim: null,
    result,
    finishedAt: iso(nowMs),
    request: { ...(job.request || {}), messages: [] },
    ttl: KEEP_FINISHED_DAYS * 86_400,
  };
}

/** The job, finished with this status and result. */
export const finishJob = (job, status, result, nowMs) => finished(job, status, result, nowMs);

/** True while the job is claimed and its lease has passed. */
export function leaseHasLapsed(job, nowMs) {
  if (job?.status !== 'claimed') return false;
  const until = Date.parse(job.claim?.leaseUntil || '');
  return !Number.isFinite(until) || nowMs >= until;
}

/** True when a queued job has waited past its task's wait limit. */
export function hasExpired(job, nowMs) {
  if (job?.status !== 'queued') return false;
  const since = Date.parse(job.queuedAt || job.createdAt || '');
  if (!Number.isFinite(since)) return true;
  return nowMs - since > waitLimitDaysFor(job.task) * 86_400_000;
}

/** A lapsed lease: back to the queue with one more attempt, or failed on the last one. */
export function lapseJob(job, nowMs) {
  const attempts = (Number(job.attempts) || 0) + 1;
  if (attempts >= MAX_ATTEMPTS) {
    return finished({ ...job, attempts }, 'failed', { status: 'failed', error: { code: 'lease-expired' } }, nowMs);
  }
  return { ...job, status: 'queued', claim: null, attempts };
}

/** A queued job past its wait limit. Nothing runs it anywhere else. */
export const expireJob = (job, nowMs) =>
  finished(job, 'expired', { status: 'expired', error: { code: 'job-expired' } }, nowMs);

/** A queued job a person cancelled. */
export const cancelJob = (job, nowMs) =>
  finished(job, 'cancelled', { status: 'cancelled', error: null }, nowMs);

/** The claim a worker takes. */
export function claimJob(job, { workerId, leaseId, nowMs }) {
  return {
    ...job,
    status: 'claimed',
    claim: { workerId, leaseId, claimedAt: iso(nowMs), leaseUntil: iso(nowMs + LEASE_MS) },
    lastClaimedAt: iso(nowMs),
  };
}

/** The latest a claim may last: MAX_CLAIMED_MS from when it was taken. */
export const claimDeadline = (job) => (Date.parse(job.claim?.claimedAt || '') || 0) + MAX_CLAIMED_MS;

/** A heartbeat's lease end, or null once the claim has lasted MAX_CLAIMED_MS. */
export function heartbeatLeaseUntil(job, nowMs) {
  const deadline = claimDeadline(job);
  if (nowMs >= deadline) return null;
  return Math.min(nowMs + LEASE_MS, deadline);
}

/** What the worker may see of its lease: the end, and the time left as the site measures it. */
export function leaseView(job, nowMs) {
  const until = Date.parse(job.claim?.leaseUntil || '') || nowMs;
  return { leaseId: job.claim.leaseId, leaseUntil: iso(until), leaseRemainingMs: Math.max(0, until - nowMs) };
}

/** What the worker may see of a job: never its target, creator, attempts or releases. */
export function jobView(job) {
  return {
    id: job.id,
    contractVersion: job.contractVersion,
    task: job.task,
    request: job.request,
  };
}

/**
 * A release. It does not use an attempt, MAX_RELEASES times in a run; the
 * next one counts as a lapsed lease instead (so a stolen token cannot hold a
 * job for ever by claiming and releasing). `capped` says which it was.
 */
export function releaseJob(job, nowMs) {
  const releases = Number(job.releases) || 0;
  if (releases >= MAX_RELEASES) return { job: lapseJob(job, nowMs), capped: true };
  return { job: { ...job, status: 'queued', claim: null, releases: releases + 1 }, capped: false };
}

/** A revoked token's job goes back to the queue, with no attempt and no release counted. */
export const unclaimJob = (job) => ({ ...job, status: 'queued', claim: null });

/** A person's Queue again: a fresh run of a finished job. */
export function requeueJob(job, { request, nowMs }) {
  return {
    ...job,
    status: 'queued',
    run: (Number(job.run) || 1) + 1,
    queuedAt: iso(nowMs),
    request,
    attempts: 0,
    releases: 0,
    claim: null,
    result: null,
    finishedAt: null,
    ttl: -1,
  };
}

// Control characters except tab (9), line feed (10) and carriage return (13).
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/g;
// Characters a reader cannot see (zero-width, bidi overrides, soft hyphen):
// the same set prompt-fence.js removes, so a model cannot hide or reorder
// text in the draft the owner reviews.
const UNSEEN_ANYWHERE = new RegExp(`[${UNSEEN}]`, 'g');
const WEB_ADDRESS = /(?:https?:\/\/|www\.)\S*/gi;

/**
 * The model's answer, cleaned (contract section 4.3): control characters
 * and invisible characters removed (line breaks and tabs kept), anything that looks like a web address
 * removed, the result trimmed and cut to the task's limit. An empty string
 * means nothing usable was left.
 */
export function cleanOutput(text, maxChars) {
  const cleaned = String(text ?? '')
    .replace(CONTROL, '')
    .replace(UNSEEN_ANYWHERE, '')
    .replace(WEB_ADDRESS, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return Array.from(cleaned).slice(0, maxChars).join('').trim();
}
