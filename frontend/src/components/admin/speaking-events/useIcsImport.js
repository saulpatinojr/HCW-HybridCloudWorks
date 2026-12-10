/**
 * Importing talks from a calendar file (.ics) on the Sources tab (#2162).
 *
 * The file is read in the browser and its text sent to
 * `importSpeakerEventsIcs`, which makes one stored talk per event, with the
 * status "idea" and hidden from the public site, or updates the talk an
 * earlier import of the same event made (the event's UID is the key). The
 * stored talks are then read again, so the new rows show at once.
 *
 * One import at a time: the in-flight ref is checked before any await, as
 * the editor's save does. A server deployed before the route existed answers
 * 404; that is said in plain words, and the rest of the page keeps working.
 */
import { useCallback, useRef, useState } from 'react';
import { postJSON } from '@/lib/api';

/** The largest file sent, matching the server's limit (ICS_MAX_CHARS). */
export const ICS_MAX_BYTES = 1_000_000;

export const IMPORT_NOT_DEPLOYED =
  'The server does not have the calendar import yet. It arrives with the next server deploy; nothing was imported.';

/** A failed import as one sentence for the page. */
export function importErrorSentence(err) {
  if (err?.status === 404) return IMPORT_NOT_DEPLOYED;
  return `Import failed: ${err?.message || 'the server did not answer'}`;
}

export default function useIcsImport(stored) {
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  const importFile = useCallback(
    async (file) => {
      if (!file || busyRef.current) return;
      busyRef.current = true;
      setImporting(true);
      setError('');
      setResult(null);
      try {
        if (file.size > ICS_MAX_BYTES) {
          setError('The calendar file is larger than 1 MB, so nothing was imported.');
          return;
        }
        const ics = await file.text();
        const answer = await postJSON('importSpeakerEventsIcs', { ics });
        setResult(answer);
        await stored.refresh();
      } catch (err) {
        setError(importErrorSentence(err));
      } finally {
        busyRef.current = false;
        setImporting(false);
      }
    },
    [stored]
  );

  return {
    importing,
    result,
    error,
    importFile,
    dismissResult: () => setResult(null),
    dismissError: () => setError(''),
  };
}
