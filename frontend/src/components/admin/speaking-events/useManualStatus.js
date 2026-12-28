/**
 * Changing the status of one of the owner's own events from its row on
 * Events to apply to, without opening the whole form (owner request 2026-12-23).
 *
 * It sends the status alone through the hub's own `upsertSpeakerEvent` merge,
 * so nothing else on the record is touched, and names the version the row was
 * read at: if the event was changed elsewhere since, the server refuses (412)
 * and the row is read again. One change per event at a time (useWriteGuard).
 * The outcome is kept per event, so an error shows on the row it is about.
 */
import { useCallback, useState } from 'react';
import { postJSON } from '@/lib/api';
import useWriteGuard from '@/components/admin/shared/useWriteGuard';
import { speakingStatusInfo } from './eventModel';

export const STATUS_CHANGED_ELSEWHERE =
  'This event was changed somewhere else, so the status was not saved. The row now shows what is stored; choose the status again.';
export const NOT_GOING_NEEDS_SERVER =
  '“Not going” was not saved: the server that is live does not know it yet. Choose Declined for now, or try again after the next server deploy.';

/** The sentence for a refused change. */
function refusal(err, status) {
  if (err?.status === 412) return STATUS_CHANGED_ELSEWHERE;
  // Only a server from before `not_going` existed answers 400 to a status on this page's list.
  if (err?.status === 400 && status === 'not_going') return NOT_GOING_NEEDS_SERVER;
  return `The status was not saved: ${err?.message || 'the server did not answer.'}`;
}

export default function useManualStatus(stored) {
  const { claim, release } = useWriteGuard();
  // By row id: the status on its way to the server, and the last refusal.
  const [pending, setPending] = useState({});
  const [errors, setErrors] = useState({});
  // The last change that was saved: which row, and what to say about it.
  const [done, setDone] = useState(null);
  const refresh = stored?.refresh;

  const change = useCallback(
    async (row, status) => {
      if (!claim(row.id)) return;
      setPending((all) => ({ ...all, [row.id]: status }));
      setErrors((all) => ({ ...all, [row.id]: '' }));
      setDone(null);
      let saved = null;
      try {
        await postJSON('upsertSpeakerEvent', {
          docId: row.docId,
          data: { status },
          merge: true,
          ...(row.etag ? { ifMatch: row.etag } : {}),
        });
        saved = { id: row.id, text: `${row.title} is now ${speakingStatusInfo(status).label}.` };
      } catch (err) {
        setErrors((all) => ({ ...all, [row.id]: refusal(err, status) }));
      } finally {
        // Either way the row must show what is stored.
        await refresh?.();
        release(row.id);
        setPending(({ [row.id]: _sent, ...rest }) => rest);
        // Said once the row stands where it now belongs, so focus can follow it.
        setDone(saved);
      }
    },
    [claim, release, refresh]
  );

  return { change, pending, errors, done };
}
