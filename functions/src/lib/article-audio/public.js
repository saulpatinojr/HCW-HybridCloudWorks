/**
 * public.js — `GET|HEAD public/article-audio/{contentId}/{takeId}`: the audio
 * a reader hears (ADR 0056). No guard; the article decides. The file is handed
 * out only while the article is live and this take is its live one, so taking
 * the article down, removing the audio or putting a newer take live closes the
 * address at once. Everything else is one plain 404, which says nothing about
 * what exists.
 *
 * A browser may keep what it has fetched for five minutes. Bytes, ranges and
 * the ETag are public-media.js's.
 */
import { isPublicDocument } from '../public-reads.js';
import { errorFacts } from '../http/error-response.js';
import { ARTICLE_AUDIO_CONTAINER, audioFile, audioRecord, isTakeId } from './model.js';
import { createBlobDelivery, mediaNotFound } from '../public-media.js';

const MAX_ID_CHARS = 200;

export function createPublicArticleAudio({ store, storage }) {
  const deliver = createBlobDelivery({ storage });
  return async (request, context) => {
    const contentId = String(request.params?.contentId || '');
    const takeId = request.params?.takeId;
    if (!contentId || contentId.length > MAX_ID_CHARS || !isTakeId(takeId)) return mediaNotFound(request);
    let doc;
    try {
      doc = await store.readDoc('content', contentId, contentId);
    } catch (error) {
      context.error('publicArticleAudio failed:', errorFacts(error));
      return { status: 503, headers: { 'Cache-Control': 'no-store' } };
    }
    if (!isPublicDocument(doc) || audioRecord(doc).live?.id !== takeId) return mediaNotFound(request);
    return deliver({ container: ARTICLE_AUDIO_CONTAINER, blobPath: audioFile(contentId, takeId), request, context });
  };
}
