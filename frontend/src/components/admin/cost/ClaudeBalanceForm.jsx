/**
 * The owner types the balance the Claude billing page shows and the day it was
 * read. Saved through `cms/cost/settings` with this one setting and nothing
 * else, so the alert settings another tab holds are not touched. Nothing is
 * sent until the amount or the day differs from what is saved. A new amount
 * moves the day to today unless the owner picked one: spending is counted from
 * that day, and an old one would take what was already paid for off the new
 * balance.
 *
 * A server from before this setting refuses the key by name; that is said as
 * "the server needs its update", with what was typed left in the boxes.
 */
import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import AdminField from '@/components/admin/shared/AdminField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { saveClaudeBalance } from '@/lib/cost';
import { SectionCard } from './costShared';

export const SERVER_UPDATE_NEEDED =
  'The site’s server does not know this setting yet. Update the server, then save again. Nothing was changed.';

/** Whether a refusal is an older server saying it does not know the setting. */
export const isUnknownSetting = (error) =>
  error?.status === 400 && /unknown setting/i.test(error?.message ?? '');

export default function ClaudeBalanceForm({ credit, today, onSaved, save = saveClaudeBalance }) {
  const typed = Number.isFinite(credit?.balanceUsd);
  const savedAmount = typed ? String(credit.balanceUsd) : '';
  const [amount, setAmount] = useState(savedAmount);
  const [pickedDate, setPickedDate] = useState(null);
  const [state, setState] = useState({ phase: 'idle' });
  const saving = state.phase === 'saving';

  const amountText = amount.trim();
  const sameAmount = typed && amountText !== '' && Number(amountText) === credit.balanceUsd;
  const date = pickedDate ?? (sameAmount ? credit.balanceDate : today);
  const changed = !sameAmount || date !== credit.balanceDate;
  const ready = changed && amountText !== '' && Boolean(date);

  const edit = (set) => (event) => {
    set(event.target.value);
    setState({ phase: 'idle' });
  };

  const send = async (balance) => {
    setState({ phase: 'saving' });
    try {
      await save(balance);
      if (!balance) setAmount('');
      setPickedDate(balance ? balance.date : null);
      setState({ phase: 'saved' });
      onSaved?.();
    } catch (error) {
      setState({
        phase: 'failed',
        message: isUnknownSetting(error)
          ? SERVER_UPDATE_NEEDED
          : error?.message || 'The save was refused.',
      });
    }
  };

  return (
    <form
      aria-label="Claude balance"
      className="space-y-3 border-t border-border pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send({ amountUsd: Number(amountText), date });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <AdminField
          id="claude-balance-amount"
          label="Balance now (USD)"
          className="space-y-1"
          labelClassName="text-xs text-muted-foreground"
          hint="As the Claude billing page shows it."
        >
          <Input
            id="claude-balance-amount"
            type="number"
            min={0}
            step="0.01"
            value={amount}
            disabled={saving}
            onChange={edit(setAmount)}
          />
        </AdminField>
        <AdminField
          id="claude-balance-date"
          label="Read on"
          className="space-y-1"
          labelClassName="text-xs text-muted-foreground"
          hint="The day you looked. Spending is counted from then."
        >
          <Input
            id="claude-balance-date"
            type="date"
            max={today || undefined}
            value={date}
            disabled={saving}
            onChange={edit(setPickedDate)}
          />
        </AdminField>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={saving || !ready}>
          {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
          Save balance
        </Button>
        {typed ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => send(null)}
          >
            Clear balance
          </Button>
        ) : null}
        {state.phase === 'saved' ? (
          <span role="status" className="text-xs text-ok">
            Saved.
          </span>
        ) : null}
        {state.phase === 'failed' ? (
          <span role="alert" className="text-xs text-destructive">
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}

/** Shown in place of the Claude card while the server is one that does not send it. */
export function ClaudeBalanceUnavailable() {
  return (
    <SectionCard title="Claude credit" className="h-full">
      <p className="text-xs text-muted-foreground">
        The site’s server needs its next update before it can estimate the Claude credit left and
        list the other AI subscriptions here.
      </p>
    </SectionCard>
  );
}
