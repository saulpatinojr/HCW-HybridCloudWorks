/**
 * The exam's hours, time zone and place on the Cert tracker's form, and
 * whether it also goes to the owner's Outlook calendar (#2436). The day is the
 * form's own Exam day box, just above.
 */
import React, { useId } from 'react';
import AdminField from '@/components/admin/shared/AdminField';
import TimeFields from '@/components/admin/shared/TimeFields';
import { Input } from '@/components/ui/input';
import { LIMITS } from './trackerModel';

export const EXAM_SERVER_WAITS =
  'The exam’s hours, time zone and place start working after the next server deploy. Everything else here works now.';

/**
 * @param {object} props
 * @param {object} props.exam the form's exam (examDetails.js)
 * @param {(exam: object) => void} props.onChange
 * @param {boolean} props.keepsExam whether the server keeps these yet
 */
export default function ExamFields({ exam, onChange, keepsExam }) {
  const id = useId();
  const set = (patch) => onChange({ ...exam, ...patch });
  if (!keepsExam) return <p className="text-sm text-muted-foreground">{EXAM_SERVER_WAITS}</p>;
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">The exam’s hours and place</legend>
      <TimeFields
        idPrefix={`${id}-exam`}
        value={exam}
        onChange={(key, value) => set({ [key]: value })}
        hint="As the test center gives it. Leave it empty to hold the whole day."
      />
      <AdminField
        id={`${id}-place`}
        label="Where"
        hint="Online, or the test center and its address."
        className="space-y-1"
      >
        <Input
          id={`${id}-place`}
          value={exam.place}
          maxLength={LIMITS.place}
          onChange={(e) => set({ place: e.target.value })}
        />
      </AdminField>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={exam.onOutlook}
          onChange={(e) => set({ onOutlook: e.target.checked })}
        />
        <span>
          Also send the exam to my Outlook calendar. If you invite your work address to exams, it is
          invited to this one too.
        </span>
      </label>
    </fieldset>
  );
}
