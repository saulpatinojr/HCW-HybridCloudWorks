/**
 * style-packs-http.js — the style packs of Image Prompts. Registration only;
 * semantics in lib/style-packs/handlers.js.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, patchDoc, queryDocs, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { deleteBlob, readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';
import { createStylePackHandlers } from '../lib/style-packs/handlers.js';

const handlers = () =>
  createStylePackHandlers({
    guard: getDefaultGuard(),
    store: { createDoc, patchDoc, queryDocs, readDoc, replaceDocIfMatch, upsertDoc },
    blobs: { uploadBlob, readBlobForDelivery, deleteBlob },
  });

httpRouteByMethod('cmsStylePacks', {
  authLevel: 'anonymous',
  route: 'cms/style-packs',
  handlers: {
    GET: (request, context) => handlers().list(request, context),
    POST: (request, context) => handlers().upload(request, context),
  },
});

httpRouteByMethod('cmsStylePack', {
  authLevel: 'anonymous',
  route: 'cms/style-packs/{id}',
  handlers: {
    POST: (request, context) => handlers().change(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

httpRouteByMethod('cmsStylePackPreview', {
  authLevel: 'anonymous',
  route: 'cms/style-packs/{id}/preview',
  handlers: {
    GET: (request, context) => handlers().preview(request, context),
  },
});
