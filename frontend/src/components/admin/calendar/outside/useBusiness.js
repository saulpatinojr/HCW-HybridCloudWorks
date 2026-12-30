/**
 * The owner's business account and its bookings (GET cms/work-bookings), and
 * the steps on them. `missing` is true while the server is older than this
 * page: it has no such route, or answers without how the sign-in stands.
 */
import { useCallback, useState } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { getJSON, postJSON, sendJSON } from '@/lib/api';

export const ROUTE = 'cms/work-bookings';
const EMPTY = Object.freeze({ bookings: null, missing: false });

async function load() {
  try {
    const { bookings } = await getJSON(ROUTE);
    return bookings?.status ? { bookings, missing: false } : { bookings: null, missing: true };
  } catch (error) {
    if (error?.status === 404) return { bookings: null, missing: true };
    throw error;
  }
}

const describeError = (error) => error?.message || 'The business account could not be read.';

export default function useBusiness() {
  const { data, ...read } = useGuardedLoad(load, { empty: EMPTY, describeError });
  // What the last step answered stands in front of what was read before it.
  const [latest, setLatest] = useState(null);
  const keep = useCallback((answer) => {
    if (answer?.bookings) setLatest(answer.bookings);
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
  return { ...read, missing: data.missing, bookings: latest || data.bookings, save, step };
}

/** One request at a time, with what it said or its problem in words. */
export function useSaid(firstProblem = '') {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState(firstProblem);
  const run = async (work) => {
    setBusy(true);
    setSaid('');
    setProblem('');
    try {
      setSaid((await work()) || '');
    } catch (error) {
      setProblem(error?.message || 'That did not work. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, said, problem, run };
}
