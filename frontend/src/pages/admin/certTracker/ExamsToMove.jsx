/**
 * The booked exams that are still only on the Dates tab of Certifications
 * (#2436), above the Queue. **Move it here** brings one over with its day,
 * hours, time zone, place and notes, into the record picked or a new one.
 *
 * Nothing on the Dates tab changes: its copy stays until the owner deletes it
 * there, and the Calendar shows the exam once. The box is gone when there is
 * nothing left to move.
 */
import React, { useId, useState } from 'react';
import { CalendarCheck2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { getJSON, postJSON } from '@/lib/api';
import { examHours } from './examDetails';
import { EXAMS_TO_MOVE_ROUTE } from './trackerModel';

const NONE = Object.freeze([]);
const READ_FAILED = 'The exams on the Dates tab could not be read.';

const load = async () => (await getJSON(EXAMS_TO_MOVE_ROUTE))?.items ?? NONE;
const describeError = (error) => error?.message || READ_FAILED;

const recordWords = ({ name, examDate }) => (examDate ? `${name}, exam ${examDate}` : name);

/** One exam: what it is, where it goes, and the button. */
function ExamToMove({ exam, busy, onMove }) {
  const id = useId();
  const [recordId, setRecordId] = useState(exam.suggestedId || '');
  const record = exam.records.find((one) => one.id === recordId);
  const send = () => onMove(exam, record ? { recordId: record.id, etag: record.etag } : {});
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <p className="m-0 text-sm">
        <span className="font-medium text-foreground">{exam.name}</span>
        <span className="block text-muted-foreground">
          {[exam.date, examHours(exam) || 'The whole day', exam.place].filter(Boolean).join(' · ')}
        </span>
        {exam.hasVoucher && (
          <span className="block text-muted-foreground">
            The voucher it was booked with stays on the Dates tab.
          </span>
        )}
      </p>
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
            {exam.records.map((one) => (
              <option key={one.id} value={one.id}>
                {recordWords(one)}
              </option>
            ))}
          </select>
        </div>
        <Button size="sm" onClick={send} disabled={busy}>
          Move it here<span className="sr-only">: {exam.name}</span>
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

  const move = async (exam, target) => {
    setBusy(true);
    setProblem('');
    try {
      const { item } = await postJSON(EXAMS_TO_MOVE_ROUTE, { planId: exam.id, ...target });
      onMoved();
      onOpen(item.id);
    } catch (e) {
      setProblem(e?.message || 'The exam could not be moved.');
    }
    // Read again either way: a refusal means what is on screen is out of date.
    await refresh();
    setBusy(false);
  };

  const said = problem || error;
  if (!said && (!loaded || data.length === 0)) return null;
  return (
    <section
      aria-label="Exams still on the Dates tab"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h2 className="type-card-title m-0 flex items-center gap-2 text-foreground">
        <CalendarCheck2 className="h-4 w-4" aria-hidden="true" /> Exams still on the Dates tab
      </h2>
      {said && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {said}
        </p>
      )}
      {data.length > 0 && (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            Move each one here with its day, hours, time zone and place. The copy on the Dates tab
            stays until you delete it there, and your Calendar shows the exam once.
          </p>
          <ul className="m-0 list-none space-y-2 p-0">
            {data.map((exam) => (
              <ExamToMove key={exam.id} exam={exam} busy={busy} onMove={move} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
