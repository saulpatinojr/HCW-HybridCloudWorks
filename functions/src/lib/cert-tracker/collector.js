/**
 * cert-tracker/collector.js: the tracker's dates as a Calendar source (#2436,
 * T4b). An exam is kind `exam`; every other date (book by, a voucher running
 * out, course access ending, a portal to check) is kind `voucher`. They are
 * the kinds the Dates tab of Certifications already uses, so an exam looks
 * and filters the same wherever it is kept.
 *
 * OWNER ONLY: lib/calendar.js runs it only for a person with the owner's role
 * (OWNER_ONLY_SOURCES).
 *
 * - "Renewal due" is left out: the Calendar already shows that day from the
 *   Certifications record itself (`collectCertifications`).
 * - A date the Dates tab already puts there is left out (same-date.js).
 * - `inHcwOnly`: these dates stay on this Calendar. They are not sent to the
 *   owner's Outlook, which also invites the work address to an exam
 *   (outlook-calendar/invites.js); sending them is the owner's to ask for.
 *
 * An item carries the certification's name, the deadline's label and the day,
 * never where a voucher is kept, a hint or a note.
 */
import { inWindow, item, toInstant } from '../calendar/items.js';
import { storedExam, storedVoucher } from '../cert-plans/fields.js';
import { listPlansInWindow } from '../cert-plans/store.js';
import { recordDeadlines } from './deadlines.js';
import { trackerHref } from './links.js';
import { CONTAINER } from './model.js';
import { isOnDatesTab } from './same-date.js';
import { isStoreMissing, listOpenRecords } from './store.js';

/** An exam that is booked, one that did not go well, or a day the owner is aiming for. */
const EXAM_STATUS = Object.freeze({ scheduled: 'booked', failed: 'missed' });

function dateItem(record, deadline, when) {
  const isExam = deadline.kind === 'examDate';
  return item({
    id: ['cert-tracker', record.id, deadline.kind, deadline.voucherId].filter(Boolean).join(':'),
    kind: isExam ? 'exam' : 'voucher',
    title: isExam ? record.name : `${deadline.label}: ${record.name}`,
    start: when.iso,
    allDay: true,
    status: isExam ? EXAM_STATUS[record.status] ?? 'pending' : 'deadline',
    href: trackerHref(record.id),
    sourceId: record.id,
    sourceCollection: CONTAINER,
    meta: { inHcwOnly: true },
  });
}

/** What the Dates tab puts on the Calendar in the window: a cancelled exam and a used voucher are not on it. */
async function datesTab(store, window) {
  const [exams, vouchers] = await Promise.all([
    listPlansInWindow(store, 'exams', window),
    listPlansInWindow(store, 'vouchers', window),
  ]);
  return {
    exams: exams.map(storedExam).filter(({ status }) => status !== 'cancelled'),
    vouchers: vouchers.map(storedVoucher).filter(({ used }) => !used),
  };
}

/** The open records' dates that fall in the window; none while the container does not exist. */
async function datesInWindow(store, { from, to }) {
  let records;
  try {
    records = await listOpenRecords(store);
  } catch (error) {
    if (isStoreMissing(error)) return [];
    throw error;
  }
  return records
    .flatMap((record) => recordDeadlines(record).map((deadline) => ({ record, deadline, when: toInstant(deadline.date) })))
    .filter(({ when }) => when && inWindow(when, from, to));
}

/** The tracker's dates in the window, without the ones the Dates tab already shows. */
export async function collectTrackerDates({ store, from, to }) {
  const dates = await datesInWindow(store, { from, to });
  if (dates.length === 0) return [];
  const plans = await datesTab(store, { from, to });
  return dates
    .filter(({ record, deadline }) => !isOnDatesTab(record, deadline, plans))
    .map(({ record, deadline, when }) => dateItem(record, deadline, when));
}
