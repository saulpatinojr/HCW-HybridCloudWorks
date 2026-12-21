/**
 * useAgentic — what the Agentic AI card reads: the status answer and the job
 * list, read together, with a refresh. A 404 from the status route means the
 * server is older than this website (ADR 0052, section 10): `tooOld` is set
 * and nothing else is offered. The job list failing on its own leaves the
 * status on screen and says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isServerTooOld, listAgenticJobs, readAgenticStatus } from '@/lib/agenticApi';

const EMPTY = { status: null, jobs: [], jobsError: '', error: '', tooOld: false, readAt: null };

export async function readAgentic() {
  try {
    const status = await readAgenticStatus();
    let jobs = [];
    let jobsError = '';
    try {
      jobs = await listAgenticJobs();
    } catch (err) {
      jobsError = err?.message || 'The job list could not be read.';
    }
    return { ...EMPTY, status, jobs, jobsError, readAt: Date.now() };
  } catch (err) {
    if (isServerTooOld(err)) return { ...EMPTY, tooOld: true };
    return { ...EMPTY, error: err?.message || 'The Agentic AI status could not be read.' };
  }
}

export default function useAgentic() {
  const [state, setState] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  // Only the newest read is kept: an older one that answers late is dropped.
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    generation.current += 1;
    const mine = generation.current;
    const next = await readAgentic();
    if (mine !== generation.current) return;
    // A read again that fails keeps the card on screen (with the failure
    // where the queue is), so a token just shown is not swept away with it.
    setState((prev) => (next.error && prev.status ? { ...prev, jobsError: next.error } : next));
    setLoaded(true);
  }, []);

  useEffect(() => {
    queueMicrotask(refresh);
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  /** Put the engines the server read back after a save on screen at once. */
  const showEngines = useCallback((engines) => {
    if (!engines) return;
    setState((prev) =>
      prev.status ? { ...prev, status: { ...prev.status, engines, engineReadable: true } } : prev
    );
  }, []);

  return { ...state, loaded, refresh, showEngines };
}
