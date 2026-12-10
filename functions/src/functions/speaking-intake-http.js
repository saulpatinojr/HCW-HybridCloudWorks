/**
 * speaking-intake-http.js — Speaking email intake (#2163). Registration
 * only; semantics in lib/speaking-intake/.
 *
 * The sender list (editor, the Speaking page's Settings tab) is two
 * templates, because the Functions host keys its route table on the template
 * alone: the collection answers GET and POST, the one-sender template PATCH
 * and DELETE. The intake itself is called by the inbound mail service, not a
 * person, so it is anonymous to the host and checks its own shared secret
 * (lib/speaking-intake/intake-handler.js).
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, patchDoc, queryDocs, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createSenderHandlers } from '../lib/speaking-intake/sender-handlers.js';
import { createIntakeHandler } from '../lib/speaking-intake/intake-handler.js';

// The list is one document written under the ETag it was read at; upsertDoc
// only for the audit row.
const senders = () =>
  createSenderHandlers({
    guard: getDefaultGuard(),
    store: { readDoc, createDoc, replaceDocIfMatch, upsertDoc },
  });

httpRouteByMethod('cmsSpeakingIntakeSenders', {
  authLevel: 'anonymous',
  route: 'cms/speaking-intake/senders',
  handlers: {
    GET: (request, context) => senders().list(request, context),
    POST: (request, context) => senders().create(request, context),
  },
});

httpRouteByMethod('cmsSpeakingIntakeSenderById', {
  authLevel: 'anonymous',
  route: 'cms/speaking-intake/senders/{senderId}',
  handlers: {
    PATCH: (request, context) => senders().update(request, context),
    DELETE: (request, context) => senders().remove(request, context),
  },
});

httpRouteByMethod('cmsSpeakingIntakeSettings', {
  authLevel: 'anonymous',
  route: 'cms/speaking-intake/settings',
  handlers: {
    PATCH: (request, context) => senders().settings(request, context),
  },
});

httpRoute('speakingIntakeEmail', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'speaking-intake/email',
  handler: (request, context) =>
    createIntakeHandler({ store: { readDoc, createDoc, patchDoc, queryDocs, upsertDoc } })(request, context),
});
