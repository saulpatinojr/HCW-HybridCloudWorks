/**
 * The visitor's way into their lab workspace (ADR 0065, option I): the page
 * the site's pane opens first, on the editor's own address, at
 * /_hcw/visitor/. Caddy serves it, never the workspace.
 *
 * WHAT IT DOES. It tells the site it is ready. The site hands it the visitor's
 * key once, or says it has none (after a refresh). A key goes to Caddy, on this
 * same address, in an Authorization header, and Caddy keeps it in a cookie that
 * no script can read. Then the page waits until the editor answers, and opens
 * it. A browser that was let in before needs no key: its cookie is still there.
 *
 * WHAT IT NEVER DOES. It never stores the key, shows it, logs it or puts it in
 * an address, and it takes one only from the site: the window that holds this
 * pane, at one of the site's two exact addresses.
 *
 * Pure like the lab launcher (../launcher/launcher.js): no DOM and no globals,
 * so scripts/lab-host-visitor-page.test.mjs runs it with stand-ins. main.js
 * wires it to the page.
 */

/** Where the site's pages live (caddy_frame_ancestors in lab-host/ansible/group_vars/all.yml). */
export const SITE_ORIGINS = Object.freeze(['https://hybridcloudworks.com', 'https://www.hybridcloudworks.com']);

/** The `type` of the messages this page posts, and of the one it takes. */
export const PAGE_MESSAGE = 'hcw-lab-visitor';
export const KEY_MESSAGE = 'hcw-lab-visitor-key';

/** Everything this page reports to the site. */
export const STATES = Object.freeze(['ready', 'opening', 'opened', 'refused', 'unavailable']);

/** Everything a visitor reads here. `opening` and `unavailable` are the lab launcher's own sentences. */
export const MESSAGES = Object.freeze({
  opening: 'Getting your lab workspace ready. This can take a minute or two.',
  refused: "This browser can't open this lab. End the session, then start it again.",
  unavailable: "Lab workspaces aren't available right now.",
});

/** The shape of a key: Coder's id and secret, letters and digits (coderd/apikey at the pinned version). */
export const KEY_SHAPE = /^[A-Za-z0-9]{10}-[A-Za-z0-9]{22}$/;
/** A session is an hour, so nothing here lasts longer. */
export const MAX_SECONDS = 3600;

/** Where Caddy takes the key, and what says the editor is up (code-server answers it without signing in). */
export const KEY_PATH = '/_hcw/visitor/key';
export const HEALTH_PATH = '/healthz';
export const EDITOR_PATH = '/';

/** How long to wait for the site, and how often and how long to ask whether the editor is up. */
export const WAIT = Object.freeze({ siteMs: 10_000, everyMs: 2_000, editorMs: 10 * 60 * 1_000 });

const isKey = (key) => typeof key === 'string' && KEY_SHAPE.test(key);
const isTime = (seconds) => Number.isInteger(seconds) && seconds >= 1 && seconds <= MAX_SECONDS;

/**
 * What a message from another window means here: `null` when it is not the
 * site's answer (another window, another address, another type), and is ignored;
 * else `{ key, seconds }`, with `key` null when the site has none or what it
 * sent is not a key.
 */
export function readSiteMessage(event, parent) {
  if (event.source !== parent || !SITE_ORIGINS.includes(event.origin)) return null;
  const { type, key, seconds } = event.data ?? {};
  if (type !== KEY_MESSAGE) return null;
  return isKey(key) && isTime(seconds) ? { key, seconds } : { key: null, seconds: 0 };
}

/** Give Caddy the key. True when it kept it. */
async function handOver(io, { key, seconds }) {
  try {
    const answer = await io.fetch(KEY_PATH, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Hcw-Visitor-Seconds': String(seconds) },
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    return answer.status === 204;
  } catch {
    return false;
  }
}

/** Is that the editor's own health answer? Any other page with a 200 is not. */
async function isEditor(answer) {
  try {
    const body = await answer.json();
    return ['alive', 'expired'].includes(body?.status);
  } catch {
    return false;
  }
}

/** One question to the editor: `up`, `refused` (this browser is not let in) or `wait` (not there yet, or no answer). */
async function askEditor(io) {
  try {
    const answer = await io.fetch(HEALTH_PATH, { credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
    if (answer.type === 'opaqueredirect' || answer.status === 401 || answer.status === 403) return 'refused';
    return answer.status === 200 && (await isEditor(answer)) ? 'up' : 'wait';
  } catch {
    return 'wait';
  }
}

/** Wait for the editor: how it ended, `opened`, `refused` or `unavailable`. */
async function waitForEditor(io) {
  const until = io.now() + WAIT.editorMs;
  while (io.now() < until) {
    const heard = await askEditor(io);
    if (heard === 'up') return 'opened';
    if (heard === 'refused') return 'refused';
    await io.sleep(WAIT.everyMs);
  }
  return 'unavailable';
}

/**
 * Run the page. `io` is the browser, or a test's stand-in: `ask()` says it is
 * ready and resolves with the site's answer (or null when none came), and
 * `post`, `say`, `fetch`, `open`, `sleep` and `now` are what their names say.
 */
export async function runVisitorPage(io) {
  io.post('ready');
  const given = await io.ask(WAIT.siteMs);
  io.post('opening');
  io.say(MESSAGES.opening);
  // A key Caddy did not take leaves whatever cookie was there, which the editor then judges.
  if (given?.key) await handOver(io, given);
  const end = await waitForEditor(io);
  io.post(end);
  if (end === 'opened') io.open(EDITOR_PATH);
  else io.say(MESSAGES[end]);
  return end;
}
