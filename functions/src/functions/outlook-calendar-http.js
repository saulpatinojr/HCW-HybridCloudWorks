/**
 * outlook-calendar-http.js: the owner's Outlook connection, the "Your other
 * calendars" tab of /admin/calendar. Registration only; semantics in
 * lib/outlook-calendar/handlers.js. Every route is the owner's alone.
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, patchDoc, queryDocs, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createNotifier } from '../lib/notify.js';
import { createOutlookCalendarHandlers } from '../lib/outlook-calendar/handlers.js';

// upsertDoc only for the audit row: every other write is a create, or a
// replace under the ETag the document was read at.
const handlers = () =>
  createOutlookCalendarHandlers({
    guard: getDefaultGuard(),
    store: { createDoc, queryDocs, readDoc, replaceDocIfMatch, upsertDoc },
    notify: createNotifier({ store: { readDoc, upsertDoc, patchDoc } }).notifyTelegram,
  });

httpRouteByMethod('cmsOutlookCalendar', {
  authLevel: 'anonymous',
  route: 'cms/outlook-calendar',
  handlers: {
    GET: (request, context) => handlers().read(request, context),
    PUT: (request, context) => handlers().save(request, context),
  },
});

httpRoute('cmsOutlookCalendarAction', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/outlook-calendar/{action}',
  handler: (request, context) => handlers().act(request, context),
});
