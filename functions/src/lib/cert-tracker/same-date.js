/**
 * cert-tracker/same-date.js: is a tracker date already on the Calendar from
 * the Dates tab of Certifications?
 *
 * The Dates tab keeps exam dates and vouchers of its own
 * (lib/cert-plans, a stopgap from before the tracker), so the owner can hold
 * one exam in both places. The Calendar then shows it once, from the Dates
 * tab, until the owner moves it here (carry-over.js); an exam that was moved
 * is told by its id, not by this file.
 *
 * Two dates are the same one when the day is the same AND they are about the
 * same certification: both linked to the same record on Certifications, or
 * the Dates tab's name holds the tracker's name or its exam code, or a
 * voucher is called the same in both. The day alone is not enough: two
 * vouchers can run out together, and hiding one of them is worse than showing
 * one twice.
 */

/** Lower case, one space between words, and `AZ-104` and `AZ 104` as one word; padded, so only whole words match. */
function wordsOf(text) {
  const words = String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/(\p{L}) (?=\p{N})/gu, '$1');
  return words ? ` ${words} ` : '';
}

/** True when a Dates-tab exam or voucher and a tracker record are about one certification. */
export function sameCertification(plan, record) {
  if (plan.certificationId && plan.certificationId === record.certificationId) return true;
  const name = wordsOf(plan.name);
  return [record.name, record.examCode].map(wordsOf).some((part) => part !== '' && name.includes(part));
}

/** True when the voucher `voucherId` of a record carries the Dates tab's name for it. */
function sameLabel(plan, record, voucherId) {
  const label = wordsOf(record.vouchers?.find(({ id }) => id === voucherId)?.label);
  return label !== '' && label === wordsOf(plan.name);
}

/**
 * True when `deadline` of `record` is one of the Dates tab's own.
 *
 * @param {{ exams: object[], vouchers: object[] }} plans what the Dates tab puts on the Calendar
 */
export function isOnDatesTab(record, deadline, { exams, vouchers }) {
  if (deadline.kind === 'examDate') {
    return exams.some((exam) => exam.date === deadline.date && sameCertification(exam, record));
  }
  if (deadline.kind !== 'eligibilityExpiry') return false;
  return vouchers.some(
    (voucher) =>
      voucher.expiresOn === deadline.date &&
      (sameCertification(voucher, record) || sameLabel(voucher, record, deadline.voucherId))
  );
}
