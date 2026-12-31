/**
 * The exam dates and vouchers that were saved here before the Cert tracker
 * (#2436) and are not in it yet: read only, for the owner, with the way to
 * the tracker, where each is moved. One that was moved is not listed, and
 * with nothing left there is no box.
 *
 * A server from before vouchers could be moved sends no `trackerId` with
 * them, so every voucher still shows here and nothing is hidden too early.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import AdminLink from '@/components/admin/shared/AdminLink';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { getJSON } from '@/lib/api';
import { trackerHref } from '@/lib/itemLinks';
import { hoursWords } from '@/lib/wallTime';
import { longDay } from './renewalsModel';

const EMPTY = Object.freeze({ exams: [], vouchers: [] });
const load = async () => {
  const { exams = [], vouchers = [] } = (await getJSON('cms/cert-plans')) || {};
  return { exams, vouchers };
};
const describeError = (error) => error?.message || 'The server did not answer.';

const HOW_IT_WENT = { passed: 'Passed', missed: 'Not passed', cancelled: 'Canceled' };
const left = (items) => items.filter(({ trackerId }) => !trackerId);

const examFacts = (exam) => [
  ['Exam', longDay(exam.date)],
  ['Time', hoursWords(exam)],
  ['Where', exam.place],
  ['How it went', HOW_IT_WENT[exam.status]],
  ['Notes', exam.notes],
];
const voucherFacts = (voucher) => [
  ['Voucher', voucher.used ? 'Used' : 'Not used'],
  ['Last day', longDay(voucher.expiresOn)],
  ['What it pays for', voucher.covers],
  ['Where its code is', voucher.codeAt],
  ['Notes', voucher.notes],
];

function OldPlan({ name, facts }) {
  return (
    <li className="rounded-lg border border-border p-3">
      <p className="m-0 break-words font-medium">{name}</p>
      <dl className="m-0 mt-1 text-sm">
        {facts
          .filter(([, value]) => value)
          .map(([what, value]) => (
            <div key={what} className="flex flex-wrap gap-x-2">
              <dt className="text-muted-foreground">{what}:</dt>
              <dd className="m-0 min-w-0 whitespace-pre-line break-words">{value}</dd>
            </div>
          ))}
      </dl>
    </li>
  );
}

export default function OldPlans() {
  const role = useAdminRole();
  const owner = role === null || satisfiesRole(role, 'super_admin');
  const { data, error } = useGuardedLoad(load, { enabled: owner, empty: EMPTY, describeError });
  const exams = left(data.exams);
  const vouchers = left(data.vouchers);
  if (!owner || (!error && exams.length + vouchers.length === 0)) return null;
  const waits = vouchers.some((voucher) => !('trackerId' in voucher));
  return (
    <section
      aria-label="Not in the Cert tracker yet"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h2 className="type-card-title m-0">Not in the Cert tracker yet</h2>
      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          Your older exam dates and vouchers could not be read: {error}
        </p>
      ) : (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            You saved these before the Cert tracker, and they can only be read here now. Move a
            booked exam or a voucher from the tracker’s Queue. An exam that is over stays here.
            {waits && ' Vouchers can be moved after the next server deploy.'}
          </p>
          <ul className="m-0 list-none space-y-2 p-0">
            {exams.map((exam) => (
              <OldPlan key={exam.id} name={exam.name} facts={examFacts(exam)} />
            ))}
            {vouchers.map((voucher) => (
              <OldPlan key={voucher.id} name={voucher.name} facts={voucherFacts(voucher)} />
            ))}
          </ul>
        </>
      )}
      <Button asChild size="sm">
        <AdminLink to={trackerHref(null)}>Open the Cert tracker</AdminLink>
      </Button>
    </section>
  );
}
