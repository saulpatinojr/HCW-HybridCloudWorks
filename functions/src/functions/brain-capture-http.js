/**
 * brain-capture-http.js — the captures window's routes (#2476, Part A, slice
 * one, step 4). Registration only: what each does is in
 * lib/brain-capture/window.js. Every route asks for the Second Brain's owner.
 */
import { output } from '@azure/functions';
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import * as store from '../lib/cosmos-client.js';
import { createBrainRepository, cosmosBrainBatch } from '../lib/brain/repository.js';
import { createCaptureWindowHandlers } from '../lib/brain-capture/window.js';
import { JOBS_QUEUE } from '../lib/jobs.js';

// The platform jobs queue, so a capture routed again starts at once.
const queue = output.storageQueue({ queueName: JOBS_QUEUE, connection: 'AzureWebJobsStorage' });

const handlers = (context) =>
  createCaptureWindowHandlers({
    guard: getDefaultGuard(),
    repo: createBrainRepository(store, process.env.BRAIN_OWNER_OID || 'unconfigured', cosmosBrainBatch),
    send: (message) => context.extraOutputs.set(queue, message),
    log: context,
  });

const routes = [
  ['cmsBrainCaptures', '', { GET: 'overview' }],
  ['cmsBrainCaptureRouter', '/router', { PUT: 'setRouter' }],
  ['cmsBrainCaptureRescue', '/{receiptId}/rescue', { POST: 'rescue' }],
  ['cmsBrainCaptureNote', '/{receiptId}/note', { POST: 'makeNote' }],
  ['cmsBrainCaptureRoute', '/{receiptId}/route', { POST: 'routeAgain' }],
];
for (const [name, path, methods] of routes) {
  httpRouteByMethod(name, {
    authLevel: 'anonymous',
    route: `cms/brain/captures${path}`,
    ...(name === 'cmsBrainCaptureRoute' && { extraOutputs: [queue] }),
    handlers: Object.fromEntries(
      Object.entries(methods).map(([method, action]) => [method, (request, context) => handlers(context)[action](request, context)]),
    ),
  });
}
