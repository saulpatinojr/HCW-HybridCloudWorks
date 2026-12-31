/**
 * cert-plans/collector.js: the owner's exam dates, and the days vouchers run
 * out, as a Calendar source. Kind `exam` for an exam (timed when it has a
 * start), kind `voucher` for a voucher's last day.
 *
 * OWNER ONLY: lib/calendar.js runs it only for a person with the owner's
 * role (OWNER_ONLY_SOURCES).
 * A used voucher and a cancelled exam are left out: neither needs anything.
 * So is an exam or a voucher the Cert tracker took over: that source shows it,
 * with what the tracker says of it (lib/cert-tracker/carry-over.js).
 */
import { inWindow, item, toInstant } from '../calendar/items.js';
import { takenOverPlans } from '../cert-tracker/store.js';
import { timedSpan } from '../wall-time.js';
import { storedExam, storedVoucher } from './fields.js';
import { listPlansInWindow } from './store.js';

/** Where the old list is shown, read only: the Renewals tab, which `dates` now opens. */
export const PLANS_HREF = '/admin/certifications?tab=dates';

const common = (doc) => ({ href: PLANS_HREF, sourceId: doc.id, sourceCollection: 'admin_config' });

function examItem(doc) {
  const exam = storedExam(doc);
  const when = toInstant(exam.date);
  if (!when || !exam.name || exam.status === 'cancelled') return null;
  const hours = timedSpan({ ...exam, day: exam.date });
  return {
    when,
    item: item({
      ...common(doc),
      id: `exam:${doc.id}`,
      kind: 'exam',
      title: exam.name,
      start: hours ? hours.start : when.iso,
      end: hours ? hours.end : null,
      allDay: !hours,
      status: exam.status,
      meta: {
        location: exam.place || null,
        timeZone: exam.timeZone || null,
        certificationId: exam.certificationId || null,
        voucherId: exam.voucherId || null,
      },
    }),
  };
}

function voucherItem(doc) {
  const voucher = storedVoucher(doc);
  const when = toInstant(voucher.expiresOn);
  if (!when || !voucher.name || voucher.used) return null;
  return {
    when,
    item: item({
      ...common(doc),
      id: `voucher:${doc.id}`,
      kind: 'voucher',
      title: `${voucher.name} runs out`,
      start: when.iso,
      allDay: true,
      status: 'deadline',
      meta: { covers: voucher.covers || null, certificationId: voucher.certificationId || null },
    }),
  };
}

/** The exams and the voucher last days in the window. */
export async function collectCertPlans({ store, from, to }) {
  // All at once: a later read of what was taken over would miss an exam moved in between, here and there.
  const [exams, vouchers, taken] = await Promise.all([
    listPlansInWindow(store, 'exams', { from, to }),
    listPlansInWindow(store, 'vouchers', { from, to }),
    takenOverPlans(store),
  ]);
  return [...exams.filter(({ id }) => !taken.has(id)).map(examItem), ...vouchers.filter(({ id }) => !taken.has(id)).map(voucherItem)]
    .filter((entry) => entry && inWindow(entry.when, from, to))
    .map((entry) => entry.item);
}
