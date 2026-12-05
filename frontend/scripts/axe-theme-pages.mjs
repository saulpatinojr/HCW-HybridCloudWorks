/**
 * How the contrast scanner (axe-theme-scan.mjs) checks one page: a public
 * route on the theme's shared browser page, or an admin Page on a browser
 * page of its own that is signed in first. Kept apart from the scanner so
 * that one page can be checked on its own: the scanner starts its whole run
 * as soon as it is loaded.
 *
 * Env:
 *   BASE_URL   default: http://127.0.0.1:4173
 */
import { createRequire } from 'node:module';
import { apiAnswersFor } from '../e2e/fixtures/contrast-pages.js';
import { IdentityStub } from '../e2e/fixtures/entra.js';
import { hiddenScrollAreasIn, settleAdminPage } from './axe-admin-page.mjs';
import { errorResult, scanResult } from './axe-theme-report.mjs';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');

export const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173';

async function runAxeOnPage(page) {
  await page.addScriptTag({
    path: AXE_PATH,
  });
  return page.evaluate(async () => {
    const runOnly = { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] };
    return window.axe.run(document, { runOnly });
  });
}

/**
 * Wait until the page shows the requested theme: the `dark` class on <html>
 * for dark, and its absence for light. Hydration sets it, so this also waits
 * for the app to start.
 */
function waitForTheme(page, theme) {
  return page.waitForFunction(
    (t) =>
      t === 'dark'
        ? document.documentElement.classList.contains('dark')
        : !document.documentElement.classList.contains('dark'),
    theme,
    { timeout: 5000 }
  );
}

/**
 * A browser context for one theme. `baseURL`: the test sign-in helper
 * (IdentityStub.signIn) opens a bare path, as the browser tests do. Without
 * a base address that path is not a valid URL and every admin page failed to
 * open (#1953).
 */
export async function openThemeContext(browser, theme) {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    colorScheme: theme,
    reducedMotion: 'reduce',
  });

  // Force the saved-theme path so the pre-hydration script in index.html
  // applies the requested theme deterministically.
  await context.addInitScript((selectedTheme) => {
    try {
      window.localStorage.setItem('hcw-theme', selectedTheme);
    } catch {
      /* storage may be unavailable */
    }
  }, theme);
  return context;
}

/**
 * One public route, on the theme's shared page. A public page scrolls the
 * window, which axe follows, but a box inside it that scrolls on its own
 * (a wide table, a code block) hides the rest of its text from axe. Such
 * boxes are listed on the route's row and in the report, not failed on
 * (#2041): what they hide was not checked, and the report says where.
 */
export async function scanPublicRoute(page, theme, route) {
  const url = `${BASE_URL}${route}`;
  try {
    await page.goto(url, { waitUntil: 'networkidle' });
    // Wait for hydration; theme class must be present on <html>.
    await waitForTheme(page, theme);
    const hiddenAreas = await hiddenScrollAreasIn(page, 'body');
    return scanResult(theme, route, url, await runAxeOnPage(page), hiddenAreas);
  } catch (err) {
    return errorResult(theme, route, url, err);
  }
}

/**
 * Sign in on the Page's route with the pretend sign-in, answering the API
 * with what the Page's list entry says (e2e/fixtures/contrast-pages.js).
 */
async function signInTo(adminPage, scanned) {
  const stub = new IdentityStub(adminPage, BASE_URL);
  for (const [name, body] of Object.entries(apiAnswersFor(scanned))) stub.answerApi(name, body);
  await stub.install();
  try {
    await stub.signIn(scanned.route);
  } catch (err) {
    // The usual cause: the site was built without the placeholder sign-in
    // settings, so the sign-in button or its return never comes.
    err.message = `${err.message}\n(sign-in failed: build with \`npm run a11y:build\`, not \`npm run build\`)`;
    throw err;
  }
}

/**
 * One admin Page, on a browser page of its own that is signed in first.
 *
 * The test sign-in comes back to the "Loading page…" spinner while the
 * Page's code and its first answers arrive. axe run at that instant finds no
 * text, so the scan reported three clean admin pages it had never looked at
 * (#1953). `settleAdminPage` (axe-admin-page.mjs) waits for the Page, shows
 * all of it, and throws when it is not the Page the owner would see; what it
 * throws becomes the Page's line under "Route errors".
 */
export async function scanAdminRoute(context, theme, scanned) {
  const url = `${BASE_URL}${scanned.route}`;
  const adminPage = await context.newPage();
  adminPage.setDefaultTimeout(20_000);
  try {
    await signInTo(adminPage, scanned);
    await waitForTheme(adminPage, theme);
    await settleAdminPage(adminPage, scanned);
    return scanResult(theme, scanned.route, url, await runAxeOnPage(adminPage));
  } catch (err) {
    return errorResult(theme, scanned.route, url, err);
  } finally {
    await adminPage.close().catch(() => {});
  }
}
