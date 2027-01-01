/**
 * old-articles-http.js: the check of the older article store, and the
 * delete of the records the owner ticks in it (ADR 0064, step 3).
 * Registration only; the work is in lib/cms/old-articles/.
 *
 *   GET cms/old-articles/check   which records exist nowhere else   super_admin
 *   POST cms/old-articles/delete  delete the ticked ones, for good        super_admin
 *
 * The check is given three read functions and nothing that writes.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { countDocs, deleteDocIfMatch, queryDocs, readDoc, upsertDoc } from '../lib/cosmos-client.js';
import { createOldArticlesDeleteHandler } from '../lib/cms/old-articles/delete.js';
import { createOldArticlesHandler } from '../lib/cms/old-articles/handler.js';

httpRoute('cmsOldArticlesCheck', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/old-articles/check',
  handler: (request, context) =>
    createOldArticlesHandler({ guard: getDefaultGuard(), store: { countDocs, queryDocs, readDoc } })(request, context),
});

httpRoute('cmsOldArticlesDelete', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/old-articles/delete',
  handler: (request, context) =>
    createOldArticlesDeleteHandler({ guard: getDefaultGuard(), store: { readDoc, deleteDocIfMatch, upsertDoc } })(request, context),
});
