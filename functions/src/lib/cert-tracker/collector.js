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
 * - An exam with its hours is at those hours, in its own time zone; one with
 *   only a day takes the whole day. It stays once it is passed.
 * - "Renewal due" is left out: the Calendar already shows that day from the
 *   Certifications record itself (`collectCertifications`).
 * - AN EXAM IS SHOWN ONCE. One this tracker took over from the Dates tab
 *   (`exam.planId`) is shown from here, under the id it had there, so the
 *   owner's Outlook keeps the same entry; the Dates tab then leaves its copy
 *   out (cert-plans/collector.js). Any other date the Dates tab also has is
 *   shown from there (same-date.js).
 * - `inHcwOnly`: these dates stay on this Calendar, except an exam whose
 *   Outlook box is ticked (`exam.onOutlook`). Outlook also invites the work
 *   address to an exam (outlook-calendar/invites.js), so it is the owner's
 *   to ask for.
 *
 * An item carries the certification's name, the deadline's label, the day and
 * an exam's hours and place, never where a voucher is kept, a hint or a note.
 */
import { dayParams, inWindow, item, toInstant } from '../calendar/items.js';
import { storedExam as storedPlan, storedVoucher } from '../cert-plans/fields.js';
import { listPlansInWindow } from '../cert-plans/store.js';
import { recordDeadlines } from './deadlines.js';
import { examSpan, storedExam } from './exam-details.js';
import { trackerHref } from './links.js';
import { CONTAINER } from './model.js';
import { isOnDatesTab } from './same-date.js';
import { isStoreMissing, listOpenRecords, listPassedExams } from './store.js';

/** An exam that is booked, passed, one that did not go well, or a day the owner is aiming for. */
const EXAM_STATUS = Object.freeze({ scheduled: 'booked', passed: 'passed', failed: 'missed' });

const common = (record) => ({ href: trackerHref(record.id), sourceId: record.id, sourceCollection: CONTAINER });
const ownId = (record, deadline) => ['cert-tracker', record.id, deadline.kind, deadline.voucherId].filter(Boolean).join(':');

function examItem(record, deadline, when) {
  const exam = storedExam(record);
  const hours = examSpan(record);
  return item({
    ...common(record),
    id: exam.planId ? `exam:${exam.planId}` : ownId(record, deadline),
    kind: 'exam',
    title: record.name,
    start: hours ? hours.start : when.iso,
    end: hours ? hours.end : null,
    allDay: !hours,
    status: EXAM_STATUS[record.status] ?? 'pending',
    meta: { inHcwOnly: !exam.onOutlook, location: exam.place || null, timeZone: exam.timeZone || null },
  });
}

const dateItem = (record, deadline, when) =>
  item({
    ...common(record),
    id: ownId(record, deadline),
    kind: 'voucher',
    title: `${deadline.label}: ${record.name}`,
    start: when.iso,
    allDay: true,
    status: 'deadline',
    meta: { inHcwOnly: true },
  });

/** What the Dates tab puts on the Calendar in the window: a cancelled exam and a used voucher are not on it. */
async function datesTab(store, window) {
  const [exams, vouchers] = await Promise.all([
    listPlansInWindow(store, 'exams', window),
    listPlansInWindow(store, 'vouchers', window),
  ]);
  return {
    exams: exams.map(storedPlan).filter(({ status }) => status !== 'cancelled'),
    vouchers: vouchers.map(storedVoucher).filter(({ used }) => !used),
  };
}

/** The open records, and the passed ones whose exam is in the window; none while the container does not exist. */
async function recordsFor(store, { from, to }) {
  try {
    const [open, passed] = await Promise.all([listOpenRecords(store), listPassedExams(store, dayParams(from, to))]);
    return [...open, ...passed];
  } catch (error) {
    if (isStoreMissing(error)) return [];
    throw error;
  }
}

/** Every date in the window. Of a passed record only its exam: its vouchers and its course are done with. */
async function datesInWindow(store, { from, to }) {
  const records = await recordsFor(store, { from, to });
  return records
    .flatMap((record) => recordDeadlines(record).map((deadline) => ({ record, deadline, when: toInstant(deadline.date) })))
    .filter(({ record, deadline }) => record.status !== 'passed' || deadline.kind === 'examDate')
    .filter(({ when }) => when && inWindow(when, from, to));
}

/** An exam taken over from the Dates tab is this source's own; any other date gives way to the Dates tab's. */
const isShownHere = ({ record, deadline }, plans) =>
  (deadline.kind === 'examDate' && storedExam(record).planId !== null) || !isOnDatesTab(record, deadline, plans);

/** The tracker's dates in the window, without the ones the Dates tab shows. */
export async function collectTrackerDates({ store, from, to }) {
  const dates = await datesInWindow(store, { from, to });
  if (dates.length === 0) return [];
  const plans = await datesTab(store, { from, to });
  return dates
    .filter((date) => isShownHere(date, plans))
    .map(({ record, deadline, when }) => (deadline.kind === 'examDate' ? examItem : dateItem)(record, deadline, when));
}
