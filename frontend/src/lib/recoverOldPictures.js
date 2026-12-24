import { postJSON } from '@/lib/api';

/** The most requests one press makes: a hundred batches of twenty pictures. */
const RECOVER_MAX_REQUESTS = 100;

/**
 * "Bring back old pictures": ask the server for one batch after another until none is left.
 * `onProgress` hears the totals after each batch, with `next` to pass back as `after` to carry on.
 */
export async function recoverOldPictures(onProgress, startAfter = '') {
  const sum = { total: 0, looked: 0, copied: 0, alreadyThere: 0, notFound: [], notCopied: [] };
  let after = startAfter;
  for (let request = 0; request < RECOVER_MAX_REQUESTS && after !== null; request += 1) {
    const batch = await postJSON('cms/images/recover', { after });
    sum.total = batch.total;
    sum.looked = batch.looked;
    sum.copied += batch.copied;
    sum.alreadyThere += batch.alreadyThere;
    sum.notFound.push(...batch.notFound);
    sum.notCopied.push(...batch.notCopied);
    after = batch.next;
    onProgress?.({ ...sum, next: after });
  }
  return { ...sum, next: after };
}
