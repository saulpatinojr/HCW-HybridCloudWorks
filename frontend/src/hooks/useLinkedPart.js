import { useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';

const never = () => () => {};

/**
 * The part of the page the address names (`#cost`), and which visit it was, so
 * choosing the same part twice can be told apart. The built page knows no `#`,
 * so both are empty for the first look in the browser too, or the two would
 * not match.
 */
export function useLinkedPart() {
  const { hash, key } = useLocation();
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false
  );
  return inBrowser ? { hash, visit: key } : { hash: '', visit: '' };
}
