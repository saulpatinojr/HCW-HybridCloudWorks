/**
 * The state behind the old-label clean-up on Live pages: a dry run when the
 * dialog opens, an apply on the owner's press, and one request at a time.
 * `phase` is 'idle', 'checking', 'checked', 'applying' or 'applied'.
 */
import { useCallback, useRef, useState } from 'react';
import { cleanLegacyStatusLabels } from '@/lib/contentWorkflow';
import { failureText } from './legacyStatusCleanupModel';

const START = { phase: 'idle', answer: null, error: '' };

export function useLegacyStatusCleanup() {
  const [state, setState] = useState(START);
  // A ref as well as the state: two presses in one tick both read the same state.
  const busy = useRef(false);

  const run = useCallback(async ({ apply }) => {
    if (busy.current) return;
    busy.current = true;
    setState((before) => ({ ...before, phase: apply ? 'applying' : 'checking', error: '' }));
    try {
      const answer = await cleanLegacyStatusLabels({ apply });
      setState({ phase: apply ? 'applied' : 'checked', answer, error: '' });
    } catch (error) {
      setState({ phase: 'idle', answer: null, error: failureText(error, { applying: apply }) });
    } finally {
      busy.current = false;
    }
  }, []);

  const check = useCallback(() => run({ apply: false }), [run]);
  const apply = useCallback(() => run({ apply: true }), [run]);
  const reset = useCallback(() => {
    if (!busy.current) setState(START);
  }, []);

  const working = state.phase === 'checking' || state.phase === 'applying';
  return { ...state, working, check, apply, reset };
}
