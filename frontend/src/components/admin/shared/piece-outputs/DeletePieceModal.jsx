/**
 * DeletePieceModal: the confirm step for deleting one piece of content, with
 * a list of what still points at it. Every page that deletes a single piece
 * uses it in place of ConfirmModal and passes `contentId`.
 *
 * IT WARNS AND NOTHING MORE. Deleting does what it always did; the records
 * listed are not deleted, cancelled or changed. The Delete button waits while
 * the list is being read, for READ_WAIT_MS at most, so the warning is not
 * outrun. When the list cannot be read (an older server, a failure, a slow
 * answer) the dialog says so and the button works.
 *
 * Without a `contentId` (a draft never saved, or another question asked
 * through the same dialog) it is ConfirmModal exactly, `preview` included.
 */
import React, { useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import OutputList, { OUTPUTS_NOT_YET, filledSources, unreadNames } from './OutputList';
import { NO_OUTPUTS, loadPieceOutputs } from './outputPlaces';

/** How long the Delete button waits for the list. */
export const READ_WAIT_MS = 10_000;

export const CHECKING = 'Checking what points at this piece…';
export const NOTHING_POINTS = 'Nothing else points at this piece.';
export const LEFT_BEHIND =
  'These still point at this piece. Deleting it does not remove or cancel them, and their link to it will lead nowhere:';
export const COULD_NOT_CHECK =
  'Could not check what points at this piece. You can still delete it.';

const describeError = () => COULD_NOT_CHECK;

/** The read, or a failure once the button has waited long enough. */
function readInTime(contentId) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), READ_WAIT_MS);
  });
  return Promise.race([loadPieceOutputs(contentId), late]).finally(() => clearTimeout(timer));
}

const Note = ({ children, ...rest }) => (
  <p className="mb-0 text-sm text-muted-foreground" {...rest}>
    {children}
  </p>
);

function PointsAtIt({ sources, contentId }) {
  const unread = unreadNames(sources);
  const found = filledSources(sources).length > 0;
  return (
    <div className="flex max-h-72 flex-col gap-3 overflow-y-auto rounded-md border border-border bg-muted/40 p-3">
      {found && <p className="mb-0 text-sm">{LEFT_BEHIND}</p>}
      <OutputList sources={sources} contentId={contentId} />
      {!found && !unread && <Note>{NOTHING_POINTS}</Note>}
      {unread && (
        <p className="mb-0 text-sm text-warn">
          {`Not read: ${unread}. These may point at this piece too.`}
        </p>
      )}
    </div>
  );
}

function Warning({ read, contentId }) {
  if (read.pending) {
    return (
      <Note role="status">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" />
        {CHECKING}
      </Note>
    );
  }
  if (read.error) {
    return (
      <p role="alert" className="mb-0 text-sm text-warn">
        {read.error}
      </p>
    );
  }
  if (!read.data.supported) return <Note>{`${OUTPUTS_NOT_YET} You can still delete it.`}</Note>;
  return <PointsAtIt sources={read.data.sources} contentId={contentId} />;
}

/** @param {object} props ConfirmModal's own, and `contentId`: the piece about to be deleted, if any */
export default function DeletePieceModal({ contentId, preview, open, ...confirm }) {
  const asks = Boolean(open && contentId);
  const load = useCallback(() => readInTime(contentId), [contentId]);
  const read = useGuardedLoad(load, { enabled: asks, empty: NO_OUTPUTS, describeError });
  return (
    <ConfirmModal
      {...confirm}
      open={open}
      preview={asks ? <Warning read={read} contentId={contentId} /> : preview}
      confirmDisabled={asks && read.pending}
    />
  );
}
