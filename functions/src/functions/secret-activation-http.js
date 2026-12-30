/**
 * secret-activation-http.js — "Activate now" on the Keys tab (ADR 0059):
 * check a saved key with its service and use it without waiting for the
 * server to restart. Registration only; semantics in lib/secret-activation/.
 *
 * `super_admin`, like the Keys tab's own route, and in no agent key's list.
 */
import { app } from '@azure/functions';

import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { activationHandlers, workerKeys } from '../lib/secret-activation/default.js';

httpRouteByMethod('cmsSecretActivation', {
  authLevel: 'anonymous',
  route: 'cms/secrets/activation',
  handlers: {
    POST: (request, context) => activationHandlers().activate(request, context),
    PUT: (request, context) => activationHandlers().setSwitch(request, context),
  },
});

// Every other worker learns of an activation here, whatever it is running: a
// page, a timer or a queued job. Only a worker's first piece of work waits for
// it, for two seconds at most. It cannot fail the work, and while the switch
// is off it is one small read every 45 seconds.
app.hook?.preInvocation?.(({ invocationContext }) => workerKeys.beforeWork(invocationContext));
