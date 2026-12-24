/**
 * What a permanent delete of several pictures did, sorted and put into words. Nothing here
 * touches React.
 */
import { DELETE_BATCH } from '@/lib/bulkDeleteImages';
import { isKeptUse } from '@/components/admin/images/imageDetails/imageDetailsFields';

/** What came before the first run of a delete. */
export const NOTHING_EARLIER = Object.freeze({ deletedIds: [], failed: [], stopped: null });

const images = (count) => `${count} image${count === 1 ? '' : 's'}`;

/**
 * The server's answers, sorted: the ids deleted, the pictures the owner can still confirm
 * (`inUse`), and those that failed for another reason. A picture on more pages than one delete
 * may change (`moreThan`) is refused even when confirmed, so it counts as failed.
 */
export function sortDeleteResults(items, results) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const sorted = { deletedIds: [], inUse: [], failed: [] };
  for (const result of results) {
    if (result.ok) sorted.deletedIds.push(result.id);
    else if (result.inUse && !result.moreThan) {
      sorted.inUse.push({ item: byId.get(result.id), usedBy: result.usedBy || [] });
    } else {
      sorted.failed.push(
        result.moreThan
          ? `shown on more than ${result.moreThan} pages, too many to change in one go`
          : result.error || 'no reason given'
      );
    }
  }
  return sorted;
}

/** Each different reason once, without its full stop. */
export function reasonsOf(errors) {
  return [...new Set(errors.map((error) => String(error).replace(/\.$/, '')))].join('; ');
}

/** Why a run ended early. With no answer from the server, its last few may still go through. */
function stoppedWords(error) {
  return error.status
    ? `The delete stopped early: ${reasonsOf([error.message || 'no reason given'])}.`
    : `The server did not answer in time, so up to ${DELETE_BATCH} more may still be deleted. Wait a minute, press Refresh, then try again.`;
}

/**
 * The whole delete in a few sentences: `5 images deleted permanently. 16 not deleted: still in
 * use.` `earlier` is what the first run did when this is the run the owner confirmed for the
 * pictures in use, so its failures are not lost behind the second box.
 */
export function bulkDeleteMessage(sorted, stopped, earlier = NOTHING_EARLIER) {
  const deleted = earlier.deletedIds.length + sorted.deletedIds.length;
  const failed = [...earlier.failed, ...sorted.failed];
  const ended = stopped || earlier.stopped;
  const parts = [
    `${ended && !ended.status ? 'At least ' : ''}${images(deleted)} deleted permanently.`,
  ];
  if (sorted.inUse.length) parts.push(`${sorted.inUse.length} not deleted: still in use.`);
  if (failed.length) parts.push(`${failed.length} failed: ${reasonsOf(failed)}.`);
  if (ended) parts.push(stoppedWords(ended));
  return parts.join(' ');
}

/** What uses a picture, each page or record named once. */
export function usesInWords(usedBy) {
  return [...new Map(usedBy.map((use) => [use.id, use])).values()]
    .map((use) => {
      const title = use.title || 'Untitled page';
      return !isKeptUse(use) && use.status ? `${title} (${use.status})` : title;
    })
    .join(', ');
}
