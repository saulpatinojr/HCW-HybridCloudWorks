/**
 * work-bookings-http.js: the owner's business account and the Microsoft
 * Bookings on its calendar, both set up on the "Your other calendars" tab of
 * /admin/calendar. Registration only;
 * semantics in lib/work-bookings/handlers.js. Every route is the owner's alone.
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createWorkBookingsHandlers } from '../lib/work-bookings/handlers.js';

// upsertDoc only for the audit row: the settings are a create, or a replace
// under the ETag they were read at.
const handlers = () =>
  createWorkBookingsHandlers({ guard: getDefaultGuard(), store: { createDoc, readDoc, replaceDocIfMatch, upsertDoc } });

httpRouteByMethod('cmsWorkBookings', {
  authLevel: 'anonymous',
  route: 'cms/work-bookings',
  handlers: {
    GET: (request, context) => handlers().read(request, context),
    PUT: (request, context) => handlers().save(request, context),
  },
});

httpRoute('cmsWorkBookingsAction', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/work-bookings/{action}',
  handler: (request, context) => handlers().act(request, context),
});
