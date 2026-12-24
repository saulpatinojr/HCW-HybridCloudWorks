import { postJSON } from '@/lib/api';

/** The most requests one press makes: a hundred batches of ten pictures. */
const RECOVER_MAX_REQUESTS = 100;

/**
 * "Bring back old pictures": ask the server for one batch after another until none is left.
 * `onProgress` hears the totals after each batch.
 */
export async function recoverOldPictures(onProgress) {
  const sum = { total: 0, looked: 0, copied: 0, alreadyThere: 0, notFound: [], notCopied: [] };
  let after = '';
  for (let request = 0; request < RECOVER_MAX_REQUESTS && after !== null; request += 1) {
    const batch = await postJSON('cms/images/recover', { after });
    sum.total = batch.total;
    sum.looked = batch.looked;
    sum.copied += batch.copied;
    sum.alreadyThere += batch.alreadyThere;
    sum.notFound.push(...batch.notFound);
    sum.notCopied.push(...batch.notCopied);
    after = batch.next;
    onProgress?.({ ...sum });
  }
  return { ...sum, finished: after === null };
}
