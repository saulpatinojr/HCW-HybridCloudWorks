/**
 * writing-guidelines-http.js — the owner's voice.md, tone.md and
 * content-guidelines.md. Registration only; semantics in
 * lib/writing-guidelines/handlers.js.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createWritingGuidelineHandlers } from '../lib/writing-guidelines/handlers.js';

const handlers = () =>
  createWritingGuidelineHandlers({
    guard: getDefaultGuard(),
    store: { createDoc, readDoc, replaceDocIfMatch, upsertDoc },
  });

httpRouteByMethod('cmsWritingGuidelines', {
  authLevel: 'anonymous',
  route: 'cms/writing-guidelines',
  handlers: {
    GET: (request, context) => handlers().list(request, context),
  },
});

httpRouteByMethod('cmsWritingGuideline', {
  authLevel: 'anonymous',
  route: 'cms/writing-guidelines/{id}',
  handlers: {
    GET: (request, context) => handlers().read(request, context),
    POST: (request, context) => handlers().change(request, context),
  },
});
