/**
 * cert-plans-http.js: exam dates and vouchers, the Dates tab of
 * /admin/certifications. Registration only; semantics in
 * lib/cert-plans/handlers.js. Every route is the owner's alone.
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, deleteDocIfMatch, queryDocs, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createCertPlanHandlers } from '../lib/cert-plans/handlers.js';

// upsertDoc only for the audit row: every other write is a create, or a
// replace under the ETag the record was read at.
const handlers = () =>
  createCertPlanHandlers({
    guard: getDefaultGuard(),
    store: { queryDocs, readDoc, createDoc, replaceDocIfMatch, deleteDocIfMatch, upsertDoc },
  });

httpRoute('cmsCertPlans', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/cert-plans',
  handler: (request, context) => handlers().list(request, context),
});

httpRoute('cmsCertPlanType', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/cert-plans/{type}',
  handler: (request, context) => handlers().create(request, context),
});

httpRouteByMethod('cmsCertPlanItem', {
  authLevel: 'anonymous',
  route: 'cms/cert-plans/{type}/{id}',
  handlers: {
    PUT: (request, context) => handlers().update(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});
