/**
 * cert-tracker/attention.js: which of the tracker's dates the owner is
 * reminded of, and when (#2436, T4b). The Telegram rows (reminder-rows.js) and
 * the Dashboard's "waiting on you" list (decision-source.js) are both built
 * from it.
 *
 * Pure: it takes the records and today's day and reads nothing else. The
 * dates themselves, and how many days ahead each kind warns, come from
 * deadlines.js and lists.js, which the Dashboard box also uses.
 *
 * One item for EACH date, not only a record's nearest one: with the nearest
 * alone, an exam the day after a voucher runs out would be said on the
 * morning of the exam and never a week ahead.
 *
 * - A dated deadline is listed up to its own day and then goes. Nothing can
 *   be done about it any more, so it is never said as overdue.
 * - A portal check stays once its day has come, until **Checked today** moves
 *   it on, because the look at the portal is still to be done.
 * - "Book by" goes once the exam is booked (the record is `scheduled`).
 *
 * What an item carries: the record's id, name and status, the deadline's
 * kind, label and day. Never where a voucher is kept, a hint, a note or a spark.
 */
import { recordDeadlines } from './deadlines.js';
import { OPEN_STATUSES } from './lists.js';

const isBooked = (record, deadline) => record.status === 'scheduled' && deadline.kind === 'bookingDeadline';
const isOver = (deadline, today) => deadline.dated && deadline.date < today;

function itemOf(record, deadline) {
  return {
    // The same every day, so a reminder already said is not said again.
    key: [record.id, deadline.kind, deadline.voucherId ?? ''].join(':'),
    recordId: record.id,
    name: record.name || 'A certification with no name',
    status: record.status,
    kind: deadline.kind,
    label: deadline.label,
    due: deadline.date,
    leadDays: deadline.warnDays,
  };
}

/**
 * Every date of the open records the owner is to be reminded of, soonest first.
 *
 * @param {object[]} records
 * @param {{ today: string, renewalDates?: Map<string, string|null> }} options
 */
export function trackerAttention(records, { today, renewalDates = new Map() }) {
  return records
    .filter((record) => OPEN_STATUSES.includes(record?.status))
    .flatMap((record) =>
      recordDeadlines(record, { renewalDate: renewalDates.get(record.certificationId) ?? null })
        .filter((deadline) => !isOver(deadline, today) && !isBooked(record, deadline))
        .map((deadline) => itemOf(record, deadline))
    )
    .sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
}
