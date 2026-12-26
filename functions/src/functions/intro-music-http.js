/**
 * intro-music-http.js — the intro music card in Platform Settings → Audio
 * (ADR 0056). Registration only; semantics in lib/intro-music/handlers.js.
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { deleteBlob, readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';
import { createIntroMusicHandlers } from '../lib/intro-music/handlers.js';

const handlers = () =>
  createIntroMusicHandlers({
    guard: getDefaultGuard(),
    store: { readDoc, createDoc, replaceDocIfMatch, upsertDoc },
    storage: { uploadBlob, deleteBlob, readBlobForDelivery },
  });

httpRouteByMethod('cmsIntroMusic', {
  authLevel: 'anonymous',
  route: 'cms/intro-music',
  handlers: {
    GET: (request, context) => handlers().read(request, context),
    PUT: (request, context) => handlers().save(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

httpRoute('cmsIntroMusicTrack', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/intro-music/tracks/{trackId}',
  handler: (request, context) => handlers().listen(request, context),
});

httpRoute('cmsIntroMusicUpload', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'cms/intro-music/upload',
  handler: (request, context) => handlers().upload(request, context),
});
