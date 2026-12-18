/**
 * The words the old-label clean-up shows on Live Pages, worked out from the
 * server's answer (functions/src/lib/content-workflow/legacy-status.js) and
 * kept apart from the dialog so they can be tested without drawing it.
 */

/** Shown when the route is not on the server yet: the website is deployed by a merge, the server by a separate run. */
export const NOT_LIVE_YET = 'This needs a server update that is not live yet. Nothing was changed.';

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** Refused for sign-in or role: the server answers these before it reads or writes anything. */
const REFUSED_BEFORE_ANY_WRITE = new Set([401, 403]);

/**
 * What to say when a request failed. An apply may have changed some pieces
 * before it stopped, so it says so, unless the server refused the request
 * outright, in which case its own sentence is shown as it is.
 */
export function failureText(error, { applying = false } = {}) {
  // Only a check can promise that nothing was changed; an apply gets the cautious sentence.
  if (error?.status === 404 && !applying) return NOT_LIVE_YET;
  const reason = error?.message || 'The request failed.';
  if (!applying || REFUSED_BEFORE_ANY_WRITE.has(error?.status)) return reason;
  return `${reason} Some pieces may already be changed. Run the check again to see what is left.`;
}

/** The line above the list after a dry run. */
export function foundText(answer) {
  const found = Number(answer?.found) || 0;
  if (found === 0) {
    return answer?.capReached
      ? 'None found among the pieces checked so far.'
      : 'No published piece carries an old status label. There is nothing to clean.';
  }
  return `${plural(found, 'published piece carries', 'published pieces carry')} an old status label.`;
}

/** How many published pieces were already clean; the server answers null when it cannot know. */
export function alreadyCleanText(answer) {
  const clean = answer?.alreadyClean;
  return typeof clean === 'number'
    ? `Already clean: ${plural(clean, 'piece', 'pieces')}.`
    : 'Already clean: not known.';
}

/** The line after an apply. */
export function appliedText(answer) {
  const changed = Number(answer?.changed) || 0;
  const skipped = Number(answer?.skipped) || 0;
  const done = `Removed the old label from ${plural(changed, 'piece', 'pieces')}.`;
  return skipped > 0
    ? `${done} Skipped ${skipped} that someone saved in the meantime; run the check again to take ${skipped === 1 ? 'it' : 'them'}.`
    : done;
}

/** The server's word for what happened to a piece, in the dialog's words. */
const OUTCOME_WORDS = { changed: 'removed', skipped: 'skipped, saved meanwhile' };

/** The pieces of an answer, as rows the dialog can draw whatever the server left out. */
export function cleanupRows(answer) {
  const items = Array.isArray(answer?.items) ? answer.items : [];
  return items.map((item, index) => ({
    key: String(item?.id ?? index),
    title: item?.title || item?.slug || 'Untitled piece',
    type: item?.type || '',
    legacyStatus: String(item?.legacyStatus ?? ''),
    outcome: OUTCOME_WORDS[item?.outcome] || '',
  }));
}
