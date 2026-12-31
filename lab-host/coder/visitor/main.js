/**
 * The visitor page's wiring: visitor.js decides, this only touches the page.
 * Text is only ever set with textContent, and the one navigation is to the
 * editor on this same address. Loaded as a module from index.html, because
 * the page's policy allows scripts from this address and nothing inline.
 */
import { PAGE_MESSAGE, readSiteMessage, runVisitorPage, SITE_ORIGINS } from './visitor.js';

const status = document.getElementById('status');

/** Tell the site, whichever of its two names holds this pane; the browser delivers only the one that matches. */
function post(state) {
  if (window.parent === window) return;
  for (const origin of SITE_ORIGINS) window.parent.postMessage({ type: PAGE_MESSAGE, state }, origin);
}

/** The site's first answer, or null when none comes in time. The listener is there before `ready` is posted. */
const answer = new Promise((resolve) => {
  window.addEventListener('message', function listen(event) {
    const given = readSiteMessage(event, window.parent);
    if (!given) return;
    window.removeEventListener('message', listen);
    resolve(given);
  });
});

runVisitorPage({
  post,
  ask: (ms) => Promise.race([answer, new Promise((resolve) => window.setTimeout(resolve, ms, null))]),
  say: (text) => {
    status.textContent = text;
  },
  fetch: (path, init) => window.fetch(path, init),
  open: (path) => window.location.replace(path),
  sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
  now: () => Date.now(),
});
