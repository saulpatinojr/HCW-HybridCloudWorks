/**
 * session-catalog-http.js — the Session Catalog, /admin/session-catalog
 * (#2161). Registration only; semantics in lib/session-catalog/handlers.js.
 *
 * Four templates, so four registrations, each through httpRouteByMethod. Every
 * route asks for the super_admin role (lib/session-catalog/model.js CATALOG_ROLE),
 * reads included, and none is public.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  createDoc,
  deleteDocIfMatch,
  queryDocs,
  replaceDocIfMatch,
  upsertDoc,
} from '../lib/cosmos-client.js';
import { deleteBlob, readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';
import { createSessionCatalogHandlers } from '../lib/session-catalog/handlers.js';

const handlers = () =>
  createSessionCatalogHandlers({
    guard: getDefaultGuard(),
    store: { queryDocs, createDoc, replaceDocIfMatch, deleteDocIfMatch, upsertDoc },
    blobs: { uploadBlob, readBlobForDelivery, deleteBlob },
  });

httpRouteByMethod('cmsSessionCatalog', {
  authLevel: 'anonymous',
  route: 'cms/session-catalog',
  handlers: {
    GET: (request, context) => handlers().list(request, context),
    POST: (request, context) => handlers().create(request, context),
  },
});

httpRouteByMethod('cmsSessionCatalogItem', {
  authLevel: 'anonymous',
  route: 'cms/session-catalog/{id}',
  handlers: {
    GET: (request, context) => handlers().get(request, context),
    PUT: (request, context) => handlers().update(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

// The profile sheet (#2451): the profile's own save, and the sheet PDF. Same
// owner-only role; the PDF lives in private storage and no public route names it.
httpRouteByMethod('cmsSessionCatalogProfile', {
  authLevel: 'anonymous',
  route: 'cms/session-catalog/{id}/profile',
  handlers: {
    PUT: (request, context) => handlers().saveProfile(request, context),
  },
});

httpRouteByMethod('cmsSessionCatalogSheet', {
  authLevel: 'anonymous',
  route: 'cms/session-catalog/{id}/sheet',
  handlers: {
    GET: (request, context) => handlers().downloadSheet(request, context),
    PUT: (request, context) => handlers().uploadSheet(request, context),
    DELETE: (request, context) => handlers().removeSheet(request, context),
  },
});
