/**
 * session-catalog-http.js — the Session Catalog, /admin/session-catalog
 * (#2161). Registration only; semantics in lib/session-catalog/handlers.js.
 *
 * Two templates, so two registrations, each through httpRouteByMethod. Every
 * route asks for the editor role (lib/session-catalog/model.js CATALOG_ROLE),
 * reads included, and none is public.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  createDoc,
  deleteDocIfMatch,
  queryDocs,
  readDoc,
  replaceDocIfMatch,
  upsertDoc,
} from '../lib/cosmos-client.js';
import { createSessionCatalogHandlers } from '../lib/session-catalog/handlers.js';

const handlers = () =>
  createSessionCatalogHandlers({
    guard: getDefaultGuard(),
    store: { queryDocs, readDoc, createDoc, replaceDocIfMatch, deleteDocIfMatch, upsertDoc },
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
