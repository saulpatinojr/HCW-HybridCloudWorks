/**
 * Whether the page is running in a browser and past its first draw.
 *
 * The Certifications page is pre-built as HTML with no certification window in it, and
 * React first attaches itself to that HTML ("hydration"). Whatever the first
 * draw adds that the HTML lacks is a hydration error: React logs it and draws
 * the page again. `useSyncExternalStore` answers `false` for the pre-built
 * HTML and for that first draw, then `true`, so anything the address asks for
 * (the certification window) is drawn one step later and the first draw
 * matches. Nothing is subscribed to: the answer never changes again.
 */
import { useSyncExternalStore } from 'react';

const noSubscription = () => () => {};
const inBrowser = () => true;
const notYet = () => false;

export function useInBrowser() {
  return useSyncExternalStore(noSubscription, inBrowser, notYet);
}
