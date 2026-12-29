import { useSyncExternalStore } from 'react';

/** The width from which a calendar has room for words in its days, as in styles/calendar.css. */
const PHONE = '(width < 48rem)';
/** Below this the opened item is a dialog; from it on it stands beside the calendar. */
const NO_SIDE = '(width < 80rem)';

/** True while the screen matches `query`; `fallback` where the browser cannot say. */
function useMatch(query, fallback) {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener?.('change', changed);
      return () => media?.removeEventListener?.('change', changed);
    },
    () => window.matchMedia?.(query)?.matches ?? fallback,
    () => fallback
  );
}

export const usePhone = () => useMatch(PHONE, false);
export const useNoSide = () => useMatch(NO_SIDE, true);
