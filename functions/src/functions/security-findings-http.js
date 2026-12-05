/**
 * security-findings-http.js — the Health page's Security findings tab.
 * Aikido's open issues, read server-side with AIKIDO_CLIENT_ID and
 * AIKIDO_CLIENT_SECRET and condensed; semantics in
 * lib/security-findings/aikido-summary.js.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createSecurityFindingsHandlers } from '../lib/security-findings/aikido-summary.js';

let handlers = null;
const securityFindings = () => {
  handlers ??= createSecurityFindingsHandlers({ guard: getDefaultGuard() });
  return handlers;
};

httpRoute('securityFindingsSummary', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/security-findings',
  handler: (request, context) => securityFindings().summary(request, context),
});
