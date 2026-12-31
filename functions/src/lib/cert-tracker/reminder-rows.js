/**
 * The Cert tracker's rows on the reminders sheet (#2436, T4b): each date from
 * attention.js becomes a row the daily `sendReminders` timer says on
 * Telegram, once inside that kind's warning time and once on the day. A
 * portal check is said on its day and then weekly until it is done.
 *
 * Kept the way the credential register's and Ambassador's rows are
 * (reminders/provided-rows.js): nobody can change or silence one on the
 * sheet, and the timer's stamps survive a sync while the date and the title
 * stay the same, so nothing is said twice. A row goes when its reason does:
 * the voucher is used, the record closes, or the date passes.
 *
 * A row's title is the deadline's label and the certification's name, with an
 * exam's day and hours between them, so a changed hour is said again. Its
 * notes say where the exam is, and its link opens the record. Where a voucher or its code is kept is never on it.
 * No agent key sees the rows, and neither does a person below the owner's
 * role (`ownerOnly` in reminders/settings.js PROVIDED_ROWS).
 */
import { createHash } from 'node:crypto';
import { PRODUCTION_ORIGINS } from '../auth/cors.js';
import { dateOnly } from '../reminders/calendar.js';
import { readReminderDoc, syncProvidedRows } from '../reminders/provided-rows.js';
import { MAX_TITLE_LENGTH, PROVIDED_ROWS, TIMED_EXAM_ROW_PREFIX } from '../reminders/settings.js';
import { trackerAttention } from './attention.js';
import { trackerHref } from './links.js';
import { readRenewalDates } from './live-certification.js';
import { OPEN_READ_MAX, isStoreMissing, listOpenRecords } from './store.js';

const PROVIDER = PROVIDED_ROWS.find(({ keeper }) => keeper === 'the Cert tracker');
export const TRACKER_ROW_PREFIX = PROVIDER.prefix;
/** At most this many rows, the soonest first: the sheet keeps this many for the tracker. */
export const MAX_TRACKER_ROWS = PROVIDER.reserved;

const KEPT = 'Change the date or the voucher on the Cert tracker, and this reminder follows. A change made on the reminders sheet is replaced.';

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const isTrackerRow = (row) => typeof row?.id === 'string' && row.id.startsWith(TRACKER_ROW_PREFIX);

/**
 * A date's row id: a hash of its key, so it is the same every day and fits the
 * sheet's 64 characters. An exam with its hours is told by its prefix.
 */
export const trackerRowId = (key, { timed = false } = {}) =>
  `${timed ? TIMED_EXAM_ROW_PREFIX : TRACKER_ROW_PREFIX}${createHash('sha256').update(key).digest('hex').slice(0, 16)}`;

/** "Exam, Feb 11, 9:00 AM CST: name", or the label and the name for a date with no hours. */
const titleOf = ({ label, when, name }) => `${when ? `${label}, ${when}` : label}: ${name}`;

/** Where the exam is, then how the row is kept. */
const notesOf = ({ place }) => (place ? `Where: ${place}\n${KEPT}` : KEPT);

/** The rows the tracker wants on the sheet, from the attention items. */
export function wantedTrackerRows(items) {
  return items.slice(0, MAX_TRACKER_ROWS).map((item) => ({
    id: trackerRowId(item.key, { timed: Boolean(item.when) }),
    title: clip(titleOf(item), MAX_TITLE_LENGTH),
    dueDate: item.due,
    leadDays: item.leadDays,
    notes: notesOf(item),
    url: `${PRODUCTION_ORIGINS[0]}${trackerHref(item.recordId)}`,
    done: false,
    notified: {},
  }));
}

/**
 * The open records, or why the sheet is to be left as it is: rows built from
 * a list that could not be read, or was cut short, would remove reminders
 * that should stay.
 */
async function readOpen(store) {
  try {
    const records = await listOpenRecords(store);
    return records.length < OPEN_READ_MAX ? { records } : { skip: 'truncated' };
  } catch (error) {
    if (isStoreMissing(error)) return { skip: 'missing' };
    throw error;
  }
}

/**
 * Bring the tracker's rows on the sheet in line with its dates. The same
 * summary as the other providers' syncs; throws only on a store error that is
 * not a lost race, which leaves the sheet as it is.
 */
export async function syncTrackerReminders({ store, now = () => new Date(), log = {}, attempts, sleep }) {
  const plan = async () => {
    const [reminderDoc, { records, skip }] = await Promise.all([readReminderDoc(store), readOpen(store)]);
    if (skip) return { skip };
    const renewals = records.filter(({ kind }) => kind === 'renewal').map(({ certificationId }) => certificationId);
    const renewalDates = await readRenewalDates(store, renewals);
    return { reminderDoc, wanted: wantedTrackerRows(trackerAttention(records, { today: dateOnly(now()), renewalDates })) };
  };
  return syncProvidedRows({
    store,
    label: 'certTrackerReminders',
    isMine: isTrackerRow,
    plan,
    log,
    ...(attempts ? { attempts } : {}),
    ...(sleep ? { sleep } : {}),
  });
}
