/**
 * agentic/service.js — the steps the Agentic AI routes, the sweeper and the
 * caption trigger share (ADR 0052): queue a job, put lapsed leases back,
 * expire jobs that waited too long, and stamp the content document a job is
 * about.
 *
 * Every change to a job is a conditional write on the `_etag` it was read
 * with (replaceDocIfMatch). A 412 means someone else changed the job first:
 * the step re-reads and decides again, or leaves the job to the next pass;
 * it never overwrites. Log lines name a step and one fixed code, never an
 * id, a worker, a model or any text.
 */
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { isPublicDocument } from '../public-read-rules.js';
import { AuthoredError, errorFacts } from '../http/error-response.js';
import {
  AGENTIC_JOBS_CONTAINER,
  MAX_PAYLOAD_BYTES,
  buildJob,
  expireJob,
  hasExpired,
  jobIdFor,
  lapseJob,
  leaseHasLapsed,
  requestBytes,
} from './jobs.js';
import { QUEUE_TASKS, contentStampsOnFailure } from './task-kinds.js';

/** How many jobs one pass looks at, so a claim stays a small request. */
export const SWEEP_BATCH = 20;
/**
 * How many queued jobs the expiry step reads. Larger than SWEEP_BATCH: a job
 * queued again keeps its first `createdAt`, so the oldest rows by that field
 * are not always the ones due, and the queue of one owner's worker is small.
 */
export const EXPIRY_BATCH = 100;
/** How many times a conditional write is re-decided after a 412. */
export const WRITE_TRIES = 3;

/** A refusal with a fixed code, answered as `{ error: code }` with its status. */
export class AgenticRefusal extends AuthoredError {
  constructor(code, status, message) {
    super(message, { code, status });
  }
}

/** One content-free log line. */
export function note(log, step, code) {
  try {
    log?.warn?.(`agentic ${step}: ${code}`);
  } catch {
    // A log sink that throws changes nothing.
  }
}

/** Write a job only if it is unchanged since it was read. Throws the 412 for the caller. */
export const replaceJob = (store, job) => store.replaceDocIfMatch(AGENTIC_JOBS_CONTAINER, job);

export const readJob = (store, id) => store.readDoc(AGENTIC_JOBS_CONTAINER, id, id);

/**
 * Stamp fields on a content document with a conditional patch: read it,
 * patch under its `_etag`, re-read on a 412. A content document that is gone
 * is left alone. Best effort: a stamp that cannot be written after
 * WRITE_TRIES is logged and the job's own outcome stands.
 */
export async function stampContent({ store, log }, contentId, fields) {
  if (!fields || !contentId) return false;
  for (let attempt = 0; attempt < WRITE_TRIES; attempt += 1) {
    const doc = await store.readDoc('content', contentId, contentId);
    if (!doc) return false;
    try {
      await store.patchDoc('content', contentId, fields, { ifMatch: doc._etag });
      return true;
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
    }
  }
  note(log, 'content-stamp', 'cosmos-conflict');
  return false;
}

/** 413 when a job's request is over MAX_PAYLOAD_BYTES; enqueue and Queue again both ask. */
export function assertPayloadFits(request) {
  if (requestBytes(request) > MAX_PAYLOAD_BYTES) {
    throw new AgenticRefusal('payload-too-large', 413, 'The request for this piece is too large for an Agentic AI job.');
  }
}

/**
 * Queue a job for a queueable task about one content document.
 *
 * The prompt and target are built here from the STORED content record, which
 * must be live by the public site's rule (isPublicDocument): what a worker can
 * read is what a visitor can already read. The job is created with Cosmos's
 * create, never an upsert, so a second enqueue for the same task and content
 * finds the first: `{ alreadyQueued: true, job }`.
 *
 * @returns {Promise<{ job: object, alreadyQueued: boolean }>}
 */
export async function enqueueJob({ store, now }, { task, contentId, choice = {}, createdBy }) {
  const kind = QUEUE_TASKS[task];
  if (!kind) throw new AgenticRefusal('task-not-queueable', 400, 'This AI task cannot be queued for Agentic AI.');
  const content = contentId ? await store.readDoc('content', contentId, contentId) : null;
  if (!content || !isPublicDocument(content)) {
    throw new AgenticRefusal('content-not-live', 409, 'Only a live piece of content can be queued for Agentic AI.');
  }
  const { request, target } = kind.build(content, choice);
  assertPayloadFits(request);
  const job = buildJob({ task, contentId: content.id, request, target, createdBy, nowMs: now().getTime() });
  try {
    return { job: await store.createDoc(AGENTIC_JOBS_CONTAINER, job), alreadyQueued: false };
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    const existing = await readJob(store, jobIdFor(task, content.id));
    return { job: existing || job, alreadyQueued: true };
  }
}

/** A job ended without an answer: stamp its content document, as the trigger did on failure. */
export async function stampEndedWithoutAnswer(deps, job) {
  const fields = contentStampsOnFailure(job.task, job.result?.error?.code);
  if (fields && job.target?.contentId) await stampContent(deps, job.target.contentId, fields);
}

/**
 * Re-decide one job under a conditional write: `decide(job)` returns the
 * new job, or null for no change. On a 412 the job is read again and decided
 * again, up to WRITE_TRIES. Resolves the written job, or null.
 */
export async function updateJob(deps, job, decide) {
  let current = job;
  for (let attempt = 0; attempt < WRITE_TRIES && current; attempt += 1) {
    const next = decide(current);
    if (!next) return null;
    try {
      return await replaceJob(deps.store, next);
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
      current = await readJob(deps.store, current.id);
    }
  }
  note(deps.log, 'update', 'cosmos-conflict');
  return null;
}

/** Put back (or fail) every claimed job whose lease has passed. */
export async function sweepLapsedLeases(deps) {
  const nowMs = deps.now().getTime();
  const lapsed = await deps.store.queryDocs(
    AGENTIC_JOBS_CONTAINER,
    `SELECT TOP ${SWEEP_BATCH} * FROM c WHERE c.status = 'claimed' AND c.claim.leaseUntil <= @now`,
    [{ name: '@now', value: new Date(nowMs).toISOString() }]
  );
  let count = 0;
  for (const job of lapsed) {
    const written = await updateJob(deps, job, (current) =>
      leaseHasLapsed(current, nowMs) ? lapseJob(current, nowMs) : null
    );
    if (!written) continue;
    count += 1;
    if (written.status === 'failed') await stampEndedWithoutAnswer(deps, written);
  }
  return count;
}

/** Expire queued jobs that waited past their task's wait limit. */
export async function expireStaleJobs(deps) {
  const nowMs = deps.now().getTime();
  // The shortest wait limit is days, so anything queued within the last day
  // cannot be due; the per-task limit is applied to each job below.
  const queued = await deps.store.queryDocs(
    AGENTIC_JOBS_CONTAINER,
    `SELECT TOP ${EXPIRY_BATCH} * FROM c WHERE c.status = 'queued' AND c.createdAt <= @dayAgo ORDER BY c.createdAt ASC`,
    [{ name: '@dayAgo', value: new Date(nowMs - 86_400_000).toISOString() }]
  );
  let count = 0;
  for (const job of queued) {
    const written = await updateJob(deps, job, (current) => (hasExpired(current, nowMs) ? expireJob(current, nowMs) : null));
    if (!written) continue;
    count += 1;
    note(deps.log, 'sweep', 'job-expired');
    await stampEndedWithoutAnswer(deps, written);
  }
  return count;
}

/**
 * The sweeper's step (jobs-sweeper.js), every 15 minutes: lapsed leases put
 * back, stale jobs expired. Never throws: the timer's other step must still
 * run, and before the owner's apply has made the container a read fails here.
 */
export async function sweepAgenticJobs(deps) {
  try {
    const lapsed = await sweepLapsedLeases(deps);
    const expired = await expireStaleJobs(deps);
    return { lapsed, expired };
  } catch (error) {
    try {
      deps.log?.warn?.('agentic sweep: failed', errorFacts(error));
    } catch {
      // A log sink that throws changes nothing.
    }
    return { lapsed: 0, expired: 0, failed: true };
  }
}
