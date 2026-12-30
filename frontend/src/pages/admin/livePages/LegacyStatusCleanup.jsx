/**
 * Live pages: the button that cleans an old status label off published pieces.
 *
 * Content records carry two ways of saying where a piece is: the newer status
 * the site goes by, and an older `Status` field. A piece that went live long
 * ago can still say `Status: 'Draft'` while it is on the site. Nothing reads
 * it to decide what is public, but it is wrong, and the server has a route
 * that removes it (functions/src/lib/content-workflow/legacy-status.js).
 *
 * Pressing the button opens a dialog and runs the route's dry run, which
 * lists the pieces and changes nothing. "Remove the labels" then applies it.
 * The server asks for the publisher role and says so when it refuses. The
 * dialog cannot be closed while a request is out, so its answer is always
 * shown. Until the server is deployed with the route, the dialog says that
 * and nothing is changed.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import RoleGate from '@/components/admin/RoleGate';
import InfoCard from '@/components/admin/shared/InfoCard';
import { toneClasses } from '@/lib/status';
import { alreadyCleanText, appliedText, cleanupRows, foundText } from './legacyStatusCleanupModel';
import { useLegacyStatusCleanup } from './useLegacyStatusCleanup';

const WORKING_TEXT = {
  checking: 'Checking… This box stays open until the answer is back.',
  applying: 'Removing the labels… This box stays open until it has finished.',
};

/**
 * One piece: its title, its type, and the old label (or what happened to it).
 *
 * The title wraps onto more lines and is never cut: the owner reads the
 * titles to decide. `min-w-0` lets the title take the width that is left and
 * no more; without it the longest title set the width of the whole list, and
 * the list ran out of the box. The label keeps its own column on the right,
 * level with the title's first line.
 */
function CleanupRow({ row }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1 break-words" data-testid="cleanup-row-title">
        {row.title}
        {row.type && <span className="ml-2 text-sm text-muted-foreground">{row.type}</span>}
      </span>
      <span
        className="max-w-[40%] shrink-0 truncate pt-0.5 text-right text-sm text-muted-foreground"
        title={row.legacyStatus}
      >
        {row.outcome ? `${row.legacyStatus}: ${row.outcome}` : row.legacyStatus}
      </span>
    </li>
  );
}

/** The one line that says where things stand: working, or what the server answered. */
function statusLine({ phase, answer, working }) {
  if (working) return WORKING_TEXT[phase];
  if (!answer) return '';
  return phase === 'applied' ? appliedText(answer) : foundText(answer);
}

/** The detail under the status line once the server has answered. */
function CleanupAnswer({ phase, answer }) {
  const rows = cleanupRows(answer);
  return (
    <div className="min-w-0 space-y-2 text-sm">
      {phase === 'checked' && (
        <p className="mb-0 text-sm text-muted-foreground">{alreadyCleanText(answer)}</p>
      )}
      {answer?.capReached && (
        <p className={`mb-0 rounded-md border px-3 py-2 text-sm ${toneClasses('warn').box}`}>
          More pieces may be left than one run takes. Run the check again afterwards for the rest.
        </p>
      )}
      {rows.length > 0 && (
        <ul
          aria-label="Pieces with an old status label"
          className="m-0 max-h-64 min-w-0 list-none divide-y divide-border overflow-y-auto rounded-md border px-3"
        >
          {rows.map((row) => (
            <CleanupRow key={row.key} row={row} />
          ))}
        </ul>
      )}
    </div>
  );
}

export default function LegacyStatusCleanup() {
  const [open, setOpen] = useState(false);
  const { phase, answer, error, working, check, apply, reset } = useLegacyStatusCleanup();

  const openDialog = () => {
    setOpen(true);
    check();
  };
  // While a request is out the dialog stays open: its answer is what the owner came for.
  const onOpenChange = (next) => {
    if (next || working) return;
    setOpen(false);
    reset();
  };
  const found = Number(answer?.found) || 0;

  return (
    <div className="mt-3 flex items-center gap-2">
      {/* Off, with the reason on show, below the publisher role: the server would refuse it. */}
      <RoleGate minRole="publisher" reason="Cleaning old status labels needs the publisher role.">
        <Button type="button" variant="outline" size="sm" onClick={openDialog}>
          Clean old status labels
        </Button>
      </RoleGate>
      <InfoCard label="About old status labels">
        Some pieces that went live long ago still carry an old “Draft” label in a field the site no
        longer goes by. This lists them first, changes nothing until you confirm, then removes only
        that label. It needs the publisher role.
      </InfoCard>
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* Wider than the usual box on a desktop, so most titles fit on one line. */}
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Clean old status labels</DialogTitle>
            <DialogDescription>
              Removes a leftover old label from pieces that are already on the site. Nothing else
              about a piece changes.
            </DialogDescription>
          </DialogHeader>
          {/* Always in the box, so a screen reader reads each change of its text. */}
          <p className="mb-0 text-sm" role="status">
            {statusLine({ phase, answer, working })}
          </p>
          {error && (
            <p role="alert" className={`mb-0 text-sm ${toneClasses('bad').text}`}>
              {error}
            </p>
          )}
          {!working && answer && <CleanupAnswer phase={phase} answer={answer} />}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={working} onClick={check}>
              Check again
            </Button>
            {phase === 'checked' && found > 0 && (
              <Button type="button" disabled={working} onClick={apply}>
                Remove the labels
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
