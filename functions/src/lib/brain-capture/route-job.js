/**
 * brain-capture/route-job.js — the capture router as a platform job on the
 * `platform-jobs` queue (jobs.js), with its own bounded retry and its own
 * hourly cap (#2476, Part A, slice one, step 2).
 *
 *   - **One job per capture.** The intake route writes the job document
 *     when it stores a capture (`routeJobDoc`) and sends its queue message.
 *     If that message is lost, the job sweeper (functions/jobs-sweeper.js,
 *     when its timer is armed) sends it again. A capture whose job was never
 *     written, ran out of time or used up its tries stays `received`; nothing
 *     routes it again yet (the admin window, a later step of #2476, adds
 *     that).
 *   - **Bounded retry.** A run that fails is tried again as a new job, up
 *     to MAX_ROUTE_ATTEMPTS in all; after that the job fails with a fixed
 *     sentence and the capture stays `received`. Nothing is lost.
 *   - **Hourly cap.** At most ROUTED_PER_HOUR captures are routed in an
 *     hour, across every key. Over it, or while another capture with the
 *     same words is half-way through, the capture waits: a new job is
 *     written without a message, and the job sweeper starts it on a later
 *     tick (it runs every 15 minutes, takes jobs queued for 10 minutes or
 *     more, and only when its timer is armed). A capture waits at most
 *     MAX_DEFERRALS times.
 *   - **Kill switch.** A paused router routes nothing and counts nothing.
 *
 * The router makes no model call, so the cap bounds database work, not
 * spend. Log lines are fixed sentences: no id, text or source.
 */
import { JOBS_CONTAINER, JobFailedError, newJobDoc } from '../jobs.js';
import { errorCode } from '../http/error-response.js';
import { enforceSubmissionQuota } from '../submissions.js';
import { CANDIDATE_ID_PREFIX } from './candidate.js';
import { RouteLaterError } from './router.js';

export const ROUTE_JOB_TYPE = 'brain-route-capture';

/** Runs of one capture in all, the first included. */
export const MAX_ROUTE_ATTEMPTS = 3;

/** Captures routed in one hour, across every key (each key may send 60). */
export const ROUTED_PER_HOUR = 240;

/** Times one capture may wait for the hourly cap before it is left `received`. */
export const MAX_DEFERRALS = 24;

/** The counter the hourly cap uses (submission_quota). */
export const ROUTER_QUOTA_KEY = 'brain-capture-router';

/** The largest payload a routing job takes. */
export const ROUTE_JOB_MAX_PAYLOAD_BYTES = 512;

const SYSTEM_USER = Object.freeze({ oid: null, email: null });

/** The job document that routes one capture. */
export function routeJobDoc({ jobId, candidateId, attempt = 0, deferrals = 0, createdAt }) {
  return newJobDoc({
    id: jobId,
    type: ROUTE_JOB_TYPE,
    payload: { candidateId, attempt, deferrals },
    requestedBy: SYSTEM_USER,
    createdAt,
    maxPayloadBytes: ROUTE_JOB_MAX_PAYLOAD_BYTES,
  });
}

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

/** The payload, checked; null when it does not name a capture. */
export function routePayload(payload) {
  const candidateId = payload?.candidateId;
  if (typeof candidateId !== 'string' || !candidateId.startsWith(CANDIDATE_ID_PREFIX) || candidateId.length > 200) return null;
  return { candidateId, attempt: count(payload.attempt), deferrals: count(payload.deferrals) };
}

/**
 * Run one routing job.
 *
 * @param {unknown} payload
 * @param {object} deps
 * @param {{ isPaused: Function, route: Function }} deps.router createCaptureRouter
 * @param {{ upsertDoc: Function, incrementIf: Function, replaceDocIfMatch: Function, readDoc: Function, createDoc: Function }} deps.store
 * @param {() => Date} deps.now
 * @param {() => string} deps.uuid
 * @param {(message: {jobId: string, type: string}) => void} [deps.enqueue] sends a follow-up job when this one ends
 * @param {AbortSignal} [deps.signal] the job's deadline: no new step starts once it has fired
 * @param {object} [deps.log]
 */
export async function runRouteJob(payload, { router, store, now, uuid, enqueue = () => {}, signal = null, log = {} }) {
  const job = routePayload(payload);
  if (!job) throw new JobFailedError('The routing job does not name a capture.');
  if (await router.isPaused()) return { outcome: 'paused' };

  const followUp = async (fields, { send }) => {
    const doc = routeJobDoc({ jobId: uuid(), candidateId: job.candidateId, createdAt: now().toISOString(), ...fields });
    await store.upsertDoc(JOBS_CONTAINER, doc);
    if (send) enqueue({ jobId: doc.id, type: doc.type });
  };

  /** Wait without a message: the job sweeper starts a queued job once it has waited ten minutes. */
  const wait = async (why) => {
    if (job.deferrals + 1 > MAX_DEFERRALS) {
      log.warn?.(`brain-capture: a capture waited too often (${why}); it stays received.`);
      return { outcome: 'left-received' };
    }
    await followUp({ attempt: job.attempt, deferrals: job.deferrals + 1 }, { send: false });
    return { outcome: 'deferred' };
  };

  try {
    await enforceSubmissionQuota(store, ROUTER_QUOTA_KEY, { now: now().getTime(), limit: ROUTED_PER_HOUR });
  } catch (error) {
    if (error?.code !== 'SUBMISSION_RATE_LIMIT') throw error;
    return wait('hourly cap');
  }

  try {
    signal?.throwIfAborted?.();
    return await router.route(job.candidateId);
  } catch (error) {
    // Another capture with the same words is half-way through: wait for it, so no second note is made.
    if (error instanceof RouteLaterError) return wait('same words in progress');
    if (job.attempt + 1 >= MAX_ROUTE_ATTEMPTS) {
      log.warn?.(`brain-capture: routing a capture failed on its last try (${errorCode(error)}); it stays received.`);
      throw new JobFailedError(`The capture could not be routed after ${MAX_ROUTE_ATTEMPTS} tries; it stays received.`);
    }
    log.warn?.(`brain-capture: routing a capture failed (${errorCode(error)}); it will be tried again.`);
    await followUp({ attempt: job.attempt + 1, deferrals: job.deferrals }, { send: true });
    return { outcome: 'retrying' };
  }
}

/**
 * What the intake route calls once a capture is stored: write its routing
 * job and send the message. `send` is absent where the route has no queue
 * output; the job sweeper then starts the job.
 *
 * @param {{ upsertDoc: Function }} store
 * @param {{ now: () => Date, uuid: () => string, send?: (message: object) => void }} options
 */
export function createRoutingQueuer(store, { now, uuid, send = null }) {
  return async (candidate) => {
    const doc = routeJobDoc({ jobId: uuid(), candidateId: candidate.id, createdAt: now().toISOString() });
    await store.upsertDoc(JOBS_CONTAINER, doc);
    if (send) send({ jobId: doc.id, type: doc.type });
  };
}
