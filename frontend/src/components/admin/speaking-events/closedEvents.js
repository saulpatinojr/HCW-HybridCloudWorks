/**
 * When a Declined or Not going event leaves the owner's lists (owner request
 * 2026-12-23): it moves to a section of its own, and 30 days after its call
 * for speakers closed it is taken off. 30 is only the starting value: the
 * owner picks the number on the Settings tab (`daysKept`), and 0 keeps every
 * event for good.
 *
 * THE DAYS START at the call's closing day, or at the owner's last change
 * to the record when that is later. Organizers often answer more than 30 days
 * after the call closes; without the second date an event marked Declined
 * that day would vanish the moment it was marked, with no chance to correct a
 * wrong choice.
 *
 * NOTHING IS DELETED. "Taken off" is worked out here each time the page is
 * drawn; the stored record keeps its notes and is listed on the Settings tab
 * (OffListCard.jsx), where it can be put back or deleted.
 */
import { FUTURE_EVENTS_DEFAULTS } from '@/lib/futureEventsSettings';
import { addDays, isDay, isDropped, ownStatus } from './applyModel';

const DAYS_KEPT = FUTURE_EVENTS_DEFAULTS.daysKept;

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

/** The day a Declined or Not going row is taken off; null when it stays: no date is known, or events are kept for good. */
export function leavesOn(row, daysKept = DAYS_KEPT) {
  if (daysKept === 0) return null;
  const from = [dayOf(row.callCloses), dayOf(row.manual ? row.changedAt : row.note?.updatedAt)]
    .filter(Boolean)
    .sort()
    .at(-1);
  return from ? addDays(from, daysKept) : null;
}

/** Whether a row is Declined or Not going and its days are over. */
export function hasLeft(row, today, daysKept = DAYS_KEPT) {
  if (!isDropped(ownStatus(row))) return false;
  const day = leavesOn(row, daysKept);
  return day !== null && day <= today;
}

/** The rows split into the ones still in play, the closed ones, and the ones taken off. */
export function splitClosed(rows, today, daysKept = DAYS_KEPT) {
  const split = { current: [], closed: [], left: [] };
  for (const row of rows) {
    if (!isDropped(ownStatus(row))) split.current.push(row);
    else if (hasLeft(row, today, daysKept)) split.left.push(row);
    else split.closed.push(row);
  }
  return split;
}
