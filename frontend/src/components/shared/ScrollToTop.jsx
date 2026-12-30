import { useEffect } from 'react';
import { useLocation } from 'react-router';

/**
 * Reset the reading position on navigation — for every user, not only sighted
 * mouse users (T-740).
 *
 * Scrolling to the top moves the *viewport*. It does not move focus, so before
 * this change a keyboard or screen-reader user stayed parked on the link they
 * had just activated, in the old page's navigation, with nothing announced.
 * Every navigation left them to work out for themselves that the page had
 * changed and then tab back through the header to reach the new content. The
 * `<main id="main-content" tabIndex={-1}>` target already existed in App.jsx
 * and was simply never focused.
 *
 * Two things happen here now, and they are separate on purpose:
 *
 *  - **Focus moves to `#main-content`.** `tabIndex={-1}` makes it
 *    programmatically focusable without adding it to the tab order, which is
 *    the standard SPA route-change pattern. `preventScroll` is set because
 *    focusing an element scrolls it into view, which would fight the
 *    `scrollTo` below and land the page a few pixels off the top.
 *
 *  - **The new title is announced** through a polite live region. Focus alone
 *    is not an announcement: a screen reader reads the focused container,
 *    which is a generic landmark, so without this the user learns that
 *    something moved but not what they arrived at.
 *
 * A hash link goes to its part of the page instead. The browser does that by
 * itself only when it loads the page: for a link inside the app, such as
 * the old Contact address (`/about#contact`), the page and the part named
 * arrive later, so this waits for the part (three seconds at most) and brings it to
 * the top. Focus is left where the user put it.
 */

/** Brings the part of the page named by `hash` to the top, once it is there. Returns the cleanup. */
function goToPart(hash) {
  const id = decodeURIComponent(hash.slice(1));
  const show = () => {
    const part = document.getElementById(id);
    if (!part) return false;
    part.scrollIntoView?.({ block: 'start' });
    return true;
  };
  if (show()) return undefined;

  const waiting = new MutationObserver(() => {
    if (show()) waiting.disconnect();
  });
  waiting.observe(document.body, { childList: true, subtree: true });
  const timer = setTimeout(() => waiting.disconnect(), 3000);
  return () => {
    waiting.disconnect();
    clearTimeout(timer);
  };
}

const ScrollToTop = () => {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    if (hash) return goToPart(hash);

    window.scrollTo(0, 0);
    // The admin shell does not scroll the window: its content column is its
    // own scroll container, and it persists across admin routes, so without
    // this a page opened from the menu would start wherever the last one was
    // left (#566). Absent on public routes, where the window is what scrolls.
    const adminMain = document.getElementById('admin-main');
    if (adminMain) adminMain.scrollTop = 0;

    const main = document.getElementById('main-content');
    if (main) main.focus({ preventScroll: true });

    // The title is set by each page's Helmet, which commits after this effect
    // on the first paint of a route. A frame's delay means the announcement
    // carries the new page's title rather than the previous one's.
    const frame = requestAnimationFrame(() => {
      const announcer = document.getElementById('route-announcer');
      if (announcer) announcer.textContent = document.title;
    });
    return () => cancelAnimationFrame(frame);
    // `key` changes on every navigation, so choosing the same part again goes
    // back to it after the reader has scrolled away.
  }, [pathname, hash, key]);

  return null;
};

export default ScrollToTop;
