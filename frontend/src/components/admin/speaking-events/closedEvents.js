/**
 * When a Declined or Not going event leaves the owner's lists (owner request
 * 2026-12-23): it moves to a section of its own, and 30 days after its call
 * for speakers closed it is taken off.
 *
 * THE 30 DAYS START at the call's closing day, or at the owner's last change
 * to the record when that is later. Organizers often answer more than 30 days
 * after the call closes; without the second date an event marked Declined
 * that day would vanish the moment it was marked, with no chance to correct a
 * wrong choice.
 *
 * NOTHING IS DELETED. "Taken off" is worked out here each time the page is
 * drawn; the stored record keeps its notes and can be found again under Show.
 * Changing its status puts it back in the list.
 */
import { addDays, isDay, isDropped, ownStatus } from './applyModel';

export const DAYS_KEPT = 30;

const dayOf = (value) => {
  const day = typeof value === 'string' ? value.slice(0, 10) : '';
  return isDay(day) ? day : null;
};

/** One saved event the directory no longer lists, in the shape of the other rows. */
export const savedAsRow = (note) => ({
  ...note.event,
  id: note.eventId,
  title: note.event?.title ?? 'Saved event',
  saved: true,
  note,
});

/** The day a Declined or Not going row is taken off; null when neither date is known. */
export function leavesOn(row) {
  const from = [dayOf(row.callCloses), dayOf(row.manual ? row.changedAt : row.note?.updatedAt)]
    .filter(Boolean)
    .sort()
    .at(-1);
  return from ? addDays(from, DAYS_KEPT) : null;
}

/** Whether a row is Declined or Not going and its 30 days are over. */
export function hasLeft(row, today) {
  if (!isDropped(ownStatus(row))) return false;
  const day = leavesOn(row);
  return day !== null && day <= today;
}

/** The rows split into the ones still in play, the closed ones, and the ones taken off. */
export function splitClosed(rows, today) {
  const split = { current: [], closed: [], left: [] };
  for (const row of rows) {
    if (!isDropped(ownStatus(row))) split.current.push(row);
    else if (hasLeft(row, today)) split.left.push(row);
    else split.closed.push(row);
  }
  return split;
}
