/**
 * The owner's Outlook connection (GET cms/outlook-calendar) and the steps on
 * it. `missing` is true while the server is older than this page.
 *
 * `OutsideContext` carries the connection to the opened item, which says
 * what the item looks like on the other calendars (OutsideLine).
 */
import { createContext, useCallback, useState } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { getJSON, postJSON, sendJSON } from '@/lib/api';

const ROUTE = 'cms/outlook-calendar';
const EMPTY = Object.freeze({ connection: null, missing: false });

export const OutsideContext = createContext(null);

async function load() {
  try {
    const { connection } = await getJSON(ROUTE);
    return { connection: connection || null, missing: !connection };
  } catch (error) {
    if (error?.status === 404) return { connection: null, missing: true };
    throw error;
  }
}

const describeError = (error) => error?.message || 'The Outlook connection could not be read.';

export default function useOutlook(enabled = true) {
  const { data, ...read } = useGuardedLoad(load, { enabled, empty: EMPTY, describeError });
  // What the last step answered stands in front of what was read before it.
  const [latest, setLatest] = useState(null);
  const keep = useCallback((answer) => {
    if (answer?.connection) setLatest(answer.connection);
    return answer;
  }, []);
  const save = useCallback(
    async (settings) => keep(await sendJSON(ROUTE, 'PUT', settings)),
    [keep]
  );
  const step = useCallback(
    async (action) => keep(await postJSON(`${ROUTE}/${action}`, {})),
    [keep]
  );
  return { ...read, missing: data.missing, connection: latest || data.connection, save, step };
}
