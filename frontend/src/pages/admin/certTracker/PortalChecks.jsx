/**
 * The Portal checks tab (#2436, design section 2): every live voucher that
 * only shows in a vendor's portal, oldest check first, so a grant with no
 * expiry never sinks out of sight. **Checked today** records today and moves
 * the next check on by 14 days, or to the day the owner picks.
 */
import React, { useId, useState } from 'react';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  PORTAL_CHECK_STEP_DAYS,
  addDays,
  TONE_CLASSES,
  daysWords,
  portalCheckRows,
  sourceLine,
} from './trackerModel';

function CheckRow({ row, onChecked, onOpen, busy, today }) {
  const id = useId();
  const [nextCheck, setNextCheck] = useState('');
  const [pressing, setPressing] = useState(false);
  const { voucher } = row;
  const press = async () => {
    setPressing(true);
    try {
      const answer = await onChecked(row.recordId, voucher.id, nextCheck || null);
      if (answer) setNextCheck('');
    } finally {
      setPressing(false);
    }
  };
  return (
    <li
      className={`space-y-2 rounded-lg border px-3 py-2 text-sm ${
        row.due ? TONE_CLASSES.warning : TONE_CLASSES.calm
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <button
            type="button"
            className="font-medium underline"
            onClick={() => onOpen(row.recordId, voucher.id)}
          >
            {row.recordName}
          </button>
          {voucher.label ? ` · ${voucher.label}` : ''}
          <span className="block">
            {row.due ? 'Check due' : 'Next check'} {voucher.portalCheckDate} (
            {daysWords(row.daysLeft)})
            {voucher.portalCheckedAt ? ` · last checked ${voucher.portalCheckedAt}` : ''}
          </span>
          <span className="block text-muted-foreground">{sourceLine(voucher.source)}</span>
        </div>
        {voucher.source?.portalUrl && (
          <a
            href={voucher.source.portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline"
          >
            Open the portal <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-next`} className="text-xs font-medium">
            Next check (leave empty for {PORTAL_CHECK_STEP_DAYS} days from today)
          </label>
          <Input
            id={`${id}-next`}
            type="date"
            min={today ? addDays(today, 1) : undefined}
            value={nextCheck}
            onChange={(e) => setNextCheck(e.target.value)}
            className="w-44"
          />
        </div>
        <Button
          type="button"
          size="sm"
          onClick={press}
          disabled={busy || pressing}
          className="gap-1"
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {pressing ? 'Saving…' : 'Checked today'}
        </Button>
      </div>
    </li>
  );
}

export default function PortalChecks({ items, today, onChecked, onOpen, busy }) {
  const rows = today ? portalCheckRows(items, today) : [];
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No live voucher needs a portal check. A voucher with no book-by day and no expiry gets a
        check day here.
      </p>
    );
  }
  return (
    <ul className="space-y-2" aria-label="Portal checks">
      {rows.map((row) => (
        <CheckRow
          key={`${row.recordId}:${row.voucher.id}`}
          row={row}
          onChecked={onChecked}
          onOpen={onOpen}
          busy={busy}
          today={today}
        />
      ))}
    </ul>
  );
}
