/**
 * old-articles-http.js: the read-only check of the older article store
 * (ADR 0064, step 3). Registration only; the check is in
 * lib/cms/old-articles/.
 *
 *   GET cms/old-articles/check   which records exist nowhere else   super_admin
 *
 * The handler is given three read functions and nothing that writes.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { countDocs, queryDocs, readDoc } from '../lib/cosmos-client.js';
import { createOldArticlesHandler } from '../lib/cms/old-articles/handler.js';

httpRoute('cmsOldArticlesCheck', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/old-articles/check',
  handler: (request, context) =>
    createOldArticlesHandler({ guard: getDefaultGuard(), store: { countDocs, queryDocs, readDoc } })(request, context),
});
