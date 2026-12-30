/**
 * cert-tracker/decision-source.js: the tracker's part of the Dashboard's
 * "waiting on you" list, the Decision Center (#2436, T4b): a voucher that is
 * about to be lost unused (its book-by day or its last day is inside its
 * warning time and no exam is booked), and a portal check whose day has come.
 *
 * The dates come from attention.js, the list the Telegram rows are built from,
 * so the two cannot disagree. An exam, the end of a course and a renewal are
 * dates to know, not a decision that waits, so they are not listed here; the
 * Dashboard's Cert tracker box, the Calendar and Telegram have them.
 *
 * OWNER ONLY (`ownerOnly`): anyone else, an agent key included, gets no item
 * and is not told the source exists (decision-center.js). An item carries the
 * record's name, the deadline's label and its day, never where a voucher is.
 */
import { decisionItem } from '../decision-center/items.js';
import { trackerAttention } from './attention.js';
import { addDays } from './checks.js';
import { daysBetween, todayIn } from './deadlines.js';
import { trackerHref } from './links.js';
import { TRACKER_ROLE } from './lists.js';
import { CONTAINER } from './model.js';
import { OPEN_READ_MAX, isStoreMissing, listOpenRecords } from './store.js';

/** The voucher dates that are a decision while no exam is booked. */
const LOST_UNUSED = Object.freeze(['bookingDeadline', 'eligibilityExpiry']);
/** This close, an item is marked high. */
const HIGH_DAYS = 7;

/** Whether an attention item is a decision that waits today. */
export function isWaiting(item, today) {
  if (item.kind === 'portalCheckDate') return item.due <= today;
  return LOST_UNUSED.includes(item.kind) && item.status !== 'scheduled' && daysBetween(today, item.due) <= item.leadDays;
}

function toDecision(item, today) {
  const isCheck = item.kind === 'portalCheckDate';
  return decisionItem({
    id: `cert_tracker:${item.key}`,
    category: 'other',
    kind: 'cert_tracker',
    title: `${item.label}: ${item.name}`,
    stage: isCheck ? 'check' : 'deadline',
    status: item.status,
    // It began to wait when its warning time started, not on the day itself.
    waitingSince: `${addDays(item.due, -item.leadDays)}T00:00:00.000Z`,
    priority: !isCheck && daysBetween(today, item.due) <= HIGH_DAYS ? 'high' : 'normal',
    href: trackerHref(item.recordId),
    source: { collection: CONTAINER, id: item.recordId },
    detail: isCheck ? `Due ${item.due}. Press Checked today once you have looked.` : `Last day ${item.due}, and no exam is booked.`,
  });
}

export const certTrackerDecisions = Object.freeze({
  id: 'cert-tracker',
  label: 'Certification vouchers and portal checks',
  category: 'other',
  role: TRACKER_ROLE,
  ownerOnly: true,
  async collect({ store, now }) {
    let records;
    try {
      records = await listOpenRecords(store);
    } catch (error) {
      if (isStoreMissing(error)) return { items: [], truncated: false };
      throw error;
    }
    const today = todayIn(now());
    const items = trackerAttention(records, { today })
      .filter((item) => isWaiting(item, today))
      .map((item) => toDecision(item, today));
    return { items, truncated: records.length >= OPEN_READ_MAX };
  },
});
