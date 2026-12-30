/**
 * The boxes and the frame **Mark as passed** and **Record a fail** share
 * (#2436, T4c): the day the exam was sat, the voucher it used, what went
 * wrong, and the buttons. The dialog cannot be closed while its request is
 * out, so the answer is always seen.
 */
import React, { useId } from 'react';
import AdminField from '@/components/admin/shared/AdminField';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { voucherName } from './resultModel';

export function DayField({ label, hint, value, onChange, max, required = false }) {
  const id = useId();
  return (
    <AdminField id={id} label={label} hint={hint} className="space-y-1">
      <Input
        id={id}
        type="date"
        value={value}
        max={max}
        required={required}
        onChange={(event) => onChange(event.target.value)}
      />
    </AdminField>
  );
}

export function VoucherField({ vouchers, value, onChange }) {
  const id = useId();
  return (
    <AdminField id={id} label="Voucher used" className="space-y-1">
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
      >
        <option value="">None</option>
        {(vouchers || []).map((voucher, index) => (
          <option key={voucher.id} value={voucher.id}>
            {voucherName(voucher, index)}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

/** Why it was refused, with Reload when the record on screen is behind. */
function Refused({ problem, onReload }) {
  if (!problem) return null;
  return (
    <div role="alert" className="space-y-2 text-sm text-destructive">
      <p className="m-0">{problem.text}</p>
      {problem.stale && (
        <Button type="button" size="sm" variant="outline" onClick={onReload}>
          Reload the record
        </Button>
      )}
    </div>
  );
}

/** The dialog's frame. With `onSubmit` it is a form with a send button; without, only Done. */
export function ResultDialog({
  title,
  about,
  action,
  onSubmit,
  state,
  onClose,
  onReload,
  children,
}) {
  const { busy, problem } = state;
  const submit = (event) => {
    event.preventDefault();
    if (!busy) onSubmit();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        {onSubmit ? (
          <form onSubmit={submit} className="space-y-4">
            {children}
            <Refused problem={problem} onReload={onReload} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : action}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-4">
            {children}
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
