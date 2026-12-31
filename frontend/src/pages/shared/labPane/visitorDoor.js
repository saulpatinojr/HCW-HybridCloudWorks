/**
 * How a visitor's lab opens in the pane (ADR 0065; docs/decisions/
 * 0065-visitor-lab-sign-in.md). The pane does not open the editor itself. It
 * opens a small page the lab host serves on the editor's own address
 * (lab-host/coder/visitor/), and hands that page the visitor's key once. The
 * page lets the browser in and opens the editor.
 *
 * WHAT IS CHECKED. The page's address is held to a shape before it is opened.
 * The key goes only to the frame in this pane, only when that frame asks from
 * that exact address, and only once: the browser delivers the answer to that
 * address and no other. The key is held in memory by the function that gives it
 * away, never in storage, in an address, on the page or in a log.
 *
 * AN OLDER SERVER sends no `openUrl` and no key. The pane then opens the
 * workspace's address, as it did before this file existed.
 */
import { useEffect } from 'react';
import { CODER_APPS_ORIGIN } from '@/data/labs/catalogue';
import { safeUrl } from '@/lib/safeUrl';

/** The `type` of the page's messages, and of the one answer it gets (lab-host/coder/visitor/visitor.js). */
export const PAGE_MESSAGE = 'hcw-lab-visitor';
export const KEY_MESSAGE = 'hcw-lab-visitor-key';
/** The page's path on the editor's address. */
export const DOOR_PATH = '/_hcw/visitor/';

const APPS_SUFFIX = CODER_APPS_ORIGIN.replace('https://*', '');

function parsed(address) {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** Is this address one of the lab's workspaces, over https? */
const isWorkspaceAddress = (address) =>
  address?.protocol === 'https:' && address.hostname.endsWith(APPS_SUFFIX);

/** Is this the lab host's page, on the address of this session's own workspace? */
const isDoor = (door, workspace) =>
  isWorkspaceAddress(door) && door.pathname === DOOR_PATH && door.origin === workspace?.origin;

/**
 * What the pane opens for a session: `{ src, origin }`. `origin` is where the
 * key may go, and is null when the server named no page (an older server) or
 * named one that is not the lab host's; `src` is then the workspace's address.
 */
export function visitorDoor({ accessUrl, openUrl }) {
  const door = parsed(openUrl);
  if (!isDoor(door, parsed(accessUrl))) return { src: safeUrl(accessUrl), origin: null };
  return { src: door.href, origin: door.origin };
}

/**
 * A function that gives the key away the first time it is called, with the
 * seconds the browser may keep it, and has none from then on. Undefined when
 * the server sent no key.
 */
export function keyToGiveOnce(key, seconds, now = () => performance.now()) {
  if (typeof key !== 'string' || !key || !Number.isInteger(seconds)) return undefined;
  const receivedAt = now();
  let held = key;
  return () => {
    const given = held;
    held = null;
    const left = seconds - Math.ceil((now() - receivedAt) / 1000);
    return given && left > 0 ? { key: given, seconds: left } : { key: null, seconds: 0 };
  };
}

/** Did this message come from the page in this frame, on this address? */
const isFrom = (event, frame, origin) =>
  Boolean(frame) && event.source === frame.contentWindow && event.origin === origin;

/** Is this message the page in this frame saying it is ready? Nothing else in the message is read. */
export function isReady(event, frame, origin) {
  if (!isFrom(event, frame, origin)) return false;
  return event.data?.type === PAGE_MESSAGE && event.data.state === 'ready';
}

/**
 * Answer the page in `frameRef`'s frame when it says it is ready: with the key
 * the first time, and with none after that, or in a browser that did not start
 * the session. The page then uses the cookie this browser already has.
 */
export function useVisitorDoor(frameRef, origin, takeKey) {
  useEffect(() => {
    if (!origin) return undefined;
    const answer = (event) => {
      if (!isReady(event, frameRef.current, origin)) return;
      const { key, seconds } = takeKey?.() ?? { key: null, seconds: 0 };
      event.source.postMessage({ type: KEY_MESSAGE, key, seconds }, origin);
    };
    window.addEventListener('message', answer);
    return () => window.removeEventListener('message', answer);
  }, [frameRef, origin, takeKey]);
}
