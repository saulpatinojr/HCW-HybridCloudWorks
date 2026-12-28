/**
 * One race-safe read for every admin hub (ADR 0033 §2: one `useGuardedLoad`
 * under components/admin/shared/). Written for the Speaking Events Hub
 * (#573) and hardened the way the Newsletter hub's reads were in #555 and
 * the Health Hub's `useOpsSnapshot` is:
 *
 * - every read — the first, a refresh after a save or sync, a "Try again" —
 *   takes a generation number, and only the newest may set state, so a slow
 *   older answer never paints over a newer one;
 * - tearing the effect down (unmount, or `enabled` going false) supersedes the
 *   read in flight, so nothing lands on a page that has gone;
 * - a FAILED read empties the data rather than leaving the previous rows
 *   beside an error that says they could not be read.
 *
 * `refresh` never throws: it resolves true when its read landed and false when
 * it failed, was superseded, or was not allowed yet. The failure is `error`,
 * and `errorCode` carries the API's machine-readable `code` when it sent one
 * (the Ambassador hub reads `NOT_PROVISIONED` from it).
 *
 * `load` must be stable (module-level or memoised); `describeError` turns a
 * thrown error into the message the tab shows.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export default function useGuardedLoad(load, { enabled = true, empty, describeError }) {
  const [data, setData] = useState(empty);
  const [loaded, setLoaded] = useState(false);
  const [loadedAt, setLoadedAt] = useState(null);
  // True from the start: a read not yet begun is still "not loaded yet".
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState(null);
  const generation = useRef(0);

  // Pending again whenever `enabled` turns on, not only on mount: after a failed
  // read (loaded false, pending false) the read the effect starts must show as
  // loading. Adjusted during render, the way React recommends for state that
  // follows a prop, rather than by a setState inside the effect.
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (enabled) setPending(true);
  }

  const read = useCallback(
    async (mine) => {
      const current = () => mine === generation.current;
      let landed = false;
      try {
        const value = await load();
        if (current()) {
          setData(value);
          setLoaded(true);
          setLoadedAt(new Date());
          // A read started by the effect (not refresh) has not cleared an
          // earlier failure; a landed answer means that error no longer holds.
          setError('');
          setErrorCode(null);
          landed = true;
        }
      } catch (err) {
        if (current()) {
          setData(empty);
          setLoaded(false);
          setError(describeError(err));
          setErrorCode(typeof err?.code === 'string' ? err.code : null);
        }
      } finally {
        if (current()) setPending(false);
      }
      return landed;
    },
    [load, empty, describeError]
  );

  const refresh = useCallback(() => {
    let settled = Promise.resolve(false);
    if (enabled) {
      const mine = ++generation.current;
      setPending(true);
      setError('');
      setErrorCode(null);
      settled = read(mine);
    }
    return settled;
  }, [enabled, read]);

  useEffect(() => {
    if (enabled) read(++generation.current);
    // Superseding also when disabled is harmless: nothing is in flight then.
    return () => {
      generation.current += 1;
    };
  }, [enabled, read]);

  return {
    data,
    loaded,
    loadedAt,
    pending,
    // Rows already on screen stay there during a refresh rather than flashing
    // a spinner; loading is "nothing to show yet and a read under way".
    loading: pending && !loaded,
    error,
    errorCode,
    refresh,
  };
}
