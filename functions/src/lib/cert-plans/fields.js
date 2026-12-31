/**
 * cert-plans/fields.js: what an exam date and an exam voucher of the old list
 * hold, and how a stored one is read.
 *
 * THE OLD LIST IS READ ONLY. It was the Dates tab of Certifications, a small
 * place for exam dates and vouchers from before the Cert tracker. The tracker
 * takes each one over (lib/cert-tracker/carry-over.js), and what is here stays
 * stored, unchanged, as a safety copy (docs/architecture/cert-tracker.md).
 *
 * AN EXAM has the certification it is for (by its id on the Certifications
 * page, or by name), the day, the hours and their time zone, where it is
 * taken, the voucher that pays for it, and how it went. A VOUCHER has its
 * name, what it covers, its last day, and WHERE ITS CODE IS KEPT. There was
 * never a field for the code itself (owner decision 3, 2026-12-28).
 */
import { timesProblem } from '../wall-time.js';

/** The lowest role that may read either: the owner's own, as on the Events page. */
export const CERT_PLANS_ROLE = 'super_admin';

/** How an exam went. `booked` until the owner said otherwise. */
const EXAM_STATUSES = Object.freeze(['booked', 'passed', 'missed', 'cancelled']);

/** True when `value` is a `YYYY-MM-DD` that names a real calendar day. */
function isDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** What a stored record's fields read as: each as stored when it is text of the right kind, else empty. */
const storedText = (value) => (typeof value === 'string' ? value : '');
const storedDay = (value) => (isDay(value) ? value : '');

export function storedExam(doc) {
  const hours = timesProblem(doc) ? { startTime: '', endTime: '', timeZone: '' } : doc;
  return {
    certificationId: storedText(doc.certificationId),
    name: storedText(doc.name),
    date: storedDay(doc.date),
    startTime: storedText(hours.startTime),
    endTime: storedText(hours.endTime),
    timeZone: storedText(hours.timeZone),
    place: storedText(doc.place),
    voucherId: storedText(doc.voucherId),
    status: EXAM_STATUSES.includes(doc.status) ? doc.status : 'booked',
    notes: storedText(doc.notes),
  };
}

export function storedVoucher(doc) {
  return {
    certificationId: storedText(doc.certificationId),
    name: storedText(doc.name),
    covers: storedText(doc.covers),
    expiresOn: storedDay(doc.expiresOn),
    used: doc.used === true,
    notes: storedText(doc.notes),
    codeAt: storedText(doc.codeAt),
  };
}
