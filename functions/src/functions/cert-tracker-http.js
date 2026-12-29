/**
 * cert-tracker-http.js: the Cert Tracker (#2436, T2). Registration only;
 * semantics in lib/cert-tracker/handlers.js, design in
 * docs/architecture/cert-tracker.md.
 *
 * Every route asks for the super_admin role (lib/cert-tracker/lists.js
 * TRACKER_ROLE), reads included, and none is public.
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
import { createCertTrackerHandlers } from '../lib/cert-tracker/handlers.js';

const handlers = () =>
  createCertTrackerHandlers({
    guard: getDefaultGuard(),
    store: { queryDocs, queryDocsPage, readDoc, createDoc, replaceDocIfMatch, deleteDocIfMatch, upsertDoc },
  });

httpRouteByMethod('cmsCertTracker', {
  authLevel: 'anonymous',
  route: 'cms/cert-tracker',
  handlers: {
    GET: (request, context) => handlers().list(request, context),
    POST: (request, context) => handlers().create(request, context),
  },
});

httpRouteByMethod('cmsCertTrackerDeadlines', {
  authLevel: 'anonymous',
  route: 'cms/cert-tracker/deadlines',
  handlers: {
    GET: (request, context) => handlers().deadlines(request, context),
  },
});

httpRouteByMethod('cmsCertTrackerItem', {
  authLevel: 'anonymous',
  route: 'cms/cert-tracker/{id}',
  handlers: {
    GET: (request, context) => handlers().get(request, context),
    PUT: (request, context) => handlers().update(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

httpRouteByMethod('cmsCertTrackerSparks', {
  authLevel: 'anonymous',
  route: 'cms/cert-tracker/{id}/sparks',
  handlers: {
    POST: (request, context) => handlers().addSpark(request, context),
  },
});

httpRouteByMethod('cmsCertTrackerSpark', {
  authLevel: 'anonymous',
  route: 'cms/cert-tracker/{id}/sparks/{sparkId}',
  handlers: {
    DELETE: (request, context) => handlers().removeSpark(request, context),
  },
});

httpRouteByMethod('cmsCertTrackerPortalChecked', {
  authLevel: 'anonymous',
  route: 'cms/cert-tracker/{id}/vouchers/{voucherId}/checked',
  handlers: {
    POST: (request, context) => handlers().portalChecked(request, context),
  },
});
