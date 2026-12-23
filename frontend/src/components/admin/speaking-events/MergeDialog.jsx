/**
 * Two entries for one event, side by side: choose which side to keep for each
 * detail, then Merge. What a detail holds and which side is chosen first are
 * decided in eventMerge.js; the save is useEventMerge.js.
 */
import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { TALK } from './eventDuplicates';
import { firstPicks, lostLastDay, mergeRows } from './eventMerge';

export const sourceLabel = (entry) =>
  entry.source === TALK ? 'Added by you' : 'From Community Days';

/** The label of one side: "first" and "second" when both come from the same place. */
export const sideLabel = (pair, side) => {
  const label = sourceLabel(pair[side]);
  return pair.a.source === pair.b.source ? `${side === 'a' ? 'First' : 'Second'}: ${label}` : label;
};

const VALUE = 'mb-0 whitespace-pre-wrap break-words text-sm';

function Choice({ row, side, label, picked, onPick, children }) {
  return (
    <label
      className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-md border p-2 ${
        picked ? 'border-foreground bg-muted' : 'border-border hover:bg-muted/30'
      }`}
    >
      <input
        type="radio"
        name={`merge-${row.id}`}
        value={side}
        checked={picked}
        onChange={onPick}
        className="mt-1 shrink-0"
      />
      <span className="min-w-0">
        <span className="block text-xs text-muted-foreground">{label}</span>
        {children}
      </span>
    </label>
  );
}

function MergeRow({ row, pair, pick, setPick }) {
  // Nothing to choose: both say the same, or only one side has a value that can be kept.
  if (row.same || row.options.length === 1) {
    return (
      <div className="space-y-1">
        <p className="mb-0 text-xs font-semibold">{row.label}</p>
        <p className={VALUE}>
          {row.shown[row.options[0]]}{' '}
          <span className="text-xs text-muted-foreground">
            ({row.same ? 'the same in both' : 'only one has it'})
          </span>
        </p>
      </div>
    );
  }
  return (
    <fieldset className="min-w-0 space-y-1">
      <legend className="text-xs font-semibold">{row.label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {['a', 'b'].map((side) => (
          <Choice
            key={side}
            row={row}
            side={side}
            label={sideLabel(pair, side)}
            picked={pick === side}
            onPick={() => setPick(side)}
          >
            <span className={`block ${VALUE}`}>
              {row.shown[side] || <span className="text-muted-foreground">Empty</span>}
            </span>
          </Choice>
        ))}
      </div>
      {row.options.includes('both') && (
        <Choice
          row={row}
          side="both"
          label="Keep both"
          picked={pick === 'both'}
          onPick={() => setPick('both')}
        />
      )}
    </fieldset>
  );
}

/** What happens to the entries, said before the button that does it. */
function outcome({ a, b }) {
  if (b.source === TALK) {
    return 'Choose what to keep for each detail. The first entry is updated and the second one is deleted, which cannot be undone. Links to the second one from other pages, such as a piece in the Pipeline, are not moved.';
  }
  if (a.source === TALK) {
    return 'Choose what to keep for each detail. Your entry is updated and remembers the Community Days event, which is then not listed a second time.';
  }
  return 'Choose what to keep for each detail. The result is a new entry of your own that remembers both Community Days events, which are then not listed again.';
}

export default function MergeDialog({ pair, busy, error, onMerge, onClose }) {
  const rows = useMemo(() => mergeRows(pair), [pair]);
  const lostDay = lostLastDay(pair);
  const [picks, setPicks] = useState(() => firstPicks(rows));
  const hold = (event) => {
    if (busy) event.preventDefault();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-3xl"
        aria-busy={busy || undefined}
        onEscapeKeyDown={hold}
        onPointerDownOutside={hold}
        onInteractOutside={hold}
      >
        <DialogHeader className="min-w-0">
          <DialogTitle>Merge two entries</DialogTitle>
          <DialogDescription>{outcome(pair)}</DialogDescription>
        </DialogHeader>
        {lostDay && (
          <p className="mb-0 text-sm text-warn">
            The second entry’s last day ({lostDay}) cannot be moved to the first and will be lost.
          </p>
        )}
        <div className="min-w-0 space-y-4">
          {rows.map((row) => (
            <MergeRow
              key={row.id}
              row={row}
              pair={pair}
              pick={picks[row.id]}
              setPick={(side) => setPicks((current) => ({ ...current, [row.id]: side }))}
            />
          ))}
        </div>
        {error && (
          <p role="alert" className="mb-0 text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => onMerge(rows, picks)} disabled={busy}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Merge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
