/**
 * agentic-http.js — registration for Agentic AI (ADR 0052; the job contract,
 * docs/architecture/agentic-ai-job-contract.md).
 *
 * Two families of routes:
 *   - the worker's four (agentic/v1/...), which take only a worker token
 *     (lib/agentic/worker-guard.js), never a sign-in or an agent key;
 *   - the admin routes (cms/agentic/...), which take the admin sign-in and
 *     the role each handler names (lib/agentic/admin-handlers.js).
 *
 * The worker runs on the owner's own computer and calls out to these routes;
 * the site never calls the worker.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  readDoc,
  createDoc,
  replaceDocIfMatch,
  patchDoc,
  queryDocs,
  deleteDoc,
  upsertDoc,
} from '../lib/cosmos-client.js';
import { getAgenticWorkerGuard } from '../lib/agentic/worker-guard.js';
import { createAgenticWorkerHandlers } from '../lib/agentic/worker-handlers.js';
import { createAgenticAdminHandlers } from '../lib/agentic/admin-handlers.js';

const store = { readDoc, createDoc, replaceDocIfMatch, patchDoc, queryDocs, deleteDoc, upsertDoc };

const worker = (context) =>
  createAgenticWorkerHandlers({ workerGuard: getAgenticWorkerGuard(), store, log: context });
const admin = (context) => createAgenticAdminHandlers({ guard: getDefaultGuard(), store, log: context });

const WORKER_ROUTES = Object.freeze([
  ['agenticWorkerClaim', 'agentic/v1/claim', 'claim'],
  ['agenticWorkerHeartbeat', 'agentic/v1/jobs/{id}/heartbeat', 'heartbeat'],
  ['agenticWorkerResult', 'agentic/v1/jobs/{id}/result', 'result'],
  ['agenticWorkerRelease', 'agentic/v1/jobs/{id}/release', 'release'],
]);

for (const [name, route, action] of WORKER_ROUTES) {
  httpRouteByMethod(name, {
    authLevel: 'anonymous',
    route,
    handlers: { POST: (request, context) => worker(context)[action](request, context) },
  });
}

const ADMIN_ROUTES = Object.freeze([
  ['cmsAgenticJobs', 'cms/agentic/jobs', { POST: 'enqueue', GET: 'listJobs' }],
  ['cmsAgenticJobRequeue', 'cms/agentic/jobs/{id}/requeue', { POST: 'requeue' }],
  ['cmsAgenticJobCancel', 'cms/agentic/jobs/{id}/cancel', { POST: 'cancel' }],
  ['cmsAgenticStatus', 'cms/agentic/status', { GET: 'status' }],
  ['cmsAgenticEngine', 'cms/agentic/engine', { PUT: 'setEngine' }],
  ['cmsAgenticWorkerToken', 'cms/agentic/workers/{workerId}/token', { POST: 'makeToken', DELETE: 'revokeToken' }],
]);

for (const [name, route, methods] of ADMIN_ROUTES) {
  httpRouteByMethod(name, {
    authLevel: 'anonymous',
    route,
    handlers: Object.fromEntries(
      Object.entries(methods).map(([method, action]) => [
        method,
        (request, context) => admin(context)[action](request, context),
      ])
    ),
  });
}
