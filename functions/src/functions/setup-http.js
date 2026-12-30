/**
 * setup-http.js: what Integrations, Setup in Admin does that had no route
 * before: the Telegram bot's address and the timers' switches. Registration
 * only; semantics in lib/setup/handlers.js. Every route is the owner's alone.
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createSetupHandlers } from '../lib/setup/handlers.js';

// upsertDoc only for the audit row: the switches are a create, or a replace
// under the ETag the document was read at.
const handlers = () => createSetupHandlers({ guard: getDefaultGuard(), store: { createDoc, readDoc, replaceDocIfMatch, upsertDoc } });

httpRoute('cmsSetupTelegram', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/setup/telegram',
  handler: (request, context) => handlers().readTelegram(request, context),
});

httpRoute('cmsSetupTelegramAction', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/setup/telegram/{action}',
  handler: (request, context) => handlers().actOnTelegram(request, context),
});

httpRouteByMethod('cmsSetupSwitches', {
  authLevel: 'anonymous',
  route: 'cms/setup/switches',
  handlers: {
    GET: (request, context) => handlers().readSwitches(request, context),
    PUT: (request, context) => handlers().changeSwitch(request, context),
  },
});
