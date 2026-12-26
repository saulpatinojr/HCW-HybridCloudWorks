/**
 * article-audio-http.js — "Listen to this article" (ADR 0056): the admin's
 * routes and the one readers use. Registration only; semantics in
 * lib/article-audio/. The audio is made by the `make-article-audio` job
 * (article-audio-jobs.js).
 */
import { httpRoute, httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import { patchDoc, queryDocs, readDoc, upsertDoc } from '../lib/cosmos-client.js';
import {
  deleteBlob,
  headBlobForDelivery,
  readBlobForDelivery,
  readBlobRangeForDelivery,
} from '../lib/blob-storage.js';
import { createArticleAudioHandlers } from '../lib/article-audio/handlers.js';
import { createPublicArticleAudio } from '../lib/article-audio/public.js';

const handlers = () =>
  createArticleAudioHandlers({
    guard: getDefaultGuard(),
    store: { readDoc, patchDoc, queryDocs, upsertDoc },
    storage: { deleteBlob, readBlobForDelivery },
  });

httpRouteByMethod('cmsArticleAudio', {
  authLevel: 'anonymous',
  route: 'cms/article-audio/{contentId}',
  handlers: {
    GET: (request, context) => handlers().status(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

httpRoute('cmsArticleAudioLive', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cms/article-audio/{contentId}/live',
  handler: (request, context) => handlers().putLive(request, context),
});

httpRoute('cmsArticleAudioTake', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cms/article-audio/{contentId}/takes/{takeId}',
  handler: (request, context) => handlers().listen(request, context),
});

// Anonymous on purpose: the article itself decides (lib/article-audio/public.js).
httpRoute('publicArticleAudio', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'public/article-audio/{contentId}/{takeId}',
  handler: (request, context) =>
    createPublicArticleAudio({
      store: { readDoc },
      storage: { headBlobForDelivery, readBlobForDelivery, readBlobRangeForDelivery },
    })(request, context),
});
