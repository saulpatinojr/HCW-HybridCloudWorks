/**
 * Review Queue's Delete Rejected Now button, with the reason beside it when
 * the filter is why it cannot be pressed (#2064).
 *
 * The button deletes every rejected item, by status and not by selection, so
 * it works only while the Rejected filter is on: from any other filter it
 * would delete items the admin is not looking at. It was switched off there
 * with nothing to say why. Now a short line under it says what to do, and
 * the button names that line (`aria-describedby`), so a screen reader reads
 * the reason with the button.
 *
 * What the button does, and its confirm step, are unchanged.
 */
import React, { useId } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import RoleGate from '@/components/admin/RoleGate';
import { Button } from '@/components/ui/button';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';

/** The role the server asks for to delete rejected content. */
const DELETE_ROLE = 'publisher';

/** What to do when the filter is why the button is off. */
export const SWITCH_FILTER_HINT = 'Switch the status filter to Rejected first.';

/**
 * @param {{
 *   statusFilter: string,
 *   totalCount: number,
 *   busy: boolean,
 *   onDelete: () => void,
 * }} props
 */
export default function DeleteRejectedNow({ statusFilter, totalCount, busy, onDelete }) {
  const role = useAdminRole();
  const hintId = useId();
  // Below the publisher role the gate already says why the button is off, and
  // switching the filter would not change that, so the filter line is left
  // out. A role that is not known is treated as the gate treats it: allowed.
  const mayDelete = role === null || satisfiesRole(role, DELETE_ROLE);
  const hint = mayDelete && statusFilter !== 'rejected' ? SWITCH_FILTER_HINT : '';

  return (
    <div className="flex flex-col items-end gap-1">
      <RoleGate minRole={DELETE_ROLE} reason="Deleting rejected content needs the publisher role.">
        <Button
          variant="outline"
          size="sm"
          onClick={onDelete}
          disabled={busy || statusFilter !== 'rejected' || totalCount === 0}
          aria-describedby={hint ? hintId : undefined}
          className="gap-1 text-destructive hover:text-destructive"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          Delete Rejected Now
        </Button>
      </RoleGate>
      {hint && (
        <p id={hintId} className="mb-0 text-right text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
