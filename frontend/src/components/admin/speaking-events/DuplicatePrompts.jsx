/**
 * "Are these the same event?" (owner request 2026-12-23): one question for
 * each pair eventDuplicates.js finds. Merge opens the two side by side
 * (MergeDialog); Don't merge asks which one to delete, or to keep both, and
 * a pair kept apart is not asked about again.
 *
 * A directory event cannot be deleted from here (the site only reads that
 * directory), so its button takes it off this page's list instead.
 */
import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import MergeDialog, { sideLabel } from './MergeDialog';
import { TALK } from './eventDuplicates';
import { formatRange } from './applyModel';
import { Dismissible } from './TabParts';

/** How many questions are shown at once; the rest follow as these are answered. */
export const ASKED_AT_ONCE = 5;

const small = {
  size: 'sm',
  variant: 'outline',
  className: 'h-auto min-h-7 whitespace-normal text-xs',
};

function Side({ pair, side }) {
  const entry = pair[side];
  return (
    <li className="break-words">
      <span className="font-medium">{entry.title}</span>{' '}
      <span className="text-xs text-muted-foreground">
        {sideLabel(pair, side)} · {entry.range ? formatRange(entry.range) : 'no date'}
      </span>
    </li>
  );
}

function Prompt({ pair, disabled, onMerge, onDrop, onKeepBoth }) {
  const [declined, setDeclined] = useState(false);
  return (
    <li
      className="space-y-2 rounded-xl border border-warn-border bg-warn-soft p-4 text-sm"
      data-pair={pair.key}
    >
      <p className="mb-0 flex items-center gap-1.5 font-semibold">
        <Copy className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
        {declined ? 'Delete one of them?' : 'Are these the same event?'}
      </p>
      <ul className="space-y-0.5">
        <Side pair={pair} side="a" />
        <Side pair={pair} side="b" />
      </ul>
      <div className="flex flex-wrap gap-2">
        {declined ? (
          <>
            {['a', 'b'].map((side) => (
              <Button {...small} key={side} disabled={disabled} onClick={() => onDrop(pair[side])}>
                {pair[side].source === TALK ? 'Delete' : 'Stop listing'} “{pair[side].title}” (
                {sideLabel(pair, side)})
              </Button>
            ))}
            <Button {...small} disabled={disabled} onClick={onKeepBoth}>
              Keep both
            </Button>
            <Button {...small} variant="ghost" onClick={() => setDeclined(false)}>
              Back
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" className="h-7 text-xs" disabled={disabled} onClick={onMerge}>
              Merge
            </Button>
            <Button {...small} disabled={disabled} onClick={() => setDeclined(true)}>
              Don’t merge
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/**
 * @param {object} props
 * @param {object[]} props.pairs from duplicatePairs
 * @param {object} props.merge useEventMerge
 * @param {object} props.editor the hub's talk editor: its delete asks first
 * @param {(event: object) => void} [props.onNotGoing] marks a directory event Not going,
 *   for a pair with no entry of the owner's to remember it on
 */
export default function DuplicatePrompts({ pairs, merge, editor, onNotGoing }) {
  // The pair being merged, by key, so the dialog always shows it as last read
  // and closes by itself once the pair is gone.
  const [openKey, setOpenKey] = useState(null);
  const open = pairs.find((pair) => pair.key === openKey) ?? null;
  const disabled = merge.busy || editor.isOpen;

  const drop = (pair, entry) => {
    if (entry.source === TALK) editor.requestRemove(entry.id);
    else if (pair.a.source === TALK) merge.hideDirectory(pair);
    else onNotGoing?.(entry.event);
  };
  const confirmMerge = async (rows, picks) => {
    if (await merge.merge(open, rows, picks)) setOpenKey(null);
  };
  return (
    <>
      {merge.error && !open && (
        <Dismissible onDismiss={merge.clearError}>{merge.error}</Dismissible>
      )}
      {merge.notice && (
        <Dismissible tone="ok" onDismiss={merge.clearNotice}>
          {merge.notice}
        </Dismissible>
      )}
      {pairs.length > 0 && (
        <section aria-label="Possible duplicates" className="space-y-2">
          <ul className="space-y-2">
            {pairs.slice(0, ASKED_AT_ONCE).map((pair) => (
              <Prompt
                key={pair.key}
                pair={pair}
                disabled={disabled}
                onMerge={() => {
                  merge.clearError();
                  setOpenKey(pair.key);
                }}
                onDrop={(entry) => drop(pair, entry)}
                onKeepBoth={() => merge.keepBoth(pair)}
              />
            ))}
          </ul>
          {pairs.length > ASKED_AT_ONCE && (
            <p className="mb-0 text-xs text-muted-foreground">
              {pairs.length - ASKED_AT_ONCE} more to answer after these.
            </p>
          )}
          {editor.isOpen && (
            <p className="mb-0 text-xs text-muted-foreground">
              Close the open form to answer these.
            </p>
          )}
        </section>
      )}
      {open && (
        <MergeDialog
          pair={open}
          busy={merge.busy}
          error={merge.error}
          onMerge={confirmMerge}
          onClose={() => {
            merge.clearError();
            setOpenKey(null);
          }}
        />
      )}
    </>
  );
}
