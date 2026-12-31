/**
 * cert-plans-http.js: the old list of exam dates and vouchers, read only, shown
 * on the Renewals tab of /admin/certifications until each one is moved to the
 * Cert tracker. Registration only; semantics in lib/cert-plans/handlers.js.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { queryDocs } from '../lib/cosmos-client.js';
import { createCertPlanHandlers } from '../lib/cert-plans/handlers.js';

httpRoute('cmsCertPlans', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/cert-plans',
  handler: (request, context) => createCertPlanHandlers({ guard: getDefaultGuard(), store: { queryDocs } }).list(request, context),
});
