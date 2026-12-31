/**
 * The booked exams and the vouchers that are still only on the old list on
 * Certifications (#2436), above the Queue. **Move it here** brings one over
 * with everything it has, into the record picked or a new one.
 *
 * Nothing on the old list changes: its copy stays there, and the Calendar
 * shows the date once. The box is gone when there is nothing left to move. A
 * server from before vouchers could be moved lists the exams only.
 */
import React, { useId, useState } from 'react';
import { CalendarCheck2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AdminLink from '@/components/admin/shared/AdminLink';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { tabHref } from '@/components/admin/certifications/tabs';
import { getJSON, postJSON } from '@/lib/api';
import { examHours } from './examDetails';
import { EXAMS_TO_MOVE_ROUTE } from './trackerModel';

const NONE = Object.freeze([]);
const READ_FAILED = 'The old list could not be read.';

const examLines = (exam) => [
  [exam.date, examHours(exam) || 'The whole day', exam.place].filter(Boolean).join(' · '),
  exam.hasVoucher && 'It was booked with a voucher. Move this first, then the voucher.',
];
const voucherLines = ({ used, expiresOn, covers }) => [
  [used ? 'Voucher, used' : 'Voucher', expiresOn && `last day ${expiresOn}`, covers]
    .filter(Boolean)
    .join(' · '),
];

const load = async () => {
  const { items = NONE, vouchers = NONE } = (await getJSON(EXAMS_TO_MOVE_ROUTE)) || {};
  return [
    ...items.map((exam) => ({ ...exam, lines: examLines(exam) })),
    ...vouchers.map((voucher) => ({
      ...voucher,
      name: voucher.name || 'A voucher',
      lines: voucherLines(voucher),
    })),
  ];
};
const describeError = (error) => error?.message || READ_FAILED;

const recordWords = ({ name, examDate }) => (examDate ? `${name}, exam ${examDate}` : name);

/** Said before a move that leaves something behind: which boxes, never what is in them. */
function LeftOut({ boxes }) {
  return (
    <p className="m-0 text-sm text-warn">
      Not copied, because it looks like a voucher code: {boxes.join(', ')}.{' '}
      <AdminLink to={tabHref('renewals')}>Look at it on Renewals</AdminLink> first, and keep the
      code somewhere safe. Once moved, it no longer shows there.
    </p>
  );
}

/** One exam or voucher: what it is, where it goes, and the button. */
function OneToMove({ plan, busy, onMove }) {
  const id = useId();
  const [recordId, setRecordId] = useState(plan.suggestedId || '');
  const record = plan.records.find((one) => one.id === recordId);
  const send = () => onMove(plan, record ? { recordId: record.id, etag: record.etag } : {});
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <p className="m-0 text-sm">
        <span className="font-medium text-foreground">{plan.name}</span>
        {plan.lines.filter(Boolean).map((line) => (
          <span key={line} className="block text-muted-foreground">
            {line}
          </span>
        ))}
      </p>
      {plan.leftOut?.length > 0 && <LeftOut boxes={plan.leftOut} />}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 space-y-1">
          <label htmlFor={`${id}-to`} className="text-sm font-medium">
            Move it to
          </label>
          <select
            id={`${id}-to`}
            value={record ? recordId : ''}
            onChange={(e) => setRecordId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
          >
            <option value="">A new record</option>
            {plan.records.map((one) => (
              <option key={one.id} value={one.id}>
                {recordWords(one)}
              </option>
            ))}
          </select>
        </div>
        <Button size="sm" onClick={send} disabled={busy}>
          Move it here<span className="sr-only">: {plan.name}</span>
        </Button>
      </div>
    </li>
  );
}

/**
 * @param {object} props
 * @param {() => void} props.onMoved reloads the tracker's list
 * @param {(id: string) => void} props.onOpen opens a record
 */
export default function ExamsToMove({ onMoved, onOpen }) {
  const { data, loaded, error, refresh } = useGuardedLoad(load, { empty: NONE, describeError });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const move = async (plan, target) => {
    setBusy(true);
    setProblem('');
    try {
      const { item } = await postJSON(EXAMS_TO_MOVE_ROUTE, { planId: plan.id, ...target });
      onMoved();
      onOpen(item.id);
    } catch (e) {
      setProblem(e?.message || 'It could not be moved.');
    }
    // Read again either way: a refusal means what is on screen is out of date.
    await refresh();
    setBusy(false);
  };

  const said = problem || error;
  if (!said && (!loaded || data.length === 0)) return null;
  return (
    <section
      aria-label="Still on the old list"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h2 className="type-card-title m-0 flex items-center gap-2 text-foreground">
        <CalendarCheck2 className="h-4 w-4" aria-hidden="true" /> Still on the old list
      </h2>
      {said && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {said}
        </p>
      )}
      {data.length > 0 && (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            These exams and vouchers were saved on Certifications before this page. Move each one
            here with everything it has. The old copy is kept, and your Calendar shows each date
            once.
          </p>
          <ul className="m-0 list-none space-y-2 p-0">
            {data.map((plan) => (
              // A new suggestion, once the exam it pays for has moved, starts the choice again.
              <OneToMove
                key={`${plan.id}:${plan.suggestedId || ''}`}
                plan={plan}
                busy={busy}
                onMove={move}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
