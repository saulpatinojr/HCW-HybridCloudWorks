/**
 * manual-images-http.js — registration for the manual image RPC cluster
 * (api-surface.json rpc.implemented; formerly four notImplemented entries,
 * each a live 404 in the admin UI) plus the Image Prompts page's per-set
 * sample generation (ADR 0033). Semantics in lib/manual-images.js.
 *
 * `queryDocs` is in the store so the generators can read the keyword matrix
 * and the prompt library; without it they compose from the request alone.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  createDoc,
  queryDocs,
  readDoc,
  patchDoc,
  replaceDocIfMatch,
  upsertDoc,
} from '../lib/cosmos-client.js';
import { readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';
import { generateJsonResponse, modelForTask } from '../lib/ai/router.js';
import { COVER_PLAN_BUDGET_MS } from '../lib/cover-style/brief.js';
import { createReplicateClient } from '../lib/triggers/ai-cover.js';
import { createManualImageHandlers } from '../lib/manual-images.js';
import { createStylePackLibrary } from '../lib/style-packs/library.js';

const handlers = () =>
  createManualImageHandlers({
    guard: getDefaultGuard(),
    // createDoc and replaceDocIfMatch: the curated image's guarded write (#2030).
    store: { queryDocs, readDoc, patchDoc, upsertDoc, createDoc, replaceDocIfMatch },
    storage: { uploadBlob },
    // modelForTask: the manualImages task's model (ADR 0034 slice 5, #860).
    replicate: createReplicateClient({ store: { queryDocs, upsertDoc }, modelForTask }),
    packs: createStylePackLibrary({ store: { readDoc }, blobs: { readBlobForDelivery } }),
    // Plans a cover in the house style or in a style pack (the coverBrief task). The page is waiting, so the
    // plan gets part of the request's time and the picture the rest.
    ai: { generateJsonResponse, budgetMs: COVER_PLAN_BUDGET_MS },
    uuid: () => crypto.randomUUID(),
  });

for (const name of [
  'triggerAiImageGeneration',
  'generateReviewHeroImage',
  'generateCuratedArticleImage',
  'generatePreviewImages',
]) {
  httpRoute(name, {
    methods: ['POST'],
    authLevel: 'anonymous',
    route: name,
    handler: (request, context) => handlers()[name](request, context),
  });
}

httpRoute('cmsGeneratePromptSetSample', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/image-prompts/sample',
  handler: (request, context) => handlers().generatePromptSetSample(request, context),
});
