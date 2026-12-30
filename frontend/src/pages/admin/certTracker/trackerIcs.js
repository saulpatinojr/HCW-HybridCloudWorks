/**
 * The Cert tracker's **Download calendar file** (#2436, design section 2):
 * an .ics file of the hard deadlines of the open records, built in the
 * browser and saved to the owner's own disk, so there is no address anyone
 * could fetch it from. It reuses the Calendar Alerts builder with its own
 * calendar name and event id domain.
 *
 * Each event carries the certification's name, the deadline's label and a
 * link back to the record. Never the source pointer, a hint, the notes or a
 * spark. Portal checks are left out: they are reminders to go and look, not
 * deadlines. A renewal's due day is read live by the server, so it is in the
 * file only when it is that record's nearest deadline. Days already past
 * are kept, so the file is the whole list of the open records' dates.
 */
import { buildIcs, downloadIcs } from '@/lib/calendarAlertsIcs';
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

/**
 * The hard deadlines of the open records as Calendar Alerts rows
 * ({ id, dueDate, title, link }): every typed deadline but the portal check.
 */
export function trackerDeadlineRows(items, origin) {
  const rows = [];
  const push = (record, kind, date, part = '') => {
    if (!isDayText(date)) return;
    rows.push({
      id: `${record.id}-${kind}${part ? `-${part}` : ''}`,
      dueDate: date,
      title: `${LABEL[kind]}: ${record.name}`,
      link: recordLink(origin, record.id),
    });
  };
  for (const record of Array.isArray(items) ? items : []) {
    if (!OPEN_STATUSES.includes(record.status)) continue;
    for (const v of Array.isArray(record.vouchers) ? record.vouchers : []) {
      if (v.status !== 'live') continue;
      push(record, 'bookingDeadline', v.bookingDeadline, v.id);
      push(record, 'eligibilityExpiry', v.expires, v.id);
    }
    push(record, 'courseAccessExpiry', record.dates?.courseAccessExpiry);
    push(record, 'examDate', record.dates?.examDate);
    if (record.nearestDeadline?.kind === 'renewalDue') {
      push(record, 'renewalDue', record.nearestDeadline.date);
    }
  }
  return rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
}

/** The file's text. */
export function buildTrackerIcs(items, { origin, now = new Date() }) {
  return buildIcs(trackerDeadlineRows(items, origin), now, TRACKER_ICS_NAMES);
}

/** Build the file and save it on the owner's disk. */
export function downloadTrackerIcs(items, origin = window.location.origin) {
  downloadIcs(buildTrackerIcs(items, { origin }), TRACKER_ICS_FILENAME);
}
