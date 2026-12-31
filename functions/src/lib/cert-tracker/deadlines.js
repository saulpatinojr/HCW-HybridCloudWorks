/**
 * cert-tracker/deadlines.js: which typed deadlines a record raises, and the
 * answer the Dashboard box reads (#2436, design "Typed deadlines").
 *
 * Pure: every function here takes the records and today's day and reads
 * nothing else, so the Page's list, the deadlines route and (in T4) the
 * Decision Center and the reminder rows can share one rule.
 *
 * - Only a `live` voucher raises anything; a used or expired one is quiet.
 * - `renewalDue` comes from the linked Certifications record's renewalDate,
 *   read live, on a `renewal` record only. It is never stored here.
 * - A portal check is a reminder to go and look, not a deadline. It is
 *   never sorted among the dated deadlines, where a grant with no expiry
 *   would sink; it is counted on its own.
 * - Only open records count (OPEN_STATUSES).
 *
 * What an answer carries: the record's id and name, the deadline's kind,
 * label and day, and an exam's start with its time zone. Never a source pointer, a hint, a note or a spark.
 */
import { DEFAULT_TIME_ZONE } from '../wall-time.js';
import { storedExam } from './exam-details.js';
import { DEADLINE_KINDS, OPEN_STATUSES, URGENT_DAYS } from './lists.js';

/** The most dated deadlines the Dashboard answer lists. */
export const DEADLINES_LISTED = 10;

const KIND = Object.fromEntries(DEADLINE_KINDS.map((k) => [k.kind, k]));
const ORDER = Object.fromEntries(DEADLINE_KINDS.map((k, i) => [k.kind, i]));

/** Today's day (YYYY-MM-DD) in the owner's time zone. */
export function todayIn(now, timeZone = DEFAULT_TIME_ZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Whole days from `fromDay` to `toDay` (negative when `toDay` is earlier). */
export function daysBetween(fromDay, toDay) {
  const at = (day) => Date.UTC(...day.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  return Math.round((at(toDay) - at(fromDay)) / 86_400_000);
}

const entry = (kind, date, voucherId = null) => ({
  kind,
  label: KIND[kind].label,
  date,
  voucherId,
  warnDays: KIND[kind].warnDays,
  dated: KIND[kind].dated,
});

/** The exam's day, with its start and time zone when they are known. */
function examEntry(record) {
  const { startTime, timeZone } = storedExam(record);
  return { ...entry('examDate', record.dates.examDate), ...(startTime ? { startTime, timeZone } : {}) };
}

const isDayText = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Every typed deadline one record raises, whatever its day.
 *
 * @param {object} record a stored record (or a list row with vouchers and dates)
 * @param {{ renewalDate?: string|null }} [live] the linked Certifications record's renewal day
 */
export function recordDeadlines(record, { renewalDate = null } = {}) {
  const out = [];
  for (const v of Array.isArray(record?.vouchers) ? record.vouchers : []) {
    if (v?.status !== 'live') continue;
    if (isDayText(v.bookingDeadline)) out.push(entry('bookingDeadline', v.bookingDeadline, v.id));
    if (isDayText(v.expires)) out.push(entry('eligibilityExpiry', v.expires, v.id));
    if (isDayText(v.portalCheckDate)) out.push(entry('portalCheckDate', v.portalCheckDate, v.id));
  }
  if (isDayText(record?.dates?.courseAccessExpiry)) out.push(entry('courseAccessExpiry', record.dates.courseAccessExpiry));
  if (isDayText(record?.dates?.examDate)) out.push(examEntry(record));
  if (record?.kind === 'renewal' && isDayText(renewalDate)) out.push(entry('renewalDue', renewalDate));
  return out;
}

const byDayThenKind = (a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind];

/** A deadline with how far away it is and how loudly the Page should show it. */
function measured(deadline, today) {
  const daysLeft = daysBetween(today, deadline.date);
  return {
    kind: deadline.kind,
    label: deadline.label,
    date: deadline.date,
    voucherId: deadline.voucherId,
    ...(deadline.startTime ? { startTime: deadline.startTime, timeZone: deadline.timeZone } : {}),
    daysLeft,
    warning: daysLeft <= deadline.warnDays,
    urgent: daysLeft <= URGENT_DAYS,
  };
}

/** The nearest dated deadline of a record that is today or later, or null. Portal checks never count. */
export function nearestDeadline(record, { today, renewalDate = null }) {
  const upcoming = recordDeadlines(record, { renewalDate })
    .filter((d) => d.dated && d.date >= today)
    .sort(byDayThenKind);
  return upcoming.length ? measured(upcoming[0], today) : null;
}

/** The live vouchers of a record whose portal check day has come. */
export function portalChecksDue(record, { today }) {
  return recordDeadlines(record)
    .filter((d) => d.kind === 'portalCheckDate' && d.date <= today)
    .map((d) => d.voucherId);
}

const isOpen = (record) => OPEN_STATUSES.includes(record?.status);

/**
 * One open record's part of the Dashboard answer: its dated deadlines from
 * today on, and how many of its portal checks (undated) are due.
 */
function openRecordPart(record, { today, renewalDates }) {
  const renewalDate = record.certificationId ? renewalDates.get(record.certificationId) ?? null : null;
  const dated = [];
  let portalChecks = 0;
  for (const d of recordDeadlines(record, { renewalDate })) {
    if (!d.dated) {
      if (d.date <= today) portalChecks += 1;
    } else if (d.date >= today) {
      dated.push({ recordId: record.id, name: record.name ?? '', ...d });
    }
  }
  return { dated, portalChecks };
}

/**
 * The Dashboard box's answer: the next dated deadlines across all open
 * records (at most DEADLINES_LISTED), how many of all of them are inside
 * their warning time, and, apart, how many portal checks are due.
 *
 * @param {object[]} records
 * @param {{ today: string, renewalDates?: Map<string, string|null> }} options
 */
export function deadlinesAnswer(records, { today, renewalDates = new Map() }) {
  const dated = [];
  let portalChecks = 0;
  for (const record of records.filter(isOpen)) {
    const found = openRecordPart(record, { today, renewalDates });
    dated.push(...found.dated);
    portalChecks += found.portalChecks;
  }
  dated.sort((a, b) => byDayThenKind(a, b) || String(a.recordId).localeCompare(String(b.recordId)));
  const all = dated.map((d) => ({ recordId: d.recordId, name: d.name, ...measured(d, today) }));
  return {
    today,
    deadlines: all.slice(0, DEADLINES_LISTED),
    total: all.length,
    insideWarning: all.filter((d) => d.warning).length,
    portalChecksDue: portalChecks,
  };
}

/**
 * The list order: the nearest dated deadline first; records with none after
 * them, those with a portal check first, then by name.
 */
export function compareRows(a, b) {
  const da = a.nearestDeadline?.date ?? null;
  const db = b.nearestDeadline?.date ?? null;
  if (da && db && da !== db) return da.localeCompare(db);
  if (da && !db) return -1;
  if (!da && db) return 1;
  const pa = a.hasPortalCheck ? 0 : 1;
  const pb = b.hasPortalCheck ? 0 : 1;
  if (pa !== pb) return pa - pb;
  return String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id));
}
