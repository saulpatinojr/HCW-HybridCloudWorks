/**
 * agentic/admin-handlers.js — the admin routes of Agentic AI (ADR 0052; the
 * job contract, section 7), for the Agentic AI box on its card in Integrations,
 * Services, Gen AI:
 *
 *   POST   cms/agentic/jobs                       editor       queue a job              (admin-jobs.js)
 *   GET    cms/agentic/jobs                       editor       list jobs (no prompts)   (admin-jobs.js)
 *   POST   cms/agentic/jobs/{id}/requeue          editor       Queue again              (admin-jobs.js)
 *   POST   cms/agentic/jobs/{id}/cancel           editor       cancel a queued job      (admin-jobs.js)
 *   GET    cms/agentic/status                     editor       what the card shows      (admin-engine.js)
 *   PUT    cms/agentic/engine                     super_admin  set a task's engine      (admin-engine.js)
 *   POST   cms/agentic/workers/{workerId}/token   super_admin  make or replace a token  (admin-tokens.js)
 *   DELETE cms/agentic/workers/{workerId}/token   super_admin  revoke it                (admin-tokens.js)
 *
 * Every route takes the admin role guard (admin-common.js adminRoute). None
 * is in the agent-key allow-list (POLICY in agent-content/admin-access.js),
 * so an agent key reaches none of them; each route also refuses an agent
 * user itself, in case that list ever changes. A worker token is not a
 * sign-in the admin guard knows, so it is refused here too.
 *
 * A token's value is in one answer only, the one that made it, and is never
 * logged, stored or audited: the site keeps its SHA-256.
 */
import { cancel, enqueue, listJobs, requeue } from './admin-jobs.js';
import { setEngine, status } from './admin-engine.js';
import { makeToken, revokeToken } from './admin-tokens.js';

export { presentJob } from './admin-common.js';

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {object} deps.store - readDoc, createDoc, replaceDocIfMatch, patchDoc, queryDocs, deleteDoc, upsertDoc
 * @param {() => Date} [deps.now]
 * @param {{ warn?: Function }} [deps.log]
 */
export function createAgenticAdminHandlers({ guard, store, now = () => new Date(), log = console }) {
  const deps = { guard, store, now, log };
  const bind = (handler) => (request, context) => handler(deps, request, context);
  return {
    enqueue: bind(enqueue),
    listJobs: bind(listJobs),
    requeue: bind(requeue),
    cancel: bind(cancel),
    status: bind(status),
    setEngine: bind(setEngine),
    makeToken: bind(makeToken),
    revokeToken: bind(revokeToken),
  };
}
