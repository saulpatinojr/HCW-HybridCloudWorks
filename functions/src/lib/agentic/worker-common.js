/**
 * agentic/worker-common.js — what the four worker routes share (ADR 0052,
 * section 4; the job contract, section 4): the answer shapes, the body and
 * lease checks, and the loop that writes a job under its ETag and decides
 * again after a 412.
 *
 * Log lines name the route and one fixed code, never an id, a worker, a
 * model or any text.
 */
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { errorFacts } from '../http/error-response.js';
import { isJobId } from './jobs.js';
import { WRITE_TRIES, note, readJob } from './service.js';

const LEASE_ID = /^[A-Za-z0-9-]{8,64}$/;

export const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

export const noContent = () => ({ status: 204, headers: { 'Cache-Control': 'no-store' } });

export const invalidRequest = () => json(400, { error: 'invalid-request' });

const notFound = () => json(404, { error: 'not-found' });

/** The request's JSON body when it is an object, or null. */
export async function bodyOf(request) {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

export const nowMsOf = (deps) => deps.now().getTime();

/** True when the body carries a leaseId of the shape the site makes. */
export const hasLeaseId = (body) => typeof body.leaseId === 'string' && LEASE_ID.test(body.leaseId);

/** True while the job is claimed under this lease. */
export const holdsLease = (job, leaseId) => job.status === 'claimed' && job.claim?.leaseId === leaseId;

/** The 409 for a lease this worker no longer holds, with its log line. */
export function leaseLost(log, route) {
  note(log, route, 'lease-lost');
  return json(409, { error: 'lease-lost' });
}

/**
 * True when the job belongs to another worker: it holds the claim, or it
 * finished the job. Such a job answers 404, as a missing one does (contract
 * section 4), so a worker learns nothing about another worker's jobs.
 */
export const heldByAnother = (job, workerId) => {
  const holder = job.status === 'claimed' ? job.claim?.workerId : job.result?.workerId;
  return typeof holder === 'string' && holder !== workerId;
};

/** The job named by the route, if the id is one this site makes. */
async function routeJob(deps, request) {
  const id = String(request.params?.id || '');
  return isJobId(id) ? readJob(deps.store, id) : null;
}

/**
 * Decide and write one job, reading it again after a 412, up to WRITE_TRIES.
 * `attempt(job)` answers the route; a missing job, or another worker's,
 * answers 404 before it is called.
 */
async function writeWithRetries(deps, firstJob, { route, workerId, attempt }) {
  let job = firstJob;
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    if (!job || heldByAnother(job, workerId)) return notFound();
    try {
      return await attempt(job);
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
      job = await readJob(deps.store, job.id);
    }
  }
  note(deps.log, route, 'cosmos-conflict');
  return json(503, { error: 'cosmos-conflict' });
}

/**
 * One worker route about one job (heartbeat, result, release): the worker
 * token, a body that passes `isValid`, then `decide(job, body, workerId)`
 * under writeWithRetries. Any other error answers 503 with a fixed log line.
 */
export async function jobRoute(deps, request, context, { route, failedLine, isValid, decide }) {
  const auth = await deps.workerGuard.authenticate(request);
  if (auth.error) return auth.error;
  const { workerId } = auth.worker;
  try {
    const body = await bodyOf(request);
    if (!body || !isValid(body)) return invalidRequest();
    const job = await routeJob(deps, request);
    return await writeWithRetries(deps, job, { route, workerId, attempt: (current) => decide(current, body, workerId) });
  } catch (error) {
    context.error?.(failedLine, errorFacts(error));
    return json(503, { error: 'unavailable' });
  }
}
