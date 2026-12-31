/**
 * The Cert tracker's **Download calendar file** (#2436, design section 2):
 * an .ics file of the hard deadlines of the open records, built in the
 * browser and saved to the owner's own disk, so there is no address anyone
 * could fetch it from. It reuses the Calendar Alerts builder with its own
 * calendar name and event id domain.
 *
 * Each event carries the certification's name, the deadline's label and a
 * link back to the record; an exam with its hours is at those hours, and says
 * where it is. Never the source pointer, a hint, the notes or a
 * spark. Portal checks are left out: they are reminders to go and look, not
 * deadlines. A renewal's due day is read live by the server, so it is in the
 * file only when it is that record's nearest deadline. Days already past
 * are kept, so the file is the whole list of the open records' dates.
 */
import { buildIcs, downloadIcs } from '@/lib/calendarAlertsIcs';
import { examIcsPart } from './examDetails';
import { DEADLINE_KINDS, OPEN_STATUSES, isDayText } from './trackerModel';

export const TRACKER_ICS_FILENAME = 'hcw-cert-tracker-deadlines.ics';

export const TRACKER_ICS_NAMES = Object.freeze({
  calendarName: 'HCW certification deadlines',
  productName: 'Cert Tracker',
  uidDomain: 'cert-tracker.hybridcloudworks.com',
});

const LABEL = Object.fromEntries(DEADLINE_KINDS.map((k) => [k.kind, k.label]));

/** The link back to one record, on the site the file was made on. */
const recordLink = (origin, id) => `${origin}/admin/cert-tracker?tracker=${encodeURIComponent(id)}`;

const asList = (value) => (Array.isArray(value) ? value : []);

/** One record's dated deadlines as [kind, day, voucher id] rows; only a live voucher raises any. */
function recordDays(record) {
  const { dates, nearestDeadline } = record;
  const live = asList(record.vouchers).filter((v) => v.status === 'live');
  const renewalDay = nearestDeadline?.kind === 'renewalDue' ? nearestDeadline.date : null;
  return [
    ...live.flatMap((v) => [
      ['bookingDeadline', v.bookingDeadline, v.id],
      ['eligibilityExpiry', v.expires, v.id],
    ]),
    ['courseAccessExpiry', dates?.courseAccessExpiry],
    ['examDate', dates?.examDate],
    ['renewalDue', renewalDay],
  ].filter(([, day]) => isDayText(day));
}

/**
 * The hard deadlines of the open records as Calendar Alerts rows
 * ({ id, dueDate, title, link }): every typed deadline but the portal check.
 */
export function trackerDeadlineRows(items, origin) {
  return asList(items)
    .filter((record) => OPEN_STATUSES.includes(record.status))
    .flatMap((record) =>
      recordDays(record).map(([kind, dueDate, voucherId]) => ({
        id: [record.id, kind, voucherId].filter(Boolean).join('-'),
        dueDate,
        title: `${LABEL[kind]}: ${record.name}`,
        link: recordLink(origin, record.id),
        ...(kind === 'examDate' ? examIcsPart(record) : {}),
      }))
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
}

/** The file's text. */
export function buildTrackerIcs(items, { origin, now = new Date() }) {
  return buildIcs(trackerDeadlineRows(items, origin), now, TRACKER_ICS_NAMES);
}

/** Build the file and save it on the owner's disk. */
export function downloadTrackerIcs(items, origin = window.location.origin) {
  downloadIcs(buildTrackerIcs(items, { origin }), TRACKER_ICS_FILENAME);
}
