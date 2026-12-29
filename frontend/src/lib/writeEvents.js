/**
 * Tells who asks that the server accepted a write, and to which route. It
 * exists so that the owner's Outlook calendar can follow a save made on any
 * admin page (components/admin/calendar/useOutlookNudge.js) without each of
 * those pages knowing about it.
 */
const listeners = new Set();

/** Hear of every accepted write until the returned function is called. */
export function onWrite(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called by lib/api.js after a write the server accepted. */
export function noteWrite(route) {
  for (const listener of listeners) listener(route);
}
