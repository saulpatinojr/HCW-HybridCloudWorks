/**
 * cleanup.js — an article's audio files go when the article is deleted for
 * good (ADR 0056). Every place that deletes a content document reports the id
 * through its `onContentDeleted` hook; `withArticleAudioCleanup` wraps that
 * hook. The files are found by their folder, which is made from the id alone
 * (model.js audioFolder), because the document is already gone.
 */
import { ARTICLE_AUDIO_CONTAINER, audioFolder } from './model.js';

/** Delete every audio file of one article; how many went. */
export async function deleteArticleAudio({ getContainerClient, deleteBlob }, contentId) {
  let removed = 0;
  for await (const { name } of getContainerClient(ARTICLE_AUDIO_CONTAINER).listBlobsFlat({ prefix: audioFolder(contentId) })) {
    await deleteBlob(ARTICLE_AUDIO_CONTAINER, name);
    removed += 1;
  }
  return removed;
}

/**
 * The hook with the files removed as well. Both are tried whatever the other
 * does; a failure is passed on, and every caller logs it by its code.
 */
export function withArticleAudioCleanup(blobs, onContentDeleted) {
  return async (contentId) => {
    const [first, second] = await Promise.allSettled([onContentDeleted(contentId), deleteArticleAudio(blobs, contentId)]);
    if (first.status === 'rejected') throw first.reason;
    if (second.status === 'rejected') throw second.reason;
    return first.value;
  };
}
