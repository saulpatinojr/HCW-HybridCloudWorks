/**
 * Changing one setting of a stored talk from its row (owner request
 * 2026-12-23): its status, or whether it is shown on the site, without
 * opening the form.
 *
 * The row shows the new value at once and it is saved straight away, through
 * the same `upsertSpeakerEvent` merge the form uses, sending only that one
 * field and the version the row was read at. If the save is refused the row
 * goes back to what is stored and `error` says why. One change per talk at a
 * time (useWriteGuard).
 */
import { useCallback, useState } from 'react';
import { postJSON } from '@/lib/api';
import useWriteGuard from '@/components/admin/shared/useWriteGuard';

export const QUICK_EDIT_CHANGED =
  'This talk was changed or deleted somewhere else, so nothing was saved. The list now shows it as it is stored; make the change again if it is still needed.';

const NONE = Object.freeze({});

export default function useQuickTalkEdit(stored) {
  const { busyIds, claim, release } = useWriteGuard();
  const [pending, setPending] = useState(NONE);
  const [error, setError] = useState('');
  const refresh = stored?.refresh;

  const change = useCallback(
    async (talk, patch) => {
      const docId = talk._docId;
      if (!claim(docId)) return;
      setError('');
      setPending((current) => ({ ...current, [docId]: patch }));
      try {
        await postJSON('upsertSpeakerEvent', {
          docId,
          data: patch,
          merge: true,
          ...(talk._etag ? { ifMatch: talk._etag } : {}),
        });
      } catch (err) {
        setError(
          err?.status === 412
            ? QUICK_EDIT_CHANGED
            : `The change was not saved: ${err?.message || 'the request failed'}`
        );
      }
      // Read again either way, and only then drop the row's own value, so it
      // never flickers back to the old one after a save that worked.
      await refresh?.();
      setPending(({ [docId]: _done, ...rest }) => rest);
      release(docId);
    },
    [claim, release, refresh]
  );

  return {
    change,
    busyIds,
    /** A talk with the change still being saved laid over it. */
    withPending: (talk) => (pending[talk._docId] ? { ...talk, ...pending[talk._docId] } : talk),
    error,
    clearError: () => setError(''),
  };
}
