/**
 * Follow `?item=` and `?capture=` on every navigation, not only on mount
 * (#1408); `handledLink` is the router key acted on. `?capture=new` is a note
 * started from another Page, filled from the router's state
 * (lib/brainCapture.js).
 *
 * Returns `settle(id)`: the address of a note that is open already and was
 * just saved for the first time. It replaces `?capture=new`, so a reload or
 * Back opens the saved note and not its starting text a second time, and it
 * is not followed: the note is on screen.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { CAPTURE_NEW } from '@/lib/brainCapture';

export function useFollowLinks(enabled, { open, openCapture, openNew }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const handledLink = useRef('');
  const settled = useRef('');
  useEffect(() => {
    if (!enabled || handledLink.current === location.key) return;
    handledLink.current = location.key;
    const item = params.get('item');
    const capture = params.get('capture');
    const onScreen = Boolean(item) && item === settled.current;
    settled.current = '';
    if (onScreen) return;
    if (item) Promise.resolve().then(() => open(item));
    else if (capture === CAPTURE_NEW) Promise.resolve().then(() => openNew(location.state));
    else if (capture) openCapture(capture);
  }, [enabled, location.key, location.state, params, open, openCapture, openNew]);
  return useCallback(
    (id) => {
      settled.current = id;
      setParams({ item: id }, { replace: true });
    },
    [setParams]
  );
}
