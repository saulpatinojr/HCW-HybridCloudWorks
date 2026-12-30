/**
 * agent-notes-http.js — the Agent Vault page's routes (ADR 0057).
 * Registration only; what each does, its role and what it refuses are in
 * lib/agent-notes/handlers.js. Every route asks for super_admin.
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { upsertDoc } from '../lib/cosmos-client.js';
import { createAgentNotesHandlers } from '../lib/agent-notes/handlers.js';

// upsertDoc only for the audit rows: no note is ever stored on this side.
const handlers = () => createAgentNotesHandlers({ guard: getDefaultGuard(), store: { upsertDoc } });

httpRoute('cmsAgentNotes', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/agent-notes',
  handler: (request, context) => handlers().overview(request, context),
});

httpRouteByMethod('cmsAgentNotesNote', {
  authLevel: 'anonymous',
  route: 'cms/agent-notes/note',
  handlers: {
    GET: (request, context) => handlers().getNote(request, context),
    PUT: (request, context) => handlers().putNote(request, context),
  },
});

httpRoute('cmsAgentNotesSwitches', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'cms/agent-notes/switches',
  handler: (request, context) => handlers().putSwitches(request, context),
});
