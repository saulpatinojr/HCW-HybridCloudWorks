/**
 * **Record a fail** (#2436, T4c): the day, the voucher used and the first day a
 * retake is allowed. The attempt is kept for good; the retake is a new one on
 * the same record.
 */
import React, { useState } from 'react';
import { DayField, ResultDialog, VoucherField } from './ResultFields';
import { failBody, failForm } from './resultModel';
import { useSendResult } from './useSendResult';

export default function FailDialog({ item, today, onSend, onClose, onReload }) {
  const [form, setForm] = useState(() => failForm(item, today));
  const sending = useSendResult(onSend);
  const set = (patch) => setForm((now) => ({ ...now, ...patch }));
  const submit = async () => {
    if (await sending.press(failBody(form, item.etag))) onClose();
  };
  return (
    <ResultDialog
      title={`Record a fail: ${item.name}`}
      about="Keeps this attempt on the record and marks its voucher used. For the retake, edit the record: add its voucher and exam day, and move it back to Scheduled."
      action="Record a fail"
      onSubmit={submit}
      state={sending}
      onClose={onClose}
      onReload={onReload}
    >
      <DayField
        label="Exam day"
        value={form.examDate}
        max={today}
        required
        onChange={(examDate) => set({ examDate })}
      />
      <VoucherField
        vouchers={item.vouchers}
        value={form.voucherId}
        onChange={(voucherId) => set({ voucherId })}
      />
      <DayField
        label="Retake allowed from"
        hint="Leave it empty when you do not know it yet."
        value={form.retakeFrom}
        onChange={(retakeFrom) => set({ retakeFrom })}
      />
    </ResultDialog>
  );
}
