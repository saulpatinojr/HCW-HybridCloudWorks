/**
 * A record the owner makes something on, one action at a time: article audio
 * and intro music (ADR 0056). It is read when the screen opens and after each
 * action. A run started elsewhere (another tab, or before this window was
 * closed) is read again every `pollMs` until it ends.
 *
 * What a read said and what an action said are kept apart, so a read that
 * works clears an earlier failed read and never an action's refusal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** The record, read on opening. `life` holds the signal that ends with the screen. */
function useReading(read, ready) {
  const [record, setRecord] = useState(null);
  const [readError, setReadError] = useState(null);
  const life = useRef(null);
  const load = useCallback(async () => {
    const { signal } = life.current;
    try {
      const next = await read();
      if (signal.aborted) return;
      setRecord(next);
      setReadError(null);
    } catch (error) {
      if (!signal.aborted) setReadError(error);
    }
  }, [read]);
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer is set after the read, not here
    if (ready) load();
    return () => controller.abort();
  }, [ready, load]);
  return { record, setRecord, readError, load, life };
}

function usePolling(on, load, ms) {
  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(load, ms);
    return () => clearInterval(timer);
  }, [on, load, ms]);
}

/** One action at a time. `busy` names it, so every button can wait for it. */
function useActing({ life, load, setRecord }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const busyRef = useRef(false);
  const act = useCallback(
    async (name, work) => {
      if (busyRef.current) return;
      const { signal } = life.current;
      busyRef.current = true;
      setBusy(name);
      setError(null);
      const { next, failure } = await work(signal).then(
        (answer) => ({ next: answer }),
        (err) => ({ failure: err?.message || 'That did not work. Try again.' })
      );
      if (!signal.aborted) {
        if (failure) setError(failure);
        if (next) setRecord(next);
        else await load();
      }
      busyRef.current = false;
      if (!signal.aborted) setBusy(null);
    },
    [life, load, setRecord]
  );
  return { error, busy, act };
}

/**
 * @param {object} options
 * @param {() => Promise<object>} options.read reads the record; keep it the same between draws
 * @param {boolean} [options.ready] whether it may be read yet
 * @param {number} options.pollMs
 * @returns {{ record: ?object, readError: ?Error, error: ?string, busy: ?string,
 *   act: (name: string, work: (signal: AbortSignal) => Promise<?object>) => Promise<void>,
 *   load: () => Promise<void> }} `work` answers the new record, or nothing to have it read again
 */
export function useMadeRecord({ read, ready = true, pollMs }) {
  const { record, setRecord, readError, load, life } = useReading(read, ready);
  const { error, busy, act } = useActing({ life, load, setRecord });
  usePolling(!busy && record?.run?.status === 'making', load, pollMs);
  return { record, readError, error, busy, act, load };
}
