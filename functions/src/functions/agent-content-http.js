/**
 * agent-content-http.js — the Agent Content API Koda calls, the same API as
 * an MCP server for Claude (ADR 0049), and the Koda tab's one admin route
 * (ADR 0037). Registration only; semantics in
 * lib/agent-content/handlers.js (the agent routes, which are the Drafts
 * routes and the public reads behind the key guard, and since ADR 0050 the
 * calendar and publish routes, which call the Calendar's schedule routes and
 * processPublishContent behind their own switches) and
 * lib/agent-content/admin-handlers.js (the key's lifecycle).
 *
 * Two guards. The /api/agent-content/v1/* routes and /api/agent-content/mcp
 * take an agent key
 * (lib/agent-content/guard.js) and nothing else: an admin token is refused
 * there. The cms/agent-content/key route takes the admin role guard, which
 * since ADR 0038 lets the key through only for the routes admin-access.js
 * lists, and this is not one of them: Koda's key still cannot read, make,
 * change or revoke itself.
 * The route-inventory test knows the key guard by name, as it knows the lab
 * agent's.
 *
 * The base path is `agent-content/v1`, not the proposal's `agent/v1`:
 * `/api/agent/*` is the Labs VPS agent's namespace (lab-agent-http.js).
 */
import { randomUUID } from 'node:crypto';
import { output } from '@azure/functions';
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  createDoc,
  deleteDoc,
  deleteDocIfMatch,
  incrementIf,
  patchDoc,
  queryDocs,
  readDoc,
  replaceDocIfMatch,
  upsertDoc,
} from '../lib/cosmos-client.js';
import { withArticleAudioCleanup } from '../lib/article-audio/cleanup.js';
import { deleteBlob, getContainerClient } from '../lib/blob-storage.js';
import { createDashboardStatsMaintainer } from '../lib/triggers/dashboard-stats.js';
import { createPublishHandlers } from '../lib/cms/publish.js';
import { createDefaultInlineImageRehoster } from '../lib/cms/inline-images-default.js';
import { getAgentContentGuard } from '../lib/agent-content/guard.js';
import { createAgentContentHandlers } from '../lib/agent-content/handlers.js';
import { createAgentContentAdminHandlers } from '../lib/agent-content/admin-handlers.js';
import { API_BASE_PATH } from '../lib/agent-content/keys.js';
import { MCP_PATH, createAgentContentMcp } from '../lib/agent-content/mcp.js';
import { createGuidelinesLoader } from '../lib/writing-guidelines/library.js';
import { writeDenialAudit } from '../lib/auth/denial-audit.js';
import { JOBS_QUEUE } from '../lib/jobs.js';
import { createRoutingQueuer } from '../lib/brain-capture/route-job.js';

// The platform jobs queue, as an output of the two routes that can store a
// capture (the v1 route and the MCP route), so a stored capture's routing
// job starts at once (#2476). Elsewhere the job sweeper starts it.
const queueOutput = output.storageQueue({ queueName: JOBS_QUEUE, connection: 'AzureWebJobsStorage' });
const ROUTES_WITH_QUEUE = new Set(['agentContentBrainCandidates']);
const routingQueuer = (context, withQueue) =>
  createRoutingQueuer(
    { upsertDoc },
    {
      now: () => new Date(),
      uuid: randomUUID,
      send: withQueue ? (message) => context.extraOutputs.set(queueOutput, message) : null,
    },
  );

// The publish pipeline the publish route builds (publish-http.js), for the
// `posts.publish` switch (ADR 0050). Only processPublishContent is used, so
// its guard is never asked; the one given refuses, so it could not open the
// batch route even if it were. The agent's publish passes its own readDoc,
// which refuses a post that went live after the approval (publishing.js).
const refuseAll = { requireRole: async () => ({ error: { status: 403, body: 'Forbidden' } }) };
const publishPipeline = (context, reads = {}) =>
  createPublishHandlers({
    guard: refuseAll,
    store: { queryDocs, readDoc: reads.readDoc || readDoc, upsertDoc, patchDoc },
    inlineImages: createDefaultInlineImageRehoster(context),
    log: context,
  }).processPublishContent;

// The same store, counters and log the Drafts routes compose (drafts-http.js),
// so a draft Koda writes is written exactly as one typed on the page. The MCP
// route (ADR 0049) builds the same set over the identity it has already
// verified, so a tool call reaches exactly the code the v1 route reaches.
const loadGuidelines = createGuidelinesLoader({ store: { readDoc } });
const agentOver = (guard, context, { withQueue = false } = {}) =>
  createAgentContentHandlers({
    guard,
    store: { queryDocs, readDoc, createDoc, patchDoc, deleteDocIfMatch, upsertDoc },
    publicStore: { queryDocs, readDoc },
    // The capture routes (#2476): create and read candidates, and the
    // hour's counter. brain-capture/candidate-store.js narrows this to
    // candidates only.
    captureStore: { readDoc, createDoc, incrementIf, replaceDocIfMatch },
    queueRouting: routingQueuer(context, withQueue),
    processPublish: (contentId, params, reads) => publishPipeline(context, reads)(contentId, params),
    onContentDeleted: withArticleAudioCleanup({ getContainerClient, deleteBlob }, (contentId) =>
      createDashboardStatsMaintainer({
        store: { readDoc, upsertDoc, replaceDocIfMatch, deleteDoc, patchDoc },
      }).applyTransition({ contentId, afterData: null })
    ),
    log: context,
    loadGuidelines,
  });

const agent = (context, options) => agentOver(getAgentContentGuard(), context, options);

const mcp = () =>
  createAgentContentMcp({
    guard: getAgentContentGuard(),
    handlersFor: (guard, context) => agentOver(guard, context, { withQueue: true }),
    auditDenial: writeDenialAudit,
  });

const admin = (context) =>
  createAgentContentAdminHandlers({
    guard: getDefaultGuard(),
    store: { readDoc, createDoc, replaceDocIfMatch, upsertDoc },
    log: context,
  });

/** [function name, path under the base, { METHOD: handler }] — one registration per template. */
export const AGENT_CONTENT_ROUTES = Object.freeze([
  ['agentContentStatus', 'status', { GET: 'status' }],
  ['agentContentDrafts', 'drafts', { GET: 'listDrafts', POST: 'createDraft' }],
  ['agentContentDraftFromMarkdown', 'drafts/from-markdown', { POST: 'createDraftFromMarkdown' }],
  ['agentContentDraft', 'drafts/{id}', { GET: 'getDraft', PUT: 'saveDraft' }],
  ['agentContentDraftSendToReview', 'drafts/{id}/send-to-review', { POST: 'sendToReview' }],
  ['agentContentDraftBackToDrafts', 'drafts/{id}/back-to-drafts', { POST: 'backToDrafts' }],
  ['agentContentPublished', 'published', { GET: 'listPublished' }],
  ['agentContentPublishedItem', 'published/{slugOrId}', { GET: 'getPublished' }],
  ['agentContentWritingGuide', 'writing-guide', { GET: 'writingGuide' }],
  ['agentContentReadiness', 'content/{id}/readiness', { GET: 'checkReadiness' }],
  ['agentContentCalendar', 'calendar', { GET: 'readCalendar' }],
  ['agentContentSchedule', 'content/{id}/schedule', { POST: 'schedulePost' }],
  ['agentContentUnschedule', 'content/{id}/unschedule', { POST: 'unschedulePost' }],
  ['agentContentPublish', 'content/{id}/publish', { POST: 'publishPost' }],
  ['agentContentBrainCandidates', 'brain/candidates', { POST: 'submitCandidate' }],
  ['agentContentBrainCandidate', 'brain/candidates/{receiptId}', { GET: 'candidateStatus' }],
]);

for (const [name, path, methods] of AGENT_CONTENT_ROUTES) {
  const withQueue = ROUTES_WITH_QUEUE.has(name);
  httpRouteByMethod(name, {
    authLevel: 'anonymous',
    route: `${API_BASE_PATH}/${path}`,
    ...(withQueue && { extraOutputs: [queueOutput] }),
    handlers: Object.fromEntries(
      Object.entries(methods).map(([method, action]) => [
        method,
        (request, context) => agent(context, { withQueue })[action](request, context),
      ]),
    ),
  });
}

// The same API as an MCP server, for Claude's custom connectors (ADR 0049):
// the same key guard, the same handlers, one tool per v1 route.
httpRouteByMethod('agentContentMcp', {
  authLevel: 'anonymous',
  route: MCP_PATH,
  extraOutputs: [queueOutput],
  handlers: {
    POST: (request, context) => mcp().post(request, context),
    GET: (request, context) => mcp().get(request, context),
  },
});

httpRouteByMethod('cmsAgentContentKey', {
  authLevel: 'anonymous',
  route: 'cms/agent-content/key',
  handlers: {
    GET: (request, context) => admin(context).getKey(request, context),
    POST: (request, context) => admin(context).generateKey(request, context),
    PATCH: (request, context) => admin(context).updateCapabilities(request, context),
    DELETE: (request, context) => admin(context).revokeKey(request, context),
  },
});
