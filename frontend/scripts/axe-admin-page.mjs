/**
 * When is a signed-in admin Page ready to be checked for contrast?
 *
 * The contrast scanner (axe-theme-scan.mjs, through axe-theme-pages.mjs)
 * calls `settleAdminPage` on each admin Page before it runs the checker. A
 * Page that is half drawn, or that shows an error where its content should
 * be, has less text on it than the Page the owner sees. Checking it and
 * counting it clean is how the scan once reported Pages it had never looked
 * at (#1953). So this file waits for the Page, makes all of it visible, and
 * then refuses the Page (the scan lists it under "Route errors") when:
 *
 *   - something the Page's list entry names was never drawn (`ready`);
 *   - a "busy" spinner is still turning inside the Page;
 *   - the Page shows a message it was not expected to show: an error box or
 *     a status line (`notices`);
 *   - part of the Page is still hidden: below the window, or inside a
 *     smaller scrolling area of its own.
 *
 * Nothing here imports Playwright, so a test can load it. Every function
 * that looks at the page is handed Playwright's `page` by the caller.
 */

/** The admin shell's content column: the Page scrolls inside it (AdminLayout.jsx). */
const MAIN = '#admin-main';

/** A spinner inside the Page (Tailwind's `animate-spin`, which every admin spinner uses). */
const SPINNERS = `${MAIN} .animate-spin`;

/**
 * A message on screen: an error box, or a status line. The one status
 * element that is always there, the screen reader's page-change announcer
 * (App.jsx), is `sr-only` and is left out.
 */
const NOTICES = '[role="alert"], [role="status"]:not(.sr-only)';

export const STILL_BUSY = 'a "busy" spinner was still turning inside the page when it was checked';

export const STILL_BELOW_WINDOW =
  'part of the page stayed below the bottom of the window after it was made taller, so it could not all be checked';

/** Wait for one thing the Page's records draw, or say plainly that it never came. */
async function waitForDrawn(page, selector) {
  try {
    await page.locator(`${MAIN} ${selector}`).first().waitFor({ state: 'visible' });
  } catch {
    throw new Error(
      `the page never drew \`${selector}\`: it was still loading, or showed an error where that content should be`
    );
  }
}

/**
 * Wait until the Page is drawn: its heading, then every entry of `ready`,
 * then a quiet network. A heading is on screen before the Page's records
 * are, and each request the Page makes fills a different part of it, so one
 * entry per request is what proves the whole Page arrived.
 */
export async function waitForAdminPage(page, ready = []) {
  await page.locator(`${MAIN} h1`).first().waitFor({ state: 'visible' });
  for (const selector of ready) await waitForDrawn(page, selector);
  await page.waitForLoadState('networkidle');
}

/** How many pixels of the admin Page are below the bottom of the window. */
function heightBelowWindow(page) {
  return page.locator(MAIN).evaluate((main) => main.scrollHeight - main.clientHeight);
}

/**
 * Make the browser window tall enough to show the whole admin Page.
 *
 * The admin shell is exactly one window tall and the Page scrolls inside it.
 * axe does not check text that a scrolling box hides, so until #1953 only the
 * first screen of each admin Page was checked and the rest was passed over
 * without a word. A public page scrolls the window itself, which axe does
 * follow, so it needs none of this.
 */
export async function showWholePage(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const below = await heightBelowWindow(page);
    if (below <= 0) return;
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width, height: height + below });
    await page.waitForLoadState('networkidle');
  }
  if ((await heightBelowWindow(page)) > 0) throw new Error(STILL_BELOW_WINDOW);
}

/**
 * Scrolling areas inside `root` that still hide some of their content, each
 * as a short description. A box with `overflow: auto` or `scroll` and more
 * content than room hides the rest from axe exactly as the admin shell did,
 * and making the window taller does not open it. `includeRoot` looks at the
 * root itself too: the admin content column, for a Page wider than the
 * window. One pixel of slack, because sizes are rounded.
 */
export function hiddenScrollAreasIn(page, root, includeRoot = false) {
  return page
    .locator(root)
    .first()
    .evaluate((top, withTop) => {
      const view = top.ownerDocument.defaultView;
      const scrolls = (value) => value === 'auto' || value === 'scroll';
      const hidesContent = (box) => {
        const style = view.getComputedStyle(box);
        const down = scrolls(style.overflowY) && box.scrollHeight > box.clientHeight + 1;
        const across = scrolls(style.overflowX) && box.scrollWidth > box.clientWidth + 1;
        return down || across;
      };
      const describe = (box) =>
        `<${box.localName} class="${(box.getAttribute('class') || '').slice(0, 60)}">`;
      const boxes = [...top.querySelectorAll('*')];
      return (withTop ? [top, ...boxes] : boxes).filter(hidesContent).map(describe);
    }, includeRoot);
}

/** The same, for the admin Page's content column and everything in it. */
function hiddenScrollAreas(page) {
  return hiddenScrollAreasIn(page, MAIN, true);
}

/** The words of each message on screen, shortened, for the error line. */
async function noticeTexts(page) {
  const texts = await page.locator(NOTICES).filter({ visible: true }).allInnerTexts();
  return texts.map((text) => text.replace(/\s+/g, ' ').trim().slice(0, 80));
}

/**
 * What is wrong with a Page as it stands, in words, or an empty list. Kept
 * apart from the browser so a test can hold each rule.
 *
 * @param {object} seen
 * @param {number} seen.spinners         spinners turning inside the Page
 * @param {string[]} seen.notices        the words of each message on screen
 * @param {number} [seen.expectedNotices] how many the Page's list entry allows (default 0)
 * @param {string[]} seen.hiddenAreas    scrolling areas still hiding content
 * @returns {string[]}
 */
export function drawingProblems({ spinners, notices, expectedNotices = 0, hiddenAreas }) {
  const problems = [];
  if (spinners > 0) problems.push(STILL_BUSY);
  if (notices.length !== expectedNotices) {
    const shown = notices.map((text) => `"${text}"`).join(', ') || 'none';
    problems.push(
      `the page showed ${notices.length} message(s) (an error box or a status line) where ${expectedNotices} were expected: ${shown}`
    );
  }
  if (hiddenAreas.length > 0) {
    problems.push(
      `${hiddenAreas.length} scrolling area(s) inside the page still hide part of their content, so it was not all checked: ${hiddenAreas.slice(0, 3).join(', ')}`
    );
  }
  return problems;
}

/**
 * Wait for an admin Page, show all of it, and throw when it is not the Page
 * the owner would see (see the top of this file). `scanned` is the Page's
 * entry in e2e/fixtures/contrast-pages.js.
 */
export async function settleAdminPage(page, scanned) {
  await waitForAdminPage(page, scanned.ready);
  await showWholePage(page);
  const problems = drawingProblems({
    spinners: await page.locator(SPINNERS).filter({ visible: true }).count(),
    notices: await noticeTexts(page),
    expectedNotices: scanned.notices,
    hiddenAreas: await hiddenScrollAreas(page),
  });
  if (problems.length > 0) throw new Error(problems.join('; '));
}
