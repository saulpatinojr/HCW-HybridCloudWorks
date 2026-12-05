import { test, expect } from './fixtures/entra.js';

/**
 * One scroll bar for a Page's content (owner report, 2026-12-05: "there are
 * double scroll bars that make it difficult to navigate", on Integrations →
 * Services).
 *
 * The admin shell is one screen tall and scrolls the Page inside its own box,
 * `#admin-main`. Measured in Chromium with scroll bars drawn, two things gave
 * the window a second bar beside that box's own:
 *
 * - `html { overflow-y: scroll }` (index.css, for the public site) drew an
 *   empty window bar, 15 pixels wide, on every admin Page.
 * - On Labs, hidden screen-reader labels far down the Page were placed
 *   against App.jsx's outer box instead of `#admin-main`, so the window grew
 *   267 pixels taller than the screen and really scrolled.
 *
 * Headless Chromium hides scroll bars unless told not to, and a hidden bar
 * takes no width, so this file draws them. The rail and the Tabs sidebar may
 * scroll on their own; they are side columns. Every name is made up.
 */
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

/** What scrolls: the window, and every box that scrolls up and down. */
const scrollers = (page) =>
  page.evaluate(() => {
    const root = document.documentElement;
    const boxes = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
      if (el.scrollHeight <= el.clientHeight) continue;
      if (el.closest('nav')) continue; // the rail's and the Tabs sidebar's lists
      if (el.tagName === 'TEXTAREA') continue; // a text box scrolls its own text
      boxes.push(el.id ? `#${el.id}` : el.tagName.toLowerCase());
    }
    return {
      windowBar: window.innerWidth - root.clientWidth,
      windowScrolls: root.scrollHeight > window.innerHeight,
      boxes,
    };
  });

// Pages whose content is taller than the screen with the API's empty
// answers, so their content box really scrolls.
const PAGES = [
  { path: '/admin/integrations', query: '?tab=services' },
  { path: '/admin/labs' },
  { path: '/admin/health' },
  { path: '/admin/platform-settings' },
  { path: '/admin/new-content' },
];

test.describe('one scroll bar for the content of an admin Page', () => {
  test.skip(({ isMobile }) => isMobile, 'a phone draws scroll bars over the page, not beside it');

  for (const size of [
    { width: 1280, height: 800 },
    { width: 360, height: 740 },
  ]) {
    for (const { path, query = '' } of PAGES) {
      test(`${path}${query} at ${size.width} pixels`, async ({ page, identity }) => {
        await page.setViewportSize(size);
        await identity.signIn(path);
        if (query) await page.goto(path + query);
        await expect(page.locator('#admin-main')).toBeVisible();
        // Cards fill in after their reads answer; give them a moment.
        await page.waitForTimeout(500);
        const found = await scrollers(page);
        expect(found.windowBar, 'the window draws a scroll bar of its own').toBe(0);
        expect(found.windowScrolls, 'the window scrolls as well as the content').toBe(false);
        expect(found.boxes, 'the content box scrolls the Page').toContain('#admin-main');
        expect(found.boxes.filter((box) => box !== '#admin-main')).toEqual([]);
      });
    }
  }
});
