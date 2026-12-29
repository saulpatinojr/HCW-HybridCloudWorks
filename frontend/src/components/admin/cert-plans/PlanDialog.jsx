/**
 * The form for one exam date or one voucher, in the shared dialog. Opened
 * from the Dates tab of Certifications and from Add a date on the Calendar.
 *
 * A voucher's code is never saved here (docs/architecture/cert-tracker.md,
 * decision 3): the form takes where it is kept, and the server refuses text
 * that looks like a code.
 */
import React, { useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import AdminField from '@/components/admin/shared/AdminField';
import TimeFields from '@/components/admin/shared/TimeFields';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { useToast } from '@/components/ui/use-toast';
import { EXAM_STATUS_CHOICES, longDay, planFields, planForm, planProblem } from './planModel';
import { deletePlan, savePlan } from './usePlans';

const WORDS = Object.freeze({
  exams: {
    add: 'Add an exam date',
    edit: 'Change the exam',
    about: 'Your Calendar holds the time. Visitors never see it.',
    remove: 'Delete this exam date?',
  },
  vouchers: {
    add: 'Add a voucher',
    edit: 'Change the voucher',
    about: 'Your Calendar reminds you of its last day. Visitors never see it.',
    remove: 'Delete this voucher?',
  },
});

const FIELD = Object.freeze({
  className: 'min-w-0 space-y-2',
  plainLabel: true,
  labelClassName: 'font-semibold',
});

function Box({ id, label, hint, value, onChange, type = 'text', placeholder, ...rest }) {
  return (
    <AdminField {...FIELD} id={id} label={label} hint={hint}>
      <input
        id={id}
        type={type}
        className="site-field"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        {...rest}
      />
    </AdminField>
  );
}

function Pick({ id, label, hint, value, onChange, none, options }) {
  return (
    <AdminField {...FIELD} id={id} label={label} hint={hint}>
      <select
        id={id}
        className="site-field"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {none && <option value="">{none}</option>}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

const named = (certs) => certs.map(({ id, name }) => ({ id, label: name }));

function ExamFields({ form, set, certs, vouchers, stored }) {
  const pickCert = (id) => {
    const cert = certs.find((one) => one.id === id);
    set({ certificationId: id, ...(cert ? { name: cert.name } : {}) });
  };
  const usable = vouchers.filter((voucher) => !voucher.used || voucher.id === form.voucherId);
  return (
    <>
      <Pick
        id="plan-cert"
        label="Which certification"
        value={form.certificationId}
        onChange={pickCert}
        none="One I don’t hold yet"
        options={named(certs)}
      />
      <Box id="plan-name" label="Exam" value={form.name} onChange={(name) => set({ name })} />
      <Box
        id="plan-date"
        label="Date"
        type="date"
        value={form.date}
        onChange={(date) => set({ date })}
      />
      <TimeFields
        idPrefix="plan"
        value={form}
        onChange={(key, value) => set({ [key]: value })}
        labelClassName={FIELD.labelClassName}
      />
      <Box
        id="plan-place"
        label="Where"
        placeholder="Online, or the test center"
        value={form.place}
        onChange={(place) => set({ place })}
      />
      <Pick
        id="plan-voucher"
        label="Paid with"
        value={form.voucherId}
        onChange={(voucherId) => set({ voucherId })}
        none="No voucher"
        options={usable.map((voucher) => ({
          id: voucher.id,
          label: `${voucher.name}, good until ${longDay(voucher.expiresOn)}`,
        }))}
      />
      {stored && (
        <Pick
          id="plan-status"
          label="How it went"
          value={form.status}
          onChange={(status) => set({ status })}
          options={EXAM_STATUS_CHOICES}
        />
      )}
    </>
  );
}

function VoucherFields({ form, set, certs, stored }) {
  return (
    <>
      <Box
        id="plan-name"
        label="Voucher"
        placeholder="Conference voucher"
        value={form.name}
        onChange={(name) => set({ name })}
      />
      <Box
        id="plan-date"
        label="Last day it’s good"
        type="date"
        value={form.expiresOn}
        onChange={(expiresOn) => set({ expiresOn })}
      />
      <Box
        id="plan-covers"
        label="What it pays for"
        placeholder="The full price, or half off"
        value={form.covers}
        onChange={(covers) => set({ covers })}
      />
      <Pick
        id="plan-cert"
        label="Which certification"
        value={form.certificationId}
        onChange={(certificationId) => set({ certificationId })}
        none="Any, or not decided"
        options={named(certs)}
      />
      <Box
        id="plan-code-at"
        label="Where its code is"
        placeholder="Work mail, the Vouchers folder"
        hint="Write where to find it. The code itself stays there."
        value={form.codeAt}
        onChange={(codeAt) => set({ codeAt })}
      />
      {stored && (
        <label className="flex items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={form.used}
            onChange={(event) => set({ used: event.target.checked })}
          />
          I’ve used it
        </label>
      )}
    </>
  );
}

/**
 * @param {object} props
 * @param {'exams'|'vouchers'} props.type
 * @param {object|null} [props.record] the stored one being changed; none for a new one
 * @param {object} [props.start] what a new one is known to be about: `{ certificationId, name }`
 * @param {{ id: string, name: string }[]} [props.certs]
 * @param {object[]} [props.vouchers]
 * @param {React.ReactNode} [props.above] drawn over the form (the Calendar's choice of kind)
 * @param {() => void} props.onClose
 * @param {(item: object|null) => void} props.onSaved told after a save, or a delete with null
 */
export default function PlanDialog({
  type,
  record = null,
  start,
  certs = [],
  vouchers = [],
  above = null,
  onClose,
  onSaved,
}) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => planForm(type, record, start));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const words = WORDS[type];
  const set = (part) => setForm((current) => ({ ...current, ...part }));

  const run = async (work, title) => {
    setBusy(true);
    setProblem('');
    try {
      const item = await work();
      toast({ title });
      onSaved(item);
    } catch (error) {
      setProblem(error.message);
      setBusy(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    const found = planProblem(type, form);
    if (found) {
      setProblem(found);
      return;
    }
    run(async () => {
      const res = await savePlan(type, record, planFields(type, form));
      return res?.item ?? null;
    }, 'Saved');
  };

  const Fields = type === 'exams' ? ExamFields : VoucherFields;
  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{record ? words.edit : words.add}</DialogTitle>
            <DialogDescription>{words.about}</DialogDescription>
          </DialogHeader>
          {above}
          <form onSubmit={submit} noValidate className="space-y-4">
            <Fields form={form} set={set} certs={certs} vouchers={vouchers} stored={record} />
            {problem && (
              <p role="alert" className="m-0 text-sm text-bad">
                {problem}
              </p>
            )}
            <DialogFooter className="gap-2">
              {record && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive sm:mr-auto"
                  disabled={busy}
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Delete
                </Button>
              )}
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmModal
        open={removing}
        title={words.remove}
        description={`“${record?.name}” is removed from here and from your Calendar. This cannot be undone.`}
        confirmLabel="Delete"
        onCancel={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          run(async () => {
            await deletePlan(type, record);
            return null;
          }, 'Deleted');
        }}
      />
    </>
  );
}
