/**
 * "Sync from Sessionize" on the Sources tab (#573), moved from
 * SpeakingEventsPage.jsx with its rules unchanged: an event with no stored
 * record gets one; a stored record gets only its EMPTY fields filled; nothing
 * else is ever touched.
 *
 * Every write is sent with `fromSync: true` (#1966), so the server decides
 * "create" or "fill" from the record as it is stored at the moment of the
 * write, not from the list this page loaded. A talk saved in another tab
 * after the page opened is then filled, never replaced. `merge` is still sent
 * as before, so a server deployed before #1966 (which ignores `fromSync`)
 * behaves exactly as it did; the counts use the server's own `outcome` when
 * it gives one.
 *
 * Race-safety: an in-flight ref, checked before any await, so a double click
 * runs one sync rather than two creating the same rows. The stored overrides
 * are re-read after the sync whether it finished or stopped part-way, because
 * a failure after some writes would otherwise leave rows on screen that no
 * longer match the store.
 */

import { useRef, useState } from 'react';
import { postJSON } from '@/lib/api';
import { buildSessionizeCreatePayload, buildSyncPatch, fdNumericId } from './eventModel';

/** The server's answer to a sync write, as the count it adds to. */
const COUNT_FOR_OUTCOME = { created: 'created', filled: 'patched', unchanged: 'skipped' };

function count(counts, answer, guess) {
  counts[COUNT_FOR_OUTCOME[answer?.outcome] || guess]++;
}

async function syncOne(se, storedDocs, counts) {
  const seId = Number(se.id);
  // Match ONLY by eventId — name matching is no longer used for sync
  const existing = storedDocs.find((fd) => fdNumericId(fd) === seId) || null;
  if (!existing) {
    // No match in the loaded list. The server creates the record only if it
    // is still missing when it writes; otherwise it fills empty fields.
    const answer = await postJSON('upsertSpeakerEvent', {
      docId: `event-${seId}`,
      merge: false,
      fromSync: true,
      data: buildSessionizeCreatePayload(se, seId),
    });
    count(counts, answer, 'created');
    return;
  }
  const patch = buildSyncPatch(existing, se, seId);
  if (Object.keys(patch).length === 0) {
    counts.skipped++;
    return;
  }
  const answer = await postJSON('upsertSpeakerEvent', {
    docId: existing._docId,
    data: patch,
    merge: true,
    fromSync: true,
  });
  count(counts, answer, 'patched');
}

/** Writes the sync one event at a time, in order; throws on the first failure. */
export async function runSync(sessionizeEvents, storedDocs) {
  const counts = { created: 0, patched: 0, skipped: 0 };
  for (const se of sessionizeEvents) {
    await syncOne(se, storedDocs, counts);
  }
  return counts;
}

export default function useSessionizeSync(sessionize, stored) {
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const syncingRef = useRef(false);

  const sync = async () => {
    if (syncingRef.current) return;
    // `loaded`, not a row count: Sessionize can answer with no events, and the
    // store can be empty, and both are real answers a sync can act on. Syncing
    // before the store has landed could create records that already exist.
    if (!sessionize.loaded || !stored.loaded) {
      setError('Sessionize and your talks are not read yet. Press Refresh first.');
      return;
    }
    syncingRef.current = true;
    setSyncing(true);
    setResult(null);
    setError('');
    try {
      const counts = await runSync(sessionize.data, stored.data);
      await stored.refresh();
      setResult(counts);
    } catch (err) {
      setError(`The update stopped: ${err?.message}`);
      await stored.refresh();
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  };

  return {
    sync,
    syncing,
    result,
    error,
    dismissResult: () => setResult(null),
    dismissError: () => setError(''),
  };
}
