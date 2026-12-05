/**
 * Review Queue's Delete Rejected Now button, with the reason under it when it
 * cannot be used (#2064).
 *
 * The button deletes every rejected item, by status and not by selection, so
 * it works only while the Rejected filter is on: from any other filter it
 * would delete items the admin is not looking at. It also has nothing to do
 * when no item is rejected. In both cases it was switched off with nothing to
 * say why. Now a short line under it gives the reason, and the button names
 * that line (`aria-describedby`), so a screen reader reads the two together.
 *
 * In those two cases the button is marked `aria-disabled` and a press does
 * nothing. It is not given the browser's own `disabled`, because a button
 * with that cannot be reached with the Tab key, so its reason would never be
 * read on focus (RoleGate.jsx takes the same view). While a delete is
 * running it does get `disabled`: there is nothing to explain then.
 *
 * What the button does when it can be used, and its confirm step, are
 * unchanged.
 */
import React, { useId } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import RoleGate from '@/components/admin/RoleGate';
import { Button } from '@/components/ui/button';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { cn } from '@/lib/utils';

/** The role the server asks for to delete rejected content. */
const DELETE_ROLE = 'publisher';

/** What to do when the filter is why the button is off. */
export const SWITCH_FILTER_HINT = 'Switch the status filter to Rejected first.';

/** What is said when the list for the filter on screen could not be read. */
export const LIST_FAILED_HINT = 'The rejected list could not be read. Refresh the page first.';

/** What is said on the Rejected filter when the list has loaded and is empty. */
export const NOTHING_REJECTED_HINT = 'Nothing is rejected, so there is nothing to delete.';

/**
 * The button deletes every rejected item. `totalCount` counts by status
 * only (the server applies Content Type, Kind and Idea origin to the list
 * it fetched, not to the count: functions/src/lib/admin-snapshots.js,
 * buildQueueSnapshot). So with one of those narrowed, what the owner sees
 * is `shownCount`, the items on screen, and these two lines say what is
 * true.
 * The list shown is a window of the newest items, so a matching item older
 * than the window is not in it: the empty line speaks of the list shown, and
 * the button stays off until the other filters are set to All.
 */
export const NARROWED_EMPTY_HINT =
  'No rejected item in the list shown matches these filters. Set the other filters to All to see and delete every rejected item.';
export const NARROWED_SCOPE_HINT =
  'This deletes every rejected item, not only the ones these filters show.';

/**
 * Why the button cannot be used, as the line to show; '' when it can, or
 * when the Rejected list is still loading and its count is not known yet (so
 * "nothing is rejected" never flashes over a list that is about to arrive).
 */
function reasonItIsOff({ statusFilter, count, loading, listFailed, narrowed }) {
  if (statusFilter !== 'rejected') return SWITCH_FILTER_HINT;
  if (listFailed) return LIST_FAILED_HINT;
  if (loading) return '';
  if (count > 0) return narrowed ? NARROWED_SCOPE_HINT : '';
  return narrowed ? NARROWED_EMPTY_HINT : NOTHING_REJECTED_HINT;
}

/** The press on a button that is off: nothing happens, so no confirm step opens. */
const doNothing = (event) => event.preventDefault();

/**
 * @param {{
 *   statusFilter: string,
 *   totalCount: number,
 *   loading?: boolean,
 *   listFailed?: boolean,
 *   narrowed?: boolean,
 *   shownCount?: number,
 *   busy: boolean,
 *   onDelete: () => void,
 * }} props
 */
export default function DeleteRejectedNow({
  statusFilter,
  totalCount,
  loading,
  listFailed,
  narrowed,
  shownCount = 0,
  busy,
  onDelete,
}) {
  // With other filters narrowed, judge by what is on screen (see above).
  const count = narrowed ? shownCount : totalCount;
  const role = useAdminRole();
  const hintId = useId();
  // While the Rejected list is loading, or when it could not be read, the
  // count on hand may still be from before, so the button stays off until
  // the list for the filter on screen has arrived.
  const off = statusFilter !== 'rejected' || count === 0 || Boolean(loading) || Boolean(listFailed);
  // Below the publisher role the gate already says why the button is off, and
  // nothing here would change that, so this line is left out. A role that is
  // not known is treated as the gate treats it: allowed.
  const mayDelete = role === null || satisfiesRole(role, DELETE_ROLE);
  const hint = mayDelete
    ? reasonItIsOff({ statusFilter, count, loading, listFailed, narrowed })
    : '';

  return (
    <div className="flex flex-col items-end gap-1">
      <RoleGate minRole={DELETE_ROLE} reason="Deleting rejected content needs the publisher role.">
        <Button
          variant="outline"
          size="sm"
          onClick={off ? doNothing : onDelete}
          disabled={busy}
          aria-disabled={off ? 'true' : undefined}
          aria-describedby={hint ? hintId : undefined}
          className={cn(
            'gap-1 text-destructive hover:text-destructive',
            off && 'cursor-not-allowed opacity-50'
          )}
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
