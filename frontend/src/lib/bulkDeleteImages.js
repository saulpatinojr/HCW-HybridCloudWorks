import { bulkGalleryImages } from '@/lib/imageGallery';

/**
 * How many pictures one request deletes. The server checks every page and record for each
 * picture before it deletes it, so a long selection sent at once could outlast the browser's
 * wait while the server carried on out of sight.
 */
export const DELETE_BATCH = 5;

/**
 * Delete pictures permanently, a few at a time, and gather the server's answer for each one.
 * A request that fails ends the run: `stopped` is its error, and `results` holds what was
 * answered before it. `force` confirms the delete of a picture that is still in use.
 *
 * @returns {Promise<{ results: object[], stopped: Error | null }>}
 */
export async function bulkDeleteImages(items, { force = false } = {}) {
  const results = [];
  for (let start = 0; start < items.length; start += DELETE_BATCH) {
    const batch = items.slice(start, start + DELETE_BATCH);
    try {
      const answer = await bulkGalleryImages(batch, 'delete', force ? { force: true } : {});
      results.push(...(answer.results || []));
    } catch (error) {
      return { results, stopped: error };
    }
  }
  return { results, stopped: null };
}
