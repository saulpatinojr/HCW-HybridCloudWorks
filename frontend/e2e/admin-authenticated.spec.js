import { test, expect, STATUS_ANSWERS, STUB_USER } from './fixtures/entra.js';
import { openTab } from './fixtures/tabs.js';

/**
 * The admin portal, signed in (estate review 2026-10-06: QA-1, AP-F1, AP-F2).
 *
 * Every test here signs in the way a person does — open a route, press "Sign
 * in with Microsoft", come back — through the credential-free identity in
 * fixtures/entra.js. The bundle is the production code path built with the
 * placeholder configuration in fixtures/stub-build-env.js; the stub answers the
 * identity host and the API at the network boundary, and nothing in the
 * application knows it is under test.
 *
 * Each test names, in a comment, the change to the product that makes it fail.
 * A test that cannot fail is the defect QA-1 recorded. On 2026-10-07 each named
 * change was made to the source, the bundle rebuilt and the test run against
 * it: eleven made their test fail, and the one that did not is recorded where
 * it applies rather than claimed.
 */

/** The routes the phone shell is checked on (AP-F1 acceptance, QA-1). */
const PHONE_ROUTES = ['/admin', '/admin/review-queue', '/admin/platform-settings', '/admin/health'];

/** Main-frame URLs, in order, so a test can see the journey and not only its end. */
function recordNavigations(page) {
  const urls = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) urls.push(new URL(frame.url()));
  });
  return urls;
}

/**
 * Let the page settle, then return how many admin checks it made. A bound on
 * this is the regression check for the renewal loop fixed in entraAuth.js: an
 * `unknown` answer made the page re-check about 160 times a second.
 */
async function settledStatusCalls(page, identity) {
  await page.waitForTimeout(1500);
  return identity.statusRequests.length;
}

test.describe('signing in', () => {
  test('the callback lands on the route the person asked for, not the portal root', async ({
    page,
    identity,
  }) => {
    // Fails if: MSAL's return-to-start is turned off (`handleRedirectPromise`
    // with `navigateToLoginRequestUrl: false`; the callback page then sends
    // everyone to `/admin`), or the redirect URI stops being the callback
    // route. NOT if AuthCallbackPage's `/admin` fallback loses its pathname
    // check: run against that change on 2026-10-07 it still passed, because
    // MSAL 5 returns to the start page with a full navigation, so the page is
    // gone before the fallback line runs.
    const navigations = recordNavigations(page);
    await identity.signIn('/admin/platform-settings');

    await expect(
      page.locator('#admin-main').getByRole('heading', { level: 1, name: 'Platform settings' })
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin/platform-settings');
    // The authorization response is gone from the address bar and history.
    expect(page.url()).not.toContain('code=');

    // It really went through the callback, carrying the code.
    expect(
      navigations.some((url) => url.pathname === '/auth/callback' && url.hash.includes('code='))
    ).toBe(true);
    const [authorize] = identity.authorizeRequests;
    expect(new URL(authorize.redirect_uri).pathname).toBe('/auth/callback');
    // No account chooser: Microsoft signs in with the session it already has.
    expect(authorize.prompt).toBeUndefined();
    expect(authorize.scope.split(' ')).toContain('api://e2e-hcw-api/access_as_admin');

    // The token the identity host issued is the one the API was shown.
    expect(identity.statusRequests[0].authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(identity.authorizeRequests).toHaveLength(1);
  });

  test('a registry refusal shows the denial and nothing of the admin', async ({
    page,
    identity,
  }) => {
    // Fails if: the guard renders its children for a signed-in non-admin, the
    // denial card changes its copy, or a refusal is treated as an expired
    // session (a second trip to /authorize).
    identity.answerAdminStatus(STATUS_ANSWERS.notAdmin);
    await identity.signIn('/admin/review-queue');

    await expect(
      page.getByRole('heading', { name: "This account can't open Admin" })
    ).toBeVisible();
    await expect(page.getByText(`You signed in as ${STUB_USER.email}.`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Give me admin access' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Review queue' })).toHaveCount(0);
    expect(identity.authorizeRequests).toHaveLength(1);
  });

  test('a token without the admin scope shows the configuration card and does not retry', async ({
    page,
    identity,
  }) => {
    // The API's `WWW-Authenticate: Bearer error="insufficient_scope"`
    // (require-role.js). Fails if: useAdminAuth classifies it as a session
    // problem (it would redirect to /authorize, and come back refused again),
    // the card stops showing the API's description, or the renewal loop
    // returns (the status-call bound).
    identity.answerAdminStatus(STATUS_ANSWERS.insufficientScope);
    await identity.signIn('/admin/review-queue');

    await expect(page.getByText('Admin needs a settings change')).toBeVisible();
    await expect(
      page.getByText('The access token is missing the access_as_admin scope.')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in again' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(0);

    expect(await settledStatusCalls(page, identity)).toBeLessThanOrEqual(4);
    expect(identity.authorizeRequests).toHaveLength(1);
  });

  test('an expired token leads to one re-authentication, once per tab, then an honest card', async ({
    page,
    identity,
  }) => {
    // The API's `WWW-Authenticate: Bearer error="invalid_token"`. Fails if:
    // the automatic re-authentication is removed (one trip to /authorize, not
    // two), the once-per-tab guard is removed (a redirect loop: more trips
    // and no card), or the renewal loop returns (the status-call bound). The
    // reload step also holds the guard to sessionStorage: a module variable
    // would forget across it (reasoned, not run as a mutation).
    identity.answerAdminStatus(STATUS_ANSWERS.invalidToken);
    await page.goto('/admin/review-queue');
    await page.getByRole('button', { name: /sign in with microsoft/i }).click();

    await expect(page.getByText('Your access was not checked')).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText('Your sign-in has run out. Sign in again and you come back to this page.')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin/review-queue');

    // One sign-in, then exactly one re-authentication, and no account
    // chooser on either: the first uses the session Microsoft already has,
    // the second renews the one the site has.
    expect(identity.authorizeRequests).toHaveLength(2);
    expect(identity.authorizeRequests[0].prompt).toBeUndefined();
    expect(identity.authorizeRequests[1].prompt).toBeUndefined();
    expect(identity.authorizeRequests[1].scope.split(' ')).toContain(
      'api://e2e-hcw-api/access_as_admin'
    );
    expect(await settledStatusCalls(page, identity)).toBeLessThanOrEqual(6);

    // Once per TAB: a reload is exactly when a module variable would reset.
    await page.reload();
    await expect(page.getByText('Your access was not checked')).toBeVisible();
    expect(identity.authorizeRequests).toHaveLength(2);
  });
});

test.describe('the menu on a desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'the side bar is the desktop menu; a phone gets the tabs');

  test('opens a Blade from the side bar, then its Pages from the row at the top, all in words', async ({
    page,
    identity,
  }) => {
    // Fails if: a label goes back to hover only (nothing to read on touch or
    // by keyboard), the open Blade or Page stops being marked, or the row of
    // Pages is missing from the page.
    await identity.signIn('/admin');
    const bar = page.getByRole('navigation', { name: 'Admin' });
    await expect(bar.getByText('Admin', { exact: true })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Menu' })).toBeHidden();

    // Creative holds every way to start a piece, and opens on New content
    // (the menu was regrouped by task on 2026-12-30).
    const creative = bar.getByRole('link', { name: /^Creative/ });
    await expect(creative.getByText('Creative', { exact: true })).toBeVisible();
    await creative.click();
    await expect(page).toHaveURL(/\/admin\/new-content$/);
    await expect(creative).toHaveAttribute('aria-current', 'page');

    // The second press: another Page of the Blade, from the row at the top.
    const row = page.getByRole('navigation', { name: 'Creative pages' });
    await row.getByRole('link', { name: 'Drafts' }).click();
    await expect(page).toHaveURL(/\/admin\/drafts$/);
    await expect(row.getByRole('link', { name: 'Drafts' })).toHaveAttribute('aria-current', 'page');
    await expect(creative).toHaveAttribute('aria-current', 'true');

    // Pipeline opens on the Review queue, the first of the four Pages a piece is decided on.
    const pipeline = bar.getByRole('link', { name: /^Pipeline/ });
    await pipeline.click();
    await expect(page).toHaveURL(/\/admin\/review-queue$/);
    await expect(pipeline).toHaveAttribute('aria-current', 'page');
    const pages = page.getByRole('navigation', { name: 'Pipeline pages' });
    await expect(pages.getByRole('link', { name: /^Review queue/ })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(pages.getByRole('link')).toHaveCount(4);
  });

  test('finds a Tab and a setting by name in the search, and opens the Page on that Tab', async ({
    page,
    identity,
  }) => {
    // Fails if: the search goes back to Pages and content only, a result
    // stops saying the Page and Tab it is on, or Enter stops opening the Tab.
    await identity.signIn('/admin');
    // The shell listens for Ctrl+K once it is drawn, so wait for its Search button.
    const bar = page.getByRole('navigation', { name: 'Admin' });
    await expect(bar.getByRole('button', { name: 'Search' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const box = page.getByRole('combobox', { name: 'Search pages, tabs, settings and content' });
    await expect(box).toBeFocused();
    const list = page.getByRole('listbox', { name: 'Pages, tabs, settings and content' });

    await box.fill('podcast voices');
    await expect(list.getByRole('option')).toHaveText([
      /Podcast voices.*Platform settings → Audio/,
    ]);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();

    await page.keyboard.press('Control+k');
    await box.fill('checks');
    const tab = list.getByRole('option', { name: /Health → Checks/ });
    await expect(tab).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/admin\/health\?tab=checks$/);
  });

  test('fits every place in a short laptop window, and goes back to the site', async ({
    page,
    identity,
  }) => {
    // Fails if: the bar grows taller than a 1280 by 720 window without
    // scrolling, which would cut off Sign out, or the way back is missing.
    await page.setViewportSize({ width: 1280, height: 720 });
    await identity.signIn('/admin');
    const bar = page.getByRole('navigation', { name: 'Admin' });
    const signOut = bar.getByRole('button', { name: 'Sign out' });
    await signOut.scrollIntoViewIfNeeded();
    const box = await signOut.boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(720);
    await expect(bar.getByRole('link', { name: 'Your site' })).toHaveAttribute('href', '/');
  });
});

test.describe('the Health page status slot (#1010)', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at both widths from the desktop project');

  /** Five stored results, one per word, so the badges differ in width. */
  const minutesAgo = (n) => new Date(Date.now() - n * 60 * 1000).toISOString();
  const STORED = {
    success: true,
    results: {
      publer: { status: 'healthy', summary: 'Connected.', checkedAt: minutesAgo(3) },
      'batch-inspect': { status: 'degraded', summary: 'Slow.', checkedAt: minutesAgo(4) },
      resend: { status: 'critical', summary: 'Refused.', checkedAt: minutesAgo(5) },
      'lab-agents': {
        status: 'offline',
        summary: 'All 1 agents are offline.',
        checkedAt: minutesAgo(2),
        checkedBy: 'pulse',
      },
    },
    pulse: { lastBeatAt: minutesAgo(2), intervalMs: 300000, lateAfterMs: 900000 },
  };

  /** Each probe card's badge, as its distance from the card's top-right corner. */
  const badgeOffsets = (page) =>
    page.locator('[data-probe]').evaluateAll((cards) =>
      cards.map((card) => {
        const box = card.getBoundingClientRect();
        const badge = card.querySelector('[data-slot="status"] [data-status]');
        const mark = badge.getBoundingClientRect();
        return {
          id: card.dataset.probe,
          status: badge.dataset.status,
          right: Math.round(box.right - mark.right),
          top: Math.round(mark.top - box.top),
        };
      })
    );

  test('every probe card’s badge sits the same distance from its top-right corner, at 1280 and 390', async ({
    page,
    identity,
  }, testInfo) => {
    // Fails if: the header row wraps again (flex-wrap), the text block loses
    // flex-1, or the slot can shrink — a long description then drops the
    // badge under the text, which moves it down and left on every card but
    // the one with the shortest sentence (the bug in #1010).
    identity.answerApi('cms/health/probe-results', STORED);
    await page.setViewportSize({ width: 1280, height: 900 });
    await identity.signIn('/admin/health');
    await openTab(page, 'Checks');
    await expect(
      page.locator('[data-probe="batch-inspect"] [data-status="degraded"]')
    ).toBeVisible();
    await expect(page.locator('[data-probe="lab-agents"] [data-status="offline"]')).toBeVisible();

    for (const width of [1280, 390]) {
      // The same page reflowed: one column at 390, three at 1280.
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('[data-probe="publer"]')).toBeVisible();

      const offsets = await badgeOffsets(page);
      expect(offsets.length).toBeGreaterThanOrEqual(38);
      expect(new Set(offsets.map((o) => o.status))).toEqual(
        new Set(['healthy', 'degraded', 'critical', 'offline', 'unknown'])
      );
      const [first] = offsets;
      for (const offset of offsets) {
        expect({ right: offset.right, top: offset.top }, `${offset.id} at ${width}px`).toEqual({
          right: first.right,
          top: first.top,
        });
      }
      // The admin column scrolls inside the shell, so a full-page capture
      // stops at the viewport: grow the viewport to the column's height for
      // the picture, then measure again at that size.
      const height = await page.evaluate(
        () => document.getElementById('admin-main')?.scrollHeight ?? 900
      );
      await page.setViewportSize({ width, height: Math.min(height + 120, 16000) });
      const tall = await badgeOffsets(page);
      expect(tall.every((o) => o.right === first.right && o.top === first.top)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`health-checks-${width}.png`) });
    }
  });
});

test.describe('the phone shell on a Pixel 5 (AP-F1)', () => {
  test.skip(({ isMobile }) => !isMobile, 'the drawer is the phone shell; mobile-chrome runs it');

  for (const route of PHONE_ROUTES) {
    test(`${route}: a full-width column, a drawer that opens and closes, no sideways scroll`, async ({
      page,
      identity,
    }) => {
      // Fails if: the side bar shows below md (the column drops to about
      // 263 px), the Menu button goes, the drawer stops closing on Escape, or
      // anything on the page is wider than the phone.
      await identity.signIn(route);
      const column = page.locator('#admin-main');
      await expect(column.getByRole('heading', { level: 1 })).toBeVisible();
      // The menu is a row of tabs at the foot, whole and inside the screen.
      const tabs = await page.getByRole('navigation', { name: 'Admin', exact: true }).boundingBox();
      expect(tabs.width).toBeGreaterThan(tabs.height);
      const screen = page.viewportSize();
      expect(tabs.x).toBeGreaterThanOrEqual(0);
      expect(tabs.x + tabs.width).toBeLessThanOrEqual(screen.width);
      expect(tabs.y + tabs.height).toBeLessThanOrEqual(screen.height);

      const width = await column.evaluate((element) => element.getBoundingClientRect().width);
      expect(width).toBeGreaterThanOrEqual(340);

      const menuButton = page.getByRole('button', { name: 'Menu' });
      await expect(menuButton).toBeVisible();
      await menuButton.click();
      const drawer = page.getByRole('dialog', { name: 'Admin menu' });
      await expect(drawer).toBeVisible();
      const menu = drawer.getByRole('navigation', { name: 'Admin menu' });
      await expect(menu.getByRole('link', { name: /^Review queue/ })).toBeVisible();
      await expect(menu.getByText('Platform settings', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(menuButton).toBeFocused();

      const overflow = await page.evaluate(() => {
        const main = document.getElementById('admin-main');
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          column: main.scrollWidth - main.clientWidth,
        };
      });
      expect(overflow).toEqual({ page: 0, column: 0 });
    });
  }
});

/**
 * A dashboard snapshot with a count on every stage that has one, so the
 * badges take their room in the stage boxes the way they do in production.
 */
const DASHBOARD_SNAPSHOT = Object.freeze({
  success: true,
  stats: {
    blog: { needsReview: 4, inProgress: 3, published: 41, total: 48 },
    news: { needsReview: 2, inProgress: 0, published: 6, total: 8 },
    architecture: { needsReview: 1, inProgress: 2, published: 12, total: 15 },
    framework: { needsReview: 0, inProgress: 1, published: 9, total: 10 },
    coder_corner: { needsReview: 1, inProgress: 2, published: 5, total: 8 },
    rejected: 3,
  },
  readyToPublish: 2,
  recentNeedsReview: [],
});

/** Where each count under "Where everything is" sits, and what the page overflows by. */
async function placesLayout(page) {
  const list = page.getByRole('region', { name: 'Where everything is' }).getByRole('list').first();
  await expect(list.getByRole('listitem')).toHaveCount(5);
  return list.evaluate((node) => {
    const main = document.getElementById('admin-main');
    const card = node.getBoundingClientRect();
    const places = [...node.children].map((place) => {
      const { left, right, top, height } = place.getBoundingClientRect();
      return { left, right, top: Math.round(top), height };
    });
    return {
      overflow: {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        column: main.scrollWidth - main.clientWidth,
      },
      inside: places.every((p) => p.left >= card.left && p.right <= card.right),
      columns: new Set(places.map((p) => Math.round(p.left))).size,
      rows: new Set(places.map((p) => p.top)).size,
      heights: places.map((p) => p.height),
    };
  });
}

function expectPlacesFit(layout, { columns, rows }) {
  expect(layout.overflow).toEqual({ page: 0, column: 0 });
  expect(layout.inside).toBe(true);
  expect({ columns: layout.columns, rows: layout.rows }).toEqual({ columns, rows });
  expect(Math.max(...layout.heights) - Math.min(...layout.heights)).toBeLessThanOrEqual(1);
}

test.describe('Home’s counts on a desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'the phone layout is checked on mobile-chrome below');

  for (const width of [1280, 1440]) {
    test(`five even counts in one row at ${width} px, each opening its own list`, async ({
      page,
      identity,
    }) => {
      // Fails if: the row wraps or runs past its card, one count is taller
      // than its neighbours, or a count opens another list than the one it counts.
      await page.setViewportSize({ width, height: 900 });
      identity.answerApi('getAdminDashboardSnapshot', DASHBOARD_SNAPSHOT);
      await identity.signIn('/admin');
      expectPlacesFit(await placesLayout(page), { columns: 5, rows: 1 });
      await expect(page.getByRole('link', { name: 'Ready to publish: 2' })).toHaveAttribute(
        'href',
        '/admin/publish'
      );
    });
  }
});

test.describe('an info card opened by keyboard on a desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'a keyboard journey; the desktop project runs it');

  test('takes focus so its text can be read, returns it on Escape, and closes when Tab moves on', async ({
    page,
    identity,
  }) => {
    // Fails if: focus stays on the button (the next Tab then closes a card
    // nobody reached), Escape strands focus, or the card survives Tab.
    await identity.signIn('/admin/health');
    const button = page
      .locator('#admin-main')
      .getByRole('button', { name: /Health$/ })
      .first();
    await button.focus();
    await page.keyboard.press('Enter');
    const card = page.locator('[data-info-card]');
    await expect(card).toBeVisible();
    await expect(card).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(button).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(card).toBeFocused();
    // Back to the button and forward into the card again: the card is drawn
    // at the end of the page, but Tab treats it as sitting beside its button.
    await page.keyboard.press('Shift+Tab');
    await expect(button).toBeFocused();
    await expect(card).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(card).toBeFocused();
    // Forward off the card: it closes, and focus is on a control of the
    // page, after the button, not stranded at the end of the document.
    await page.keyboard.press('Tab');
    await expect(card).toHaveCount(0);
    await expect(button).not.toBeFocused();
    expect(
      await page.evaluate(() =>
        document.getElementById('admin-main').contains(document.activeElement)
      )
    ).toBe(true);
  });
});

test.describe('an open info card is on top of the page', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'measured at desktop width; the phone test below covers a phone'
  );

  for (const route of ['/admin/live-pages', '/admin/health', '/admin/publish']) {
    test(`${route}: nothing on the page is drawn over the card`, async ({ page, identity }) => {
      // Fails if: the card is drawn inside the page again. It was, beside its
      // button, and the search box and the cards further down the page were
      // layered above it, so their text showed through the card's (seen on
      // the live Live pages page, 2026-11-29).
      await page.setViewportSize({ width: 1280, height: 900 });
      await identity.signIn(route);
      const button = page
        .locator('#admin-main')
        .getByRole('button', { name: /^(About|How this works)/ })
        .first();
      await button.click();
      const card = page.locator('[data-info-card]');
      await expect(card).toBeVisible();

      // Ask the browser what it paints at a grid of points across the card:
      // every one must be the card or something inside it.
      const covered = await card.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const misses = [];
        for (let row = 1; row < 8; row += 1) {
          for (let column = 1; column < 6; column += 1) {
            const x = box.left + (box.width * column) / 6;
            const y = box.top + (box.height * row) / 8;
            const top = document.elementFromPoint(x, y);
            if (!node.contains(top)) {
              misses.push(`${Math.round(x)},${Math.round(y)}: ${top?.tagName} ${top?.className}`);
            }
          }
        }
        return misses;
      });
      expect(covered).toEqual([]);

      // And it is under its button, inside the window.
      const { box, buttonBox, width, height } = await page.evaluate(() => {
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return {
          box: rect(document.querySelector('[data-info-card]')),
          buttonBox: rect(document.querySelector('[aria-expanded="true"]')),
          width: window.innerWidth,
          height: window.innerHeight,
        };
      });
      expect(box.top).toBeGreaterThanOrEqual(buttonBox.bottom);
      expect(box.top - buttonBox.bottom).toBeLessThanOrEqual(16);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.bottom).toBeLessThanOrEqual(height);
    });
  }
});

test.describe('an info card whose button is at the foot of the screen', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'measured at desktop width; a phone had room below when it was seen'
  );

  test('opens over its button, so the button and its label stay in view (#1970)', async ({
    page,
    identity,
  }) => {
    // Fails if: the card is pulled up over its own button again, as on the
    // Speaking edit form at 1280 by 720, where it hid the label it explained.
    await page.setViewportSize({ width: 1280, height: 720 });
    await identity.signIn('/admin/health');
    const button = page
      .locator('#admin-main')
      .getByRole('button', { name: /Health$/ })
      .first();
    await expect(button).toBeVisible();
    // Push the page down inside its scrolling column until the button sits
    // 40 px from the window's foot. Only a style is changed; nothing is
    // added to what React draws.
    await button.evaluate((node) => {
      const main = document.getElementById('admin-main');
      main.scrollTop = 0;
      const gap = window.innerHeight - 40 - node.getBoundingClientRect().bottom;
      main.style.paddingTop = `${Math.max(0, gap)}px`;
      main.scrollTop = 0;
    });
    const before = await button.boundingBox();
    expect(720 - (before.y + before.height)).toBeLessThanOrEqual(48);

    await button.click();
    const card = page.locator('[data-info-card]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-side', 'above');
    await expect(card).toBeFocused();

    const { box, buttonBox, height, onButton } = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const opener = document.querySelector('[aria-expanded="true"]');
      const at = rect(opener);
      const hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
      return {
        box: rect(document.querySelector('[data-info-card]')),
        buttonBox: at,
        height: window.innerHeight,
        onButton: opener.contains(hit),
      };
    });
    // Its bottom edge is just over the button, and it is on screen.
    expect(box.bottom).toBeLessThanOrEqual(buttonBox.top);
    expect(buttonBox.top - box.bottom).toBeLessThanOrEqual(16);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(height);
    // Nothing of the card is painted over the button.
    expect(onButton).toBe(true);
    // Held inside the room over its button, the screen's 16 px gap kept: the
    // Health card's text is taller than this window, so it is the "neither
    // side has room" case and scrolls inside itself.
    expect(box.top).toBeGreaterThanOrEqual(15);
  });
});

test.describe('a short info card whose button is at the foot of the screen', () => {
  // Both projects run this: the test above is the long card on a desktop,
  // which is held to the room over its button. This is the other half of
  // #1970, a card that fits over its button whole, on a desktop and a phone.
  test('opens whole over its button, in place when it is added, and moves under it when there is room again', async ({
    page,
    identity,
  }) => {
    // Fails if: a card with no room below is pulled up over its own button
    // again, is cut short when it would fit over the button, is placed only
    // after the browser could draw it (its first measure leaves the layout
    // effect), or stays over the button once there is room under it.
    //
    // The calendar alerts are answered so their "could not be loaded" box
    // does not come up: in a window this short it sits on the button, and
    // the press would then scroll the page to reach it.
    identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
    await identity.signIn('/admin/live-pages');
    const button = page.locator('#admin-main').getByRole('button', { name: 'About old status labels' });
    await button.scrollIntoViewIfNeeded();
    // Shorten the window until the button sits 40 px from its foot. Nothing
    // on the page is changed, so the card is measured as a visitor has it.
    const { width } = page.viewportSize();
    const found = await button.boundingBox();
    // On a phone the row of tabs covers the foot, so the foot is where it starts.
    const covered = await page.evaluate(() => {
      const menu = document.querySelector('.site-nav').getBoundingClientRect();
      return menu.width > menu.height ? Math.ceil(window.innerHeight - menu.top) : 0;
    });
    const short = Math.round(found.y + found.height) + 40 + covered;
    await page.setViewportSize({ width, height: short });
    const before = await button.boundingBox();
    expect(short - covered - (before.y + before.height)).toBeLessThanOrEqual(48);
    // Room for a short card over the button, or this is not the case it tests.
    expect(before.y).toBeGreaterThanOrEqual(200);

    // Note where the card is at the moment it is added to the page.
    await page.evaluate(() => {
      window.__cardWhenAdded = null;
      new MutationObserver((_, observer) => {
        const card = document.querySelector('[data-info-card]');
        if (!card) return;
        const { top, bottom } = card.getBoundingClientRect();
        window.__cardWhenAdded = { top, bottom };
        observer.disconnect();
      }).observe(document.body, { childList: true });
    });
    await button.click();
    const card = page.locator('[data-info-card]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-side', 'above');
    await expect(card).toBeFocused();

    const seen = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const opener = document.querySelector('[aria-expanded="true"]');
      const node = document.querySelector('[data-info-card]');
      const at = rect(opener);
      const hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
      return {
        box: rect(node),
        buttonBox: at,
        width: window.innerWidth,
        whenAdded: window.__cardWhenAdded,
        cut: node.scrollHeight - node.clientHeight,
        onButton: opener.contains(hit),
      };
    });
    // Its bottom edge is just over the button, and nothing of it is on the button.
    expect(seen.box.bottom).toBeLessThanOrEqual(seen.buttonBox.top);
    expect(seen.buttonBox.top - seen.box.bottom).toBeLessThanOrEqual(16);
    expect(seen.onButton).toBe(true);
    // All of it is on screen and none of its text is cut: it does not scroll inside itself.
    expect(seen.box.top).toBeGreaterThanOrEqual(15);
    expect(seen.box.left).toBeGreaterThanOrEqual(0);
    expect(seen.box.right).toBeLessThanOrEqual(seen.width);
    expect(seen.cut).toBeLessThanOrEqual(0);
    // It was already there when it was added, not moved there afterwards.
    expect(seen.whenAdded).toEqual({ top: seen.box.top, bottom: seen.box.bottom });

    // The window grows again: there is room under the button, so the card moves there.
    await page.setViewportSize({ width, height: short + 400 });
    await expect(card).toHaveAttribute('data-side', 'below');
    const after = await page.evaluate(() => ({
      top: document.querySelector('[data-info-card]').getBoundingClientRect().top,
      buttonBottom: document.querySelector('[aria-expanded="true"]').getBoundingClientRect().bottom,
    }));
    expect(after.top).toBeGreaterThanOrEqual(after.buttonBottom);
    expect(after.top - after.buttonBottom).toBeLessThanOrEqual(16);

    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
  });
});

test.describe('a dialog opened while an info card is open', () => {
  test.skip(({ isMobile }) => isMobile, 'a keyboard shortcut; the desktop project runs it');

  test('the command palette on Ctrl+K is drawn over the card, never under it', async ({
    page,
    identity,
  }) => {
    // Fails if: the card goes back to a layer above the one dialogs use. It
    // then stayed on top of the palette and took the presses meant for it.
    await page.setViewportSize({ width: 1280, height: 900 });
    await identity.signIn('/admin/health');
    await page
      .locator('#admin-main')
      .getByRole('button', { name: /Health$/ })
      .first()
      .click();
    await expect(page.locator('[data-info-card]')).toBeVisible();

    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog');
    await expect(palette).toBeVisible();
    // Wait until the palette has stopped moving. It slides down into place
    // for a fifth of a second, and a point measured mid-slide can sit above
    // the top of the screen, where nothing is drawn: on a slow runner that
    // read as five "misses" on the top row (#2118, CI). Same wait as
    // picker-forms.spec.js.
    await palette.evaluate((node) =>
      Promise.all(node.getAnimations().map((moving) => moving.finished))
    );

    // Ask the browser what it paints across the palette: every point is the
    // palette's, whether or not the card is still open underneath.
    const misses = await palette.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const out = [];
      for (let row = 1; row < 6; row += 1) {
        for (let column = 1; column < 6; column += 1) {
          const x = box.left + (box.width * column) / 6;
          const y = box.top + (box.height * row) / 6;
          const top = document.elementFromPoint(x, y);
          if (!node.contains(top)) out.push(`${Math.round(x)},${Math.round(y)}: ${top?.tagName}`);
        }
      }
      return out;
    });
    expect(misses).toEqual([]);
    // And typing goes to the palette.
    await page.keyboard.type('health');
    await expect(
      palette.getByRole('combobox').or(palette.getByRole('textbox')).first()
    ).toHaveValue('health');
  });
});

test.describe('an open info card on a Pixel 5', () => {
  test.skip(({ isMobile }) => !isMobile, 'the phone placement; mobile-chrome runs it');

  for (const [route, name] of [
    ['/admin/health', /Health$/],
    ['/admin/live-pages', 'About old status labels'],
  ]) {
    test(`${route}: the card stays inside the screen, under its button, and the page does not scroll sideways`, async ({
      page,
      identity,
    }) => {
      // Fails if: the card is positioned from its button again (a 320 px card
      // starting mid-screen runs off the right edge), or it covers its button.
      await identity.signIn(route);
      const button = page.locator('#admin-main').getByRole('button', { name }).first();
      await button.scrollIntoViewIfNeeded();
      // Note where the card is at the moment it is added to the page, before
      // the browser has drawn it. Fails if: the card's place is applied only
      // after it is added, so the browser can draw it for a moment at the
      // top of the screen. This asks for a little more than "before the
      // draw": the place must be applied in the same pass that adds the
      // card, which is what a layout effect does in the React installed
      // today. If a later React applies it one step later and the screen is
      // still right, it is this check that needs changing, not the card.
      await page.evaluate(() => {
        window.__cardTopWhenAdded = null;
        new MutationObserver((_, observer) => {
          const card = document.querySelector('[data-info-card]');
          if (!card) return;
          window.__cardTopWhenAdded = card.getBoundingClientRect().top;
          observer.disconnect();
        }).observe(document.body, { childList: true });
      });
      await button.click();
      const card = page.locator('[data-info-card]');
      await expect(card).toBeVisible();

      const { box, buttonBox, width, overflow, topWhenAdded } = await page.evaluate(() => {
        const main = document.getElementById('admin-main');
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return {
          box: rect(document.querySelector('[data-info-card]')),
          buttonBox: rect(document.querySelector('[aria-expanded="true"]')),
          width: window.innerWidth,
          topWhenAdded: window.__cardTopWhenAdded,
          overflow: {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            column: main.scrollWidth - main.clientWidth,
          },
        };
      });
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.top).toBeGreaterThanOrEqual(buttonBox.bottom);
      // Directly under it, not somewhere further down: pinned from the
      // screen, with only the card's own small gap between them.
      expect(box.top - buttonBox.bottom).toBeLessThanOrEqual(16);
      expect(overflow).toEqual({ page: 0, column: 0 });
      // It was already there when it was added, not moved there afterwards.
      expect(topWhenAdded).toBe(box.top);

      // The whole card is on screen (it scrolls inside itself when its text
      // is long): a fixed card does not scroll with the page, so anything
      // below the screen's foot could not be read.
      const height = await page.evaluate(() => window.innerHeight);
      expect(box.bottom).toBeLessThanOrEqual(height);

      // A tap on the card's own text leaves it open; a tap elsewhere closes it.
      await card.click({ position: { x: 20, y: 20 } });
      await expect(card).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
    });
  }
});

test.describe('Home’s counts on a Pixel 5', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile-chrome runs the phone layout');

  test('two to a row, the fifth across, nothing past the screen', async ({ page, identity }) => {
    // Fails if: the grid drops to one column or overflows the phone.
    identity.answerApi('getAdminDashboardSnapshot', DASHBOARD_SNAPSHOT);
    await identity.signIn('/admin');
    expectPlacesFit(await placesLayout(page), { columns: 2, rows: 3 });
  });
});
