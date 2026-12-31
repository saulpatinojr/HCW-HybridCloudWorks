/**
 * cms-http.js — HTTP routes for the CMS admin portal.
 *
 * Registration only; the logic lives in lib/cms-content.js (list/get carry the
 * Site-Main semantics — projection, filter, limits) and auth is the two-gate
 * role guard. The former ../lib/auth-middleware.js import is gone: its
 * audience config (ENTRA_CLIENT_ID) was removed from the infrastructure by the
 * Flex Consumption rewrite, so every request through it would have failed —
 * or worse, skipped audience validation entirely (verify-token.js FIX A1).
 *
 * Routes follow the frontend's RPC convention where one exists: postJSON()
 * builds `${base}/${fnName}`, so createContentItem is registered under that
 * literal route.
 *
 * Remaining ports tracked in .azure/api-surface.json: updateContentItem
 * (must use patchDoc — partial write, not replace), blob cleanup for delete,
 * and the cmsGenerateContent AI pipeline (route intentionally NOT registered
 * until it exists — a stub returning "TODO: AI output" is not an endpoint).
 */
import { httpRoute } from "../lib/auth/http-route.js";
import { getDefaultGuard } from "../lib/auth/default-guard.js";
import { writeDenialAudit } from "../lib/auth/denial-audit.js";
import {
  queryDocs,
  readDoc,
  upsertDoc,
  deleteDoc,
  patchDoc,
  replaceDocIfMatch,
} from "../lib/cosmos-client.js";
import { createCmsContentHandlers } from "../lib/cms-content.js";
import { withArticleAudioCleanup } from '../lib/article-audio/cleanup.js';
import { deleteBlob, getContainerClient } from '../lib/blob-storage.js';
import { createDashboardStatsMaintainer } from "../lib/triggers/dashboard-stats.js";
import { createContentCreateHandler } from "../lib/cms/content-create.js";
import { createPieceOutputsHandler } from "../lib/cms/piece-outputs/handler.js";
import {
  createContentUpdateHandler,
  createContentTransitionHandler,
} from "../lib/cms/content-update.js";

const handlers = () =>
  createCmsContentHandlers({
    guard: getDefaultGuard(),
    store: { queryDocs, readDoc, deleteDoc },
    // T-324: the change feed never sees a delete; move the dashboard counters here.
    onContentDeleted: withArticleAudioCleanup({ getContainerClient, deleteBlob }, (contentId) =>
      createDashboardStatsMaintainer({
        store: { readDoc, upsertDoc, replaceDocIfMatch, deleteDoc, patchDoc },
      }).applyTransition({ contentId, afterData: null })
    ),
  });

// critiqueDraft is not injected: the default null critique is the specified
// behavior until the AI model-router slice lands (see content-create.js).
const createHandler = () =>
  createContentCreateHandler({
    guard: getDefaultGuard(),
    // readDoc: the content taxonomy, when the body names a kind or idea origin.
    store: { queryDocs, upsertDoc, readDoc },
    // An agent key that names a related record it may not read is written down.
    auditDenial: writeDenialAudit,
  });

httpRoute("cmsListContent", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "cms/content",
  handler: (request, context) => handlers().list(request, context),
});

httpRoute("cmsGetContentItem", {
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  route: "cms/content/item",
  handler: (request, context) => handlers().get(request, context),
});

// Replaces the interim raw-upsert save placeholder: creation now goes through
// the full source semantics (dedup 409, quality gate 422) at the RPC route the
// frontend actually calls (SubmitUrlsPage → postJSON('createContentItem')).
httpRoute("createContentItem", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "createContentItem",
  handler: (request, context) => createHandler()(request, context),
});

// Partial writes on content go through patchDoc — an upsert would replace the
// whole document (see #42). Same RPC-route convention as createContentItem.
httpRoute("updateContentItem", {
  methods: ["POST", "PATCH"],
  authLevel: "anonymous",
  route: "updateContentItem",
  handler: (request, context) =>
    createContentUpdateHandler({
      guard: getDefaultGuard(),
      store: { readDoc, patchDoc, upsertDoc },
      // An agent key that names a related record it may not read is written down.
      auditDenial: writeDenialAudit,
    })(request, context),
});

httpRoute("transitionContentStatus", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "transitionContentStatus",
  handler: (request, context) =>
    createContentTransitionHandler({
      guard: getDefaultGuard(),
      store: { readDoc, patchDoc, upsertDoc, queryDocs },
    })(request, context),
});

httpRoute("cmsDeleteContent", {
  methods: ["DELETE"],
  authLevel: "anonymous",
  route: "cms/content/{id}",
  handler: (request, context) => handlers().remove(request, context),
});

// Version history (ADR 0033 §1): content_versions was written on every save
// and read by nothing. The editor's History dialog lists and restores from
// these. Literal `versions` segment beside the `cms/content/{id}` template,
// the arrangement `item`, `slug` and `rehost-images` already use.
httpRoute("cmsListContentVersions", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "cms/content/{id}/versions",
  handler: (request, context) => handlers().listVersions(request, context),
});

httpRoute("cmsGetContentVersion", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "cms/content/{id}/versions/{versionId}",
  handler: (request, context) => handlers().getVersion(request, context),
});

// What was made from one piece or points at it, and its packaging checklist
// (lib/cms/piece-outputs/). Reads only; no agent key reaches it.
httpRoute("cmsContentOutputs", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "cms/content/{id}/outputs",
  handler: (request, context) =>
    createPieceOutputsHandler({
      guard: getDefaultGuard(),
      store: { queryDocs, readDoc },
    })(request, context),
});
