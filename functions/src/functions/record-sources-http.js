/**
 * record-sources-http.js — the route every admin Page uses to list another
 * Page's records, for a pull-down or a search (#1951). Registration only;
 * the list of sources, the search and the checks are in lib/record-sources/.
 *
 * The handler asks for the role each source names, and an agent key is let
 * through only for the sources its switches open
 * (lib/agent-content/admin-access.js).
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { writeDenialAudit } from '../lib/auth/denial-audit.js';
import { queryDocs, readDoc } from '../lib/cosmos-client.js';
import { createRecordSourceHandlers } from '../lib/record-sources/handlers.js';

const handlers = (context) =>
  createRecordSourceHandlers({
    guard: getDefaultGuard(),
    // queryDocs lists a source; readDoc reads an agent key's own switches.
    store: { queryDocs, readDoc },
    // A refused agent key is written down, as the key guard's refusals are.
    auditDenial: writeDenialAudit,
    log: context,
  });

httpRoute('cmsRecordSource', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/records/{source}',
  handler: (request, context) => handlers(context).listRecords(request, context),
});
