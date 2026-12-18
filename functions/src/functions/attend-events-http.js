/**
 * attend-events-http.js — the owner's Events page, /admin/events (#2228):
 * events the owner means to attend, with their trip, costs and who pays.
 * Registration only; semantics in lib/attend-events/handlers.js.
 *
 * Six templates, so six registrations, each through httpRouteByMethod so
 * a later verb is a new key in `handlers`, never a second function on the
 * same template. Every route asks for the super_admin role
 * (lib/attend-events/lists.js EVENTS_ROLE), reads included, and none is
 * public. `cms/attend-events` is its own template, apart from the Speaking
 * page's `cms/speakerevents`, so the two never meet.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  createDoc,
  deleteDocIfMatch,
  queryDocs,
  queryDocsPage,
  readDoc,
  replaceDocIfMatch,
  upsertDoc,
} from '../lib/cosmos-client.js';
import { createAttendEventHandlers } from '../lib/attend-events/handlers.js';

// upsertDoc only for the audit row: every event write is a create or a
// replace under the ETag it was read at.
const handlers = () =>
  createAttendEventHandlers({
    guard: getDefaultGuard(),
    store: { queryDocs, queryDocsPage, readDoc, createDoc, replaceDocIfMatch, deleteDocIfMatch, upsertDoc },
  });

httpRouteByMethod('cmsAttendEvents', {
  authLevel: 'anonymous',
  route: 'cms/attend-events',
  handlers: {
    GET: (request, context) => handlers().list(request, context),
    POST: (request, context) => handlers().create(request, context),
  },
});

httpRouteByMethod('cmsAttendEventItem', {
  authLevel: 'anonymous',
  route: 'cms/attend-events/{id}',
  handlers: {
    GET: (request, context) => handlers().get(request, context),
    PUT: (request, context) => handlers().update(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

httpRouteByMethod('cmsAttendEventTripItems', {
  authLevel: 'anonymous',
  route: 'cms/attend-events/{id}/trip-items',
  handlers: {
    POST: (request, context) => handlers().addTrip(request, context),
  },
});

httpRouteByMethod('cmsAttendEventTripItem', {
  authLevel: 'anonymous',
  route: 'cms/attend-events/{id}/trip-items/{itemId}',
  handlers: {
    PUT: (request, context) => handlers().updateTrip(request, context),
    DELETE: (request, context) => handlers().removeTrip(request, context),
  },
});

// Events and talks as one system (lib/attend-events/talk-links.js).
httpRouteByMethod('cmsAttendEventTalk', {
  authLevel: 'anonymous',
  route: 'cms/attend-events/{id}/talk',
  handlers: {
    POST: (request, context) => handlers().makeTalk(request, context),
  },
});

httpRouteByMethod('cmsAttendEventsForTalk', {
  authLevel: 'anonymous',
  route: 'cms/attend-events/for-talk/{talkId}',
  handlers: {
    GET: (request, context) => handlers().forTalk(request, context),
    POST: (request, context) => handlers().fromTalk(request, context),
  },
});
