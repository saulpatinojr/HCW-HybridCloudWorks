/**
 * Where to go back to after a sign-in that leaves the site.
 *
 * Two sign-ins leave for the company's own page and come back to a callback
 * page of ours: the business calendar's and the assistant's tools'. Each has
 * a page it has always gone back to. When the sign-in was started somewhere
 * else (Integrations, Setup), that page writes its address here just before
 * it leaves, and the callback page takes it.
 *
 * It is kept for this browser tab only, for ten minutes (as long as the
 * server waits for the sign-in), and it works once. A sign-in left half done
 * therefore never sends a later one to the wrong page.
 */
const KEY = 'hcw.signInReturn';
const GOOD_FOR_MS = 10 * 60 * 1000;

/** Only our own Admin addresses: what is read back is navigated to. */
const isOurs = (path) => typeof path === 'string' && /^\/admin(\/|\?|$)/.test(path);

export function rememberReturn(path, now = Date.now()) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path, at: now }));
  } catch {
    // The browser keeps nothing: the callback page goes where it always went.
  }
}

/** The remembered address, once, or null. */
export function takeReturn(now = Date.now()) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
    const fresh = Number.isFinite(kept?.at) && now - kept.at >= 0 && now - kept.at <= GOOD_FOR_MS;
    return fresh && isOurs(kept.path) ? kept.path : null;
  } catch {
    return null;
  }
}
