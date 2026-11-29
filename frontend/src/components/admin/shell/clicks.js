/**
 * Whether a click is a plain one: the main button with no key held.
 *
 * Anything else (Ctrl, Cmd, Shift or Alt held, the middle button) is the
 * person asking the browser for a new tab, a new window or a download. The
 * shell leaves those to the browser and changes nothing on the page they
 * were clicked from.
 */
const MODIFIER_KEYS = ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'];

export function isPlainClick(event) {
  return event.button === 0 && !MODIFIER_KEYS.some((key) => event[key]);
}
