/**
 * cert-tracker/results.js: what **Mark as passed** and **Record a fail** send,
 * checked, and the record's own fields after one (#2436, T4a, design section
 * 3). Pure: pass.js and fail.js do the reads and writes.
 *
 * Both add one attempt, mark the voucher it used `used`, and set the status.
 * An attempt is never edited or removed afterwards, so a retake keeps the
 * ones before it. The record's exam day becomes the day the exam was sat, so
 * the Calendar shows the day it happened.
 *
 * A refusal names the field and the rule, never the value sent.
 */
import { AuthoredError } from '../http/error-response.js';
import { dayOf, fail, missing, onlyKnown, refOf } from './checks.js';
import { ACTION_STATUSES, LIMITS } from './lists.js';

/** The record already carries the result asked for: a second press changes nothing. */
export class AlreadyRecordedError extends AuthoredError {
  constructor(status) {
    super(`This record is already ${status}, so nothing was changed. Reload it to see the result.`, {
      code: 'ALREADY_RECORDED',
      status: 409,
    });
  }
}

/** Another write landed on the record, or on its Certifications entry, between the read and the write. */
export class PassInterruptedError extends AuthoredError {
  constructor() {
    super(
      'Something was changed somewhere else at the same moment, so this record is not marked as passed yet. Reload it and press Mark as passed again: anything already saved on Certifications is used again, not made twice.',
      { code: 'CONFLICT', status: 409 }
    );
  }
}

/** A result is recorded only on a booked exam. */
export function checkScheduled(record, result) {
  if (record.status === result) throw new AlreadyRecordedError(result);
  if (record.status !== 'scheduled') {
    fail(`${ACTION_STATUSES[result]} works on a scheduled record only. Give it an exam day and move it to scheduled first.`);
  }
  if ((record.attempts ?? []).length >= LIMITS.attempts) {
    fail(`This record already holds ${LIMITS.attempts} attempts. Start a new record for the next one.`);
  }
}

/** The day the exam was sat: required, and not in the future. */
function examDayOf(value, today) {
  const day = dayOf(value, 'Exam day', { required: true });
  if (day > today) fail('The exam day cannot be after today.');
  return day;
}

/** The voucher the attempt used: one on this record, or none. */
function voucherIdOf(value, record) {
  if (missing(value)) return null;
  if (!(record.vouchers ?? []).some((voucher) => voucher.id === value)) {
    fail('That voucher is not on this record any more. Reload the record and try again.');
  }
  return value;
}

/** A box of the dialog: ticked unless the body says otherwise. */
function tickOf(value, label) {
  if (value === undefined) return true;
  if (typeof value !== 'boolean') fail(`${label} must be ticked or not.`);
  return value;
}

const PASS_FIELDS = Object.freeze([
  'etag',
  'examDate',
  'voucherId',
  'saveCertification',
  'certificationId',
  'expDate',
  'renewalDate',
  'startRenewal',
]);

/**
 * The pass dialog's body. There is no field for Display: one sent is refused
 * like any other unknown field, because a pass never shows a certification on
 * the public site.
 */
export function readPass(body, { record, today }) {
  onlyKnown(body, PASS_FIELDS, 'The pass');
  const examDate = examDayOf(body.examDate, today);
  const expDate = dayOf(body.expDate, 'Expiry day');
  const renewalDate = dayOf(body.renewalDate, 'Renewal day');
  if (expDate && expDate < examDate) fail('The expiry day must be on or after the exam day.');
  if (renewalDate && renewalDate <= examDate) fail('The renewal day must be after the exam day.');
  return {
    examDate,
    expDate,
    renewalDate,
    voucherId: voucherIdOf(body.voucherId, record),
    saveCertification: tickOf(body.saveCertification, 'Certifications'),
    startRenewal: tickOf(body.startRenewal, 'Renewal record'),
    chosenId: refOf(body.certificationId, 'Certifications record') || null,
  };
}

const FAIL_FIELDS = Object.freeze(['etag', 'examDate', 'voucherId', 'retakeFrom']);

export function readFail(body, { record, today }) {
  onlyKnown(body, FAIL_FIELDS, 'The fail');
  const examDate = examDayOf(body.examDate, today);
  const retakeFrom = dayOf(body.retakeFrom, 'First retake day');
  if (retakeFrom && retakeFrom < examDate) fail('The first retake day must be on or after the exam day.');
  return { examDate, retakeFrom, voucherId: voucherIdOf(body.voucherId, record) };
}

/** The record's own fields once `attempt` is added to it. */
export function fieldsAfter(record, attempt) {
  return {
    status: attempt.result,
    attempts: [...(record.attempts ?? []), attempt],
    vouchers: (record.vouchers ?? []).map((voucher) =>
      voucher.id === attempt.voucherId ? { ...voucher, status: 'used' } : voucher
    ),
    dates: { ...record.dates, examDate: attempt.examDate },
  };
}
