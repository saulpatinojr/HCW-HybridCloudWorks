/**
 * What this browser remembers about the admin sign-in, beside the sign-in
 * itself (owner request 2026-12-24).
 *
 * The sign-in is kept in the browser (msalConfig.js, `cacheLocation`). It can
 * still be missing when the admin opens: the browser was closed and Microsoft
 * was not told to stay signed in, or the browser cleared its storage. The
 * owner asked not to be shown a sign-in card then. So this file keeps one
 * note, "someone signed in here and has not signed out", and the admin's gate
 * (AdminAuthGuard.jsx) reads it to start the sign-in by itself.
 *
 * It holds no token and no name: one fixed word in the browser's storage.
 *
 * ONCE PER TAB. A sign-in that comes back without a signed-in person must not
 * be started again by itself, or the page would go round for ever. A second
 * note, kept in the tab only, says the try was made; the card is shown after
 * it, with its button.
 */
const SIGNED_IN_HERE = 'hcw.admin.signed-in-on-this-browser';
const TRIED_IN_THIS_TAB = 'hcw.admin.own-sign-in-tried';

/** A read or write that a browser with storage switched off refuses changes nothing. */
function quietly(work, otherwise) {
  try {
    return work();
  } catch {
    return otherwise;
  }
}

// Who wants to hear that the note changed in THIS tab. The browser's own
// `storage` event reaches the other tabs only.
const listeners = new Set();
const tellListeners = () => listeners.forEach((listener) => listener());

/** Someone is signed in: remember it, and let a later lost sign-in be started again by itself. */
export function rememberSignedIn() {
  quietly(() => {
    window.localStorage.setItem(SIGNED_IN_HERE, '1');
    window.sessionStorage.removeItem(TRIED_IN_THIS_TAB);
  });
  tellListeners();
}

/** The person signed out on purpose: the next visit shows the sign-in card. */
export function forgetSignedIn() {
  quietly(() => window.localStorage.removeItem(SIGNED_IN_HERE));
  tellListeners();
}

/**
 * Has someone signed in on this browser and not signed out? Storage that
 * cannot be read answers no, which shows the card and its button.
 */
export function isSignedInHere() {
  return quietly(() => window.localStorage.getItem(SIGNED_IN_HERE) === '1', false);
}

/**
 * Hear every change to `isSignedInHere`, from this tab or another. The shape
 * React's `useSyncExternalStore` asks for; returns the function that stops.
 */
export function watchSignedInHere(listener) {
  listeners.add(listener);
  if (typeof window !== 'undefined') window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', listener);
  };
}

/**
 * Did the gate already start a sign-in by itself in this tab? Storage that
 * cannot be read cannot hold the note either, so it answers yes.
 */
export function ownSignInWasTried() {
  return quietly(() => window.sessionStorage.getItem(TRIED_IN_THIS_TAB) === '1', true);
}

/**
 * Tell `callback` when the person signs out in another tab of this browser.
 * The sign-in is shared by the tabs, so a sign-out is too: without this the
 * other tabs would go on showing the admin until their next request failed.
 * Returns the function that stops listening.
 */
export function onSignedOutInAnotherTab(callback) {
  if (typeof window === 'undefined') return () => {};
  // The browser raises `storage` in the other tabs only, never in the tab
  // that made the change. `key` is null when the whole storage was cleared.
  const listener = (event) => {
    // The tab's own storage (sessionStorage) raises this event too, from a
    // frame of the same site; only the browser-wide one is about a sign-out.
    if (event.storageArea !== window.localStorage) return;
    const ours = event.key === SIGNED_IN_HERE || event.key === null;
    // Read the note as it is now: a tab the browser had put to sleep hears an
    // old sign-out when it wakes, perhaps after someone has signed in again.
    if (ours && event.newValue === null && !isSignedInHere()) callback();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

/** The gate is starting the sign-in by itself in this tab. */
export function noteOwnSignInTried() {
  quietly(() => window.sessionStorage.setItem(TRIED_IN_THIS_TAB, '1'));
}
