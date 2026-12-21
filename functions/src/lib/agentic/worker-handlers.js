/**
 * agentic/worker-handlers.js — the four routes the Agentic AI worker calls
 * (ADR 0052, section 4; the job contract, section 4), under
 * `/api/agentic/v1/`:
 *
 *   POST claim                 the next job and a lease, or 204    (worker-claim.js)
 *   POST jobs/{id}/heartbeat   extend the lease                    (worker-lease.js)
 *   POST jobs/{id}/result      the answer, or why there is none    (worker-result.js)
 *   POST jobs/{id}/release     hand the job back                   (worker-lease.js)
 *
 * Every route takes a worker token (worker-guard.js) and nothing else. A
 * worker reads a job only through a claim it holds: it cannot list jobs,
 * read another job or read a finished one. Where the answer goes is the
 * job's own frozen `target`; anything the worker's body says about a target
 * or a record is ignored. Log lines name the route and one fixed code.
 */
import { claim } from './worker-claim.js';
import { heartbeat, release } from './worker-lease.js';
import { result } from './worker-result.js';

export { CLAIM_TRIES, STATUS_EVERY_MS } from './worker-claim.js';

/**
 * @param {object} deps
 * @param {{ authenticate: Function }} deps.workerGuard
 * @param {object} deps.store - readDoc, createDoc, replaceDocIfMatch, patchDoc, queryDocs, upsertDoc
 * @param {() => Date} [deps.now]
 * @param {{ warn?: Function }} [deps.log]
 */
export function createAgenticWorkerHandlers({ workerGuard, store, now = () => new Date(), log = console }) {
  const deps = { workerGuard, store, now, log };
  const bind = (handler) => (request, context) => handler(deps, request, context);
  return { claim: bind(claim), heartbeat: bind(heartbeat), result: bind(result), release: bind(release) };
}
